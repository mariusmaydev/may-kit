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
 * An explicit lock ("nehmen") lapses 15 minutes after the last command in its area; every
 * command there renews it. An automatic lock lives for one command.
 *
 * SWITCH: <repo>/.claude/sperren — first word "an" or "aus". "aus" (or a missing file) turns every
 * handler into a no-op, so the plugin is inert in repos that never opted in. A line
 * "ohne: schwerlast, pakete" disables single areas. Optional .claude/sperren.local (untracked, per
 * machine) can only switch off more: first word "aus", or its own "ohne:" line.
 *
 * MODES (argv[2])
 *   pre     PreToolUse  Bash|PowerShell|mcp__supabase__deploy_edge_function — takes the locks or blocks (exit 2)
 *   post    PostToolUse/PostToolUseFailure, same matcher — releases the automatic locks of that call,
 *           renews the explicit ones, warns when a deploy bundled foreign uncommitted code
 *   datei   PostToolUse Edit|Write|NotebookEdit — records the edited file, warns about foreign changes in it
 *   prompt  UserPromptSubmit — heartbeat, task label, lists other active sessions
 *   stop    Stop — releases the automatic locks left over in this turn
 *   ende    SessionEnd — releases all locks of the session
 *   CLI     status | warten <bereich> [sekunden] | alle-aufheben (user only)
 *           nehmen <bereich> "<grund>" | freigeben [bereich]  (executed by the pre hook, which knows
 *           the session id; the CLI itself only prints)
 *
 * Fail-open on purpose: a broken lock hook must never stop work.
 */
import { existsSync, mkdirSync, openSync, closeSync, readFileSync, readdirSync, realpathSync, statSync, unlinkSync, writeFileSync, writeSync, renameSync } from "node:fs";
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

// ---------- classification (pure, exported for the tests) ----------

// supabase with an optional version (npx supabase@2) and global options before the subcommand.
const SB = String.raw`\bsupabase(?:@\S+)?(?:\s+--(?:workdir|profile|network-id)\s+\S+|\s+--?[\w-]+(?:=\S+)?)*`;

export const BEREICHE = {
  // git is judged per command segment (gitBefehle), so a commit in another repo stays free
  git: [],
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
 * up to the end. A quoted string without whitespace (a path) stays, unquoted.
 */
export function ohneDaten(text) {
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

/** The lock CLI at command position in data-free text: its own arguments never count as commands. */
const CLI = /(^|[;&|(){}\n])(\s*(?:&\s*)?)node(?:\.exe)?\s+\S*sperren\.mjs\b[^\n;&|]*/g;

/** `ohneDaten` plus the lock CLI removed: what the area patterns see. */
export function bereinigen(text) {
  return ohneDaten(text).replace(CLI, "$1$2 ");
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

const kurz = (id) => String(id || "ohne-id").slice(0, 8);
const sitzungsDatei = (id) => `sitzung-${id}.json`;
const sperrDatei = (b) => `bereich-${b}.json`;
const dateienDatei = (id) => `dateien-${id}.json`;
const vor = (t) => `${Math.max(0, Math.round((Date.now() - t) / MIN))} min`;

function sitzung(id) {
  return lesen(sitzungsDatei(id)) || { id, aufgabe: "", zuletzt: 0 };
}

function lebenszeichen(id, aufgabe) {
  const s = sitzung(id);
  s.zuletzt = Date.now();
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
  return `Session ${kurz(id)}${s.aufgabe ? ` („${s.aufgabe}“)` : ""}`;
}

function andereAktive(id) {
  return (existsSync(dir) ? readdirSync(dir) : [])
    .filter((f) => f.startsWith("sitzung-") && f !== sitzungsDatei(id))
    .map((f) => lesen(f))
    .filter((s) => s && !s.beendet && Date.now() - s.zuletzt < AKTIV);
}

function sperreLesen(b) {
  const s = lesen(sperrDatei(b));
  if (!s) {
    // An unreadable lock file is being written right now (or a crash left it half-written): it counts as
    // held for a few seconds, then it goes. Treating it as free would let two sessions in at once.
    try {
      const alter = Date.now() - statSync(join(dir, sperrDatei(b))).mtimeMs;
      if (alter < 10 * 1000) return { bereich: b, sitzung: "?", grund: "wird gerade gesetzt", seit: Date.now() - alter, bis: Date.now() + 10 * 1000 };
      loeschen(sperrDatei(b));
    } catch {
      // no file
    }
    return null;
  }
  if (s.bis < Date.now()) {
    loeschen(sperrDatei(b));
    return null;
  }
  return s;
}

function alleSperren() {
  return (existsSync(dir) ? readdirSync(dir) : [])
    .filter((f) => f.startsWith("bereich-"))
    .map((f) => sperreLesen(f.slice(8, -5)))
    .filter(Boolean);
}

/** A foreign lock that collides with area b: the same area, or "functions" (all) against any single function. */
function fremdeImWeg(b, id) {
  if (familie(b) !== "functions") return null;
  return alleSperren().find((s) => s.sitzung !== id && s.bereich !== b && familie(s.bereich) === "functions" && (b === "functions" || s.bereich === "functions")) || null;
}

/** Returns null on success, or the foreign lock that blocks. */
function nehmen(b, id, grund, werkzeug, explizit) {
  verzeichnis();
  const jetzt = Date.now();
  const sperre = { bereich: b, sitzung: id, grund, werkzeug, explizit, seit: jetzt, bis: jetzt + (explizit ? TTL_EXPLIZIT : TTL_AUTO) };
  const quer = fremdeImWeg(b, id);
  if (quer) return quer;
  for (let versuch = 0; versuch < 2; versuch++) {
    const vorhanden = sperreLesen(b);
    if (vorhanden && vorhanden.sitzung !== id) return vorhanden;
    if (vorhanden) {
      // own lock: renew, never downgrade an explicit lock to an automatic one
      vorhanden.bis = Math.max(vorhanden.bis, sperre.bis);
      if (explizit) Object.assign(vorhanden, { explizit: true, grund });
      schreiben(sperrDatei(b), vorhanden);
      return null;
    }
    let fd;
    try {
      fd = openSync(join(dir, sperrDatei(b)), "wx");
    } catch {
      continue; // another session created it in between — read again
    }
    // the content goes into the handle that created the file: no moment in which it exists empty
    try {
      writeSync(fd, JSON.stringify(sperre));
    } finally {
      closeSync(fd);
    }
    // "functions" and "functions-<name>" are different files: two sessions may have passed the check above
    // at the same time; whoever sees the other now steps back
    const spaet = fremdeImWeg(b, id);
    if (spaet) {
      loeschen(sperrDatei(b));
      return spaet;
    }
    return null;
  }
  return sperreLesen(b);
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

function blockieren(b, fremd, text) {
  process.stderr.write(
    `\nGESPERRT von may-kit-sperren — eine parallele Session arbeitet im Bereich „${b}“.\n` +
      `Sperre hält ${beschreibung(fremd.sitzung)} (Bereich „${fremd.bereich}“) seit ${vor(fremd.seit)}` +
      `${fremd.grund ? ` (${fremd.grund.slice(0, 100)})` : ""}; läuft spätestens in ${Math.ceil((fremd.bis - Date.now()) / MIN)} min ab.\n` +
      `Dein Befehl lief NICHT: ${text.slice(0, 160)}\n\n` +
      "Nicht umgehen, nicht umformulieren, keine Sperrdatei löschen. Stattdessen:\n" +
      `- \`node "${SELBST}" warten ${fremd.bereich}\` mit run_in_background starten (endet, sobald frei, höchstens 15 min),\n` +
      "  dann den Befehl erneut ausführen; bis dahin an etwas anderem arbeiten.\n" +
      "- Dauert es zu lange oder hängt die fremde Session: dem User melden, er entscheidet.\n" +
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
  for (const b of bereiche.filter((x) => !aus(cfg, x))) {
    const fremd = nehmen(b, id, text.replace(/\s+/g, " ").slice(0, 120), event.tool_use_id || null, false);
    if (fremd) {
      // all or nothing: give back what this call already took
      freigeben(id, (s) => !s.explizit && genommen.includes(s.bereich));
      blockieren(b, fremd, text);
    }
    genommen.push(b);
  }
}

function post(event) {
  const id = event.session_id;
  freigeben(id, (s) => !s.explizit && (!event.tool_use_id || !s.werkzeug || s.werkzeug === event.tool_use_id));
  const { bereiche, functions } = klassifizieren(event);
  // An explicit lock counts its 15 idle minutes from the end of the last command in its area. Set, not
  // max: while the command ran, pre held it for up to 30 minutes. A deploy of one function also renews
  // an explicit "functions" (all).
  const ziele = new Set(bereiche);
  if (bereiche.some((b) => familie(b) === "functions")) ziele.add("functions");
  for (const b of ziele) {
    const s = sperreLesen(b);
    if (s && s.sitzung === id && s.explizit) {
      s.bis = Date.now() + TTL_EXPLIZIT;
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
  lebenszeichen(id, event.prompt);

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

// End of a turn: no foreground tool of this session is running any more. Catches automatic locks
// whose post hook never came (call denied, interrupted). Explicit locks stay until "freigeben",
// SessionEnd or 15 idle minutes.
function stop(event) {
  freigeben(event.session_id, (s) => !s.explizit);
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
 * The lock CLI, only as a command of its own (`node …sperren.mjs nehmen <bereich> "<grund>"`), never inside
 * a grep pattern or a commit message. Found in data-free text; the reason is read from the raw text.
 */
export function cliAufruf(text) {
  const roh = String(text || "");
  const m = ohneDaten(roh).match(/(?:^|[;&|(){}\n])\s*(?:&\s*)?node(?:\.exe)?\s+\S*sperren\.mjs\s+(nehmen|freigeben)\b[ \t]*([\w-]*)/);
  if (!m) return null;
  const grund = roh.match(/sperren\.mjs["']?\s+(?:nehmen|freigeben)\s+[\w-]*\s*["']([^"'\n]*)["']/);
  return { aktion: m[1], bereich: m[2], grund: grund ? grund[1] : "" };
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
    for (const s of sperren) loeschen(sperrDatei(s.bereich));
    console.log(sperren.length ? `Aufgehoben: ${sperren.map((s) => `${s.bereich} (${beschreibung(s.sitzung)})`).join(", ")}` : "Keine Sperren.");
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
    // the actual work happened in the pre hook; report the result
    const s = bereich && bereich !== "alle" ? sperreLesen(bereich) : null;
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
