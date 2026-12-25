# may-kit

**English** · [Deutsch](README.de.md)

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
| [`mods/may-kit-sperren`](mods/may-kit-sperren/hooks/sperren.mjs) | Locks between parallel sessions on one working tree — only work that really collides waits — and protection of each other's unsaved work (opt-in per repo), see [Session locks](#4-session-locks--may-kit-sperren) |
| [`tools/chrome-geteilt.mjs`](tools/chrome-geteilt.mjs) | One Chrome for the browser tests of all sessions, instead of one per session fighting over the profile (opt-in: `install.ps1 -Chrome`, undo with `-RemoveChrome`, which keeps the package folder and the profile). A session works only in tabs it opened itself. Every session reaches the logins of its profile: log in there only with accounts any session may use (test accounts) |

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
- **A model line before every change — and before every planning.** Either *"Opus xhigh fits, because …"* with a named reason, or a ready-to-run switch: `/model` → Sonnet, Effort high. Opus makes the decisions; Sonnet high carries out a finished plan. A new task that needs a plan gets the choice first, so a session left on Sonnet switches up before it plans (the hint then carries the line `Phase: planning`). Every other switch compacts first, because it rebuilds the prompt cache. Fable counts as Opus.
- **Plans live in files** (`docs/plans/<date>-<slug>.md`), so they survive compaction and the end of the session — and another model can carry them out without redesigning the architecture.
- **An escalation protocol** for when the executing model finds out the plan is wrong: stop, leave the work in a named state, hand back to the stronger model.
- **Compact at section boundaries, not at a token count.** Plan approved, stage committed, bug found: that's when Claude offers a `/compact` with exactly the instructions the next section needs.
- **Reviews that look for bugs instead of confirming them.** A fresh subagent checks exactly the session's own commits (`git show <sha>`), so parallel sessions in the same working tree never end up in each other's review. Findings come graded *Critical / High / Medium / Low*.
- **Evidence before claims.** Nothing is called "fixed" or "green" before the check has run and its output has been read.

Project rules always win: a repository's own `CLAUDE.md` overrides this one, and may-kit fills the gaps.

**Where the rules live.** `CLAUDE.md` holds what every session needs; the rest is loaded only where it applies. The rules for controller and workers are in [`regeln/team.md`](regeln/team.md) (a chat in a team reads it; the team line and each order name its path), the branch rules of this repository in [`.claude/rules/may-kit.md`](.claude/rules/may-kit.md) (loaded only here), and the rules for the shared Chrome come as the instructions of its MCP server (only where that server runs).

### 2. Output style — `Marius`

Result first, short whole sentences, no narration of which file gets read next, no closing summary. What is never cut: `file:line`, error messages, numbers and warnings. Hints about the model, compacting and review always appear in the same fixed shape — that's what makes the panel possible:

````
**Next:** first `/compact`, then `/model` → Sonnet, Effort high. The plan is binding.
Plan: `docs/plans/2026-11-03-checkout.md` · then Opus review
```
/compact Implement stage 4; basis docs/plans/…-checkout.md §3
```
````

The markers (`**Next:**`, `**Model:**`, `**Compact now:**`, `REVIEW RECOMMENDATION`, `Plan:`, `WORKER ORDER`) stay in English whatever language Claude answers in; the panel reads exactly them.

### 3. Panel — `may-kit-panel`

A Claude Code mod that reads the last answer after every turn and highlights the step that is due. One click runs it.

The buttons, in the order of the row from left to right; what comes and goes with a session stands to the right of ⚙. A state that is on or off stands in the label too (● / ○).

| Button | Shows | On click |
|---|---|---|
| **Model + Effort** | always; highlighted after a `**Next:**` hint | runs the hint's `/compact` (if any), `/model`, `/effort`, then sends the order to carry out the plan |
| **Review** | always; highlighted after a `REVIEW RECOMMENDATION` | sends *"Start review"* with the recommended commits; a subagent reviews, the session fixes. With `Parallel: Yes` in the block the review runs in the background, see below |
| **Compact** | always; highlighted after a compact hint | compacts with the instructions from the last `/compact` line; pressed right after a compact hint, it then sends the order to continue (not while a model switch is pending, nor over a question or a message that came in meanwhile) |
| **Auto** | always; *Auto ●* = on, *Auto ○* = off | auto mode, for this chat only: after each answer the panel presses the due button itself, see below |
| **⏸** | always; *▶ Resume* = paused | pause for **every chat on this machine**, e.g. before the internet goes: running turns secure their state and stop, see below; *▶ Resume* lifts it |
| **⇄** | always; *⇄ ●* = account-switch pause | the same pause before switching the Claude account with `claude-switch`: each turn also writes a note of its working state, and the pause ends by itself once the account changed, see below |
| **⏏** | always; *⏏ ●* = machine-switch pause, *⏏ n* = n handovers lying in the repo | pause before you carry on **on another machine**: every chat with a history writes a handover file into the repo, commits and pushes; starting it takes a second press within 5 s. On the new machine a press takes a handover over, see below |
| **Live** | if the repo has `scripts/merge.ps1` | on a second press within 5 s (a release cannot be taken back) sends *"Release to production"*; the project's `CLAUDE.md` defines what that means |
| **⚡** | if the repo has `.claude/working-mode`; *⚡ ●* = fast, *⚡ ○* = careful | toggles careful mode and fast mode for all sessions. Switching to fast takes a second press within 5 s, back to careful one press |
| **🏋** | if the repo has `.claude/hooks/sperren.mjs`; *🏋 ●* = lock on, *🏋 ○* = off (highlighted) | switches the session lock "schwerlast" (type check, full tests: one session at a time) off or on **for this machine only**, by writing the untracked `.claude/sperren.local` itself |
| **?** | always | explains every visible button below the row |
| **⚙** | always | opens the settings window (a pane; where the surface draws none, the same content opens beneath the row): switches **Haiku for mechanical work** (pilot) and **Sonnet xhigh for interlocked plan stages**, both off by default, and a log of the last Haiku rounds with a ↑ where Haiku handed over. The switches hold for every chat on this machine; while one is on, the prompt line says so (`Settings: Haiku on.`) and Claude may pick that model by the criteria in `CLAUDE.md` §3, otherwise nothing changes |
| **↺** | after a switch | restores the model and effort from before the first switch, after a switch up as well as after one down |
| **Team** | in a chat with a team role | shows role and team; for a controller also the number of living workers and of orders held or waiting, with ⚠ for a second controller. A click opens the explanations |
| **Send orders (n)** | on a controller with auto mode off and held orders | sends the held orders to the workers |

The confirming buttons (Live, ⚡, ⏏) count the second press only from 600 ms after the first, so a double click sets nothing off. While a review, compaction or release runs, a spinner stands in for the button; clicking it clears the indicator by hand.

**Auto mode.** With "Auto" on, the panel acts on the hints of an answer by itself; the rules for Claude stay the same. The switch belongs to the chat: a new chat starts with it off, a resumed or compacted one keeps it, `/clear` keeps it too.

- **Down:** a `**Next:**` hint runs its `/compact`, `/model` and `/effort` and sends the order to carry out the task.
- **Before a planning:** a `**Next:**` hint with the line `Phase: planning` switches the same way, mostly up, and sends the order to plan instead. Back on the model from before the first switch, "↺" has nothing left to restore.
- **Up:** only an `OPUS ESCALATION RECOMMENDED` goes up, with an order to take it over: to the model and effort from before the first switch if that ranks as Opus (Opus or Fable), else to Opus xhigh. A review recommendation or a compact hint no longer does (since 0.9.0): a switch rebuilds the whole context in the cache, and Opus would then fix what Sonnet can. A question in between or a plain result leaves the work where it is.
- **Review:** a `REVIEW RECOMMENDATION` with commits starts the review on the model the chat has; the reviewer subagent runs on the model of the block, and the session fixes Low and Medium findings itself, Critical and High go into the plan and are escalated (CLAUDE.md §5). With `Parallel: Yes` the compact hint of the same answer follows once the review's own turn has ended, and the order to continue goes out: the next stage runs while the reviewer works.
- **Compact:** a compact hint compacts with its instructions, on the model the chat has, and then sends the order to continue.
- **Yours:** plan approval, the release and the working mode are never automatic. An answer that asks you something holds the model switch back, and a toast says so; a compact hint still compacts, but no order to continue follows: the chat waits for your answer. Any question mark that ends a sentence counts, wherever it stands (prose, list, table); a question the answer puts to itself therefore holds a step back too. An `**Open:**` that only notes what is pending does not.
- **You come first:** a prompt you type into the turn or while a step runs stops what auto mode was about to do, and so do `/model`, `/effort`, `/compact` typed by you, a notification that comes in meanwhile, and switching "Auto" off. While a step runs, the other buttons answer with a toast instead of starting a second one.
- **Bounds:** the same switch recommended twice in a row pauses it, and so do 30 steps without a prompt of your own (in a worker the count starts over with each order of the controller; a controller's orders have their own bound of 100, see below). While a subagent still works, the model is not switched and nothing is compacted (a review still starts, on the model that is running; a review in the background holds up nothing); such a step is skipped, not made up for later: the toast says so and the button stays.
- **Why not:** when an answer carries a hint and auto mode does nothing, a toast says why (you wrote into the turn, a step still runs, the turn was interrupted or ended without text, the hint leads to no step). Each such turn's end is also logged in the panel's store on this machine (up to 500 entries, at most 14 days old): `node tools/auto-analyse.cjs protokoll` prints them, `node tools/auto-analyse.cjs transkripte` reads what the transcripts show.

**Pause.** "⏸" switches a pause for every chat on this machine, for when you have to break off or the internet is about to go. It is soft: nothing is cut off the way Escape does.

- A running turn gets one order, after the tool calls under way: start nothing new, bring the change under way into a clean state, commit your own finished changes or note the state in the plan, and end with one line of state.
- Subagents get their next tool calls refused and report back; a notification that comes in is told of the pause; no chain of auto mode starts.
- A chat you write to during the pause is yours until it ends: no order, no refused subagents, nothing afterwards. A resting chat gets no order; one a notification wakes during the pause is told of it.
- *▶ Resume* lifts the pause. Only the chats it stopped carry on, and not one you wrote to meanwhile; a step of auto mode the pause held runs then. A chat whose last answer asks you something waits for your answer instead.
- Every chat reads the switch every 2 seconds. The pause order needs Claude Code 2.1.337 or later (the VS Code extension updates itself); older versions only hold auto mode and subagents.

**Account switch.** "⇄" is the same pause for when you switch the Claude account with `claude-switch`: after the switch only what stands in the chat and in files counts for a running session.

- A running turn gets one order: stop as with "⏸", and before ending write a note "State before account switch" into the plan file (or as its answer): what is done, what it was at, assumptions with their evidence, discarded paths, open decisions, the next step.
- Wait until every chat has written its line of state, then run `claude-switch`. The panel reads `~/.claude-accounts/current` (or `$CLAUDE_SWITCH_STORE/current`) every 2 seconds and lifts the pause by itself once it names another account; the stopped chats then carry on, reading their note first.
- Pressed during a "⏸" pause, "⇄" turns it into an account-switch pause without a second order. Pressed during an account-switch pause, it lifts it by hand, as does *▶ Resume*. An unreadable or empty account file never counts as a switch: then only a press lifts the pause.

**Machine switch.** "⏏" is the pause for when you carry on on another machine (the laptop, the desktop): there only what git holds on origin exists. History, scratchpad, local memory, locks and background runs stay behind; this differs from "⇄", where the chat stays.

- *On the old machine,* press "⏏" twice (the second press within 5 s; the first only says what would happen). Every open chat that has a history gets one order (a closed tab gets none): into its running turn after the tool calls under way, a chat at rest at once. The order: commit your own finished changes, write the state into the plan file under "State before machine switch", write the handover file `.claude/uebergabe/<key>-<id8>.md` (the key is the tab title in lower case, `<id8>` the first 8 characters of the session id, without a title just `<id8>.md`; one file per chat, so two chats of one title never share one), commit and push it, release your locks, end with one line (path, commit, pushed yes/no). The second line of a file (after the `# Übergabe …` heading) may name the chat's team role (`Panel-Rolle: controller` or `Panel-Rolle: arbeiter „name“`). A chat without a history gets no order, and neither does one you write into before its order has gone out: it is yours then and writes no handover. Wait until every chat has its line, then close VS Code.
- *Lifting the pause never sends an order to carry on:* the work lies on the other machine now, two machines at one task would do harm. "⏏" during the pause lifts it, as does *▶ Resume*; it also ends by itself when you come back to this machine and start a new interactive session more than an hour after the pause began (a reload of the panel, a headless run and your own prompt lift nothing). *⇄* is refused during the pause: lift it first. Back on the old machine without restarting VS Code, press "⏏" or *▶ Resume* yourself.
- *On the new machine,* `git pull`, open the chats (with the same tab titles if you can) and press "⏏" in each new chat, which then reads *⏏ n*. A chat takes the handover whose key is its tab title (of several with one key the first nobody holds), otherwise the next free one (a file taken by another chat counts as held for an hour); the role in the file is taken over if the chat has none, a worker without a name gets the file's key as its name. A chat takes one handover, once; afterwards "⏏" is its pause button again. In a chat that already has a history, with handovers lying there, the first press only says so; a second within 5 seconds starts a machine switch for every chat. The order tells the chat to read the file and its plan section, to run `git fetch` and check with `git status -sb` and `git log -3` that the state has arrived (if the repo is behind origin it stops and says so; no `git pull` while other sessions run), delete the file in a commit of its own and carry on. Without a matching tab title the panel suggests `/rename <key>`.
- Pressed twice during a "⏸" or "⇄" pause, "⏏" turns it into a machine-switch pause; a chat already stopped by the first one gets its handover order when its turn ends.
- The panel itself writes no file and runs no git: it only sends the orders; the chat writes, commits, pushes and deletes.

**Review in the background.** A `REVIEW RECOMMENDATION` may carry `- Parallel: Yes` (global `CLAUDE.md` §5: only when the next stage touches none of the reviewed files and builds on none of their new interfaces, and never for auth or security). The order then says *"Start review (parallel)"*: the session starts the reviewer and ends its turn at once, the row shows *Review in background* beside a free Compact button, and the next stage goes on. When the result comes, the session finishes its current step, fixes Low and Medium findings and commits them separately; Critical or High findings go into the plan as an escalation. A block without the field reviews as before.

**Controller and workers.** One chat can lead the others: it writes orders, the panels of the other chats carry them out. You give the roles, per chat, with `/team`:

- `/team controller [teamname]` makes this chat the controller of its team; `/team worker [name] [teamname]` (German: `/team arbeiter …`) makes it a worker with a name such as `1`; without a name a worker takes its chat title. `/team` alone shows the role, `/team off` (`aus`) removes it. Only you can set it: a model, a message from another session or a plugin cannot. Nothing is written for a chat without a role.
- **A team is one repository folder.** All chats of a role in the same folder form one team, and a chat in a git worktree is a team of its own (its folder differs). Add a team name (`/team controller api`, `/team worker 1 api`) to run several teams in one folder. Chats on another machine are not supported: the store is local to the machine.
- **The controller** writes `WORKER ORDER → <worker | free> · <Model> <effort>[ · compact][ · answer]` blocks into its answer, each followed by the order in a code fence ([`regeln/team.md`](regeln/team.md)). `· answer` passes your answer to a worker's question on, or a decision of yours for a worker that asked nothing (since 0.18). The panel sets the words you typed in the controller up to that turn under the header "The person's word …" (the newest three, at most 6 h old, with their time and, when exactly one controller turn ended since you last typed and it ended with an answer (not typed into a running turn or just after its end, no rewind), the end of that answer; pressing **Send orders** is no word); with a question open at the worker each line is marked before or after it. Without a question there (or for a line before it), your words count only where they, with that answer, name the worker and the step; when a report turn came in between, no answer goes along and your words must name both themselves. Every order says when it was written and when it went in (an ordinary one that it carries no word of yours), and your words stand, in the panel's own message only, between two lines carrying the mark that message names in its first lines; the worker's panel draws it at submission, so the controller did not know it when it wrote (it does not guard against a session with write access on the machine: the panel's code, the settings, its store file). Without such words the header says the panel could not add them; it runs either way. Those words of yours, not the controller's text, count as your own word as far as they cover exactly that order: they lift the approval, the second word or "the next step starts on your word" that the worker waits for (a merge or release word while at most 30 min old; with a condition such as "merge once 1, 3 and 4 rest" it holds until the condition is met and for 30 min from then, and the worker records it in its plan file), not an escalation, a confirmation for production data, a secret value, lifting all locks, a switch of the working mode, a destructive step with data loss or anything you have to do yourself outside the chat (`regeln/team.md`). A header the panel cannot read is not dropped silently either: a toast counts it. With auto mode on, the panel sends the orders at the end of the answer, also when you wrote into the turn or a pause holds (the workers wait for its end), up to 100 orders without a prompt of yours; past that they stay held (one toast, the chip reads *n held*) until the end of the answer after your next prompt. With auto mode off a **Send orders (n)** button does, and an answer without orders leaves the held ones in place; a newer order for the same worker replaces its held one (a toast says so), held orders older than 6 h and those from before a machine switch go. Switching auto mode on sends what is held. Its prompts carry a team line: who is busy, idle (with a subagent or a background command at work), asking you or gone, each worker's review (running, or pending with auto mode), the order it works on, orders still pending, the latest receipts and each idle worker's last closing line with the time it came. The panel does not deliver a review order for commits that a worker of the team already reviews or will start by itself, and says so in a toast. While the team has a second controller, orders wait (the line warns).
- **No order gets lost silently.** One that cannot be delivered yet (the worker still has one, no worker is free, the store is busy, two controllers) waits at the controller's panel, which tries again every 10 s for at most 30 minutes; the team chip reads *n waiting*, and a newer order for the same worker replaces it. One that is dropped (unknown or ambiguous name, closed worker, an answer to `free`, a review already under way, text that imitates the panel's mark, too old, waited too long) is reported to the controller in a message of its own, as is a block whose header cannot be read. With auto mode on and the chat at rest, that report about dropped orders starts a turn, at most three times per prompt of yours. Held and waiting orders do not survive a reload of the panel; the chat is told.
- **A worker's panel** checks every order (same team, from the one living controller, younger than 6 h, not run before, model and effort valid, text up to 8000 characters), then runs `/compact` if asked, `/model`, `/effort` and submits the text framed as a teammate's message; only your own words under the header "The person's word …" count as yours. Nothing waits for a click (since 0.17): a worker that is busy, or where you have just sent a prompt, runs the order at the end of that turn, also when its last answer asks you something (the question stays in the chat), its turn was interrupted, or the text is the same as last time. Besides that, a subagent, a background command (below) and a pause hold it until they end; after a machine switch it turns down every order written before the switch. The controller sends each block once: an answer's end reads only the messages since the last one it read, also when a teammate's message started the turn. It writes a receipt (*executed*, *rejected* with the reason, *failed*) and, at the end of each of its turns, its closing line. A background command that a turn leaves running (a wait for a lock) holds new orders back, for 20 min at most. Reload every worker's panel after an update: a panel from before 0.15 does not report review, subagent and background state.
- **The controller's text stays apart.** In every order it stands last, between two lines with a second mark, also below your words; the panel sends no order whose text holds something like a panel mark.
- **What it never does:** an order carries no approval of yours beyond your own words the panel sets under it; it cannot run on a chat without a worker role, cannot reach another team, and is not run twice. A worker's `/clear` keeps its role and takes a waiting order with it, which then runs in the cleared chat.

The panel speaks the language of your `language` setting: German buttons, messages and orders for `german`, English for everything else. German orders are *"Review starten"*, *"Release nach production"* and *"Modus schnell"* / *"Modus sorgfältig"*; the older German markers (`**Weiter:**`, `REVIEW-EMPFEHLUNG`, `.claude/arbeitsmodus`) are still recognised.

### 4. Session locks — `may-kit-sperren`

For several sessions on one working tree, git index and dev database. Opt-in per repository: a file `.claude/sperren` whose first word is `an`.

- **Locks only where work collides:** git, the remote dev database, the local database tests, each edge function, a release, package installs, type check and full tests. A command's lock holds for its `timeout` plus a minute, at most 20 minutes (20 without a timeout or in the background); the git lock 5 minutes per call. A command that runs on in the background keeps its lock until its end is shown, at most 20 minutes from its start. `sperren.mjs nehmen <area> "<reason>" [--min 1-20]` takes one by hand: it lapses after 15 (or N) minutes, and each command in the area renews it. Git and release cannot be taken by hand. A deploy with a variable or loop locks the functions it resolves to, otherwise all.
- **Other sessions' work is protected.** A git command is stopped when it would hit a file another session edited (Edit/Write) and nobody has committed or reset since, whether that session is working, idle or gone: `stash`, `checkout`, `switch`, `restore`, `reset --hard`, `pull`, `clean`; staging or committing it (`add -A`, `commit -a`, a commit of what is staged); and rewriting a commit another session made (`commit --amend`, `reset` to an earlier commit; a `rebase` over it is not checked). A command that names paths counts only for those. Files changed outside Edit/Write count while another session is active.
- **Only you release it.** Type `baum frei` as the first line of a prompt in that chat: it holds until the end of the answer, at most 30 minutes, and only for what was foreign then. `sperren aufheben` as the first line lifts all locks. The word is checked against the chat's transcript: from a plugin, a teammate or a model's file it counts for nothing.
- **Switching off:** a line `ohne: baum` (or other areas, e.g. `ohne: schwerlast, pakete`) in `.claude/sperren` or in the untracked `.claude/sperren.local`; `aus` as the first word turns everything off. A broken lock hook never stops work.

## Quick start

**Let Claude do it.** In any Claude Code session:

> Set up may-kit following https://github.com/mariusmaydev/may-kit/blob/main/INSTALL.md

Claude installs everything, checks it, and offers to set up the optional project parts (working mode, release button).

**Windows, by hand** (needs Node, `gh`, and Developer Mode or an elevated shell for the file link):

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
node ~/may-kit/set-user-settings.cjs ~/.claude/settings.json "$(date +%Y%m%d%H%M%S)" Marius ~/may-kit/mods/*/
```

The installer links `CLAUDE.md` and `output-styles/` into `~/.claude/` and backs up whatever was there as `*.bak-<timestamp>`; without the right to make links it stops before it changes anything. In `~/.claude/settings.json` it

- sets `outputStyle`;
- sets `env.CLAUDE_CODE_PLUGIN_DIRS` to every mod under `mods/`, and drops entries of a renamed or removed mod or of another may-kit clone;
- sets `language` from your system language, only if it isn't set yet (on Windows the display language, elsewhere `LC_ALL` / `LC_MESSAGES` / `LANG`);
- removes the Stop hook entry for `hooks/model-line.mjs` an earlier version added;
- sets `autoCompactWindow` to 600000, at the top level and in every `modelSettings.<model>` that names one: with a smaller window Claude Code compacts mid-step, before the panel reaches its next clean cut.

It writes the file only when something changes, keeps a backup `settings.json.bak-<timestamp>` (the newest 5 of its own) and leaves a file that is no valid JSON untouched. With `CLAUDE_CONFIG_DIR` set, `install.ps1` and the tools use that folder instead of `~/.claude`. Open a **new** chat afterwards — style and mod load at session start.

## Updates

Once a day the panel checks GitHub on its own, at the start of a chat or after a turn: `git fetch`, and if `main` is behind, a fast-forward to it. A toast names what came in. New chats load the new rules and style; where Claude Code watches the mod folder (the terminal), running sessions reload the panel at once. Nothing is touched while the clone is on another branch, has local changes or commits of its own: then a toast names the reason, at most once a day. Offline it stays silent. A pull reloads the panel, so it waits while a pause is on or while a chat's panel is at work (a step runs, orders are held or waiting) and is tried again after 30 minutes.

The installer runs again whenever `install.ps1`, `set-user-settings.cjs` or the list of mods differs from its last successful run — checked at every chat start, so an interrupted run or a `git pull` by hand is caught too. On Windows the panel runs it, but only from a clean `main`: on another branch it does not run, and with local changes to `install.ps1` or the files it runs a toast says so. Elsewhere a toast asks you to run it. A failed run is retried a day later; a new version of the shared Chrome's package replaces the old one only after it installed completely. No tokens: the panel runs git itself, no model is involved. The panel only updates the clone it was loaded from, and only if that repo holds it under `mods/` and tracks the installer.

**Trust boundary.** Whatever reaches `main` runs on every machine with the kit within a day, without a question: the panel fast-forwards the clone and runs `install.ps1` (with `-ExecutionPolicy Bypass`), and every new session loads the rules, the style and the mods, which run code in it. Write access to `main` is code execution on all those machines. `main` is protected by a GitHub ruleset: changes only by pull request, no force push, no deletion; no second person's approval is required, so anyone with write access can still merge. In a fork, protect `main` the same way; to stop updates on a machine, keep its clone on another branch.

The panel also puts one line beside each prompt, unseen by you: `may-kit: running Opus high. Model choice per CLAUDE.md §3 (choose, then compare), compact hint per §3a.` It tells Claude the running model and effort, so it can tell the "stays" case (model line, carry on) from a real switch (`**Next:**`), and points to the two rules it applies with every answer.

## Make it yours

- **Fork it.** The files are linked, not copied: edit them in your clone, commit, and `git pull` on your other machines.
- **Language.** English is the default. On a German, Czech or any other system the installer sets `"language"` in `~/.claude/settings.json` (`german`, `czech`, …), and Claude Code then answers and works in that language. The rules and the style stay in English; Claude follows them in any language. To pick a language yourself, set `"language": "english"` (or any other) in `~/.claude/settings.json` — the installer never overwrites an existing value, and sets nothing on an English system. The hint markers (`**Next:**`, `REVIEW RECOMMENDATION`, `Commits:` …) stay in English in every language, because the panel reads exactly them; the panel's own buttons and orders are available in English and German, see [`register.tsx`](mods/may-kit-panel/hooks/register.tsx) to add another.
- **Machine-specific parts.** The shared Chrome's rules live in its MCP server's instructions ([`tools/chrome-geteilt-kern.mjs`](tools/chrome-geteilt-kern.mjs)), so only sessions where that server runs load them; adapt port and profile there.
- **Model names.** The rules speak of Opus, Sonnet and Haiku with effort levels `medium | high | xhigh`, and the panel switches by the aliases `opus`, `sonnet`, `haiku`: a new model version arrives with a Claude Code update, without a release of may-kit. Rename them if your lineup differs.

## Repository layout

```
CLAUDE.md                 global rules, linked to ~/.claude/CLAUDE.md
regeln/team.md            rules for controller and workers, read by chats in a team
.claude/rules/may-kit.md  branch rules of this repository
INSTALL.md                setup prompt for Claude (machine + project)
install.ps1               Windows installer
set-user-settings.cjs     sets the settings keys, touches nothing else
output-styles/marius.md   the output style
mods/may-kit-panel/       the button panel (hooks/register.tsx, tests/); hooks/kern.ts is its reading of an answer as pure functions
mods/may-kit-sperren/     locks between parallel sessions (hooks/sperren.mjs, tests/)
tools/auto-analyse.cjs    why auto mode acted or not: the panel's protocol, the transcripts
tools/chrome-geteilt.mjs  the shared Chrome as MCP server; chrome-eintrag.cjs tells the installer whose the entry is
tools/chrome-geteilt-kern.mjs  its proxy: own tabs, measurement lock, the rules for sessions as MCP instructions
tools/verbrauch-analyse.cjs  where a project's token budget goes: cost per model and reason, context base, cache rebuilds, tool output, answer length
tools/tests/              tests of the tools and the installer scripts
docs/                     plans, reviews, panel.png
```

## Development

**Branches:** only `main` (production, what the panel's auto-update pulls) and `dev` (working branch). No feature branches: work on `dev`, release by pull request `dev` → `main`. Keep the clone you run the mods from on `main`. Running `install.ps1` in another clone or a worktree switches the machine to it; run it again in the main clone to switch back.

```sh
claude plugin validate mods/may-kit-panel
claude plugin test mods/may-kit-panel
claude plugin validate mods/may-kit-sperren
node --test mods/may-kit-sperren/tests/sperren.test.mjs
# one file at a time: Node 24 takes no folder
node --test tools/tests/chrome-geteilt.test.mjs
node --test tools/tests/set-user-settings.test.mjs
node --test tools/tests/install.test.mjs        # Windows
node --test tools/tests/verbrauch-analyse.test.mjs
node --test tools/tests/auto-analyse.test.mjs
```

`hooks/kern.ts` holds what the panel reads from an answer (markers, orders, the auto-mode steps) as pure functions, with no import from `claude-code`, so plain Node can load it too (`node -e "import('./mods/may-kit-panel/hooks/kern.ts')"`, type stripping, Node 22.18 or later). Keep it that way: only erasable type syntax (no `enum`, no `namespace`, no `<T>x`), and no import that is not another pure file. The panel imports it from `register.tsx`, which re-exports the names its tests use. Other programs that drive `claude -p` (the Splint workshop) take their hints from it, so a change to a marker is one change.

The panel uses `lasts` and `wait: false`, which came with Claude Code 2.1.337: an older `claude` on the PATH reports them as type errors and fails the auto mode tests. Run the checks with a current one (on Windows also `…\.vscode\extensions\anthropic.claude-code-<version>-win32-x64\resources\native-binary\claude.exe`).

Never commit credentials, tokens or token prefixes. Machine-specific things (paths, SSH hosts, logins) stay out of this repo; project rules belong in the project's own `CLAUDE.md`.

## License

[MIT](LICENSE)
