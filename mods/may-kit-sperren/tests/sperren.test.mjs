// node --test mods/may-kit-sperren/tests
// Which command takes which lock: the classification decides who waits, so a false match blocks
// a session for nothing (2026-11-13: "git pull" inside a grep pattern) and a missed one lets two
// sessions collide.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { klassifizieren, bereinigen, functionsNamen, cliAufruf, gueltigerBereich, titelAusTranskript } from "../hooks/sperren.mjs";

const bash = (command) => klassifizieren({ tool_name: "Bash", tool_input: { command } });

test("git: only commands that write the index lock, and only at command position", () => {
  assert.deepEqual(bash('git commit --only a.ts -m "fix: git pull geht nicht"').bereiche, ["git"]);
  assert.deepEqual(bash('cd "sub" && git add a.ts').bereiche, ["git"]);
  assert.deepEqual(bash('cd "pfad mit leerzeichen" && git add a.ts').bereiche, ["git"], "unknown dir: assume this repo");
  assert.deepEqual(bash("git -C sub/dir commit -m x").bereiche, ["git"]);
  assert.deepEqual(bash("GIT_EDITOR=true git rebase --continue").bereiche, ["git"]);
  assert.deepEqual(bash("git --no-pager stash").bereiche, ["git"]);
  assert.deepEqual(bash("Set-Location x; if ($?) { git commit -m x }").bereiche, ["git"]);
  // free: push, fetch, reading commands, merge scripts in their own worktree
  assert.deepEqual(bash("git push origin MariusMay").bereiche, []);
  assert.deepEqual(bash("git fetch origin --quiet").bereiche, []);
  assert.deepEqual(bash("git merge-base --is-ancestor a b").bereiche, []);
  assert.deepEqual(bash("git log --oneline -5; git status -sb").bereiche, []);
  assert.deepEqual(bash(".\\scripts\\merge.ps1").bereiche, []);
  // data, not commands
  assert.deepEqual(bash('grep -n -E "sperren|git pull|fetch" hooks/register.tsx').bereiche, []);
  assert.deepEqual(bash("echo git commit is fine").bereiche, []);
});

test("heredoc and here-string bodies are data", () => {
  const bashMsg = "git commit -m \"$(cat <<'EOF'\nfix: no more git stash here\n\ngit checkout main\nEOF\n)\"";
  const r = bash(bashMsg);
  assert.deepEqual(r.bereiche, ["git"]);
  assert.equal(r.baum, false);
  const ps = "git commit -m @'\nTitel\ngit reset --hard\n'@";
  assert.equal(bash(ps).baum, false);
});

test("baum: commands that rewrite other sessions' files", () => {
  for (const c of ["git stash", "git stash push -m x", "git checkout main", "git checkout -- a.ts", "git switch x", "git pull", "git clean -fd", "git reset --hard HEAD", "git restore a.ts", "git restore --staged --worktree a.ts"]) {
    assert.equal(bash(c).baum, true, c);
  }
  for (const c of ["git stash list", "git stash show -p", "git reset HEAD a.ts", "git restore --staged a.ts", "git worktree add x origin/main", "git commit -m x"]) {
    assert.equal(bash(c).baum, false, c);
  }
});

test("database: remote writes and the local stack are separate areas; reading is free", () => {
  assert.deepEqual(bash("npx supabase db push").bereiche, ["datenbank"]);
  assert.deepEqual(bash("npx supabase migration repair --status applied 2026").bereiche, ["datenbank"]);
  assert.deepEqual(bash("npm run db:push -- --project-ref x --dry-run").bereiche, ["datenbank"]);
  assert.deepEqual(bash("npm run db:test -- --frisch").bereiche, ["dbtest"]);
  assert.deepEqual(bash("npx supabase start").bereiche, ["dbtest"]);
  assert.deepEqual(bash("npx supabase db diff -f x").bereiche, ["dbtest"]);
  assert.deepEqual(bash("npx supabase migration list --linked").bereiche, []);
  assert.deepEqual(bash("npx supabase migration new add_x").bereiche, []);
  assert.deepEqual(bash("npx supabase gen types typescript --linked > types.ts").bereiche, []);
});

test("functions: one lock per function, a deploy without a name locks all", () => {
  assert.deepEqual(bash("npx supabase functions deploy send-expose").bereiche, ["functions-send-expose"]);
  assert.deepEqual(bash("npx supabase functions deploy expose-ki expose-anfrage --project-ref hmb").bereiche, ["functions-expose-ki", "functions-expose-anfrage"]);
  assert.deepEqual(bash("npx supabase functions deploy --project-ref hmb x").bereiche, ["functions-x"]);
  assert.deepEqual(bash("npx supabase functions deploy --no-verify-jwt").bereiche, ["functions"]);
  assert.deepEqual(functionsNamen(bereinigen("supabase functions deploy a --import-map m.json")), ["a"]);
  const mcp = klassifizieren({ tool_name: "mcp__supabase__deploy_edge_function", tool_input: { name: "send-expose" } });
  assert.deepEqual(mcp.bereiche, ["functions-send-expose"]);
  assert.deepEqual(bash("npx supabase functions list").bereiche, []);
});

test("release, packages, heavy load", () => {
  assert.deepEqual(bash(".\\scripts\\merge.ps1 -Production").bereiche, ["release"]);
  assert.deepEqual(bash('& "C:/repo/scripts/merge.ps1" -Production -Pruefen').bereiche, ["release"]);
  assert.deepEqual(bash("npm install").bereiche, ["pakete"]);
  assert.deepEqual(bash("npm run typecheck").bereiche, ["schwerlast"]);
  assert.deepEqual(bash("npm run test:changed").bereiche, []);
});

test("the lock CLI is never locked by its own arguments", () => {
  const t = 'node .claude/hooks/sperren.mjs nehmen datenbank "Migration x: db push, gen types"';
  assert.deepEqual(bash(t).bereiche, []);
  assert.deepEqual(cliAufruf(t), { aktion: "nehmen", bereich: "datenbank", grund: "Migration x: db push, gen types" });
  assert.deepEqual(cliAufruf('node "C:/kit/hooks/sperren.mjs" freigeben functions-x'), { aktion: "freigeben", bereich: "functions-x", grund: "" });
  assert.equal(gueltigerBereich("functions-send-expose"), true);
  assert.equal(gueltigerBereich("dbtest"), true);
  assert.equal(gueltigerBereich("irgendwas"), false);
});

test("a script that writes the index in many steps is one git command", () => {
  assert.deepEqual(bash("scripts/claude/worktree.sh einspielen cq-12 --skip-dirty").bereiche, ["git"]);
  assert.deepEqual(bash('bash "scripts/claude/worktree.sh" einspielen cq-12').bereiche, ["git"]);
  assert.deepEqual(bash("scripts/claude/worktree.sh pruefen cq-12").bereiche, []);
  // a quoted path with a space, and the words in a text that is no command
  assert.deepEqual(bash('bash "C:/Users/x y/repo/scripts/claude/worktree.sh" einspielen cq-12').bereiche, ["git"]);
  assert.deepEqual(bash("echo next step: worktree.sh einspielen cq-12").bereiche, []);
});

// ---------- the hook itself, run as a process against a throw-away state directory ----------
// 2026-11-17: a git lock taken for one commit ("nehmen git") stayed for 25 minutes, because every
// later git command of the holder renewed it, and by 30 instead of 15 minutes.

const SKRIPT = fileURLToPath(new URL("../hooks/sperren.mjs", import.meta.url));
const MIN = 60 * 1000;

// No test of the hook may hang: a child process that never reports back would keep node:test alive for good.
const OPT = { timeout: 30_000 };
// nor may a hook run as a child: spawnSync without a limit would wait for it for good
const KIND_MS = 20_000;
const angelegt = [];
after(() => {
  for (const d of angelegt) rmSync(d, { recursive: true, force: true });
});

function repo() {
  const d = mkdtempSync(join(tmpdir(), "may-kit-sperren-"));
  angelegt.push(d);
  mkdirSync(join(d, ".claude"));
  writeFileSync(join(d, ".claude", "sperren"), "an\n");
  return d;
}
const umgebung = (d) => ({ ...process.env, CLAUDE_PROJECT_DIR: d });
const ereignis = (sitzung, command, nr = "t1") => JSON.stringify({ session_id: sitzung, tool_name: "Bash", tool_use_id: nr, tool_input: { command } });
const hook = (d, modus, sitzung, command, ...args) => spawnSync(process.execPath, [SKRIPT, modus, ...args], { input: ereignis(sitzung, command), encoding: "utf8", env: umgebung(d), timeout: KIND_MS });
const sperre = (d, bereich) => {
  const datei = join(d, ".claude", "state", "sperren", `bereich-${bereich}.json`);
  return existsSync(datei) ? JSON.parse(readFileSync(datei, "utf8")) : null;
};

test("git is never taken explicitly; the automatic lock lives for one command", () => {
  const d = repo();
  const r = hook(d, "pre", "aaaa", 'node .claude/hooks/sperren.mjs nehmen git "Commit 5a"');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /nicht ausdrücklich nehmen/);
  assert.equal(sperre(d, "git"), null);
  assert.equal(hook(d, "pre", "aaaa", 'node .claude/hooks/sperren.mjs nehmen release "Release"').status, 2);

  assert.equal(hook(d, "pre", "aaaa", "git add a.ts && git commit --only a.ts -m x").status, 0);
  assert.equal(sperre(d, "git").sitzung, "aaaa");
  hook(d, "post", "aaaa", "git add a.ts && git commit --only a.ts -m x");
  assert.equal(sperre(d, "git"), null);
});

// Review finding 2026-11-17: handing the lock to the session's newest call freed it under an older
// call that was still running (a subagent beside the main loop), and a foreign session got in.
test("two overlapping calls of one session: the lock goes with the last of them", OPT, () => {
  const d = repo();
  const lauf = (modus, nr) => spawnSync(process.execPath, [SKRIPT, modus], { input: ereignis("aaaa", "git commit --only a.ts -m x", nr), encoding: "utf8", env: umgebung(d), timeout: KIND_MS });
  assert.equal(lauf("pre", "t1").status, 0);
  assert.equal(lauf("pre", "t2").status, 0);
  lauf("post", "t2");
  assert.deepEqual(sperre(d, "git").werkzeuge, ["t1"]);
  assert.equal(hook(d, "pre", "bbbb", "git add b.ts", "1").status, 2);
  lauf("post", "t1");
  assert.equal(sperre(d, "git"), null);
});

test("a lock left by a call that was denied after the pre hook goes at the end of the turn", OPT, () => {
  const d = repo();
  assert.equal(hook(d, "pre", "aaaa", "git commit --only a.ts -m x").status, 0); // another hook denies the call: no post
  assert.equal(sperre(d, "git").sitzung, "aaaa");
  hook(d, "stop", "aaaa", "");
  assert.equal(sperre(d, "git"), null);
});

// Review finding 2026-11-17: the CLI's words inside a commit message or a grep pattern were read as a call.
test("the lock CLI named inside data is no call", OPT, () => {
  assert.equal(cliAufruf('git commit --only a.md -m "docs: node sperren.mjs nehmen git wird abgelehnt"'), null);
  assert.equal(cliAufruf('grep -rn "sperren.mjs nehmen git" docs'), null);
  assert.equal(cliAufruf("echo node sperren.mjs nehmen git"), null);
  assert.deepEqual(cliAufruf('cd x && node .claude/hooks/sperren.mjs nehmen dbtest "frischer Stack"'), { aktion: "nehmen", bereich: "dbtest", grund: "frischer Stack" });
  const d = repo();
  const commit = 'git commit --only a.md -m "docs: node sperren.mjs nehmen git wird abgelehnt"';
  assert.equal(hook(d, "pre", "aaaa", commit).status, 0);
  assert.equal(sperre(d, "git").explizit, false);
  hook(d, "post", "aaaa", commit);
  assert.equal(hook(d, "pre", "aaaa", 'grep -rn "sperren.mjs nehmen datenbank" docs').status, 0);
  assert.equal(sperre(d, "datenbank"), null);
});

// Review finding 2026-11-17 (High): all waiting sessions ask at the moment of the release; one created
// the lock file, the others read it empty, took that for "free" and went on beside the winner.
test("several sessions waiting for git: exactly one gets it when it is released", OPT, async () => {
  for (let runde = 0; runde < 3; runde++) {
    const d = repo();
    assert.equal(hook(d, "pre", "halter", "git commit --only a.ts -m x").status, 0);
    const wartende = ["s1", "s2", "s3", "s4", "s5"].map((sitzung) => {
      const kind = spawn(process.execPath, [SKRIPT, "pre", "2"], { env: umgebung(d), timeout: KIND_MS });
      const code = new Promise((r) => kind.on("close", r));
      kind.stdin.end(ereignis(sitzung, "git commit --only b.ts -m y", `t-${sitzung}`));
      return code;
    });
    await new Promise((r) => setTimeout(r, 700));
    hook(d, "post", "halter", "git commit --only a.ts -m x");
    const codes = await Promise.all(wartende);
    assert.equal(codes.filter((c) => c === 0).length, 1, `Runde ${runde}: ${codes.join(",")}`);
    assert.equal(codes.filter((c) => c === 2).length, 4, `Runde ${runde}: ${codes.join(",")}`);
  }
});

test("a lock file that is being written counts as held; debris of a dead process does not", OPT, () => {
  const d = repo();
  const zustand = join(d, ".claude", "state", "sperren");
  mkdirSync(zustand, { recursive: true });
  const datei = join(zustand, "bereich-datenbank.json");
  writeFileSync(datei, "");
  assert.equal(hook(d, "pre", "aaaa", "npx supabase db push").status, 2);
  const alt = new Date(Date.now() - 60_000);
  utimesSync(datei, alt, alt);
  assert.equal(hook(d, "pre", "aaaa", "npx supabase db push").status, 0);
  assert.equal(sperre(d, "datenbank").sitzung, "aaaa");
});

test("an explicit git lock left over from before no longer blocks anyone", () => {
  const d = repo();
  const zustand = join(d, ".claude", "state", "sperren");
  mkdirSync(zustand, { recursive: true });
  const jetzt = Date.now();
  writeFileSync(join(zustand, "bereich-git.json"), JSON.stringify({ bereich: "git", sitzung: "aaaa", grund: "Commit 5a", werkzeug: null, explizit: true, seit: jetzt, bis: jetzt + 30 * MIN }));
  assert.equal(hook(d, "pre", "bbbb", "git commit --only b.ts -m x", "1").status, 0);
  assert.equal(sperre(d, "git").sitzung, "bbbb");
});

// Review finding 2026-11-17: cutting the lock to 15 minutes at a command's end left a run in the
// background (its post hook comes at once) uncovered from minute 15.
test("an explicit lock lasts 15 minutes, and 30 from the start of the holder's command in its area", OPT, () => {
  const d = repo();
  assert.equal(hook(d, "pre", "aaaa", 'node .claude/hooks/sperren.mjs nehmen datenbank "Migration x"').status, 0);
  assert.equal(sperre(d, "datenbank").explizit, true);
  const frisch = sperre(d, "datenbank").bis - Date.now();
  assert.ok(frisch > 14 * MIN && frisch <= 15 * MIN, `Restlaufzeit ${Math.round(frisch / 1000)} s`);
  hook(d, "pre", "aaaa", "npx supabase db push");
  hook(d, "post", "aaaa", "npx supabase db push");
  assert.equal(sperre(d, "datenbank").explizit, true);
  const rest = sperre(d, "datenbank").bis - Date.now();
  assert.ok(rest > 29 * MIN && rest <= 30 * MIN, `Restlaufzeit ${Math.round(rest / 1000)} s`);
  // still explicit: the other session is blocked at once, the hook does not wait for it
  const start = Date.now();
  assert.equal(hook(d, "pre", "bbbb", "npx supabase db push", "5").status, 2);
  assert.ok(Date.now() - start < 3000);
});

test("a foreign git command is waited for inside the hook, up to the given seconds", OPT, async () => {
  const d = repo();
  assert.equal(hook(d, "pre", "aaaa", "git commit --only a.ts -m x").status, 0);

  // released while the other session waits: its command goes through
  const wartend = spawn(process.execPath, [SKRIPT, "pre", "8"], { env: umgebung(d), timeout: KIND_MS });
  // listened for at once: a child that ends before a late listener would leave the test hanging for good
  const ende = new Promise((r) => wartend.on("close", r));
  let fehler = "";
  wartend.stderr.on("data", (t) => (fehler += t));
  wartend.stdin.end(ereignis("bbbb", "git commit --only b.ts -m y", "t2"));
  await new Promise((r) => setTimeout(r, 900));
  // still waiting: without the wait the child would have ended by now, blocked
  assert.equal(wartend.exitCode, null);
  hook(d, "post", "aaaa", "git commit --only a.ts -m x");
  const code = await ende;
  assert.equal(code, 0, fehler);
  assert.equal(sperre(d, "git").sitzung, "bbbb");

  // never released: blocked after the waiting time, and the lock stays with its holder
  const start = Date.now();
  const r = hook(d, "pre", "cccc", "git add c.ts", "1");
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Der Hook hat bereits \d+ s gewartet/);
  assert.ok(Date.now() - start >= 500);
  assert.equal(sperre(d, "git").sitzung, "bbbb");
});

// ---------- review 2026-11-17, second round (S1 to S7) ----------

const ereignisVon = (felder) => JSON.stringify({ tool_name: "Bash", ...felder });
const lauf = (d, modus, felder, ...args) => spawnSync(process.execPath, [SKRIPT, modus, ...args], { input: ereignisVon(felder), encoding: "utf8", env: umgebung(d), timeout: KIND_MS });

// S1: giving back what a blocked call had taken deleted the whole lock file, also under another call
// of the session that was still running in that area.
test("a blocked call gives back only its own entry, not the lock of another running call", OPT, () => {
  const d = repo();
  assert.equal(hook(d, "pre", "bbbb", "npx supabase db push").status, 0);
  const beides = "git add a.sql && npx supabase db push";
  // nothing held before: the git lock the call took on its way goes again
  assert.equal(lauf(d, "pre", { session_id: "aaaa", tool_use_id: "t0", tool_input: { command: beides } }, "1").status, 2);
  assert.equal(sperre(d, "git"), null);
  // another call of the session runs in git: its lock stays, and keeps foreign sessions out
  assert.equal(lauf(d, "pre", { session_id: "aaaa", tool_use_id: "t1", tool_input: { command: "git commit --only a.ts -m x" } }).status, 0);
  assert.equal(lauf(d, "pre", { session_id: "aaaa", tool_use_id: "t2", tool_input: { command: beides } }, "1").status, 2);
  assert.deepEqual(sperre(d, "git").werkzeuge, ["t1"]);
  assert.equal(hook(d, "pre", "cccc", "git add c.ts", "1").status, 2);
  assert.equal(sperre(d, "datenbank").sitzung, "bbbb");
});

// S2: the turn's end released every automatic lock of the session, also the one a subagent in the
// background still worked under (same session id).
test("the end of a turn leaves the lock of a subagent that runs on; the subagent's end clears its own", OPT, () => {
  const d = repo();
  const dbtest = { command: "npm run db:test" };
  assert.equal(lauf(d, "pre", { session_id: "aaaa", tool_use_id: "s1", agent_id: "ag1", tool_input: dbtest }, "6", "agenten").status, 0);
  assert.equal(lauf(d, "pre", { session_id: "aaaa", tool_use_id: "t1", tool_input: dbtest }, "6", "agenten").status, 0); // denied afterwards: no post
  assert.deepEqual(sperre(d, "dbtest").werkzeuge, ["s1", "t1"]);
  lauf(d, "stop", { session_id: "aaaa", hook_event_name: "Stop" });
  assert.deepEqual(sperre(d, "dbtest").werkzeuge, ["s1"]);
  assert.deepEqual(sperre(d, "dbtest").agenten, { s1: "ag1" });
  assert.equal(hook(d, "pre", "bbbb", "npm run db:test").status, 2);
  // another subagent's end does not touch it
  lauf(d, "stop", { session_id: "aaaa", hook_event_name: "SubagentStop", agent_id: "ag2" });
  assert.deepEqual(sperre(d, "dbtest").werkzeuge, ["s1"]);
  // its own end does: the leftover of a call that was denied inside the subagent
  lauf(d, "stop", { session_id: "aaaa", hook_event_name: "SubagentStop", agent_id: "ag1" });
  assert.equal(sperre(d, "dbtest"), null);

  // a subagent's call that ends normally releases as any other
  assert.equal(lauf(d, "pre", { session_id: "aaaa", tool_use_id: "s2", agent_id: "ag1", tool_input: dbtest }, "6", "agenten").status, 0);
  lauf(d, "post", { session_id: "aaaa", tool_use_id: "s2", agent_id: "ag1", tool_input: dbtest });
  assert.equal(sperre(d, "dbtest"), null);
  // without a subagent the turn's end clears as before
  assert.equal(lauf(d, "pre", { session_id: "aaaa", tool_use_id: "t3", tool_input: dbtest }, "6", "agenten").status, 0);
  lauf(d, "stop", { session_id: "aaaa", hook_event_name: "Stop" });
  assert.equal(sperre(d, "dbtest"), null);

  // Review 2026-11-19: a session started before SubagentStop was registered (its pre hook comes
  // without the marker) has nobody to clear a subagent's leftover. There the turn's end clears all, as
  // it always did; kept apart, a call denied inside a subagent would hold the area for 30 minutes.
  assert.equal(lauf(d, "pre", { session_id: "aaaa", tool_use_id: "s3", agent_id: "ag1", tool_input: dbtest }, "45").status, 0);
  assert.equal(sperre(d, "dbtest").agenten, undefined);
  lauf(d, "stop", { session_id: "aaaa", hook_event_name: "Stop" });
  assert.equal(sperre(d, "dbtest"), null);
});

// S3: a lock file that cannot be read for good (no rights, a directory of that name) counted as held
// without limit, and "alle-aufheben" left it.
test("a lock file nobody can read or remove stops work only while it is fresh; alle-aufheben clears it", OPT, () => {
  const d = repo();
  const zustand = join(d, ".claude", "state", "sperren");
  const datei = join(zustand, "bereich-datenbank.json");
  mkdirSync(datei, { recursive: true });
  assert.equal(hook(d, "pre", "aaaa", "npx supabase db push").status, 2);
  const alt = new Date(Date.now() - 60_000);
  utimesSync(datei, alt, alt);
  // fail-open: the command runs, though no lock could be written
  assert.equal(hook(d, "pre", "aaaa", "npx supabase db push").status, 0);
  assert.equal(existsSync(datei), true);
  const r = spawnSync(process.execPath, [SKRIPT, "alle-aufheben"], { encoding: "utf8", env: umgebung(d), timeout: KIND_MS });
  assert.match(r.stdout, /1 unlesbare Sperrdatei/);
  assert.equal(existsSync(datei), false);
  assert.equal(hook(d, "pre", "aaaa", "npx supabase db push").status, 0);
  assert.equal(sperre(d, "datenbank").sitzung, "aaaa");
});

// S4: the session's own lock, unreadable for the moment another of its calls rewrote it, was taken for
// a foreign one: blocked at once in every area the hook does not wait in.
test("the session's own lock, unreadable for a moment, is read again instead of blocking", OPT, async () => {
  const d = repo();
  const zustand = join(d, ".claude", "state", "sperren");
  mkdirSync(zustand, { recursive: true });
  const datei = join(zustand, "bereich-datenbank.json");
  writeFileSync(datei, "");
  const kind = spawn(process.execPath, [SKRIPT, "pre"], { env: umgebung(d), timeout: KIND_MS });
  const ende = new Promise((r) => kind.on("close", r));
  kind.stdin.end(ereignis("aaaa", "npx supabase db push", "t2"));
  // The hook writes the session's file first: once that is there, it reads the lock within the
  // millisecond, finds it unreadable and looks again for 300 ms. The valid lock comes in between.
  // (Waiting a fixed time from the start instead passed without the fix: the child had not read yet.)
  const sitzungsdatei = join(zustand, "sitzung-aaaa.json");
  for (let i = 0; i < 2000 && !existsSync(sitzungsdatei); i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(existsSync(sitzungsdatei), true);
  await new Promise((r) => setTimeout(r, 100));
  const jetzt = Date.now();
  writeFileSync(datei, JSON.stringify({ bereich: "datenbank", sitzung: "aaaa", grund: "x", werkzeuge: ["t1"], explizit: false, seit: jetzt, bis: jetzt + 30 * MIN }));
  assert.equal(await ende, 0);
  assert.deepEqual(sperre(d, "datenbank").werkzeuge, ["t1", "t2"]);
});

// S6: the call was only seen behind a bare "node".
test("the lock CLI is seen behind a variable assignment and behind node by its path", OPT, () => {
  assert.deepEqual(cliAufruf('& "C:\\Program Files\\nodejs\\node.exe" .claude/hooks/sperren.mjs nehmen dbtest "frischer Stack"'), { aktion: "nehmen", bereich: "dbtest", grund: "frischer Stack" });
  assert.deepEqual(cliAufruf("FOO=1 BAR=2 node .claude/hooks/sperren.mjs freigeben dbtest"), { aktion: "freigeben", bereich: "dbtest", grund: "" });
  assert.deepEqual(cliAufruf('cd x; /usr/bin/node ../may-kit/mods/may-kit-sperren/hooks/sperren.mjs nehmen pakete "npm ci"'), { aktion: "nehmen", bereich: "pakete", grund: "npm ci" });
  assert.deepEqual(cliAufruf("C:\\nodejs\\node.exe .claude\\hooks\\sperren.mjs nehmen datenbank"), { aktion: "nehmen", bereich: "datenbank", grund: "" });
  // inside another command's argument it stays data
  assert.equal(cliAufruf('bash -c "node .claude/hooks/sperren.mjs nehmen dbtest"'), null);
  assert.equal(cliAufruf("timeout 5 node .claude/hooks/sperren.mjs nehmen dbtest"), null);
  assert.equal(cliAufruf('echo "C:\\Program Files\\nodejs\\node.exe" sperren.mjs nehmen dbtest'), null);
  const d = repo();
  assert.equal(hook(d, "pre", "aaaa", '& "C:\\Program Files\\nodejs\\node.exe" .claude/hooks/sperren.mjs nehmen git "Commit"').status, 2);
  assert.equal(hook(d, "pre", "aaaa", 'FOO=1 node .claude/hooks/sperren.mjs nehmen datenbank "Migration"').status, 0);
  assert.equal(sperre(d, "datenbank").explizit, true);
});

// S7: under an explicit lock every command of the holder added its call to the list, and none left it.
test("an explicit lock lists no calls, however many commands run under it", OPT, () => {
  const d = repo();
  assert.equal(hook(d, "pre", "aaaa", 'node .claude/hooks/sperren.mjs nehmen datenbank "Migration x"').status, 0);
  for (const nr of ["t1", "t2", "t3"]) {
    const felder = { session_id: "aaaa", tool_use_id: nr, tool_input: { command: "npx supabase db push" } };
    assert.equal(lauf(d, "pre", felder).status, 0);
    lauf(d, "post", felder);
  }
  assert.deepEqual(sperre(d, "datenbank").werkzeuge, []);
  assert.equal(sperre(d, "datenbank").explizit, true);
  // and the turn's end leaves it
  lauf(d, "stop", { session_id: "aaaa", hook_event_name: "Stop" });
  assert.equal(sperre(d, "datenbank").explizit, true);
});

// Review 2026-11-13 (Commit 3b0c691): cases the first version got wrong.
test("multi-line quoted strings are data, and what follows them is a command again", () => {
  assert.equal(bash('git commit -m "a\nb" && git stash && echo "x y"').baum, true);
  assert.deepEqual(bash('git commit -m "Titel\n\nText" ; npx supabase db push ; echo "fertig jetzt"').bereiche, ["git", "datenbank"]);
  assert.equal(bash('git commit --only a.ts -m "fix\n\ngit pull ist jetzt frei\nmehr"').baum, false);
  assert.equal(bash("git commit -m 'eins\nzwei' && echo 'drei vier'").baum, false);
  // unclosed quote: data up to the end
  assert.equal(bash('echo "git stash').baum, false);
  // PowerShell: backtick escape and doubled single quote
  assert.equal(bash('git commit -m "sagt `"git pull`" dazu"').baum, false);
  assert.equal(bash("git commit -m 'it''s git pull time'").baum, false);
});

test("heredoc terminated as EOF) inside $(…)", () => {
  assert.equal(bash("git commit -F - <<'EOF'\ntext\ngit stash weg\nEOF\n").baum, false);
  const u = "git commit -m \"$(cat <<'EOF'\ngit stash weg\nEOF)\"";
  assert.equal(bash(u).baum, false);
  assert.deepEqual(bash(u).bereiche, ["git"]);
});

test("the lock CLI counts only as a command of its own", () => {
  assert.equal(cliAufruf('grep -rn "sperren.mjs freigeben" docs'), null);
  assert.equal(cliAufruf("rg 'sperren.mjs nehmen git'"), null);
  assert.equal(cliAufruf('git commit -m "docs: sperren.mjs nehmen datenbank erklaert"'), null);
  assert.deepEqual(cliAufruf('cd x && node .claude/hooks/sperren.mjs nehmen git "Kette"'), { aktion: "nehmen", bereich: "git", grund: "Kette" });
});

test("git in another repository shares nothing with this one", () => {
  const ausserhalb = resolve(process.cwd(), "..", "anderes-repo").replace(/\\/g, "/");
  assert.deepEqual(bash(`git -C ${ausserhalb} stash`).bereiche, []);
  assert.equal(bash(`git -C ${ausserhalb} checkout -b x`).baum, false);
  assert.equal(bash("cd ../anderes-repo && git checkout -b feat").baum, false);
  assert.equal(bash("cd ../anderes-repo && git commit -m x; cd - ; git stash").baum, true, "cd - is unknown: assume this repo");
  assert.equal(bash("git -C $HOME/x stash").baum, true, "a path with a variable counts as this repo");
});

test("supabase with version and global options; remote migration up/down writes dev", () => {
  assert.deepEqual(bash("npx supabase@2.93.0 db push").bereiche, ["datenbank"]);
  assert.deepEqual(bash("npx supabase --workdir x db push").bereiche, ["datenbank"]);
  assert.deepEqual(bash("npx supabase --debug functions deploy x").bereiche, ["functions-x"]);
  assert.deepEqual(bash("npx supabase migration up --linked").bereiche, ["datenbank"]);
  assert.deepEqual(bash("npx supabase migration up").bereiche, ["dbtest"]);
  // a release wrapped in another shell still locks (matched on the raw text, a false match costs little)
  assert.deepEqual(bash('powershell -NoProfile -Command ".\\scripts\\merge.ps1 -' + 'Production"').bereiche, ["release"]);
});

// ---------- session name: the user knows a session by its tab title, never by its id ----------
// 2026-12-10: "Session 9c6543c1 hält die Git-Sperre" — the id tells the user nothing.

const promptHook = (d, sitzung, prompt, transcript_path) =>
  spawnSync(process.execPath, [SKRIPT, "prompt"], {
    input: JSON.stringify({ session_id: sitzung, prompt, transcript_path }),
    encoding: "utf8", env: umgebung(d), timeout: KIND_MS,
  });
const zeile = (o) => JSON.stringify(o) + "\n";
const transkript = (d, name, zeilen) => {
  const pfad = join(d, name);
  writeFileSync(pfad, zeilen.join(""));
  return pfad;
};
const ERSTER_PROMPT = "ich will heute hier die Sachen machen die das Übergabeprotokoll betreffen";

test("a session is named by its tab title, not by its id", OPT, () => {
  const d = repo();
  const t = transkript(d, "a.jsonl", [
    zeile({ type: "user", message: "x" }),
    zeile({ type: "ai-title", aiTitle: "Alter Titel", sessionId: "aaaa1111" }),
    zeile({ type: "assistant", message: "füllung" }),
    zeile({ type: "ai-title", aiTitle: "Übergabeprotokoll-Todos", sessionId: "aaaa1111" }),
  ]);
  promptHook(d, "aaaa1111-0000", ERSTER_PROMPT, t);
  assert.equal(hook(d, "pre", "aaaa1111-0000", "git add a.ts").status, 0);
  const r = hook(d, "pre", "bbbb2222-0000", "git add b.ts", "1");
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Sperre hält Session „Übergabeprotokoll-Todos“/);
  assert.doesNotMatch(r.stderr, /aaaa1111/);
  assert.doesNotMatch(r.stderr, /Alter Titel/);
});

test("a custom title beats the ai title and survives a tail without it", OPT, () => {
  const d = repo();
  const mit = transkript(d, "mit.jsonl", [
    zeile({ type: "ai-title", aiTitle: "Maschinen-Titel" }),
    zeile({ type: "custom-title", customTitle: "Mein Name" }),
    zeile({ type: "ai-title", aiTitle: "Maschinen-Titel" }),
  ]);
  promptHook(d, "aaaa1111-0000", ERSTER_PROMPT, mit);
  const nur = transkript(d, "nur.jsonl", [zeile({ type: "ai-title", aiTitle: "Maschinen-Titel" })]);
  promptHook(d, "aaaa1111-0000", "und noch ein Prompt", nur);
  assert.equal(hook(d, "pre", "aaaa1111-0000", "git add a.ts").status, 0);
  const r = hook(d, "pre", "bbbb2222-0000", "git add b.ts", "1");
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Sperre hält Session „Mein Name“/);
  assert.doesNotMatch(r.stderr, /Maschinen-Titel/);
});

test("without a transcript the first prompt names the session, the id does not appear", OPT, () => {
  const d = repo();
  promptHook(d, "aaaa1111-0000", ERSTER_PROMPT);
  assert.equal(hook(d, "pre", "aaaa1111-0000", "git add a.ts").status, 0);
  const r = hook(d, "pre", "bbbb2222-0000", "git add b.ts", "1");
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Sperre hält Session „ich will heute hier/);
  assert.doesNotMatch(r.stderr, /aaaa1111/);
});

test("titelAusTranskript: missing file, big file, torn first line", () => {
  const d = repo();
  assert.equal(titelAusTranskript(join(d, "gibt-es-nicht.jsonl")), null);
  assert.equal(titelAusTranskript(undefined), null);

  // over 512 KB: the title sits only in the last lines, the first line of the cut is torn
  const fuell = zeile({ type: "assistant", message: "x".repeat(2000) });
  const gross = transkript(d, "gross.jsonl", [
    zeile({ type: "ai-title", aiTitle: "Zu alt, nicht im Ausschnitt" }),
    ...Array(400).fill(fuell),
    zeile({ type: "ai-title", aiTitle: "Titel am Ende" }),
  ]);
  assert.deepEqual(titelAusTranskript(gross), { titel: "Titel am Ende", eigen: false });

  // a torn first line and no title at all: no throw, null
  const kaputt = transkript(d, "kaputt.jsonl", ['{"type":"ai-title","aiTit', "\n", fuell]);
  assert.equal(titelAusTranskript(kaputt), null);
  // a custom title that is no string is ignored, the ai title stays
  const falsch = transkript(d, "falsch.jsonl", [
    zeile({ type: "ai-title", aiTitle: "Gültig" }),
    zeile({ type: "custom-title", customTitle: { x: 1 } }),
  ]);
  assert.deepEqual(titelAusTranskript(falsch), { titel: "Gültig", eigen: false });
});
