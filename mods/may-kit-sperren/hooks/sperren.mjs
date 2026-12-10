#!/usr/bin/env node
/**
 * Locks between parallel Claude sessions on the same working tree (may-kit-sperren).
 *
 * Several sessions share one working tree, one git index and one dev database. Only work that
 * really collides waits, and each area is cut as narrow as possible (2026-11-13: an hour-long
 * release lock blocked every other session):
 *
 *   git         commands that write the index (add, commit, merge, rebase …) — seconds.
 *               push, fetch and merge scripts that work in their own worktree are free, and so is git
 *               in another repository (judged per command segment, following cd and -C).
 *               Never held beyond one command: "nehmen git" is refused, and the hook itself
 *               waits a moment for a foreign git command instead of sending the session away.
 *   datenbank   writes to the shared remote dev database (db push, migration repair).
 *   dbtest      the local database stack (start/stop, db reset/diff, npm run db:test).
 *               Read-only and file-only commands (migration list/new, gen types) are free.
 *   functions-<name>  one lock per edge function; a deploy without a name locks all ("functions").
 *   release     the release command itself (merge.ps1 -Production), never a whole chain; matched on the raw
 *               text as well, so a release wrapped in `powershell -Command "…"` locks (a grep for the
 *               words locks too — that costs little).
 *   pakete      npm install and friends (node_modules).
 *   schwerlast  type check and full test suite (memory only; usually off on big machines).
 *   baum        no lock: blocks commands that rewrite other sessions' uncommitted files
 *               (git stash, checkout, switch, restore, reset --hard, pull, clean) while another
 *               session is active.
 *
 * An explicit lock ("nehmen") lapses 15 minutes after it was taken; a command of the holder in its
 * area renews it to 30 minutes from that command's start (a run in the background reports its end
 * at once, and must stay covered). An automatic lock lives for one command. The areas git and release
 * only know automatic locks (2026-11-17: a git lock taken for one commit stayed for 25 minutes and
 * was set to last 37, renewed by every later "git mv" of the holder, while four sessions waited
 * to commit).
 *
 * SWITCH: <repo>/.claude/sperren — first word "an" or "aus". "aus" (or a missing file) turns every
 * handler into a no-op, so the plugin is inert in repos that never opted in. A line
 * "ohne: schwerlast, pakete" disables single areas. Optional .claude/sperren.local (untracked, per
 * machine) can only switch off more: first word "aus", or its own "ohne:" line.
 *
 * MODES (argv[2])
 *   pre [s] [agenten]  PreToolUse  Bash|PowerShell|mcp__supabase__deploy_edge_function — takes the locks or
 *           blocks (exit 2); s = seconds it may wait for a foreign git command, must stay below the hook's
 *           timeout; "agenten" = SubagentStop is registered too, so a subagent's calls are kept apart
 *   post    PostToolUse/PostToolUseFailure, same matcher — releases the automatic locks of that call,
 *           renews the explicit ones, warns when a deploy bundled foreign uncommitted code
 *   datei   PostToolUse Edit|Write|NotebookEdit — records the edited file, warns about foreign changes in it
 *   prompt  UserPromptSubmit — heartbeat, name (tab title from the transcript, else the first prompt),
 *           lists other active sessions
 *   stop    Stop — releases the automatic locks the main loop left over in this turn;
 *           SubagentStop — those a subagent's calls left over
 *   ende    SessionEnd — releases all locks of the session
 *   CLI     status | warten <bereich> [sekunden] | alle-aufheben (user only)
 *           nehmen <bereich> "<grund>" | freigeben [bereich]  (executed by the pre hook, which knows
 *           the session id; the CLI itself only prints)
 *
 * Fail-open on purpose: a broken lock hook must never stop work.
 */
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, realpathSync, rmSync, statSync, unlinkSync, writeFileSync, renameSync } from "node:fs";
import { join, relative, isAbsolute, resolve, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SELBST = fileURLToPath(import.meta.url);
const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const dir = join(root, ".claude", "state", "sperren");
const MIN = 60 * 1000;
const TTL_AUTO = 30 * MIN; // a single command; long runs (db:test --frisch, verify) fit
const TTL_EXPLIZIT = 15 * MIN; // idle time: renewed by every command of the same area
const AKTIV = 30 * MIN; // a session without activity for longer counts as idle
const AUFRAEUMEN = 24 * 60 * MIN;
// Areas whose lock never outlives one command: no "nehmen", an explicit lock left in the state is void.
export const NUR_AUTOMATISCH = new Set(["git", "release"]);
// Areas whose commands take seconds: the pre hook waits for a foreign one instead of blocking at once.
const KURZ = new Set(["git"]);
// Without the argument (a session started before 2026-11-17, a repo's fallback hook) the hook's
// timeout is 10 s; a hook that runs into its timeout would let the command through unlocked.
const WARTEN_STANDARD_S = 6;
// hooks.json gives the pre hook 60 s; a larger argument must not wait into that timeout either
const WARTEN_MAX_S = 50;
const TAKT = 400;

// ---------- classification (pure, exported for the tests) ----------

// A command word stands at the start or after a separator: ; & | ( ) { } newline, or a shell keyword.
const VOR = String.raw`(?:^|[;&|(){}\n]|\bthen\b|\bdo\b|\belse\b)\s*(?:&\s*)?`;
// supabase with an optional version (npx supabase@2) and global options before the subcommand.
const SB = String.raw`\bsupabase(?:@\S+)?(?:\s+--(?:workdir|profile|network-id)\s+\S+|\s+--?[\w-]+(?:=\S+)?)*`;

export const BEREICHE = {
  // git subcommands are judged per command segment (gitBefehle), so a commit in another repo stays free
  git: [
    // commits a worktree branch into the shared tree, commit by commit: one command, one lock
    new RegExp(`${VOR}(?:(?:ba)?sh\\s+)?(?:\\S*worktree\\.sh|"")\\s+einspielen\\b`),
  ],
  datenbank: [
    new RegExp(String.raw`${SB}\s+(?:db\s+push|migration\s+repair)\b`),
    new RegExp(String.raw`${SB}\s+migration\s+(?:up|down)\b(?=[^\n;&|]*--(?:linked|db-url)\b)`),
    /\bnpm\s+run\s+db:push\b/,
  ],
  dbtest: [
    new RegExp(String.raw`${SB}\s+(?:start|stop|test\s+db|db\s+(?:reset|diff|pull|start)|migration\s+squash)\b`),
    new RegExp(String.raw`${SB}\s+migration\s+(?:up|down)\b(?![^\n;&|]*--(?:linked|db-url)\b)`),
    /\bnpm\s+run\s+db:(?:test|stop|reset)\b/,
  ],
  // matched on the raw text too: a release wrapped in `powershell -Command "…"` must still lock
  release: [/\bmerge\.ps1\b[^\n;&|]*-Production\b/i],
  pakete: [/\bnpm\s+(?:install|i|ci|uninstall|un|update|add)\b/, /\bnpm\s+run\s+icons:generate\b/],
  schwerlast: [/\bnpm\s+run\s+(?:verify|verify:release|typecheck|test)(?![\w:-])/],
};

/** git subcommands that write the shared index. */
const INDEX = new Set(["add", "commit", "merge", "rebase", "cherry-pick", "revert", "am", "apply", "mv", "rm", "stash", "reset", "restore", "checkout", "switch", "pull"]);

/** Options of `supabase functions deploy` that take a value: the value is no function name. */
const WERT_OPTIONEN = new Set(["--project-ref", "--import-map", "--jobs", "-j", "--workdir", "--env-file", "--profile", "--network-id", "-o", "--output"]);

/**
 * The command text with everything removed that is data, not a command: heredoc and here-string bodies,
 * and quoted strings that contain whitespace (commit messages, grep patterns, script bodies) — also over
 * several lines, with \" and `" inside double quotes and '' inside single quotes. An unclosed quote is data
 * up to the end. A quoted string without whitespace (a path) stays, unquoted. The lock CLI's call stays:
 * what cliAufruf reads.
 */
function ohneDaten(text) {
  let t = String(text || "");
  // bash heredoc; the terminator stands alone on its line, also as `EOF)` inside $(…)
  t = t.replace(/<<-?[ \t]*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n[ \t]*\2[ \t]*(?=\)|\r?\n|$)/g, "<<H");
  t = t.replace(/@(['"])\r?\n[\s\S]*?\r?\n\1@/g, '""'); // PowerShell here-string
  let aus = "";
  for (let i = 0; i < t.length; ) {
    const q = t[i];
    if (q !== "'" && q !== '"') {
      aus += q;
      i++;
      continue;
    }
    let j = i + 1;
    let inhalt = "";
    let zu = false;
    while (j < t.length) {
      const d = t[j];
      if (q === '"' && (d === "\\" || d === "`") && j + 1 < t.length) {
        inhalt += t[j + 1];
        j += 2;
        continue;
      }
      if (d === q) {
        if (q === "'" && t[j + 1] === "'") {
          inhalt += "'";
          j += 2;
          continue;
        }
        zu = true;
        break;
      }
      inhalt += d;
      j++;
    }
    aus += !zu || /\s/.test(inhalt) ? '""' : inhalt;
    i = zu ? j + 1 : t.length;
  }
  return aus;
}

// The lock CLI at command position (after env assignments, node by its path): its own arguments never
// count as commands. Only there — a grep pattern or another command's argument naming it stays text.
const CLI_RUMPF = String.raw`(?:[A-Za-z_]\w*=\S*\s+)*(?:\S*[\\/])?node(?:\.exe)?\s+(?:\S*sperren\.mjs|"")`;
const CLI_WEG = new RegExp(`(${VOR})${CLI_RUMPF}(?![\\w.-])[^\\n;&|]*`, "g");

/**
 * The command text with everything removed that is data, not a command (see ohneDaten), and the lock
 * CLI's own arguments: what the area patterns see.
 */
export function bereinigen(text) {
  return ohneDaten(text).replace(CLI_WEG, "$1 ");
}

/** Function names a `supabase functions deploy` deploys; "*" for a deploy without a name (all). */
export function functionsNamen(bereinigt) {
  const namen = [];
  for (const m of bereinigt.matchAll(new RegExp(String.raw`${SB}\s+functions\s+deploy\b([^\n;&|]*)`, "g"))) {
    const teile = m[1].trim().split(/\s+/).filter(Boolean);
    const eigene = [];
    for (let i = 0; i < teile.length; i++) {
      const t = teile[i];
      if (t.startsWith("-")) {
        if (!t.includes("=") && WERT_OPTIONEN.has(t)) i++;
        continue;
      }
      if (/^[\w-]+$/.test(t)) eigene.push(t);
    }
    namen.push(...(eigene.length ? eigene : ["*"]));
  }
  return namen;
}

// One git call at the start of a segment, after env assignments and wrappers (env, time, nice, xargs, !).
const GIT_AUFRUF =
  /^\s*(?:&\s*)?(?:(?:env|time|nice|command|xargs|sudo|!)\s+|[A-Za-z_]\w*=\S*\s+)*(?:\S*[\\/])?git(?:\.exe)?((?:\s+(?:-C\s+\S+|-c\s+\S+|--[\w-]+(?:=\S+)?))*)\s+([\w-]+)([^\n]*)$/i;
const CD = /^\s*(?:cd|Set-Location|sl|pushd|Push-Location)(?:\s+-(?:Path|LiteralPath))?\s+(\S+)/i;

/** A path as Git Bash or PowerShell writes it, absolute; null when it depends on the shell ($VAR, ~). */
function pfadAus(p, basis) {
  if (!p || p === "\"\"" || p === "-" || /[$~%]/.test(p)) return null;
  const win = p.replace(/^\/([a-z])\//i, (_, l) => `${l.toUpperCase()}:/`);
  if (basis === null && !isAbsolute(win)) return null; // relative to an unknown directory
  return resolve(basis ?? ".", win);
}

function innerhalb(pfad, wurzel) {
  if (pfad === null) return true; // unknown: assume this repo, lock rather than not
  const rel = relative(wurzel, pfad);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

/**
 * The git calls of a command that touch this repo: per segment, following `cd` and `-C`. A git call into
 * another repository (may-kit, the app repos) shares neither index nor working tree and stays free.
 */
export function gitBefehle(bereinigt, start = root, wurzel = root) {
  const treffer = [];
  let hier = start;
  for (const segment of bereinigt.split(/&&|\|\||[;&|\n(){}]|\bthen\b|\bdo\b|\belse\b/)) {
    const cd = segment.match(CD);
    if (cd) {
      // an unknown target (`cd -`, `cd $X`, a quoted path with spaces) makes the directory unknown
      hier = pfadAus(cd[1], hier);
      continue;
    }
    const m = segment.match(GIT_AUFRUF);
    if (!m) continue;
    const c = m[1].match(/-C\s+(\S+)/);
    const ziel = c ? pfadAus(c[1], hier) : hier;
    if (!innerhalb(ziel, wurzel)) continue;
    treffer.push({ sub: m[2].toLowerCase(), rest: m[3] });
  }
  return treffer;
}

/** Whether a git call rewrites files of other sessions (area "baum"). */
export function schreibtBaum({ sub, rest }) {
  if (sub === "stash") return !/^\s+(?:list|show)\b/.test(rest);
  if (sub === "reset") return /--(?:hard|merge|keep)\b/.test(rest);
  if (sub === "restore") return !(/--staged\b/.test(rest) && !/--worktree\b/.test(rest));
  return ["checkout", "switch", "pull", "clean"].includes(sub);
}

const functionsBereich = (name) => (name === "*" ? "functions" : `functions-${name}`);
const familie = (b) => (b === "functions" || b.startsWith("functions-") ? "functions" : b);

/** Areas a tool call needs, and whether it rewrites other sessions' files. */
export function klassifizieren(event, wurzel = root) {
  if (event.tool_name === "mcp__supabase__deploy_edge_function") {
    const name = String(event.tool_input?.name || "");
    return { text: `deploy_edge_function ${name}`, bereiche: [functionsBereich(/^[\w-]+$/.test(name) ? name : "*")], baum: false, functions: [] };
  }
  const text = String(event.tool_input?.command || "");
  const rein = bereinigen(text);
  const bereiche = Object.keys(BEREICHE).filter((b) => BEREICHE[b].some((re) => re.test(rein) || (b === "release" && re.test(text))));
  const gits = gitBefehle(rein, event.cwd || wurzel, wurzel);
  if (gits.some((g) => INDEX.has(g.sub))) bereiche.unshift("git");
  const functions = functionsNamen(rein);
  for (const n of functions) bereiche.push(functionsBereich(n));
  return { text, bereiche: [...new Set(bereiche)], baum: gits.some(schreibtBaum), functions };
}

export function gueltigerBereich(b) {
  return Boolean(b) && (b in BEREICHE || b === "functions" || /^functions-[\w-]+$/.test(b));
}

// ---------- switch ----------

function schalter() {
  let an = false;
  const ohne = new Set();
  const lokal = { aus: false, ohne: [] };
  // `[ \t]` instead of `\s`: an empty "ohne:" must not swallow the next line
  const liste = (text) => ((text.match(/^[ \t]*ohne:[ \t]*(.*)$/im) || [])[1] || "").split(/[\s,]+/).filter(Boolean);
  try {
    const text = readFileSync(join(root, ".claude", "sperren"), "utf8");
    an = /^\s*an\b/i.test(text);
    for (const b of liste(text)) ohne.add(b);
  } catch {
    return { an: false, ohne, lokal };
  }
  // Per-machine override (gitignored via *.local): only switches off more, never on.
  try {
    const text = readFileSync(join(root, ".claude", "sperren.local"), "utf8");
    if (/^\s*aus\b/i.test(text)) {
      an = false;
      lokal.aus = true;
    }
    lokal.ohne = liste(text);
    for (const b of lokal.ohne) ohne.add(b);
  } catch {
    /* no local override */
  }
  return { an, ohne, lokal };
}

const aus = (cfg, b) => cfg.ohne.has(b) || cfg.ohne.has(familie(b));

// ---------- state ----------

function lesen(datei) {
  try {
    return JSON.parse(readFileSync(join(dir, datei), "utf8"));
  } catch {
    return null;
  }
}

function verzeichnis() {
  if (existsSync(dir)) return;
  mkdirSync(dir, { recursive: true });
  // the state never belongs in git, whatever the repo's .gitignore says
  try {
    writeFileSync(join(dir, ".gitignore"), "*\n");
  } catch {
    // ignore
  }
}

function schreiben(datei, wert) {
  verzeichnis();
  // "tmp-" prefix: directory scans filter by "sitzung-"/"bereich-"/"dateien-" and must not see half-written files
  const tmp = join(dir, `tmp-${process.pid}-${datei}`);
  writeFileSync(tmp, JSON.stringify(wert));
  try {
    renameSync(tmp, join(dir, datei));
  } catch {
    // Windows refuses the rename while another hook reads the target (EPERM); write in place instead
    try {
      unlinkSync(tmp);
    } catch {
      // ignore
    }
    writeFileSync(join(dir, datei), JSON.stringify(wert));
  }
}

function loeschen(datei) {
  try {
    unlinkSync(join(dir, datei));
  } catch {
    // already gone
  }
}

// A lock file that exists but cannot be read is being written this very moment: it is HELD, never
// free. 2026-11-17: several sessions waiting for "git" all asked at the moment of its release; one
// created the file, the others read it empty, took that for "no lock" and went on beside the winner.
// Unreadable for longer than this, it is the debris of a process that died while writing.
const UNLESBAR_MS = 5000;
const besetzt = (b) => ({ bereich: b, sitzung: "", grund: "wird gerade genommen", explizit: false, seit: Date.now(), bis: Date.now() + UNLESBAR_MS, unlesbar: true });

/** The lock file of an area: null (none), the lock, or the stand-in "besetzt" while it is unreadable. */
function sperrZustand(b) {
  const pfad = join(dir, sperrDatei(b));
  let gelesen = false;
  for (let versuch = 0; ; versuch++) {
    try {
      const s = JSON.parse(readFileSync(pfad, "utf8"));
      if (s && typeof s === "object" && s.sitzung) return s;
      gelesen = true; // readable, but no lock: half-written
      break;
    } catch (e) {
      if (e?.code === "ENOENT") return null;
      if (e instanceof SyntaxError) {
        gelesen = true; // half-written
        break;
      }
      // Windows refuses the read while another process renames onto the file (EPERM, EBUSY). That
      // passes within milliseconds, whatever the file's age (a lock held for minutes is renewed this
      // way): read again. Only a read that keeps failing (EACCES, a directory of that name, a virus
      // scanner holding the file) is judged by the age below.
      if (versuch >= 2) break;
      schlafen(40);
    }
  }
  let alter;
  try {
    alter = Date.now() - statSync(pfad).mtimeMs;
  } catch (e) {
    return e?.code === "ENOENT" ? null : besetzt(b); // gone in between, or not even its age is readable
  }
  if (alter <= UNLESBAR_MS) return besetzt(b);
  // A file whose read fails for good is left alone: it may be a valid lock nobody can read at the
  // moment, and deleting it would let a foreign session in beside its holder for good. It does not
  // count as held (fail-open, see nehmen), and "alle-aufheben" removes it.
  if (!gelesen) return null;
  // Old and half-written: debris of a process that died while writing. Looked at once more before it
  // goes: another process may have judged the same debris, removed it and taken the lock since.
  const jetzt = lesen(sperrDatei(b));
  if (jetzt && typeof jetzt === "object" && jetzt.sitzung) return jetzt;
  loeschen(sperrDatei(b));
  return null;
}

/** Whether an area's lock file is debris that cannot even be removed: there, unreadable, and old. */
function truemmer(b) {
  const pfad = join(dir, sperrDatei(b));
  try {
    const s = JSON.parse(readFileSync(pfad, "utf8"));
    if (s && typeof s === "object" && s.sitzung) return false;
  } catch (e) {
    if (e?.code === "ENOENT") return false;
  }
  try {
    return Date.now() - statSync(pfad).mtimeMs > UNLESBAR_MS;
  } catch {
    return false;
  }
}

/** Removes a lock file only if it still holds what was read: a lock taken since then stays. */
function loeschenWenn(b, gelesen) {
  const jetzt = lesen(sperrDatei(b));
  if (jetzt && JSON.stringify(jetzt) === JSON.stringify(gelesen)) loeschen(sperrDatei(b));
}

/**
 * Writes a lock file back only if it still holds what was read. Another hook of the session may have
 * ended the lock in between (written back, it would stand again with a call that is over), or a
 * foreign session may have taken the area since (written back, two would hold it).
 */
function schreibenWenn(datei, gelesen, neu) {
  const jetzt = lesen(datei);
  if (jetzt && JSON.stringify(jetzt) === JSON.stringify(gelesen)) schreiben(datei, neu);
}

/** The tool calls of the holder that an automatic lock still covers (a lock from before knew one). */
const werkzeugeVon = (s) => (Array.isArray(s.werkzeuge) ? s.werkzeuge : s.werkzeug ? [s.werkzeug] : []);

/** The lock with only these calls left; `agenten` names the subagent of a call that came from one. */
function mitAufrufen(s, rest) {
  const neu = { ...s, werkzeuge: rest };
  delete neu.werkzeug;
  const agenten = Object.fromEntries(Object.entries(s.agenten || {}).filter(([w]) => rest.includes(w)));
  if (Object.keys(agenten).length) neu.agenten = agenten;
  else delete neu.agenten;
  return neu;
}

const kurz = (id) => String(id || "ohne-id").slice(0, 8);
const sitzungsDatei = (id) => `sitzung-${id}.json`;
const sperrDatei = (b) => `bereich-${b}.json`;
const dateienDatei = (id) => `dateien-${id}.json`;
const vor = (t) => `${Math.max(0, Math.round((Date.now() - t) / MIN))} min`;

function sitzung(id) {
  return lesen(sitzungsDatei(id)) || { id, aufgabe: "", zuletzt: 0 };
}

// The tab title Claude Code writes into the transcript ({"type":"ai-title","aiTitle":…}); a title the
// user set himself ("custom-title", format unconfirmed: accepted only as a string) beats it.
// Reads only the tail, never throws: no title is no reason to stop.
const TRANSKRIPT_ENDE = 512 * 1024;
export function titelAusTranskript(pfad) {
  let fd;
  try {
    if (!pfad || !existsSync(pfad)) return null;
    fd = openSync(pfad, "r");
    const groesse = fstatSync(fd).size;
    const start = Math.max(0, groesse - TRANSKRIPT_ENDE);
    const puffer = Buffer.alloc(groesse - start);
    readSync(fd, puffer, 0, puffer.length, start);
    const zeilen = puffer.toString("utf8").split("\n");
    if (start > 0) zeilen.shift(); // the first line of the cut may be torn
    let ai = null;
    for (let i = zeilen.length - 1; i >= 0; i--) {
      const z = zeilen[i];
      const eigen = z.includes('"type":"custom-title"');
      if (!eigen && (ai || !z.includes('"type":"ai-title"'))) continue;
      let o;
      try { o = JSON.parse(z); } catch { continue; }
      const t = eigen ? o?.customTitle : o?.aiTitle;
      if (typeof t !== "string" || !t.trim()) continue;
      const titel = t.trim().replace(/\s+/g, " ").slice(0, 60);
      if (eigen) return { titel, eigen: true };
      ai = { titel, eigen: false };
    }
    return ai;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) try { closeSync(fd); } catch {}
  }
}

function lebenszeichen(id, aufgabe, transkript) {
  const s = sitzung(id);
  s.zuletzt = Date.now();
  const t = titelAusTranskript(transkript);
  if (t && (t.eigen || !s.titelEigen)) { s.titel = t.titel; s.titelEigen = t.eigen; }
  // keep the first meaningful prompt as label; "ja mach" says nothing about the task,
  // "<task-notification>" and similar system messages are not written by the user
  if (!s.aufgabe && aufgabe && aufgabe.trim().length >= 25 && !aufgabe.trim().startsWith("<")) s.aufgabe = aufgabe.trim().replace(/\s+/g, " ").slice(0, 80);
  // A repo may keep a fallback hook that forwards here (for machines without may-kit). It stays
  // silent for a session the plugin itself serves; this flag tells it so.
  if (!process.env.MAY_KIT_SPERREN_RUECKFALL) s.plugin = true;
  delete s.beendet;
  schreiben(sitzungsDatei(id), s);
}

function beschreibung(id) {
  const s = sitzung(id);
  // the user knows a session by its tab title, never by the id
  const name = s.titel || s.aufgabe;
  return name ? `Session „${name}“` : `Session ${kurz(id)}`;
}

function andereAktive(id) {
  return (existsSync(dir) ? readdirSync(dir) : [])
    .filter((f) => f.startsWith("sitzung-") && f !== sitzungsDatei(id))
    .map((f) => lesen(f))
    .filter((s) => s && !s.beendet && Date.now() - s.zuletzt < AKTIV);
}

function sperreLesen(b) {
  const s = sperrZustand(b);
  if (!s || s.unlesbar) return s;
  // an explicit lock in an automatic-only area dates from before 2026-11-17 and no longer counts
  if (s.bis < Date.now() || (s.explizit && NUR_AUTOMATISCH.has(s.bereich))) {
    loeschenWenn(b, s);
    return null;
  }
  return s;
}

function alleSperren() {
  return (existsSync(dir) ? readdirSync(dir) : [])
    .filter((f) => f.startsWith("bereich-"))
    .map((f) => sperreLesen(f.slice(8, -5)))
    .filter((s) => s && !s.unlesbar);
}

/** A foreign lock that collides with area b: the same area, or "functions" (all) against any single function. */
function fremdeImWeg(b, id) {
  if (familie(b) !== "functions") return null;
  return alleSperren().find((s) => s.sitzung !== id && s.bereich !== b && familie(s.bereich) === "functions" && (b === "functions" || s.bereich === "functions")) || null;
}

/**
 * Returns null on success, or the foreign lock that blocks. `agent`: the subagent the call comes from
 * (PreToolUse carries its id), absent for the main loop.
 */
function nehmen(b, id, grund, werkzeug, explizit, agent = null) {
  verzeichnis();
  const jetzt = Date.now();
  const sperre = { bereich: b, sitzung: id, grund, werkzeuge: werkzeug ? [werkzeug] : [], explizit, seit: jetzt, bis: jetzt + (explizit ? TTL_EXPLIZIT : TTL_AUTO) };
  if (werkzeug && agent) sperre.agenten = { [werkzeug]: agent };
  const quer = fremdeImWeg(b, id);
  if (quer) return quer;
  for (let versuch = 0; versuch < 3; versuch++) {
    let vorhanden = sperreLesen(b);
    // Unreadable for a moment may be the session's own lock while another of its calls rewrites it
    // (a subagent beside the main loop): look again before taking it for a foreign one. An area
    // without waiting would otherwise block at once.
    for (let i = 0; i < 5 && vorhanden?.unlesbar; i++) {
      schlafen(60);
      vorhanden = sperreLesen(b);
    }
    if (vorhanden && vorhanden.sitzung !== id) return vorhanden;
    if (vorhanden) {
      // own lock: renew, never downgrade an explicit lock to an automatic one
      vorhanden.bis = Math.max(vorhanden.bis, sperre.bis);
      if (explizit) Object.assign(vorhanden, { explizit: true, grund });
      // Every call of the session in the area is listed, and the lock goes with the last of them:
      // two calls that overlap (a subagent beside the main loop) must not free it under each other.
      // A call that was denied after this hook leaves its entry; the Stop hook clears it. An explicit
      // lock lists nothing: it does not go with a call, and the list would grow with every command.
      else if (werkzeug && !vorhanden.explizit) {
        vorhanden.werkzeuge = [...new Set([...werkzeugeVon(vorhanden), werkzeug])];
        delete vorhanden.werkzeug;
        if (agent) vorhanden.agenten = { ...(vorhanden.agenten || {}), [werkzeug]: agent };
      }
      schreiben(sperrDatei(b), vorhanden);
      return null;
    }
    try {
      // created together with its content; whoever reads in between sees an unreadable file: held
      writeFileSync(join(dir, sperrDatei(b)), JSON.stringify(sperre), { flag: "wx" });
    } catch {
      continue; // another session created it in between — read again
    }
    // "functions" and "functions-<name>" are different files: two sessions may have passed the check above
    // at the same time; whoever sees the other now steps back
    const spaet = fremdeImWeg(b, id);
    if (spaet) {
      loeschenWenn(b, sperre);
      return spaet;
    }
    return null;
  }
  // Never free by default: whoever could neither read a foreign lock nor create its own has not got it.
  // The one exception is debris nobody can read or remove (no rights, a directory of that name):
  // fail-open, a broken lock must never stop work.
  return sperreLesen(b) ?? (truemmer(b) ? null : besetzt(b));
}

/**
 * A call's end: it leaves the automatic locks of its session; one that no other call still covers is
 * released. `nur`: only these areas, for a call that gives back what it just took (never a lock that
 * other calls of the session are listed in).
 */
function auslaufen(id, werkzeug, nur = null) {
  for (const f of existsSync(dir) ? readdirSync(dir) : []) {
    if (!f.startsWith("bereich-")) continue;
    const s = lesen(f);
    if (!s || s.sitzung !== id || s.explizit) continue;
    if (nur && !nur.includes(s.bereich)) continue;
    const liste = werkzeugeVon(s);
    if (!werkzeug || liste.length === 0) {
      // no id on either side: as before, the call's end releases the lock
      if (!nur || liste.length === 0) loeschen(f);
    } else if (liste.includes(werkzeug)) {
      const rest = liste.filter((w) => w !== werkzeug);
      if (rest.length === 0) loeschen(f);
      else schreibenWenn(f, s, mitAufrufen(s, rest));
    }
  }
}

function freigeben(id, filter) {
  for (const f of existsSync(dir) ? readdirSync(dir) : []) {
    if (!f.startsWith("bereich-")) continue;
    const s = lesen(f);
    if (s && s.sitzung === id && filter(s)) loeschen(f);
  }
}

function aufraeumen() {
  for (const f of existsSync(dir) ? readdirSync(dir) : []) {
    try {
      const alter = Date.now() - statSync(join(dir, f)).mtimeMs;
      if (f !== ".gitignore" && (alter > AUFRAEUMEN || ((f.startsWith("tmp-") || f.endsWith(".tmp")) && alter > MIN))) loeschen(f);
    } catch {
      // ignore
    }
  }
}

// ---------- uncommitted files ----------

const schluessel = (p) => {
  const rel = isAbsolute(p) ? relative(root, p) : p;
  const norm = (rel.startsWith("..") ? p : rel).replace(/\\/g, "/");
  return process.platform === "win32" ? norm.toLowerCase() : norm;
};

function ungesichert() {
  try {
    const out = execFileSync("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: root, encoding: "utf8", timeout: 5000 });
    return new Set(out.split("\n").filter(Boolean).map((l) => schluessel(l.slice(3).replace(/^.* -> /, "").replace(/^"|"$/g, ""))));
  } catch {
    return null;
  }
}

/** Files other sessions edited and have not committed yet, as { sitzung, pfad, t }. */
function fremdeOffene(id) {
  const offen = ungesichert();
  const result = [];
  for (const f of existsSync(dir) ? readdirSync(dir) : []) {
    if (!f.startsWith("dateien-") || f === dateienDatei(id)) continue;
    const andere = f.slice(8, -5);
    for (const [pfad, t] of Object.entries(lesen(f) || {})) if (!offen || offen.has(pfad)) result.push({ sitzung: andere, pfad, t });
  }
  return result;
}

/** All files a function bundles: its own folder and every relative import, followed transitively. */
function functionDateien(name) {
  const basis = join(root, "supabase", "functions");
  const ordner = name === "*" ? readdirSync(basis, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith("_")).map((d) => d.name) : [name];
  const gesehen = new Set();
  const offen = [];
  const sammeln = (p) => {
    for (const e of readdirSync(p, { withFileTypes: true })) {
      const voll = join(p, e.name);
      if (e.isDirectory()) sammeln(voll);
      else if (/\.(m?[jt]sx?|json)$/.test(e.name)) offen.push(voll);
    }
  };
  for (const o of ordner) if (existsSync(join(basis, o))) sammeln(join(basis, o));
  while (offen.length) {
    const datei = offen.pop();
    const k = schluessel(datei);
    if (gesehen.has(k)) continue;
    gesehen.add(k);
    let text = "";
    try {
      text = readFileSync(datei, "utf8");
    } catch {
      continue;
    }
    for (const m of text.matchAll(/(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g)) offen.push(resolve(dirname(datei), m[1]));
  }
  return gesehen;
}

// ---------- handlers ----------

const schlafen = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function nichtAusdruecklich(b, text) {
  process.stderr.write(
    `\nmay-kit-sperren — der Bereich „${b}“ lässt sich nicht ausdrücklich nehmen; die Sperre gilt dort nur für den einen Befehl und kommt von selbst.\n` +
      `Dein Befehl lief NICHT: ${text.slice(0, 160)}\n\n` +
      (b === "git"
        ? "Stattdessen: ohne „nehmen“ arbeiten. Was zusammengehört, steht in EINER Befehlszeile oder in einem Skript, " +
          "die Sperre hält dann genau so lange: `git add <pfade> && git commit --only <pfade> -m …`. " +
          "Hält gerade eine andere Session „git“, wartet der Hook selbst einen Moment.\n"
        : "Stattdessen: den Befehl ohne „nehmen“ im Vordergrund ausführen; was er voraussetzt, prüft er selbst.\n"),
  );
  process.exit(2);
}

function blockieren(b, fremd, text, gewartet = 0) {
  process.stderr.write(
    `\nGESPERRT von may-kit-sperren — eine parallele Session arbeitet im Bereich „${b}“.\n` +
      `Sperre hält ${fremd.unlesbar ? "eine andere Session, die sie in diesem Moment nimmt" : beschreibung(fremd.sitzung)} (Bereich „${fremd.bereich}“) seit ${vor(fremd.seit)}` +
      `${fremd.grund ? ` (${fremd.grund.slice(0, 100)})` : ""}; läuft spätestens in ${Math.ceil((fremd.bis - Date.now()) / MIN)} min ab.\n` +
      (gewartet ? `Der Hook hat bereits ${Math.round(gewartet / 1000)} s gewartet.\n` : "") +
      `Dein Befehl lief NICHT: ${text.slice(0, 160)}\n\n` +
      "Nicht umgehen, nicht umformulieren, keine Sperrdatei löschen. Stattdessen:\n" +
      `- \`node "${SELBST}" warten ${fremd.bereich}\` mit run_in_background starten (endet, sobald frei, höchstens 15 min),\n` +
      "  dann den Befehl erneut ausführen; bis dahin an etwas anderem arbeiten.\n" +
      "- Dauert es zu lange oder hängt die fremde Session: dem User melden, die Session mit ihrem Namen in „…“, nie mit der ID; er entscheidet.\n" +
      "Abschalten nur auf Wort des Users („Sperren aus“ → .claude/sperren).\n",
  );
  process.exit(2);
}

function baumBlockieren(text, andere) {
  process.stderr.write(
    "\nGESPERRT von may-kit-sperren — dieser Git-Befehl schreibt Dateien im gemeinsamen Arbeitsbaum um " +
      "(stash, checkout, switch, restore, reset --hard, pull, clean) und träfe die ungesicherte Arbeit anderer Sessions:\n" +
      andere.map((s) => `- ${beschreibung(s.id)}, aktiv vor ${vor(s.zuletzt)}`).join("\n") +
      `\nDein Befehl lief NICHT: ${text.slice(0, 160)}\n\n` +
      "Stattdessen: eigene Änderungen gezielt mit Edit zurücknehmen, nur eigene Pfade committen (`git commit --only <pfade>`), " +
      "fremde Stände per `git show <ref>:<pfad>` lesen statt auschecken. Braucht es den Befehl wirklich, entscheidet der User.\n",
  );
  process.exit(2);
}

function pre(event, cfg) {
  const id = event.session_id;
  lebenszeichen(id);
  const { text, bereiche, baum } = klassifizieren(event);

  const cli = cliAufruf(text);
  if (cli?.aktion === "nehmen" && NUR_AUTOMATISCH.has(cli.bereich) && !aus(cfg, cli.bereich)) nichtAusdruecklich(cli.bereich, text);
  if (cli?.aktion === "nehmen" && gueltigerBereich(cli.bereich) && !aus(cfg, cli.bereich)) {
    const fremd = nehmen(cli.bereich, id, cli.grund || "ausdrücklich genommen", null, true);
    if (fremd) blockieren(cli.bereich, fremd, text);
  }
  if (cli?.aktion === "freigeben") freigeben(id, (s) => !cli.bereich || cli.bereich === "alle" || s.bereich === cli.bereich);

  if (baum && !aus(cfg, "baum")) {
    const andere = andereAktive(id);
    if (andere.length) baumBlockieren(text, andere);
  }

  const genommen = [];
  const beginn = Date.now();
  const frist = beginn + wartezeit();
  const grund = text.replace(/\s+/g, " ").slice(0, 120);
  const werkzeug = event.tool_use_id || null;
  // A subagent's call is kept apart only where its end will be reported: the argument "agenten" comes
  // from the hooks.json that also registers SubagentStop. A session started before that (or served by
  // a repo's fallback hook) has nobody to clear a subagent's leftover: there the turn's end clears all,
  // as it always did. Otherwise a call denied inside a subagent would hold its area for 30 minutes.
  const agent = process.argv[4] === "agenten" ? event.agent_id || null : null;
  for (const b of bereiche.filter((x) => !aus(cfg, x))) {
    let fremd = nehmen(b, id, grund, werkzeug, false, agent);
    // a foreign command of seconds: wait for it here, so the session never has to come back
    let gewartet = false;
    while (fremd && KURZ.has(b) && !fremd.explizit && Date.now() + TAKT <= frist) {
      gewartet = true;
      schlafen(TAKT);
      fremd = nehmen(b, id, grund, werkzeug, false, agent);
    }
    if (fremd) {
      // All or nothing: give back what this call already took. Only its own entry: a lock that
      // another running call of the session is listed in stays with that call.
      auslaufen(id, werkzeug, genommen);
      blockieren(b, fremd, text, gewartet ? Date.now() - beginn : 0);
    }
    genommen.push(b);
  }
}

/** How long the pre hook may wait for a foreign command, from its own argument ("pre 45"). */
function wartezeit() {
  const s = Number(process.argv[3]);
  return (s > 0 ? Math.min(s, WARTEN_MAX_S) : WARTEN_STANDARD_S) * 1000;
}

function post(event) {
  const id = event.session_id;
  auslaufen(id, event.tool_use_id || null);
  const { bereiche, functions } = klassifizieren(event);
  // An explicit lock keeps at least its 15 minutes from the end of a command in its area. Raised, never
  // set: the pre hook stretched "bis" to the 30 minutes one command may run, and a run in the background
  // (its post hook comes at once) or a second, longer command of the session still needs them. A deploy
  // of one function also renews an explicit "functions" (all).
  const ziele = new Set(bereiche);
  if (bereiche.some((b) => familie(b) === "functions")) ziele.add("functions");
  for (const b of ziele) {
    const s = sperreLesen(b);
    if (s && s.sitzung === id && s.explizit) {
      s.bis = Math.max(s.bis, Date.now() + TTL_EXPLIZIT);
      schreiben(sperrDatei(b), s);
    }
  }
  if (functions.length && event.tool_name !== "mcp__supabase__deploy_edge_function") deployWarnung(id, functions);
}

/** A deploy bundles the working tree: say so when that included another session's uncommitted code. */
function deployWarnung(id, functions) {
  const fremd = fremdeOffene(id);
  if (!fremd.length) return;
  const gebuendelt = new Set();
  for (const n of functions) for (const k of functionDateien(n)) gebuendelt.add(k);
  const treffer = fremd.filter((d) => gebuendelt.has(d.pfad));
  if (!treffer.length) return;
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PostToolUse",
        additionalContext:
          "may-kit-sperren: Der Deploy hat ungesicherte Änderungen anderer Sessions mitgebündelt: " +
          treffer.map((d) => `${d.pfad} (${beschreibung(d.sitzung)})`).join("; ") +
          ". Prüfen, ob diese Fassung so ausgeliefert sein darf; sonst nach deren Commit erneut deployen.",
      },
    }),
  );
}

function datei(event) {
  const id = event.session_id;
  const pfad = event.tool_input?.file_path || event.tool_input?.notebook_path;
  if (!pfad) return;
  const k = schluessel(pfad);
  const eigene = lesen(dateienDatei(id)) || {};
  eigene[k] = Date.now();
  schreiben(dateienDatei(id), eigene);
  lebenszeichen(id);

  const fremd = fremdeOffene(id).filter((d) => d.pfad === k);
  if (fremd.length === 0) return;
  const wer = fremd.map((d) => `${beschreibung(d.sitzung)}${sitzung(d.sitzung).beendet ? " [beendet]" : ""} vor ${vor(d.t)}`).join("; ");
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PostToolUse",
        additionalContext:
          `Parallele Session (may-kit-sperren): ${k} hat auch ${wer} geändert, nicht committet. ` +
          "Vor dem Commit `git diff -- <datei>` lesen und nur eigene Hunks committen.",
      },
    }),
  );
}

function prompt(event) {
  const id = event.session_id;
  aufraeumen();
  lebenszeichen(id, event.prompt, event.transcript_path);

  const andere = andereAktive(id);
  if (andere.length === 0) return;

  const sperren = alleSperren();
  const offen = ungesichert();
  const zeilen = andere.map((s) => {
    const haelt = sperren.filter((x) => x.sitzung === s.id).map((x) => `${x.bereich} seit ${vor(x.seit)}`);
    const dateien = Object.keys(lesen(dateienDatei(s.id)) || {}).filter((p) => !offen || offen.has(p));
    return (
      `- ${beschreibung(s.id)}, aktiv vor ${vor(s.zuletzt)}` +
      (haelt.length ? `; hält: ${haelt.join(", ")}` : "") +
      (dateien.length ? `; ungesicherte Dateien: ${dateien.slice(0, 6).join(", ")}${dateien.length > 6 ? ` (+${dateien.length - 6})` : ""}` : "")
    );
  });
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "UserPromptSubmit",
        additionalContext:
          `Parallele Sessions im selben Arbeitsbaum (may-kit-sperren):\n${zeilen.join("\n")}\n` +
          "Deren Dateien nicht mitcommitten; gesperrte Bereiche blockt der Hook, dann warten statt umgehen.",
      },
    }),
  );
}

// End of a turn: no foreground tool of the main loop is running any more. Catches automatic locks
// whose post hook never came (call denied, interrupted). Explicit locks stay until "freigeben",
// SessionEnd or their time has run out. A subagent in the background runs on past the turn under the
// same session id: what its calls hold stays, and goes with its own end (SubagentStop, same handler).
function stop(event) {
  const id = event.session_id;
  const subagent = event.hook_event_name === "SubagentStop";
  if (subagent && !event.agent_id) return;
  for (const f of existsSync(dir) ? readdirSync(dir) : []) {
    if (!f.startsWith("bereich-")) continue;
    const s = lesen(f);
    if (!s || s.sitzung !== id || s.explizit) continue;
    const liste = werkzeugeVon(s);
    const agenten = s.agenten || {};
    // what stays: at a turn's end the calls of subagents, at a subagent's end everything but its own
    const rest = liste.filter((w) => (subagent ? agenten[w] !== event.agent_id : Boolean(agenten[w])));
    if (subagent && rest.length === liste.length) continue;
    if (rest.length === 0) loeschen(f);
    else schreibenWenn(f, s, mitAufrufen(s, rest));
  }
}

function ende(event) {
  const id = event.session_id;
  freigeben(id, () => true);
  // a session that never reached a hook leaves no trace instead of an empty "beendet" entry
  if (!lesen(sitzungsDatei(id))) return;
  const s = sitzung(id);
  s.beendet = true;
  schreiben(sitzungsDatei(id), s);
}

// ---------- CLI ----------

/**
 * The lock CLI's "nehmen" or "freigeben" in a command line, or null. Only at command position and
 * never inside data: a commit message or a grep pattern that names the call is no call (2026-11-17:
 * such a commit took a lock, and after "nehmen git" was refused it would have been blocked).
 */
// Before "node": variables set for the one command (FOO=1 node …), and node by its path. A call inside
// another command's argument (bash -c "…", timeout 5 node …) is data and stays one.
const CLI = new RegExp(`${VOR}(?:[A-Za-z_]\\w*=\\S*\\s+)*(?:\\S*[\\\\/])?node(?:\\.exe)?\\s+(?:\\S*sperren\\.mjs|"")\\s+(nehmen|freigeben)\\b[ \\t]*([\\w-]*)`);
export function cliAufruf(text) {
  const roh = String(text || "");
  if (!/sperren\.mjs/.test(roh)) return null;
  // node by a quoted path with blanks (& "C:\Program Files\nodejs\node.exe" …) is the program, not data
  const benannt = roh.replace(/(["'])[^"'\n]*[\\/]node(?:\.exe)?\1/gi, "node");
  const m = ohneDaten(benannt).match(CLI);
  if (!m) return null;
  // the reason is data (quoted, with spaces): read from the raw text
  const g = roh.match(/sperren\.mjs["']?\s+(?:nehmen|freigeben)\b\s*[\w-]*\s*["']([^"']*)["']/);
  return { aktion: m[1], bereich: m[2], grund: g?.[1] || "" };
}

function cli(args) {
  const [aktion, bereich, arg] = args;
  if (aktion === "warten") {
    const bis = Date.now() + (Number(arg) || 900) * 1000;
    const pruefen = () => {
      const s = sperreLesen(bereich) || fremdeImWeg(bereich, null);
      if (!s) {
        console.log(`Bereich „${bereich}“ ist frei.`);
        process.exit(0);
      }
      if (Date.now() > bis) {
        console.log(`Bereich „${bereich}“ hält weiter ${beschreibung(s.sitzung)} — dem User melden.`);
        process.exit(1);
      }
      setTimeout(pruefen, 5000);
    };
    return pruefen();
  }
  if (aktion === "alle-aufheben") {
    // emergency exit for the user, e.g. after a crashed session; sessions themselves never call it
    const sperren = alleSperren();
    // every lock file, the unreadable ones too (debris of a crash, a directory of that name)
    const dateien = (existsSync(dir) ? readdirSync(dir) : []).filter((f) => f.startsWith("bereich-"));
    for (const f of dateien) {
      try {
        rmSync(join(dir, f), { recursive: true, force: true });
      } catch {
        // stays; "status" keeps showing nothing for it, the hook lets work through (fail-open)
      }
    }
    const unlesbar = dateien.length - sperren.length;
    console.log(
      dateien.length
        ? `Aufgehoben: ${[...sperren.map((s) => `${s.bereich} (${beschreibung(s.sitzung)})`), ...(unlesbar > 0 ? [`${unlesbar} unlesbare Sperrdatei(en)`] : [])].join(", ")}`
        : "Keine Sperren.",
    );
    return;
  }
  const cfg = schalter();
  if (!cfg.an) console.log(`Sperren sind aus (${cfg.lokal.aus ? ".claude/sperren.local" : ".claude/sperren"}).`);
  // the untracked per-machine file is invisible in git, so say when it is in effect
  if (!cfg.lokal.aus && cfg.lokal.ohne.length) console.log(`Lokal abgeschaltet (.claude/sperren.local): ${cfg.lokal.ohne.join(", ")}.`);
  if (aktion === "nehmen" || aktion === "freigeben") {
    if (aktion === "nehmen" && !gueltigerBereich(bereich)) {
      console.log(`Unbekannter Bereich „${bereich}“. Gültig: ${Object.keys(BEREICHE).join(", ")}, functions, functions-<name>.`);
      process.exit(1);
    }
    if (aktion === "nehmen" && NUR_AUTOMATISCH.has(bereich)) {
      console.log(`Bereich „${bereich}“ lässt sich nicht ausdrücklich nehmen: Die Sperre gilt dort nur für den einen Befehl und kommt von selbst.`);
      process.exit(1);
    }
    // the actual work happened in the pre hook; report the result
    const gelesen = bereich && bereich !== "alle" ? sperreLesen(bereich) : null;
    const s = gelesen && !gelesen.unlesbar ? gelesen : null;
    console.log(s ? `Bereich „${bereich}“ hält ${beschreibung(s.sitzung)} bis ${new Date(s.bis).toLocaleTimeString("de-DE")} (verlängert sich mit jedem Befehl im Bereich).` : `Bereich „${bereich || "alle"}“: keine Sperre.`);
    return;
  }
  const sperren = alleSperren();
  console.log(sperren.length ? sperren.map((s) => `${s.bereich}: ${beschreibung(s.sitzung)} seit ${vor(s.seit)}${s.explizit ? " (ausdrücklich)" : ""} — ${s.grund}`).join("\n") : "Keine Sperren.");
}

// ---------- entry ----------

const direkt = (() => {
  try {
    // Node resolves the main module through links, argv[1] does not: compare the real paths, or the hooks
    // would do nothing at all when the plugin dir is a junction or symlink.
    const a = realpathSync(resolve(process.argv[1] || ""));
    const b = realpathSync(SELBST);
    return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
  } catch {
    return false;
  }
})();

if (direkt) {
  const modus = process.argv[2];
  if (!["pre", "post", "datei", "prompt", "stop", "ende"].includes(modus)) {
    cli(process.argv.slice(2));
  } else {
    let input = "";
    process.stdin.on("data", (d) => (input += d));
    process.stdin.on("end", () => {
      try {
        const cfg = schalter();
        const event = JSON.parse(input);
        if (cfg.an && event.session_id) ({ pre, post, datei, prompt, stop, ende })[modus](event, cfg);
      } catch {
        // fail-open: a broken lock must never stop work
      }
      process.exit(0);
    });
  }
}
