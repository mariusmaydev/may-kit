# may-kit

**An opinionated Claude Code setup that decides _when_ to plan, _which_ model does the work, _when_ to review and _when_ to compact — and turns Claude's own hints into one-click buttons.**

![Claude Code](https://img.shields.io/badge/Claude%20Code-user%20config-D97757?logo=claude&logoColor=white)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)
![Platform](https://img.shields.io/badge/install-Windows%20%7C%20macOS%20%7C%20Linux-lightgrey)

![The may-kit panel above the Claude Code prompt](docs/panel.png)

Out of the box, Claude Code leaves the process up to the model: it may plan a one-line fix and dive straight into a migration, run everything on the most expensive model, review its own work by agreeing with itself, and keep dragging a bloated context from one task into the next. may-kit puts that process into three pieces that work together and lives in `~/.claude/`, so it applies in **every** repository on **every** machine.

| Piece | What it does |
|---|---|
| [`CLAUDE.md`](CLAUDE.md) | Global working rules: planning triggers, model choice, compaction, review |
| [`output-styles/marius.md`](output-styles/marius.md) | How Claude answers: result first, short, every hint in a fixed shape |
| [`mods/may-kit-panel`](mods/may-kit-panel) | A row of buttons above the prompt that reads those hints and runs them |
| [`mods/may-kit-sperren`](mods/may-kit-sperren/hooks/sperren.mjs) | Locks between parallel sessions on one working tree — only work that really collides waits (opt-in per repo: `.claude/sperren` starting with `an`) |

## How it works

```mermaid
flowchart LR
  T[Task] --> P{Planning trigger?}
  P -- yes --> PM[Model line for the planning<br/>stay, or switch first]
  PM --> PL[Plan mode<br/>plan written to a file]
  P -- no --> M
  PL --> M[Model line<br/>stay, or switch]
  M --> I[Implement]
  I --> R{Review needed?}
  R -- yes --> RV[Fresh subagent reviews<br/>exactly this session's commits]
  R -- no --> C
  RV --> C[Compact at the<br/>section boundary]
```

### 1. Rules — `CLAUDE.md`

- **Planning by checklist, not by gut feeling.** Plan mode is mandatory as soon as one trigger applies: three or more files, a database migration, auth or security, shared foundation code, concurrency, money logic, a new pattern — or a bug whose cause isn't understood yet. The list beats the model's self-assessment, because a model that hasn't understood a bug usually thinks it's simple.
- **A model line before every change — and before every planning.** Either *"Opus xhigh fits, because …"* with a named reason, or a ready-to-run switch: `/model` → Sonnet, Effort high. Opus makes the decisions; Sonnet high carries out a finished plan. A new task that needs a plan gets the choice first, so a session left on Sonnet switches up before it plans (the hint then carries the line `Phase: planning`).
- **Plans live in files** (`docs/plans/<date>-<slug>.md`), so they survive compaction and the end of the session — and another model can carry them out without redesigning the architecture.
- **An escalation protocol** for when the executing model finds out the plan is wrong: stop, leave the work in a named state, hand back to the stronger model.
- **Compact at section boundaries, not at a token count.** Plan approved, stage committed, bug found: that's when Claude offers a `/compact` with exactly the instructions the next section needs.
- **Reviews that look for bugs instead of confirming them.** A fresh subagent checks exactly the session's own commits (`git show <sha>`), so parallel sessions in the same working tree never end up in each other's review. Findings come graded *Critical / High / Medium / Low*.
- **Evidence before claims.** Nothing is called "fixed" or "green" before the check has run and its output has been read.

Project rules always win: a repository's own `CLAUDE.md` overrides this one, and may-kit fills the gaps.

### 2. Output style — `Marius`

Result first, short whole sentences, no narration of which file gets read next, no closing summary. What is never cut: `file:line`, error messages, numbers and warnings. Hints about the model, compacting and review always appear in the same fixed shape — that's what makes the panel possible:

````
**Next:** first `/compact`, then `/model` → Sonnet, Effort high. The plan is binding.
Plan: `docs/plans/2026-11-03-checkout.md` · then Opus review
```
/compact Implement stage 4; basis docs/plans/…-checkout.md §3
```
````

The markers (`**Next:**`, `**Model:**`, `**Compact now:**`, `REVIEW RECOMMENDATION`, `Plan:`) stay in English whatever language Claude answers in; the panel reads exactly them.

### 3. Panel — `may-kit-panel`

A Claude Code mod that reads the last answer after every turn and highlights the step that is due. One click runs it.

| Button | Shows | On click |
|---|---|---|
| **Model + Effort** | always; highlighted after a `**Next:**` hint | runs the hint's `/compact` (if any), `/model`, `/effort`, then sends the order to carry out the plan |
| **↺** | after a switch | restores the model and effort from before the first switch |
| **Review** | always; highlighted after a `REVIEW RECOMMENDATION` | sends *"Start review"* with the recommended commits; a subagent reviews, the session fixes. With `Parallel: Yes` in the block the review runs in the background, see below |
| **Compact** | always; highlighted after a compact hint | compacts with the instructions from the last `/compact` line; pressed right after a compact hint, it then sends the order to continue (not while a model switch is pending) |
| **Auto** | always; highlighted = on | auto mode, for this chat only: after each answer the panel presses the due button itself, see below |
| **⏸** | always; highlighted *▶ Resume* = paused | pause for **every chat on this machine**, e.g. before the internet goes: running turns secure their state and stop, see below; *▶ Resume* lifts it |
| **⇄** | always; highlighted = account-switch pause | the same pause before switching the Claude account with `claude-switch`: each turn also writes a note of its state and reasoning, and the pause ends by itself once the account changed, see below |
| **Live** | if the repo has `scripts/merge.ps1` | sends *"Release to production"*; the project's `CLAUDE.md` defines what that means |
| **⚡** | if the repo has `.claude/working-mode` | toggles careful mode and fast mode for all sessions |
| **🏋** | if the repo has `.claude/hooks/sperren.mjs` | switches the session lock "schwerlast" (type check, full tests: one session at a time) off or on **for this machine only**, by writing the untracked `.claude/sperren.local` itself; highlighted = lock off |
| **?** | always | explains every visible button below the row |

While a review, compaction or release runs, a spinner stands in for the button; clicking it clears the indicator by hand.

**Auto mode.** With "Auto" on, the panel acts on the hints of an answer by itself; the rules for Claude stay the same. The switch belongs to the chat: a new chat starts with it off, a resumed or compacted one keeps it, `/clear` keeps it too.

- **Down:** a `**Next:**` hint runs its `/compact`, `/model` and `/effort` and sends the order to carry out the task.
- **Before a planning:** a `**Next:**` hint with the line `Phase: planning` switches the same way, mostly up, and sends the order to plan instead. Back on the model from before the first switch, "↺" has nothing left to restore.
- **Up:** only an `OPUS ESCALATION RECOMMENDED` goes back up to the model and effort from before the first switch, with an order to take it over. A review recommendation or a compact hint no longer does (since 0.9.0): a switch rebuilds the whole context in the cache, and Opus would then fix what Sonnet can. A question in between or a plain result leaves the work where it is.
- **Review:** a `REVIEW RECOMMENDATION` with commits starts the review on the model the chat has; the reviewer subagent runs on the model of the block, and the session fixes Low and Medium findings itself, Critical and High go into the plan and are escalated (CLAUDE.md §5). With `Parallel: Yes` the compact hint of the same answer follows once the review's own turn has ended, and the order to continue goes out: the next stage runs while the reviewer works.
- **Compact:** a compact hint compacts with its instructions, on the model the chat has, and then sends the order to continue.
- **Yours:** plan approval, the release and the working mode are never automatic. An answer that asks you something holds the model switch back, and a toast says so; a compact hint still compacts, but no order to continue follows: the chat waits for your answer. Any question mark that ends a sentence counts, wherever it stands (prose, list, table); a question the answer puts to itself therefore holds a step back too. An `**Open:**` that only notes what is pending does not.
- **You come first:** a prompt you type into the turn or while a step runs stops what auto mode was about to do, and so do `/model`, `/effort`, `/compact` typed by you, a notification that comes in meanwhile, and switching "Auto" off. While a step runs, the other buttons answer with a toast instead of starting a second one.
- **Bounds:** the same switch recommended twice in a row pauses it, and so do 30 orders without a prompt of your own. While a subagent still works, the model is not switched and nothing is compacted (a review still starts, on the model that is running; a review in the background holds up nothing); such a step is skipped, not made up for later: the toast says so and the button stays.
- **Why not:** when an answer carries a hint and auto mode does nothing, a toast says why (you wrote into the turn, a step still runs, the turn was interrupted or ended without text, the hint leads to no step). Each such turn's end is also logged in the panel's store on this machine, the last 50: `node tools/auto-analyse.cjs protokoll` prints them, `node tools/auto-analyse.cjs transkripte` reads what the transcripts show.

**Pause.** "⏸" switches a pause for every chat on this machine, for when you have to break off or the internet is about to go. It is soft: nothing is cut off the way Escape does.

- A running turn gets one order, after the tool calls under way: start nothing new, bring the change under way into a clean state, commit your own finished changes or note the state in the plan, and end with one line of state.
- Subagents get their next tool calls refused and report back; a notification that comes in is told of the pause; no chain of auto mode starts.
- A chat you write to during the pause is yours until it ends: no order, no refused subagents, nothing afterwards. A resting chat gets no order; one a notification wakes during the pause is told of it.
- *▶ Resume* lifts the pause. Only the chats it stopped carry on, and not one you wrote to meanwhile; a step of auto mode the pause held runs then. A chat whose last answer asks you something waits for your answer instead.
- Every chat reads the switch every 2 seconds. The pause order needs Claude Code 2.1.337 or later (the VS Code extension updates itself); older versions only hold auto mode and subagents.

**Account switch.** "⇄" is the same pause for when you switch the Claude account with `claude-switch`: the thinking of a running session is gone after the switch, only the chat and the files stay.

- A running turn gets one order: stop as with "⏸", and before ending write a note "State before account switch" into the plan file (or as its answer): what is done, what it was at, its hypotheses and why, discarded paths, open decisions, the next step.
- Wait until every chat has written its line of state, then run `claude-switch`. The panel reads `~/.claude-accounts/current` (or `$CLAUDE_SWITCH_STORE/current`) every 2 seconds and lifts the pause by itself once it names another account; the stopped chats then carry on, reading their note first.
- Pressed during a "⏸" pause, "⇄" turns it into an account-switch pause without a second order. Pressed during an account-switch pause, it lifts it by hand, as does *▶ Resume*. An unreadable or empty account file never counts as a switch: then only a press lifts the pause.

**Review in the background.** A `REVIEW RECOMMENDATION` may carry `- Parallel: Yes` (global `CLAUDE.md` §5: only when the next stage touches none of the reviewed files and builds on none of their new interfaces, and never for auth or security). The order then says *"Start review (parallel)"*: the session starts the reviewer and ends its turn at once, the row shows *Review in background* beside a free Compact button, and the next stage goes on. When the result comes, the session finishes its current step, fixes Low and Medium findings and commits them separately; Critical or High findings go into the plan as an escalation. A block without the field reviews as before.

The panel speaks the language of your `language` setting: German buttons, messages and orders for `german`, English for everything else. German orders are *"Review starten"*, *"Release nach production"* and *"Modus schnell"* / *"Modus sorgfältig"*; the older German markers (`**Weiter:**`, `REVIEW-EMPFEHLUNG`, `.claude/arbeitsmodus`) are still recognised.

## Quick start

**Let Claude do it.** In any Claude Code session:

> Set up may-kit following https://github.com/mariusmaydev/may-kit/blob/main/INSTALL.md

Claude installs everything, checks it, and offers to set up the optional project parts (working mode, release button).

**Windows, by hand** (needs Node and `gh`, symlinks work with Developer Mode):

```powershell
cd $env:USERPROFILE\Documents\GitHub
gh repo clone mariusmaydev/may-kit
cd may-kit
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

**macOS / Linux, by hand** (move an existing `~/.claude/CLAUDE.md` or `~/.claude/output-styles` out of the way first):

```sh
git clone https://github.com/mariusmaydev/may-kit.git ~/may-kit
ln -s ~/may-kit/CLAUDE.md ~/.claude/CLAUDE.md
ln -s ~/may-kit/output-styles ~/.claude/output-styles
node ~/may-kit/set-user-settings.cjs ~/.claude/settings.json "$(date +%Y%m%d%H%M%S)" Marius ~/may-kit/mods/may-kit-panel
```

The installer links `CLAUDE.md` and `output-styles/` into `~/.claude/`, backs up whatever was there as `*.bak-<timestamp>`, and changes exactly three keys in `~/.claude/settings.json`: `outputStyle`, `env.CLAUDE_CODE_PLUGIN_DIRS` and — only if it isn't set yet — `language`, taken from your system language (on Windows the display language, elsewhere `LC_ALL` / `LC_MESSAGES` / `LANG`). It also removes the Stop hook entry for `hooks/model-line.mjs` an earlier version added. And it lowers every `modelSettings.<model>.autoCompactWindow` above 400000 to 400000 (report line `capped`): with a 1M window the context grows until each call re-reads several hundred thousand tokens (a 14-day measurement put 22 % of the cost above 400k). Open a **new** chat afterwards — style and mod load at session start.

## Updates

Once a day the panel checks GitHub on its own, at the start of a chat or after a turn: `git fetch`, and if `main` is behind, a fast-forward to it. A toast names what came in. New chats load the new rules and style; where Claude Code watches the mod folder (the terminal), running sessions reload the panel at once. Nothing is touched while the clone is on another branch, has local changes or commits of its own: then a toast names the reason, at most once a day. Offline it stays silent.

The installer runs again whenever `install.ps1`, `set-user-settings.cjs` or the list of mods differs from its last successful run — checked at every chat start, so an interrupted run or a `git pull` by hand is caught too. On Windows the panel runs it; elsewhere a toast asks for it. No tokens: the panel runs git itself, no model is involved. The panel only updates the clone it was loaded from, and only if that repo holds it under `mods/` and tracks the installer.

The panel also puts one line beside each prompt, unseen by you: `may-kit: running Opus high. …`. It tells Claude the running model and effort, so it can tell the "stays" case (model line, carry on) from a real switch (`**Next:**`).

## Make it yours

- **Fork it.** The files are linked, not copied: edit them in your clone, commit, and `git pull` on your other machines.
- **Language.** English is the default. On a German, Czech or any other system the installer sets `"language"` in `~/.claude/settings.json` (`german`, `czech`, …), and Claude Code then answers and works in that language. The rules and the style stay in English; Claude follows them in any language. To pick a language yourself, set `"language": "english"` (or any other) in `~/.claude/settings.json` — the installer never overwrites an existing value, and sets nothing on an English system. The hint markers (`**Next:**`, `REVIEW RECOMMENDATION`, `Commits:` …) stay in English in every language, because the panel reads exactly them; the panel's own buttons and orders are available in English and German, see [`register.tsx`](mods/may-kit-panel/hooks/register.tsx) to add another.
- **Machine-specific parts.** §7 of `CLAUDE.md` describes a shared Chrome setup on my own machine; drop it or replace it with yours.
- **Model names.** The rules speak of Opus and Sonnet with effort levels `medium | high | xhigh`; rename them if your lineup differs.

## Repository layout

```
CLAUDE.md                 global rules, linked to ~/.claude/CLAUDE.md
INSTALL.md                setup prompt for Claude (machine + project)
install.ps1               Windows installer
set-user-settings.cjs     sets the settings keys, touches nothing else
output-styles/marius.md   the output style
mods/may-kit-panel/       the button panel (hooks/register.tsx, tests/)
tools/auto-analyse.cjs    why auto mode acted or not: the panel's protocol, the transcripts
tools/verbrauch-analyse.cjs  where a project's token budget goes: cost per model and reason, context base, cache rebuilds, tool output, answer length
```

## Development

```sh
claude plugin validate mods/may-kit-panel
claude plugin test mods/may-kit-panel
```

The panel uses `lasts` and `wait: false`, which came with Claude Code 2.1.337: an older `claude` on the PATH reports them as type errors and fails the auto mode tests. Run the checks with a current one (on Windows also `…\.vscode\extensions\anthropic.claude-code-<version>-win32-x64\resources\native-binary\claude.exe`).

Never commit credentials, tokens or token prefixes. Machine-specific things (paths, SSH hosts, logins) stay out of this repo; project rules belong in the project's own `CLAUDE.md`.

## License

[MIT](LICENSE)
