/**
 * Tests of set-user-settings.cjs (BOM, empty file, invalid JSON, mod filter, second clone, atomic write,
 * backups, autoCompactWindow). Run: node --test tools/tests/set-user-settings.test.mjs
 * Every file lives in a temp folder; nothing of the real ~/.claude is read or written.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const SKRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "set-user-settings.cjs");
const SEP = process.platform === "win32" ? ";" : ":";
let tmp;
let n = 0;

before(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kit-settings-")); });
after(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

/** A fresh folder with a settings file (content as given, or none) and mod folders. */
function arbeitsordner(inhalt) {
  const d = path.join(tmp, `t${++n}`);
  fs.mkdirSync(d, { recursive: true });
  const file = path.join(d, "settings.json");
  if (inhalt !== undefined) fs.writeFileSync(file, inhalt);
  return { d, file };
}
function mod(d, name, istMod = true) {
  const m = path.join(d, "repo", "mods", name);
  fs.mkdirSync(path.join(m, ".claude-plugin"), { recursive: true });
  if (istMod) fs.writeFileSync(path.join(m, ".claude-plugin", "plugin.json"), "{}");
  return m;
}
function lauf(file, stamp, ...dirs) {
  return spawnSync(process.execPath, [SKRIPT, file, stamp, "Marius", ...dirs], {
    encoding: "utf8",
    env: { ...process.env, MAY_KIT_LOCALE: "en" },
  });
}
const lies = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

describe("set-user-settings.cjs", () => {
  it("a symlinked settings.json stays a link, its target gets the content", (t) => {
    const { file, d } = arbeitsordner();
    const ziel = path.join(d, "dotfiles", "settings.json");
    fs.mkdirSync(path.dirname(ziel));
    fs.writeFileSync(ziel, JSON.stringify({ foo: 1 }));
    try {
      fs.symlinkSync(ziel, file, "file");
    } catch {
      return t.skip("no right to make symlinks");
    }
    const r = lauf(file, "20261221000000", mod(d, "a"));
    assert.equal(r.status, 0, r.stderr);
    assert.ok(fs.lstatSync(file).isSymbolicLink(), "the link stays");
    assert.equal(lies(ziel).outputStyle, "Marius");
    assert.equal(lies(ziel).foo, 1);
    assert.deepEqual(fs.readdirSync(path.dirname(ziel)), ["settings.json"], "no temp file left");
    assert.deepEqual(lies(`${file}.bak-20261221000000`), { foo: 1 });
  });

  it("W8: a file with a BOM is read", () => {
    const { file, d } = arbeitsordner("\uFEFF" + JSON.stringify({ foo: 1 }));
    const r = lauf(file, "20261221000000", mod(d, "a"));
    assert.equal(r.status, 0, r.stderr);
    const cfg = lies(file);
    assert.equal(cfg.outputStyle, "Marius");
    assert.equal(cfg.foo, 1);
  });

  it("W8: an empty file is fine", () => {
    const { file, d } = arbeitsordner("");
    const r = lauf(file, "20261221000000", mod(d, "a"));
    assert.equal(r.status, 0, r.stderr);
    assert.equal(lies(file).outputStyle, "Marius");
  });

  it("W8: invalid JSON ends with exit 1, the file stays byte-identical, no backup", () => {
    const { file, d } = arbeitsordner("{kaputt");
    const r = lauf(file, "20261221000000", mod(d, "a"));
    assert.equal(r.status, 1);
    assert.match(r.stderr, /nothing was changed/);
    assert.equal(fs.readFileSync(file, "utf8"), "{kaputt");
    assert.deepEqual(fs.readdirSync(d).filter((x) => x.includes(".bak-") || x.includes(".tmp-")), []);
  });

  it("W8: JSON that is no object ends with exit 1", () => {
    const { file, d } = arbeitsordner("[1,2]");
    const r = lauf(file, "20261221000000", mod(d, "a"));
    assert.equal(r.status, 1);
    assert.equal(fs.readFileSync(file, "utf8"), "[1,2]");
  });

  it("W8: a missing file is created", () => {
    const { file, d } = arbeitsordner();
    const r = lauf(file, "20261221000000", mod(d, "a"));
    assert.equal(r.status, 0, r.stderr);
    assert.equal(lies(file).outputStyle, "Marius");
  });

  it("W9: a mod of the same name from another clone is replaced, not doubled", () => {
    const { file, d } = arbeitsordner();
    const eigen = mod(d, "may-kit-panel");
    const anderer = path.join(d, "anderer", "mods", "may-kit-panel");
    fs.mkdirSync(anderer, { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ env: { CLAUDE_CODE_PLUGIN_DIRS: anderer } }));
    const r = lauf(file, "20261221000000", eigen);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /replaced {2}mod may-kit-panel/);
    assert.equal(lies(file).env.CLAUDE_CODE_PLUGIN_DIRS, eigen);
  });

  it("W9: an entry elsewhere (not in a folder named mods) stays", () => {
    const { file, d } = arbeitsordner();
    const fremd = path.join(d, "sonst", "etwas");
    fs.mkdirSync(fremd, { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ env: { CLAUDE_CODE_PLUGIN_DIRS: fremd } }));
    const eigen = mod(d, "a");
    assert.equal(lauf(file, "20261221000000", eigen).status, 0);
    assert.equal(lies(file).env.CLAUDE_CODE_PLUGIN_DIRS, [fremd, eigen].join(SEP));
  });

  it("W10: a folder without plugin.json is skipped and its entry removed; one with it is added", () => {
    const { file, d } = arbeitsordner();
    const alt = mod(d, "alt", false); // only .claude-plugin/ (like types/), no plugin.json
    const neu = mod(d, "neu");
    fs.writeFileSync(file, JSON.stringify({ env: { CLAUDE_CODE_PLUGIN_DIRS: alt } }));
    const r = lauf(file, "20261221000000", alt, neu);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /skipped {3}mod alt/);
    assert.match(r.stdout, /removed {3}mod alt/);
    assert.equal(lies(file).env.CLAUDE_CODE_PLUGIN_DIRS, neu);
  });

  it("W16: no temp file stays behind, an unchanged file is not rewritten", () => {
    const { file, d } = arbeitsordner();
    const m = mod(d, "a");
    assert.equal(lauf(file, "20261221000000", m).status, 0);
    const t1 = fs.statSync(file).mtimeMs;
    const r = lauf(file, "20261221000001", m);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(fs.statSync(file).mtimeMs, t1);
    assert.deepEqual(fs.readdirSync(d).filter((x) => x.includes(".tmp-")), []);
    assert.deepEqual(fs.readdirSync(d).filter((x) => x.includes(".bak-")), []);
  });

  it("W16: the newest 5 backups in the kit's format stay, others (bak-deck) stay too", () => {
    const { file, d } = arbeitsordner(JSON.stringify({ foo: 1 }));
    const stempel = [
      "2026-12-01-100000", "2026-12-02-100000", "2026-12-03-100000", "20261204100000",
      "20261205100000", "2026-12-06-100000", "20261207100000",
    ];
    stempel.forEach((s, i) => {
      const f = `${file}.bak-${s}`;
      fs.writeFileSync(f, "{}");
      const t = new Date(Date.UTC(2026, 11, 1 + i));
      fs.utimesSync(f, t, t);
    });
    fs.writeFileSync(`${file}.bak-deck`, "{}");
    const r = lauf(file, "20261221000000", mod(d, "a")); // changes the file: a new backup, the 8th
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /pruned {4}3 old backups/);
    const rest = fs.readdirSync(d).filter((x) => x.startsWith("settings.json.bak-")).sort();
    assert.equal(rest.length, 6); // 5 of ours + bak-deck
    assert.ok(rest.includes("settings.json.bak-deck"));
    assert.ok(rest.includes("settings.json.bak-20261221000000"));
    assert.ok(!rest.includes("settings.json.bak-2026-12-01-100000"));
  });

  it("W16: the written file keeps the mode of the file it replaces (0600 stays 0600)", { skip: process.platform === "win32" }, () => {
    const { file, d } = arbeitsordner(JSON.stringify({ foo: 1 }));
    fs.chmodSync(file, 0o600);
    assert.equal(lauf(file, "20261221000000", mod(d, "a")).status, 0);
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.equal(lies(file).outputStyle, "Marius");
  });

  it("autoCompactWindow is 600000 at the top level and for every model that names one", () => {
    const { file, d } = arbeitsordner(JSON.stringify({
      autoCompactWindow: 300000,
      modelSettings: { gross: { autoCompactWindow: 900000 }, klein: { autoCompactWindow: 300000 }, auto: { autoCompactWindow: "auto" }, ohne: { effortLevel: "high" } },
    }));
    const r = lauf(file, "20261221000000", mod(d, "a"));
    assert.equal(r.status, 0, r.stderr);
    const cfg = lies(file);
    assert.equal(cfg.autoCompactWindow, 600000);
    for (const m of ["gross", "klein", "auto"]) assert.equal(cfg.modelSettings[m].autoCompactWindow, 600000, m);
    assert.deepEqual(cfg.modelSettings.ohne, { effortLevel: "high" });
  });

  it("an old model-line Stop hook entry is removed, other hooks stay", () => {
    const { file, d } = arbeitsordner(JSON.stringify({
      hooks: { Stop: [{ hooks: [{ type: "command", command: "node C:\\x\\hooks\\model-line.mjs" }] }, { hooks: [{ type: "command", command: "other" }] }] },
    }));
    assert.equal(lauf(file, "20261221000000", mod(d, "a")).status, 0);
    assert.deepEqual(lies(file).hooks.Stop, [{ hooks: [{ type: "command", command: "other" }] }]);
  });
});
