// Sets the repo's keys in a Claude Code user settings.json without touching anything else:
//   - "outputStyle": <style>
//   - "language": the system language (e.g. "german"), only when the key is missing: an existing
//     value is never overwritten, and English or an unknown locale sets nothing. Claude Code then
//     answers in that language, and the may-kit panel follows it.
//   - env.CLAUDE_CODE_PLUGIN_DIRS gains <plugin dir> (each mod folder, separated by ";" on
//     Windows, ":" elsewhere), so every new session loads the repo's mods. Only folders with
//     .claude-plugin/plugin.json count as mods; an entry of a mod renamed or removed in the repo, or
//     of a mod of the same name from another clone's mods folder, is replaced or dropped.
//   - hooks.Stop loses the entry for hooks/model-line.mjs an earlier install added (removed 2026-11-08).
//   - autoCompactWindow is set to 600000, at the top level (every model without an entry of its own)
//     and in each modelSettings.<model> that names one: lower and higher values alike.
// Called by install.ps1:
//   node set-user-settings.cjs <settings.json> <backup stamp> <style> <plugin dir> [<plugin dir> …]
// The system language comes from MAY_KIT_LOCALE (install.ps1 passes the Windows display language),
// else LC_ALL, LC_MESSAGES, LANG, else the JavaScript runtime's locale.
// A backup <settings.json>.bak-<stamp> is written only when the file actually changes; the file is
// written atomically (temp file, then rename; a symlink stays a link, its target is written), and of the backups in the kit's stamp format the
// newest 5 are kept (others, e.g. settings.json.bak-deck, stay).
// A file that is no valid JSON object ends with exit 1 and changes nothing; a BOM or an empty file is fine.
const fs = require("fs");
const path = require("path");

const [file, stamp, style, ...dirs] = process.argv.slice(2);
if (!file || !stamp || !style) {
  console.error("usage: node set-user-settings.cjs <settings.json> <stamp> <style> [<plugin dir> …]");
  process.exit(2);
}
const exists = fs.existsSync(file);
const before = exists ? fs.readFileSync(file, "utf8") : "";
const roh = before.replace(/^\uFEFF/, "");
let cfg;
try {
  cfg = roh.trim() ? JSON.parse(roh) : {};
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) throw new Error("not an object");
} catch (e) {
  console.error(`settings.json is no valid JSON object (${e.message}) - nothing was changed. Fix or move ${file}, then run the installer again.`);
  process.exit(1);
}

/** The English name of the system language ("czech"), or null for English, C/POSIX or an unknown code. */
function systemLanguage() {
  const raw =
    [process.env.MAY_KIT_LOCALE, process.env.LC_ALL, process.env.LC_MESSAGES, process.env.LANG].find((v) => v && v.trim()) ||
    Intl.DateTimeFormat().resolvedOptions().locale;
  // "de_DE.UTF-8", "cs-CZ", "fr_FR@euro" -> primary language subtag "de", "cs", "fr"
  const code = String(raw).trim().split(/[.@]/)[0].replace(/_/g, "-").split("-")[0].toLowerCase();
  if (!code || code === "c" || code === "posix" || code === "en") return null;
  try {
    const name = new Intl.DisplayNames(["en"], { type: "language" }).of(code);
    return !name || name.toLowerCase() === code ? null : name.toLowerCase();
  } catch {
    return null; // Node built without ICU, or a code that is no language
  }
}

const report = [];
if (cfg.outputStyle !== style) { cfg.outputStyle = style; report.push(`set       outputStyle = ${style}`); }
else report.push(`ok        outputStyle (${style})`);

if (cfg.language !== undefined) report.push(`ok        language (${cfg.language}, kept)`);
else {
  const lang = systemLanguage();
  if (lang) { cfg.language = lang; report.push(`set       language = ${lang}`); }
  else report.push("skipped   language (English or unknown system language)");
}

const sep = process.platform === "win32" ? ";" : ":";
const norm = (p) => path.resolve(p).toLowerCase();
cfg.env = cfg.env || {};
let current = (cfg.env.CLAUDE_CODE_PLUGIN_DIRS || "").split(sep).filter(Boolean);
const mods = []; // only folders with .claude-plugin/plugin.json are mods (a leftover folder is not)
for (const d of dirs) {
  const abs = path.resolve(d);
  if (fs.existsSync(path.join(abs, ".claude-plugin", "plugin.json"))) mods.push(abs);
  else report.push(`skipped   mod ${path.basename(abs)} (no .claude-plugin/plugin.json - a leftover folder, can be deleted)`);
}
// A mod renamed or removed in the repo leaves a stale entry, and so does the repo itself when
// renamed (2026-11-03: claude-user-config -> may-kit): drop entries in the repo's mods folder that are
// no longer a mod, entries in any other folder named "mods" that no longer exist, and (a second clone)
// an entry of a mod of the same name from another folder named "mods", which this install replaces.
// Existing entries elsewhere stay untouched.
const modParents = new Set(dirs.map((d) => norm(path.dirname(path.resolve(d)))));
const namen = new Set(mods.map((m) => path.basename(m).toLowerCase()));
current = current.filter((c) => {
  const parent = path.dirname(c);
  const inRepo = modParents.has(norm(parent));
  const imMods = path.basename(parent).toLowerCase() === "mods";
  if (inRepo && !mods.some((m) => norm(m) === norm(c))) { report.push(`removed   mod ${path.basename(c)} (no longer a mod of this repo)`); return false; }
  if (!inRepo && imMods && namen.has(path.basename(c).toLowerCase())) { report.push(`replaced  mod ${path.basename(c)} (was ${parent})`); return false; }
  if (imMods && !fs.existsSync(c)) { report.push(`removed   mod ${path.basename(c)} (no longer exists)`); return false; }
  return true;
});
for (const abs of mods) {
  if (current.some((c) => norm(c) === norm(abs))) report.push(`ok        mod ${path.basename(abs)}`);
  else { current.push(abs); report.push(`added     mod ${path.basename(abs)}`); }
}
if (current.length) cfg.env.CLAUDE_CODE_PLUGIN_DIRS = current.join(sep);
else delete cfg.env.CLAUDE_CODE_PLUGIN_DIRS;

// The Stop hook hooks/model-line.mjs (2026-11-08, same day removed): it blocked a turn without the
// model line and cost a whole extra request each time. An entry an earlier install left is taken
// out; other Stop hooks stay untouched, an emptied Stop list goes.
const isOurs = (h) => /[\\/]hooks[\\/]model-line\.mjs\b/.test(String(h?.command || ""));
const ownsOne = (g) => Array.isArray(g?.hooks) && g.hooks.some(isOurs);
const stop = cfg.hooks?.Stop;
if (Array.isArray(stop) && stop.some(ownsOne)) {
  // Only a group that held our entry and is empty without it goes; every other group stays as it was.
  const rest = stop.flatMap((g) => {
    if (!ownsOne(g)) return [g];
    const others = g.hooks.filter((h) => !isOurs(h));
    return others.length ? [{ ...g, hooks: others }] : [];
  });
  if (rest.length) cfg.hooks.Stop = rest;
  else delete cfg.hooks.Stop;
  if (!Object.keys(cfg.hooks).length) delete cfg.hooks;
  report.push("removed   hook Stop model-line");
}

// autoCompactWindow: 600000 for every model, on every machine. The maintainer's standing decision
// (2026-12-25): do NOT lower it for cost reasons. It was 400000 until 2026-12-15 and 300000 from
// 2026-12-21 (review R5), and both times the built-in auto-compaction fired mid-step, before the
// panel reached its next clean cut. The top-level key covers models without an entry of their own.
const WINDOW = 600000;
if (cfg.autoCompactWindow !== WINDOW) {
  cfg.autoCompactWindow = WINDOW;
  report.push(`set       autoCompactWindow ${WINDOW}`);
}
for (const [m, v] of Object.entries(cfg.modelSettings || {})) {
  if (v && v.autoCompactWindow !== undefined && v.autoCompactWindow !== WINDOW) {
    v.autoCompactWindow = WINDOW;
    report.push(`set       autoCompactWindow ${WINDOW} (${m})`);
  }
}

// Compare content, not formatting: an unchanged file is never rewritten (a BOM stays then).
if (JSON.stringify(JSON.parse(roh.trim() ? roh : "{}")) !== JSON.stringify(cfg)) {
  if (exists) fs.copyFileSync(file, `${file}.bak-${stamp}`);
  // A symlinked settings.json (dotfiles) stays a link: the rename goes onto its target, the temp file beside it.
  const ziel = exists ? fs.realpathSync(file) : file;
  // The temp file gets the mode of the file it replaces (settings.json may be 0600), else 0600.
  let mode = 0o600;
  try { if (exists) mode = fs.statSync(ziel).mode & 0o777; } catch { /* keep 0600 */ }
  const tmp = `${ziel}.tmp-${process.pid}`;
  try { fs.unlinkSync(tmp); } catch { /* no leftover of an earlier run with this pid */ }
  try {
    fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2) + "\n", { mode, flag: "wx" });
    fs.chmodSync(tmp, mode);
    fs.renameSync(tmp, ziel);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch { /* never written */ }
    throw e;
  }
}

// Keep the newest 5 backups in the kit's stamp format (yyyy-MM-dd-HHmmss or 14 digits); backups
// with any other suffix are not ours and stay.
try {
  const dir = path.dirname(path.resolve(file));
  const prefix = `${path.basename(file)}.bak-`;
  const eigene = fs.readdirSync(dir)
    .filter((n) => n.startsWith(prefix) && /^(\d{4}-\d{2}-\d{2}-\d{6}|\d{14})$/.test(n.slice(prefix.length)))
    .map((n) => ({ n, t: fs.statSync(path.join(dir, n)).mtimeMs }))
    .sort((x, y) => y.t - x.t);
  const alt = eigene.slice(5);
  for (const b of alt) fs.unlinkSync(path.join(dir, b.n));
  if (alt.length) report.push(`pruned    ${alt.length} old backups of ${path.basename(file)}`);
} catch { /* a backup that cannot be removed stays until the next run */ }
console.log(report.join("\n"));
