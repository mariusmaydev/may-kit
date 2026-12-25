# Set up may-kit — prompt for Claude

**English** · [Deutsch](INSTALL.de.md)

In a new or existing workspace, give Claude this sentence:

> Set up may-kit following https://github.com/mariusmaydev/may-kit/blob/main/INSTALL.md

or copy the part below the line straight into the chat.

---

You are setting up **may-kit**, an opinionated Claude Code configuration: global working rules (`CLAUDE.md`), the output style `Marius` the mod `may-kit-panel` (buttons above the prompt: Model + Effort, Review, Compact, Auto, ⏸, ⇄, ⏏, Live, ⚡, 🏋, ?, ⚙, ↺) and the mod `may-kit-sperren` (locks between parallel sessions, opt-in per repo). Work through the steps in order, report a table `Step | Result` at the end, and ask only where it says "ask" below.

## 1. Machine (once per machine)

1. **Get the repo.** If `may-kit` already sits beside the other repos (Windows: `%USERPROFILE%\Documents\GitHub\may-kit`), run `git pull` there. Otherwise clone it there: `gh repo clone mariusmaydev/may-kit`. An old folder `claude-user-config` is the same state under an old name: rename it to `may-kit`, don't clone twice. Afterwards the panel keeps the clone up to date by itself, once a day (README, "Updates").
2. **Install.** Needs Node, and on Windows Developer Mode or an elevated shell for the file link (without it the script stops before it changes anything). Windows: `powershell -ExecutionPolicy Bypass -File install.ps1` in the repo. The script links `CLAUDE.md` and `output-styles/` into `~/.claude/`, backs up existing files as `.bak-<date>` and changes `~/.claude/settings.json`: it sets `outputStyle`, `env.CLAUDE_CODE_PLUGIN_DIRS` (every mod folder under `mods/`; entries of a renamed mod or of another may-kit clone are dropped) and `language`, taken from the Windows display language, only if it isn't set yet; it removes a `hooks.Stop` entry for `hooks/model-line.mjs` from an earlier version and sets `autoCompactWindow` to 600000, at the top level and in every `modelSettings.<model>` that names one. A backup `settings.json.bak-<date>` is written when the file changes; the newest 5 of these are kept. With `CLAUDE_CONFIG_DIR` set, everything that would go to `~/.claude` goes there. Without Windows: create the same two links with `ln -s`, then run `node set-user-settings.cjs ~/.claude/settings.json "$(date +%Y%m%d%H%M%S)" Marius <repo>/mods/*/` (every mod folder), which also reads `LC_ALL` / `LC_MESSAGES` / `LANG` for `language`; ask first.
   - **Shared Chrome for browser tests** (optional, **ask**: "Set up one Chrome with a debug port that all sessions use for browser tests? Whatever accounts are logged in there, every model in every session in every repository on this machine can use, and every program on this machine can drive it over its port. Log in there only with accounts that may be used that way, e.g. test accounts. Needs Google Chrome."). Yes → `powershell -ExecutionPolicy Bypass -File install.ps1 -Chrome`: links `tools/chrome-geteilt.mjs` to `~/.claude/tools/`, installs `chrome-devtools-mcp` in a fixed version into `~/.claude/tools/chrome-devtools-mcp` and adds the MCP server `chrome-devtools` (user scope); an existing server of that name that runs something else is left alone, with the command to switch in the output. Every later run keeps an existing setup up to date; a new package version replaces the old one only after it installed completely. `-RemoveChrome` takes the MCP server and the link out again (the package folder stays); the Chrome profile with its logins (`~/.cache/chrome-devtools-mcp/chrome-profile`) is never touched. The wrapper puts a small proxy between Claude Code and `chrome-devtools-mcp`: it closes the tabs a session opened when the session ends, lets one session at a time measure (trace, screencast, lighthouse), refuses a `pageId` the session did not open with `new_page`, refuses `resize_page` (use `emulate` with `viewport`) and passes the rules for sessions on as MCP instructions; the state lives in `~/.claude/tools` (`chrome-geteilt*.lock`, `chrome-geteilt-tabs/`). If it ever misbehaves, `CHROME_GETEILT_PROXY=aus` in the MCP server's environment starts `chrome-devtools-mcp` without it, and the sessions then get neither the rules nor the tab guard; `node --test tools/tests/chrome-geteilt.test.mjs` runs its tests. Without Windows, after asking: `mkdir -p ~/.claude/tools && ln -s <repo>/tools/chrome-geteilt.mjs ~/.claude/tools/`, `npm install --prefix ~/.claude/tools/chrome-devtools-mcp chrome-devtools-mcp@<version from install.ps1> --save-exact`, `claude mcp add -e CHROME_DEVTOOLS_MCP_NO_USAGE_STATISTICS=1 --scope user chrome-devtools -- node ~/.claude/tools/chrome-geteilt.mjs`.
3. **Check**, every line with evidence:
   - `~/.claude/CLAUDE.md` and `~/.claude/output-styles` point into the repo.
   - `~/.claude/settings.json`: `"outputStyle": "Marius"`, `CLAUDE_CODE_PLUGIN_DIRS` names `…/may-kit/mods/may-kit-panel` and `…/may-kit/mods/may-kit-sperren`, and no `hooks.Stop` entry names `model-line.mjs`.
   - `~/.claude/settings.json`: `"language"` holds the system language (e.g. `german`, `czech`), or is absent on an English system. Never overwrite a value the user set; to switch languages, only the user edits it.
   - With the shared Chrome: `~/.claude/tools/chrome-geteilt.mjs` points into the repo and `claude mcp list` shows `chrome-devtools … Connected` (the check starts that Chrome if none is running).
   - `claude plugin validate` for both mods, `claude plugin test <repo>/mods/may-kit-panel` and `node --test <repo>/mods/may-kit-sperren/tests/sperren.test.mjs` are green. They need Claude Code 2.1.337 or later; if `claude --version` is older, report it and run them with the VS Code extension's own `claude` (Windows: `%USERPROFILE%\.vscode\extensions\anthropic.claude-code-<version>-win32-x64\resources\native-binary\claude.exe`).
4. **Note to the user:** The mod and the style take effect only in a **new** chat. Claude's answers and the panel follow the `language` setting: English by default, German buttons and orders for `german`.

## 2. Project (per workspace)

First read the project's `CLAUDE.md`, if there is one. It takes precedence over everything here; overwrite nothing in it, only add.

The buttons depend on the project:

| Button | Appears when | What it triggers |
|---|---|---|
| Model + Effort | always; highlighted after a `**Next:**` hint | runs `/compact` (if named), `/model` and `/effort` and sends the order to implement (§3) |
| Review | always | sends "Start review" with the commits of the last REVIEW RECOMMENDATION (global `CLAUDE.md` §5); with `Parallel: Yes` the review runs in the background (README, "Review in the background") |
| Compact | always | compacts with the instruction of the last `/compact` hint (§3a); right after such a hint it then sends the order to continue |
| Auto ● / ○ | always | auto mode for this chat: after each answer the panel presses the due button itself (README, "Auto mode") |
| ⏸ | always | pause for every chat on this machine: running turns secure their state and stop; "▶ Resume" lifts it (README, "Pause") |
| ⇄ | always | pause before a `claude-switch` account switch: turns also write a note of their state and reasoning; ends by itself once the account changed (README, "Account switch") |
| ⏏ | always | pause before you carry on on another machine, started by a second press within 5 s: every chat writes a handover file into `.claude/uebergabe/`, commits and pushes; on the new machine "⏏ n" hands each chat its file (README, "Machine switch") |
| Live | `scripts/merge.ps1` exists | on a second press within 5 s sends "Release to production"; the project's `CLAUDE.md` has to describe what that means |
| ⚡ ● / ○ | `.claude/working-mode` exists | sends "Mode fast" (on a second press within 5 s) / "Mode careful"; ● = fast, ○ = careful |
| 🏋 ● / ○ | `.claude/hooks/sperren.mjs` exists | switches the heavy-load lock off or on for this machine (`.claude/sperren.local`); ● = lock on |
| ? | always | opens the explanations |
| ⚙ | always | settings window: Haiku for mechanical work, Sonnet xhigh for interlocked plan stages (README) |
| ↺ | after a switch | restores the model and effort from before the first switch |
| Team | the chat has a team role (`/team`) | role, team and, for a controller, workers and orders held or waiting; a click opens the explanations (README, "Controller and workers") |
| Send orders (n) | controller with auto mode off and held orders | sends the held orders to the workers |

(With `language: german` the panel shows German labels and sends the German orders "Review starten", "Release nach production", "Modus schnell" / "Modus sorgfältig". A project that still has `.claude/arbeitsmodus` with `schnell` / `sorgfaeltig` keeps working.)

Set up what is missing, **after asking** (one question with all points, your proposal for each):

1. **Working mode.** Create the file `.claude/working-mode` with the word `careful` and add a section "Working mode — fast or careful" to the project's `CLAUDE.md`: what `fast` allows (commit a finished change without checking and ship it to production; the check duties from specs and from the review procedure lapse too, except database tests for migrations; the review recommendation itself stays) and what holds in both modes (no data loss, production never implicit, schema before code, commit only your own files). Switching: "Mode fast" / "Mode careful" → Claude writes the word and commits only this file.
2. **Release.** Only if the project has a way to production: a script `scripts/merge.ps1` (or wire the existing release command there) and, in the project's `CLAUDE.md`, a section on what "Release to production" triggers, step by step. Without a release path create nothing; the Live button then stays away.
3. **Review rule.** If the project's `CLAUDE.md` says nothing about reviews, add one line: reviews run on request, per global `CLAUDE.md` §5 (a subagent checks exactly the commits of the recommendation, the session fixes). If parallel sessions run in the workspace, add: no `/code-review`.
4. **Session locks.** Only if several sessions work in the same working tree: create the file `.claude/sperren` with the first word `an` (README, "Session locks").

Afterwards commit only your own files (`git commit --only <paths>`), never other changes in the working tree.

## 3. Limits

- No plaintext credentials in files or `settings.json`.
- Change `~/.claude/settings.json` only through `install.ps1` or `set-user-settings.cjs`; add no keys of your own.
- Change nothing in the `may-kit` repo itself unless the user says so; adjustments belong in the project.
