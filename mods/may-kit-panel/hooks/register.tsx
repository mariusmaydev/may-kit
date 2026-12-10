import { atom, read, update } from 'claude-code'
import type { CoreEngineInterface, ElementConstructor, Register, RenderChildren, SvgProps } from 'claude-code'

import type { Hinweis, Modellwahl, ReviewHintergrund, Sprache, Vorher } from '../types'

// may-kit-panel — buttons above the prompt: "Model + Effort", "Review" and "Compact" (plus Live and ⚡).
// "Model + Effort" follows a "**Next:**" hint (CLAUDE.md §3): a press runs the /compact the hint puts
// first, then /model and /effort, and sends the order to carry out the task.
// "Compact", pressed right after a "**Compact now:**" hint, sends the order to go on once compacted.
// They follow the last answer (CLAUDE.md §3a/§5): the step that is due is drawn
// as the surface's primary button, a press runs it at once. For the review that
// is the order "Start review" with the commits from the "Commits:" line of a
// REVIEW RECOMMENDATION (CLAUDE.md §5: a subagent reviews exactly those commits, the
// session fixes the findings). Without commits the button does nothing: an
// untargeted /code-review would review the parallel sessions' files too.
// While a review or a compaction runs, a spinner stands in for the button.
//
// Language: the markers Claude writes are English and stay verbatim in every answer language; the
// former German markers ("**Weiter:**", "REVIEW-EMPFEHLUNG", …) are still recognised. The panel's
// own texts and the orders it sends follow the `language` setting (German → "de", else "en").

// The state scan needs string literals here, not a constant.
// hinweis-3 (2026-12-09): the field `parallel`; a value stored under hinweis-2 reads as null, the buttons
// then read the last answer themselves
const hinweis = atom({ plugin: 'may-kit-panel', key: 'hinweis' } as const, null, { shape: 'hinweis-3' })
// A review started with "Parallel: Yes" (2026-12-09): it runs in the background, beside the row's phase.
// Not kept past a reload: the spinner is ticked off by hand as any other.
const reviewHintergrund = atom({ plugin: 'may-kit-panel', key: 'reviewHintergrund' } as const, null)
const komprimiert = atom({ plugin: 'may-kit-panel', key: 'komprimiert' } as const, false)
const modellwahl = atom({ plugin: 'may-kit-panel', key: 'modellwahl' } as const, null)
const vorher = atom({ plugin: 'may-kit-panel', key: 'vorher' } as const, null)
// The repo's working mode (`.claude/working-mode`, CLAUDE.md §5), null where the repo has none.
const modus = atom({ plugin: 'may-kit-panel', key: 'modus' } as const, null)
// Whether the repo has the release script, and whether a release the Live button sent still runs.
const hatRelease = atom({ plugin: 'may-kit-panel', key: 'hatRelease' } as const, false)
// Whether the repo has the session-lock hook (`.claude/hooks/sperren.mjs`), and whether this machine's
// override file `.claude/sperren.local` switches its heavy-load lock ("schwerlast") off.
const hatSperren = atom({ plugin: 'may-kit-panel', key: 'hatSperren' } as const, false)
const schwerlastAus = atom({ plugin: 'may-kit-panel', key: 'schwerlastAus' } as const, false)
const releaseLaeuft = atom({ plugin: 'may-kit-panel', key: 'releaseLaeuft' } as const, false)
// Whether the "?" button has the explanations open beneath the row (VS Code draws no hover).
const hilfe = atom({ plugin: 'may-kit-panel', key: 'hilfe' } as const, false)
// The language of the panel's texts and orders, read from the `language` setting.
const sprache = atom({ plugin: 'may-kit-panel', key: 'sprache' } as const, 'en')
// Auto mode (2026-11-17): after each turn the panel presses its own buttons. Since 2026-12-05 per chat
// (the person: "pro Session, nicht overall"): written with `lasts`, so a resume and a compaction keep it,
// a new chat starts with it off. The store key "auto" of the machine-wide switch before is read no more.
const auto = atom({ plugin: 'may-kit-panel', key: 'auto' } as const, false)
// Pause (2026-12-05): one switch for every chat on this machine, in the store under PAUSE_KEY; this
// atom is its copy for the row: false, or the kind of pause ("netz" before the internet goes, "konto"
// before an account switch, since 2026-12-09).
const pause = atom({ plugin: 'may-kit-panel', key: 'pause' } as const, false)
const PAUSE_KEY = 'pause'

type Dollar = CoreEngineInterface

/** The panel language for the value of the `language` setting: German → "de", anything else or unset → "en". */
export const spracheAus = (wert: unknown): Sprache =>
  typeof wert === 'string' && /^(german|deutsch|de)\b/i.test(wert.trim()) ? 'de' : 'en'

/** A model's display name in the orders and labels. */
const modellName = (m: Modellwahl['modell']) => (m === 'opus' ? 'Opus' : m === 'fable' ? 'Fable' : 'Sonnet')

// The panel's own texts and the orders it sends, per language. The German side is the wording the
// panel always had; German orders stay character-identical, because projects' CLAUDE.md files
// refer to them ("Review starten", "Release nach production", "Modus schnell").
const DE = {
  modell: 'Modell + Effort',
  zurueck: 'Zurück',
  review: 'Review',
  compact: 'Komprimieren',
  live: 'Live',
  reviewLaeuft: 'Review läuft',
  reviewHintergrund: 'Review im Hintergrund',
  compactLaeuft: 'Komprimiere',
  liveLaeuft: 'Live läuft',
  hilfeZu: '? schließen',
  unterwegs: {
    review: 'Das Review wird schon gestartet',
    compact: 'Es wird schon komprimiert',
    release: 'Der Release wird schon gestartet',
    modus: 'Der Modus wird schon umgestellt',
    modell: 'Das Modell wird schon gewechselt',
    zurueck: 'Das Modell wird schon zurückgestellt',
  },
  arbeitet: 'Claude arbeitet noch, danach nochmal',
  keinReview: 'Kein Review empfohlen',
  keinWechsel: 'Kein Modellwechsel empfohlen',
  nichtsZurueck: 'Nichts zurückzustellen',
  reviewLaeuftNoch: 'Das Review läuft noch',
  reviewErledigt: 'Review als erledigt markiert',
  nichtGesendet: (g: string) => `Nicht gesendet: ${g}`,
  reviewNichtGestartet: (g: string) => `Review nicht gestartet: ${g}`,
  nichtKomprimiert: (g: string) => `Nicht komprimiert: ${g}`,
  effortNichtGesetzt: (effort: string) => `Effort nicht gesetzt: ${effort} bitte per /config`,
  nichtGewechselt: (g: string) => `Modell nicht gewechselt: ${g}`,
  zurueckAuf: (name: string) => `Zurück auf ${name}`,
  nichtZurueckgestellt: (g: string) => `Nicht zurückgestellt: ${g}`,
  // the orders the panel sends
  umsetzen: (plan: string | null, modell: string, effort: string) => `Umsetzen${plan ? ` nach Plan ${plan}` : ''} (jetzt ${modell} ${effort}).`,
  planen: (modell: string, effort: string) => `Planen (jetzt ${modell} ${effort}).`,
  reviewStarten: (shas: string, modell: string, effort: string) =>
    `Review starten: Commits ${shas}, Subagent ${modell}/${effort}. Befunde nach CLAUDE.md §5: Low/Medium in deinen Dateien beheben, testen, committen; Critical/High in den Plan schreiben und eskalieren, auf Opus selbst entscheiden.`,
  reviewStartenParallel: (shas: string, modell: string, effort: string) =>
    `Review starten (parallel): Commits ${shas}, Subagent ${modell}/${effort}, im Hintergrund. Warte nicht darauf, beende die Runde mit einer Zeile. Kommt das Ergebnis: Befunde nach CLAUDE.md §5: Low/Medium in deinen Dateien beheben und getrennt committen; Critical/High in den Plan schreiben und eskalieren, auf Opus selbst entscheiden.`,
  weiter: 'Komprimiert. Weiter mit dem nächsten Abschnitt.',
  release: 'Release nach production',
  modusSchnell: 'Modus schnell',
  modusSorgfaeltig: 'Modus sorgfältig',
  tipp: {
    modellMit: (name: string, compactOffen: boolean, plan: string | null, planung = false) =>
      `Wechselt auf ${name}${compactOffen ? ' (vorher komprimieren)' : ''} und schickt den Auftrag zur ${planung ? 'Planung' : `Umsetzung${plan ? ` nach ${plan}` : ''}`}.`,
    modellOhne: 'Stellt Modell und Effort nach dem letzten „Weiter:“-Hinweis um: /compact (falls genannt), /model, /effort, dann der Auftrag zur Umsetzung.',
    zurueck: (vorher: string | null) => `Stellt Modell und Effort zurück auf ${vorher ?? 'den Stand vor dem ersten Wechsel'}. Schickt keinen Auftrag.`,
    reviewLaeuft: 'Das Review läuft. Ein Klick hakt es von Hand ab.',
    reviewHintergrund: 'Das Review läuft im Hintergrund, die Arbeit geht weiter, Komprimieren ist frei. Ein Klick hakt es von Hand ab.',
    review: 'Schickt „Review starten“ mit den Commits der letzten REVIEW-EMPFEHLUNG: ein Subagent prüft, die Session behebt, testet und committet.',
    compactLaeuft: 'Komprimiert gerade. Ein Klick setzt die Anzeige zurück.',
    compact:
      'Komprimiert den Chat sofort, mit der Anweisung aus dem letzten /compact-Hinweis (sonst ohne). Direkt nach einem solchen Hinweis geht die Arbeit danach von selbst weiter.',
    liveLaeuft: 'Der Release läuft. Ein Klick setzt die Anzeige zurück.',
    live: 'Schickt „Release nach production“ sofort ab: Schema und Functions auf Prod, danach merge.ps1 -Production.',
    blitzAn: 'Schnellmodus an: jede fertige Änderung geht ungefragt und ungeprüft nach Production, für alle Sessions. Klick schaltet aus.',
    blitzAus:
      'Schnellmodus aus (sorgfältig). Klick schaltet ein: dann geht jede fertige Änderung ungefragt und ungeprüft nach Production, für alle Sessions.',
    schwerAn:
      'Schwerlast-Sperre aus, nur auf diesem Rechner (.claude/sperren.local): Typprüfung und volle Tests laufen ohne Warten auf andere Sessions. Klick schaltet die Sperre wieder ein.',
    schwerAus:
      'Schwerlast-Sperre an: Typprüfung und volle Tests laufen nur eine Session zugleich. Klick schaltet sie auf diesem Rechner aus (.claude/sperren.local), sinnvoll bei viel Arbeitsspeicher.',
  },
  schwerToastAus: 'Schwerlast-Sperre aus (nur dieser Rechner)',
  schwerToastAn: 'Schwerlast-Sperre an',
  schwerNichtGeschrieben: (g: string) => `Schwerlast-Sperre nicht umgestellt: ${g}`,
  updateFertig: (n: number, betreff: string) => `may-kit aktualisiert (${n} ${n === 1 ? 'Commit' : 'Commits'}): ${betreff}. Neue Chats nutzen es.`,
  updateInstallerSelbst: 'may-kit wurde geändert: Installer bitte selbst laufen lassen (INSTALL.md).',
  updateInstallerFehler: (g: string) => `may-kit gezogen, der Installer meldet: ${g}`,
  updateWartet: (grund: string) => `may-kit-Update wartet: ${grund}`,
  updateGrund: {
    branch: (b: string) => `der Klon steht auf ${b}, nicht auf main`,
    aenderungen: 'lokale Änderungen im Klon',
    voraus: 'eigene Commits im Klon, noch nicht gepusht',
    pull: (g: string) => `git pull fehlgeschlagen (${g})`,
  },
  hilfeUpdate: 'Updates: Das Panel prüft einmal am Tag auf GitHub und installiert neue Versionen selbst. Neue Chats nutzen sie.',
  auto: 'Auto',
  autoAn: 'Automodus an (dieser Chat)',
  autoAus: 'Automodus aus (dieser Chat)',
  autoNichtGeschrieben: (g: string) => `Automodus nicht umgestellt: ${g}`,
  autoSchritt: {
    modell: (name: string) => `Auto: wechsle auf ${name}`,
    review: 'Auto: starte das Review',
    compact: 'Auto: komprimiere',
    compactWartet: 'Auto: komprimiere, danach wartet der Chat auf deine Antwort',
    eskalation: 'Auto: Eskalation geht ans stärkere Modell',
  },
  autoNicht: (g: string) => `Auto handelt nicht: ${g}`,
  autoGrund: {
    person: 'du hast in die Runde geschrieben',
    schritt: 'ein eigener Schritt läuft noch',
    sperre: 'ein Knopfdruck wird noch übergeben',
    abbruch: 'die Runde endete nicht mit einer Antwort (abgebrochen oder Fehler)',
    leer: 'die Runde endete ohne Schlusstext',
    nichts: 'zu diesem Hinweis gibt es keinen Schritt (etwa Review ohne Commits oder schon gestartet, /clear statt /compact, Eskalation schon auf dem stärkeren Modell)',
  },
  autoPause: {
    frage: 'Auto wartet: Die Antwort stellt dir eine Frage',
    gleich: 'Auto pausiert: Derselbe Modellwechsel wurde zweimal hintereinander empfohlen',
    grenze: (n: number) => `Auto pausiert nach ${n} Schritten ohne dich. Dein nächster Prompt setzt fort.`,
  },
  autoHalt: {
    agenten: 'Auto setzt diesen Schritt aus: Ein Subagent arbeitet noch. Der Knopf bleibt, danach selbst drücken',
    person: 'Auto angehalten: Du hast selbst geschrieben',
    runde: 'Auto angehalten: Eine Nachricht kam dazwischen',
    aus: 'Auto angehalten: ausgeschaltet',
    pause: 'Auto angehalten: Pause',
    review: 'Auto: Dieses Review wurde schon gestartet',
    reviewRunde: 'Auto: Die Review-Runde endete nicht binnen 10 Minuten, nicht komprimiert. Der Knopf bleibt',
  },
  schrittLaeuftNoch: 'Ein Schritt läuft noch, danach nochmal',
  eskalation: (modell: string) => `Eskalation übernehmen: Problem prüfen und neu entscheiden (jetzt ${modell}).`,
  tippAutoAn:
    'Automodus an, nur in diesem Chat: Modellwechsel (nach einer Eskalation auch wieder hoch), Review und Komprimieren laufen nach jeder Antwort von selbst, auf dem Modell der Sitzung. Fragt die Antwort dich etwas, wartet der Modellwechsel; komprimiert wird trotzdem, danach wartet der Chat auf dich. Klick schaltet aus.',
  tippAutoAus:
    'Automodus aus. Klick schaltet ihn für diesen Chat ein: Dann laufen Modellwechsel (nach einer Eskalation auch wieder hoch), Review und Komprimieren nach jeder Antwort von selbst, auf dem Modell der Sitzung.',
  pauseWeiterLabel: '▶ Weiter',
  pauseBefehl:
    'Pause: Ich muss unterbrechen, gleich ist vielleicht das Internet weg. Beginne keinen neuen Schritt. Bring nur die angefangene Änderung in einen sauberen Zustand, committe deine fertigen eigenen Änderungen (`git commit --only`) oder notiere den Stand im Plan, und beende die Runde mit einer Zeile Stand.',
  pauseZeile: 'may-kit: PAUSE ist an. Beginne nichts Neues; sichere höchstens den Stand und beende die Runde mit einer Zeile Stand.',
  pauseAgent: 'may-kit: PAUSE. Keine weiteren Werkzeugaufrufe; melde knapp, was fertig und was offen ist, und beende dich.',
  pauseFortsetzen: 'Pause vorbei. Mach da weiter, wo du aufgehört hast. War ein Review unterbrochen, starte es für die noch nicht geprüften Commits neu.',
  pauseAnToast: 'Pause für alle Chats: laufende Runden kommen zum Halt',
  pauseAusToast: 'Pause aufgehoben',
  pauseWeiter: 'Pause vorbei: dieser Chat macht weiter',
  pauseFrage: 'Pause vorbei: Dieser Chat wartet auf deine Antwort',
  pauseNichtGeschrieben: (g: string) => `Pause nicht umgestellt: ${g}`,
  tippPauseAn:
    'Pause an, für alle Chats auf diesem Rechner: Laufende Runden sichern ihren Stand und halten an, Subagenten hören auf, Auto ruht. Klick hebt die Pause auf; nur die angehaltenen Chats machen dann weiter.',
  tippPauseAus:
    'Pause für alle Chats auf diesem Rechner, etwa bevor das Internet weg ist: Jede laufende Runde sichert ihren Stand und hält am nächsten sicheren Punkt an. Nichts wird hart abgebrochen.',
  // the account-switch pause (2026-12-09): the same mechanics, its own orders
  kontoBefehl:
    'Pause für einen Kontowechsel: Gleich wechselt das Claude-Konto. Dein Thinking aus dieser Session ist danach weg, nur Chat und Dateien bleiben. Beginne keinen neuen Schritt. Bring die angefangene Änderung in einen sauberen Zustand und committe deine fertigen eigenen Änderungen (`git commit --only`). Schreib dann unter der Überschrift „Stand vor Kontowechsel“ in die Plandatei, oder ohne Plandatei als deine Antwort: was erledigt ist, woran du gerade warst, deine Hypothesen mit Begründung, verworfene Wege mit Grund, offene Entscheidungen, den nächsten konkreten Schritt. Beende die Runde mit einer Zeile Stand und dem Ort der Notiz.',
  kontoZeile:
    'may-kit: PAUSE (Kontowechsel) ist an. Beginne nichts Neues; sichere den Stand samt deinen Überlegungen (Notiz „Stand vor Kontowechsel“) und beende die Runde mit einer Zeile Stand.',
  kontoAgent: 'may-kit: PAUSE (Kontowechsel). Keine weiteren Werkzeugaufrufe; melde, was fertig und was offen ist, mit deinen Zwischenergebnissen und ihrer Begründung, und beende dich.',
  kontoFortsetzen:
    'Konto gewechselt, Pause vorbei. Dein früheres Thinking ist weg: Lies zuerst deine Notiz „Stand vor Kontowechsel“ (Plandatei oder deine letzte Antwort), dann mach da weiter. War ein Review unterbrochen, starte es für die noch nicht geprüften Commits neu.',
  kontoAnToast: 'Kontowechsel-Pause: Sessions sichern ihr Thinking. Wenn alle ihre Zeile Stand haben: claude-switch',
  kontoGewechselt: (k: string) => `Konto gewechselt (→ ${k}): Pause aufgehoben`,
  kontoUmgestellt: 'Die Pause gilt jetzt dem Kontowechsel. Angehaltene Chats bekommen keinen neuen Auftrag; nach claude-switch lesen sie ihre letzte Antwort',
  kontoNichtLesbar: 'Kontowechsel-Pause an, aber die Kontodatei ist nicht lesbar: Pause nach claude-switch bitte von Hand aufheben',
  tippKonto:
    'Pause vor einem Kontowechsel, für alle Chats auf diesem Rechner: Jede laufende Runde sichert Stand und Überlegungen in einer Notiz und hält an. Sobald claude-switch das Konto gewechselt hat, geht es von selbst weiter.',
  tippKontoAn: 'Wartet auf claude-switch. Klick hebt die Pause von Hand auf.',
}

const EN: typeof DE = {
  modell: 'Model + Effort',
  zurueck: 'Back',
  review: 'Review',
  compact: 'Compact',
  live: 'Live',
  reviewLaeuft: 'Review running',
  reviewHintergrund: 'Review in background',
  compactLaeuft: 'Compacting',
  liveLaeuft: 'Live running',
  hilfeZu: '? close',
  unterwegs: {
    review: 'The review is already starting',
    compact: 'Already compacting',
    release: 'The release is already starting',
    modus: 'The mode is already being switched',
    modell: 'The model is already being switched',
    zurueck: 'The model is already being restored',
  },
  arbeitet: 'Claude is still working, try again afterwards',
  keinReview: 'No review recommended',
  keinWechsel: 'No model switch recommended',
  nichtsZurueck: 'Nothing to restore',
  reviewLaeuftNoch: 'The review is still running',
  reviewErledigt: 'Review marked as done',
  nichtGesendet: (g: string) => `Not sent: ${g}`,
  reviewNichtGestartet: (g: string) => `Review not started: ${g}`,
  nichtKomprimiert: (g: string) => `Not compacted: ${g}`,
  effortNichtGesetzt: (effort: string) => `Effort not set: ${effort}, please use /config`,
  nichtGewechselt: (g: string) => `Model not switched: ${g}`,
  zurueckAuf: (name: string) => `Back to ${name}`,
  nichtZurueckgestellt: (g: string) => `Not restored: ${g}`,
  umsetzen: (plan: string | null, modell: string, effort: string) => `Implement${plan ? ` per plan ${plan}` : ''} (now ${modell} ${effort}).`,
  planen: (modell: string, effort: string) => `Plan the task (now ${modell} ${effort}).`,
  reviewStarten: (shas: string, modell: string, effort: string) =>
    `Start review: commits ${shas}, subagent ${modell}/${effort}. Findings per CLAUDE.md §5: fix Low/Medium in your files, test, commit; write Critical/High into the plan and escalate, on Opus decide yourself.`,
  reviewStartenParallel: (shas: string, modell: string, effort: string) =>
    `Start review (parallel): commits ${shas}, subagent ${modell}/${effort}, in the background. Do not wait for it, end the turn with one line. When the result comes: findings per CLAUDE.md §5: fix Low/Medium in your files and commit them separately; write Critical/High into the plan and escalate, on Opus decide yourself.`,
  weiter: 'Compacted. Continue with the next section.',
  release: 'Release to production',
  modusSchnell: 'Mode fast',
  modusSorgfaeltig: 'Mode careful',
  tipp: {
    modellMit: (name: string, compactOffen: boolean, plan: string | null, planung = false) =>
      `Switches to ${name}${compactOffen ? ' (compacting first)' : ''} and sends the order to ${planung ? 'plan' : `carry out the task${plan ? ` per ${plan}` : ''}`}.`,
    modellOhne: 'Switches model and effort after the last “Next:” hint: /compact (if named), /model, /effort, then the order to carry out the task.',
    zurueck: (vorher: string | null) => `Restores model and effort to ${vorher ?? 'the state before the first switch'}. Sends no order.`,
    reviewLaeuft: 'The review is running. A click ticks it off by hand.',
    reviewHintergrund: 'The review runs in the background, the work goes on, compacting is free. A click ticks it off by hand.',
    review: 'Sends “Start review” with the commits of the last REVIEW RECOMMENDATION: a subagent reviews, the session fixes, tests and commits.',
    compactLaeuft: 'Compacting now. A click resets the indicator.',
    compact:
      'Compacts the chat at once, with the instructions from the last /compact hint (none otherwise). Right after such a hint the work then goes on by itself.',
    liveLaeuft: 'The release is running. A click resets the indicator.',
    live: 'Sends “Release to production” at once; the project’s CLAUDE.md defines what that means.',
    blitzAn: 'Fast mode on: every finished change goes to production unasked and unchecked, for all sessions. Click switches it off.',
    blitzAus: 'Fast mode off (careful). Click switches it on: every finished change then goes to production unasked and unchecked, for all sessions.',
    schwerAn:
      'Heavy-load lock off, on this machine only (.claude/sperren.local): type check and full tests run without waiting for other sessions. Click switches the lock back on.',
    schwerAus:
      'Heavy-load lock on: type check and full tests run one session at a time. Click switches it off on this machine (.claude/sperren.local), sensible with plenty of memory.',
  },
  schwerToastAus: 'Heavy-load lock off (this machine only)',
  schwerToastAn: 'Heavy-load lock on',
  schwerNichtGeschrieben: (g: string) => `Heavy-load lock not switched: ${g}`,
  updateFertig: (n: number, betreff: string) => `may-kit updated (${n} ${n === 1 ? 'commit' : 'commits'}): ${betreff}. New chats use it.`,
  updateInstallerSelbst: 'may-kit changed: please run the installer yourself (INSTALL.md).',
  updateInstallerFehler: (g: string) => `may-kit pulled, the installer reports: ${g}`,
  updateWartet: (grund: string) => `may-kit update waiting: ${grund}`,
  updateGrund: {
    branch: (b: string) => `the clone is on ${b}, not on main`,
    aenderungen: 'local changes in the clone',
    voraus: 'commits of its own in the clone, not pushed yet',
    pull: (g: string) => `git pull failed (${g})`,
  },
  hilfeUpdate: 'Updates: once a day the panel checks GitHub and installs new versions by itself. New chats use them.',
  auto: 'Auto',
  autoAn: 'Auto mode on (this chat)',
  autoAus: 'Auto mode off (this chat)',
  autoNichtGeschrieben: (g: string) => `Auto mode not switched: ${g}`,
  autoSchritt: {
    modell: (name: string) => `Auto: switching to ${name}`,
    review: 'Auto: starting the review',
    compact: 'Auto: compacting',
    compactWartet: 'Auto: compacting, then the chat waits for your answer',
    eskalation: 'Auto: the escalation goes to the stronger model',
  },
  autoNicht: (g: string) => `Auto does not act: ${g}`,
  autoGrund: {
    person: 'you wrote into the turn',
    schritt: 'a step of its own is still running',
    sperre: 'a button press is still handing over',
    abbruch: 'the turn did not end with an answer (interrupted or an error)',
    leer: 'the turn ended without closing text',
    nichts: 'this hint leads to no step (e.g. a review without commits or already started, /clear instead of /compact, an escalation already on the stronger model)',
  },
  autoPause: {
    frage: 'Auto waits: the answer asks you a question',
    gleich: 'Auto paused: the same model switch was recommended twice in a row',
    grenze: (n: number) => `Auto paused after ${n} steps without you. Your next prompt resumes it.`,
  },
  autoHalt: {
    agenten: 'Auto skips this step: a subagent is still at work. The button stays, press it afterwards',
    person: 'Auto stopped: you wrote yourself',
    runde: 'Auto stopped: a message came in between',
    aus: 'Auto stopped: switched off',
    pause: 'Auto stopped: pause',
    review: 'Auto: this review was already started',
    reviewRunde: 'Auto: the review turn did not end within 10 minutes, nothing compacted. The button stays',
  },
  schrittLaeuftNoch: 'A step is still running, try again afterwards',
  eskalation: (modell: string) => `Take over the escalation: check the problem and decide anew (now ${modell}).`,
  tippAutoAn:
    'Auto mode on, in this chat only: model switches (and back up after an escalation), review and compaction run by themselves after each answer, on the model the chat has. When the answer asks you something, the switch waits; compaction still runs, and the chat then waits for you. Click switches it off.',
  tippAutoAus:
    'Auto mode off. Click switches it on for this chat: model switches (and back up after an escalation), review and compaction then run by themselves after each answer, on the model the chat has.',
  pauseWeiterLabel: '▶ Resume',
  pauseBefehl:
    'Pause: I have to break off, the internet may be gone shortly. Start no new step. Only bring the change under way into a clean state, commit your own finished changes (`git commit --only`) or note the state in the plan, and end the turn with one line of state.',
  pauseZeile: 'may-kit: PAUSE is on. Start nothing new; at most secure the state and end the turn with one line of state.',
  pauseAgent: 'may-kit: PAUSE. No further tool calls; report briefly what is done and what is open, and finish.',
  pauseFortsetzen: 'Pause over. Carry on where you left off. If a review was cut off, start it again for the commits not yet reviewed.',
  pauseAnToast: 'Pause for every chat: running turns come to a halt',
  pauseAusToast: 'Pause lifted',
  pauseWeiter: 'Pause over: this chat carries on',
  pauseFrage: 'Pause over: this chat waits for your answer',
  pauseNichtGeschrieben: (g: string) => `Pause not switched: ${g}`,
  tippPauseAn:
    'Pause on, for every chat on this machine: running turns secure their state and stop, subagents finish, auto mode rests. Click lifts the pause; only the chats it stopped then carry on.',
  tippPauseAus:
    'Pause for every chat on this machine, e.g. before the internet goes: each running turn secures its state and stops at the next safe point. Nothing is cut off hard.',
  kontoBefehl:
    'Pause for an account switch: the Claude account changes shortly. Your thinking from this session is gone afterwards; only the chat and the files stay. Start no new step. Bring the change under way into a clean state and commit your own finished changes (`git commit --only`). Then write under the heading "State before account switch" into the plan file, or without a plan file as your answer: what is done, what you were at, your hypotheses with their reasons, discarded paths with the reason, open decisions, the next concrete step. End the turn with one line of state and where the note is.',
  kontoZeile:
    'may-kit: PAUSE (account switch) is on. Start nothing new; secure the state together with your reasoning (note "State before account switch") and end the turn with one line of state.',
  kontoAgent: 'may-kit: PAUSE (account switch). No further tool calls; report what is done and what is open, with your intermediate results and their reasons, and finish.',
  kontoFortsetzen:
    'Account switched, pause over. Your earlier thinking is gone: first read your note "State before account switch" (plan file or your last answer), then carry on from there. If a review was cut off, start it again for the commits not yet reviewed.',
  kontoAnToast: 'Account-switch pause: sessions secure their thinking. Once each has its line of state: claude-switch',
  kontoGewechselt: (k: string) => `Account switched (→ ${k}): pause lifted`,
  kontoUmgestellt: 'The pause is now for an account switch. Chats already stopped get no new order; after claude-switch they read their last answer',
  kontoNichtLesbar: 'Account-switch pause on, but the account file is not readable: please lift the pause by hand after claude-switch',
  tippKonto:
    'Pause before an account switch, for every chat on this machine: each running turn secures its state and reasoning in a note and stops. Once claude-switch has switched the account, the chats carry on by themselves.',
  tippKontoAn: 'Waiting for claude-switch. A click lifts the pause by hand.',
}

const TEXTE: Record<Sprache, typeof DE> = { de: DE, en: EN }

// Set from the press until the action has handed over (review: the prompt accepted; compact: the
// compaction finished). A second press inside that window would send a second review order or a
// second /compact; the stored state only redraws after the press, so it cannot guard this.
// A module variable on purpose (a reload starts it over), and it lapses after SPERRE_MS: a
// compaction or command that never comes back must not lock the buttons for good.
const SPERRE_MS = 30_000
// A double click's second press, for the tick-off on the spinner; longer, it would block the
// way out exactly when an action hangs.
const DOPPELKLICK_MS = 1_500
type Sperre = { art: 'review' | 'compact' | 'release' | 'modus' | 'modell' | 'zurueck'; seit: number }
let unterwegs: Sperre | null = null
/** The action still handing over, or null once none is or the lock has lapsed. */
const sperre = () => (unterwegs && Date.now() - unterwegs.seit < SPERRE_MS ? unterwegs.art : null)
/** Whether a press on this action's spinner is the second press of the click that started it. */
const doppelklick = (art: Sperre['art']) => unterwegs?.art === art && Date.now() - unterwegs.seit < DOPPELKLICK_MS
const sperren = (art: Sperre['art']): Sperre => (unterwegs = { art, seit: Date.now() })
/** Frees the lock only if it is still this action's: a late finally must not free a newer one. */
const freigeben = (s: Sperre) => {
  if (unterwegs === s) unterwegs = null
}

/** A short name for a model id or alias: `claude-opus-5-5` → `Opus`. */
export function modellKurz(modell: string): string {
  const m = modell.match(/opus|sonnet|haiku|fable/i)?.[0]
  return m ? m[0].toUpperCase() + m.slice(1).toLowerCase() : modell
}

/** Up and down between models: Opus and Fable above Sonnet above Haiku, an unknown name lowest. */
export function modellRang(modell: string): number {
  return ({ Opus: 3, Fable: 3, Sonnet: 2, Haiku: 1 } as Record<string, number>)[modellKurz(modell)] ?? 0
}

/** The model switch of a "**Next:**" hint (CLAUDE.md §3; the former "**Weiter:**" counts too), or null when the answer has none. */
export function modellAus(antwort: string): Modellwahl | null {
  const zeile = antwort.match(/\*\*(?:Weiter|Next):\*\*([^\n]*)/)?.[1]
  if (!zeile) return null
  const m = zeile.match(/\/model`?\s*(?:→|->)\s*(Opus|Sonnet|Fable)\b/i)
  if (!m) return null
  const e = zeile.match(/Effort\s+(low|medium|high|xhigh)\b/i)
  const compactBefehl = /\/compact\b/.test(zeile) ? compactAus(antwort) ?? '/compact' : null
  const plan = antwort.match(/^[ \t]*Plan:\s*`?([^`\s·]+)`?/m)?.[1] ?? null
  return {
    modell: m[1].toLowerCase() as Modellwahl['modell'],
    effort: (e?.[1]?.toLowerCase() ?? 'high') as Modellwahl['effort'],
    compactBefehl,
    compactOffen: compactBefehl !== null,
    plan,
    // only the hint's own block, and only the marker alone on its line ("Phase: planning done" is prose)
    planung: /^[ \t]*Phase:[ \t]*planning[ \t]*$/im.test(antwort.slice(antwort.search(/\*\*(?:Weiter|Next):\*\*/))),
  }
}

/** The order sent once the model is switched: plan the task (line `Phase: planning`), else carry it out, by the plan when there is one. */
export const umsetzBefehl = (w: Modellwahl, sprache: Sprache = 'en') =>
  w.planung ? TEXTE[sprache].planen(modellName(w.modell), w.effort) : TEXTE[sprache].umsetzen(w.plan, modellName(w.modell), w.effort)

/**
 * Next pending switch after an answer. The same hint read again (a turn after its compaction)
 * keeps the stored one: its compaction already ran and must not run a second time.
 */
export function wahlNachAntwort(alt: Modellwahl | null, antwort: string): Modellwahl | null {
  const neu = modellAus(antwort)
  if (!neu) return alt
  if (alt && alt.modell === neu.modell && alt.effort === neu.effort && alt.compactBefehl === neu.compactBefehl && alt.plan === neu.plan && !!alt.planung === neu.planung) return alt
  return neu
}

/** Whether a submitted prompt keeps a pending model switch: the steps of the switch itself. */
const gehoertZumWechsel = (befehl?: string) => befehl === 'compact' || befehl === 'model' || befehl === 'effort'

/** What a REVIEW RECOMMENDATION (or the former REVIEW-EMPFEHLUNG) asks for; null without one or without commits. */
export type ReviewInfo = { shas: string[]; modell: string; effort: string; parallel: boolean }

/** The REVIEW RECOMMENDATION block: from its marker up to the closing fence or the first blank line. */
const reviewBlock = (antwort: string) => {
  const ab = antwort.slice(Math.max(0, antwort.search(/REVIEW RECOMMENDATION|REVIEW-EMPFEHLUNG/)))
  return ab.split(/```|\r?\n[ \t]*\r?\n/)[0] ?? ''
}

export function reviewInfo(antwort: string): ReviewInfo | null {
  if (!/REVIEW RECOMMENDATION|REVIEW-EMPFEHLUNG/.test(antwort) || !/(?:Opus review recommended|Opus-Review empfohlen):\s*(?:Yes|Ja)/i.test(antwort)) return null
  const zeile = antwort.match(/Commits:\s*([^\n]*)/)?.[1] ?? ''
  const shas = zeile.match(/\b[0-9a-f]{7,40}\b/g) ?? []
  if (shas.length === 0) return null
  const m = antwort.match(/(?:Model|Modell)\s*\/\s*Effort:\s*(Opus|Sonnet)\s*\/\s*(low|medium|high|xhigh)\b/i)
  return {
    shas,
    modell: m?.[1] ?? 'Opus',
    effort: (m?.[2] ?? 'high').toLowerCase(),
    // 2026-12-09: the next stage goes on while the review runs; without the field, No. Read in the block
    // alone (up to its fence or a blank line): a "Parallel:" line elsewhere is prose
    parallel: /^[ \t]*-?[ \t]*Parallel:[ \t]*(?:Yes|Ja)\b/im.test(reviewBlock(antwort)),
  }
}

/** The "Start review" order for a REVIEW RECOMMENDATION, only when it names commits; with "Parallel: Yes" the order to run it in the background. */
export function reviewAus(antwort: string, sprache: Sprache = 'en'): string | null {
  const r = reviewInfo(antwort)
  if (!r) return null
  return (r.parallel ? TEXTE[sprache].reviewStartenParallel : TEXTE[sprache].reviewStarten)(r.shas.join(' '), r.modell, r.effort)
}

/** Whether a submitted prompt starts a review in the background (in either panel language). */
export const startetParallelReview = (text: string) => /^\s*(?:Review starten|Start review) \(parallel\)/i.test(text)

/** The order the Live button sends: the release procedure of the repo's CLAUDE.md. */
export const releaseBefehl = (sprache: Sprache = 'en') => TEXTE[sprache].release

/** Whether a submitted prompt starts a release to production (in either panel language). */
export const startetRelease = (text: string) => /^\s*(?:Release nach production|Release to production)\b/i.test(text)

/** The mode in `.claude/working-mode` (or the former `.claude/arbeitsmodus`); anything but `fast`/`schnell` counts as careful. */
export const modusAus = (text: string): 'schnell' | 'sorgfaeltig' => (['schnell', 'fast'].includes(text.trim()) ? 'schnell' : 'sorgfaeltig')

/** The order the lightning button sends to switch the mode (CLAUDE.md: the session writes and commits it). */
export const modusBefehl = (jetzt: 'schnell' | 'sorgfaeltig' | null, sprache: Sprache = 'en') =>
  jetzt === 'schnell' ? TEXTE[sprache].modusSorgfaeltig : TEXTE[sprache].modusSchnell

/** The areas listed in the "ohne:" line of a lock switch file (`.claude/sperren` or `.claude/sperren.local`). */
const ohneListe = (text: string): string[] => ((text.match(/^[ \t]*ohne:[ \t]*(.*)$/im) || [])[1] || '').split(/[\s,]+/).filter(Boolean)

/** Whether the machine's override file switches the heavy-load lock off: first word "aus", or "schwerlast" in its "ohne:" line. */
export const schwerlastAusAus = (text: string): boolean => /^\s*aus\b/i.test(text) || ohneListe(text).includes('schwerlast')

/**
 * The override file's text after the heavy-load button was pressed. Only "schwerlast" (and an "aus"
 * line, which switches every area off) is touched; other areas in "ohne:" and other lines stay.
 */
export function schwerlastUmschalten(text: string): string {
  const warAus = schwerlastAusAus(text)
  const zeilen = text.split(/\r?\n/).filter(z => !/^\s*aus\b/i.test(z))
  const liste = ohneListe(zeilen.join('\n')).filter(b => b !== 'schwerlast')
  if (!warAus) liste.push('schwerlast')
  const uebrig = zeilen.filter(z => z.trim() !== '' && !/^[ \t]*ohne:/i.test(z))
  const aus = liste.length > 0 ? [`ohne: ${liste.join(', ')}`] : []
  const alle = [...uebrig, ...aus]
  return alle.length > 0 ? `${alle.join('\n')}\n` : ''
}

/** Whether a submitted prompt starts the review (in either panel language). */
export const startetReview = (text: string, befehl?: string) =>
  befehl === 'code-review' || /^\s*(?:Review starten|Start review)\b/i.test(text)

/** The `/compact …` line of a compact hint (a line of its own, as §3a prescribes), or null. */
export function compactAus(antwort: string): string | null {
  if (!/Compact now|Jetzt komprimieren|\*\*(?:Weiter|Next):\*\*/.test(antwort)) return null
  return antwort.match(/^[ \t]*(\/compact\b[^\n]*)$/m)?.[1]?.trim() ?? null
}

/** The instructions of a `/compact …` line, what `$.session.compact` takes; undefined when there are none. */
export function compactAnweisung(befehl: string | null): string | undefined {
  const rest = (befehl ?? '').replace(/^\s*\/compact\b/, '').trim()
  return rest || undefined
}

/**
 * Whether the Compact button sends the order to go on once its compaction stands (2026-11-10: the
 * person had to write "compacted" by hand each time). Only when the last answer itself carries the
 * compact hint: a hint from turns ago names a goal the conversation has left behind. And never while
 * a model switch is pending: going on is then the "Model + Effort" button's part, on the right model.
 */
export const gehtWeiter = (antwort: string, wechselOffen: boolean) =>
  compactAus(antwort) !== null && !wechselOffen && modellAus(antwort) === null

/** The order the Compact button sends after its compaction. */
export const weiterBefehl = (sprache: Sprache = 'en') => TEXTE[sprache].weiter

/** Whether an answer reports the review's result (the table "Finding | Result", or "Befund | Ergebnis", §5 step 3). */
const meldetReview = (antwort: string) => /\|\s*(?:Finding|Befund)\s*\|\s*(?:Result|Ergebnis)\s*\|/.test(antwort)

/**
 * Next state after an answer; `alt` is the state before it. `agentenLaufen`: a subagent of the
 * main loop is still at work (the review's reviewer runs in the background past the turn).
 * `sprache` is the language of the review order a recommendation turns into.
 *
 * A review with "Parallel: Yes" never enters `review-laeuft`: its start moves the row on to the compaction
 * (reviewAbschicken) and its spinner comes from `reviewHintergrund`. Its result table, arriving later, is no
 * cut point: with no review running in the row's phase it changes nothing below, only a compact hint of its
 * own answer does.
 */
export function nachAntwort(alt: Hinweis | null, antwort: string, agentenLaufen = false, sprache: Sprache = 'en'): Hinweis | null {
  const review = reviewAus(antwort, sprache)
  const compact = compactAus(antwort)
  // A review recommendation always comes first, even if the same answer also offers /compact.
  if (review) {
    const h: Hinweis = { phase: 'review', reviewBefehl: review, compactBefehl: compact, reviewErledigt: false }
    return reviewInfo(antwort)?.parallel ? { ...h, parallel: true } : h
  }
  const laeuft = alt?.phase === 'review-laeuft'
  if (compact || (laeuft && meldetReview(antwort))) {
    if (alt?.phase === 'review') return { ...alt, compactBefehl: compact ?? alt.compactBefehl }
    const erledigt = laeuft || alt?.reviewErledigt === true
    return { phase: 'compact', reviewBefehl: alt?.reviewBefehl ?? null, compactBefehl: compact ?? alt?.compactBefehl ?? null, reviewErledigt: erledigt }
  }
  // 2026-11-03: a review that ended without a result table (refused, no commits found, answered
  // otherwise) kept the spinner for good. With no subagent left at work, nothing runs any more:
  // the row goes neutral rather than claiming a finished review.
  if (laeuft && !agentenLaufen) return null
  return alt
}

// ---------- Auto mode (2026-11-17) ----------
// The rules for Claude stay as they are (CLAUDE.md §3, §3a, §5): the answer still ends with its hint.
// With auto mode on, the panel acts on the hint itself instead of highlighting a button. What the
// person decides stays with the person: plan approval, a question in the answer, the release.

const HINWEISZEILE = /^\*\*(?:Compact now|Jetzt komprimieren|Next|Weiter|Model|Modell):\*\*|^Plan:|^Phase:[ \t]*planning[ \t]*$/
// a question mark that ends a sentence: behind it a blank, a closing mark or the line's end ("?.", "?x=1" are code)
const FRAGT = /\?(?=[\s"'“”’«»‹›)\]*_|<]|$)/
const ohneCode = (z: string) => z.replace(/`[^`]*`/g, '')

/**
 * Whether an answer asks the person something: a question mark that ends a sentence, anywhere in it,
 * be it prose, a list, a table or a quote. Code is none (the /compact command, the review block, inline
 * code), nor are the hint lines. An "**Open:**" point that merely notes what is pending (a device test)
 * asks nothing: §3a lets the compaction go on.
 *
 * Wide on purpose (review 2026-11-19): a question read as none makes auto mode compact and send the
 * order to go on over the person's head; a rhetorical question read as one only holds a step back,
 * with a toast and the button still there. Where in the answer the question stands is no measure: it
 * came as a bullet under "Open", as a numbered list, before a table of options, three lines from the end.
 */
export function offeneFrage(antwort: string): boolean {
  return antwort
    .replace(/```[\s\S]*?```/g, '')
    .split(/\r?\n/)
    .map(z => z.trim())
    .some(z => !HINWEISZEILE.test(z) && FRAGT.test(ohneCode(z)))
}

/** Whether an answer is the executing model's escalation (CLAUDE.md §4). */
export const eskaliert = (antwort: string) => /OPUS ESCALATION RECOMMENDED|OPUS-ESKALATION EMPFOHLEN/.test(antwort)

export type AutoSchritt =
  | { art: 'modell'; wahl: Modellwahl }
  | { art: 'zurueck'; auf: Vorher }
  | { art: 'eskalation'; auf: Vorher }
  | { art: 'review'; stand: Hinweis; befehl: string }
  | { art: 'compact'; befehl: string; weiter: boolean }

/**
 * What a turn's end looks like to auto mode: the answer, the row's state before and after it, the
 * switch it recommends, the model from before the first switch, and whether a subagent still works.
 */
export type AutoLage = {
  antwort: string
  /** The turn's closing text, when the hint stood in a message before it: a question there counts too. */
  schluss?: string
  alt: Hinweis | null
  neu: Hinweis | null
  wahl: Modellwahl | null
  vorher: Vorher | null
  /** A subagent of the main loop still works, other than a review in the background (that one holds nothing up). */
  agentenLaufen: boolean
}

/** Why a step was held back: the answer asks the person something, or a subagent still works. */
export type AutoWartet = null | 'frage' | 'agenten'

/**
 * The steps auto mode takes after an answer, in order; `wartet` says why one was held back. Only hints
 * of this very answer count: the row keeps a hint for turns, and acting on a kept one would repeat a
 * step with every answer that follows. A step held back is therefore not made up for later: the turn a
 * finished subagent starts no longer carries the hint. The toast says so, and the button stays.
 *
 * A "**Next:**" hint is carried out (compact, model, effort, order). The way back up to the model from
 * before the first switch is taken only for an escalation (§4), ahead of its order. A review
 * recommendation and a compact hint no longer take the work up (2026-12-10, plan token-und-antwortstil):
 * review and compaction run on the model the session has, since a switch rebuilds the whole context in the
 * cache and Opus then fixes what Sonnet could. A question stops the switch (plan approval is the person's),
 * not the review and not the escalation.
 * Since 2026-12-05 it no longer stops the compaction, only the order to go on after it: §3a lets a
 * question and the compact hint stand together, and what the review of 2026-11-19 feared was the order
 * "go on" over the person's head. The chat then waits for the answer, on a compacted context.
 */
export function autoSchritte(l: AutoLage): { schritte: AutoSchritt[]; wartet: AutoWartet } {
  const frage = offeneFrage(l.antwort) || (l.schluss !== undefined && offeneFrage(l.schluss))
  // an escalation decides, not a Next hint beside it: that would send "implement per plan" (review 2026-12-10, M1)
  if (l.wahl && modellAus(l.antwort) && !eskaliert(l.antwort)) {
    if (frage) return { schritte: [], wartet: 'frage' }
    // its result would come in after the compaction, on the other model
    if (l.agentenLaufen) return { schritte: [], wartet: 'agenten' }
    return { schritte: [{ art: 'modell', wahl: l.wahl }], wartet: null }
  }

  const review = l.neu?.phase === 'review' && l.neu.reviewBefehl && l.alt?.phase !== 'review-laeuft' && reviewAus(l.antwort) !== null ? l.neu : null
  // the answer's own compact hint, or the one that stood beside the review whose result just came in
  const befehl = compactAus(l.antwort) ?? (l.alt?.phase === 'review-laeuft' ? l.neu?.compactBefehl ?? null : null)
  const compact = l.neu?.phase === 'compact' ? befehl : null
  const eskalation = eskaliert(l.antwort)

  const schritte: AutoSchritt[] = []
  // while a subagent of the turn still works, its result comes in on this model: no way up yet
  const hoch = l.vorher !== null && !l.agentenLaufen && eskalation ? l.vorher : null
  if (hoch) schritte.push({ art: 'zurueck', auf: hoch })
  if (eskalation) {
    // on the stronger model already there is nobody to hand it to: the person decides
    if (hoch) schritte.push({ art: 'eskalation', auf: hoch })
    // held back by a working subagent: said, not passed over in silence
    return { schritte, wartet: l.vorher !== null && l.agentenLaufen ? 'agenten' : null }
  }
  if (review?.reviewBefehl) {
    schritte.push({ art: 'review', stand: review, befehl: review.reviewBefehl })
    // a review in the background (2026-12-09) stands in nothing's way: the compaction of the same answer
    // follows in the same chain, once the review's own turn has ended. Another subagent at work holds it
    // back, as without "Parallel" (review 2026-12-09, M2); the chain asks again after the review's turn.
    if (review.parallel && review.compactBefehl) {
      if (l.agentenLaufen) return { schritte, wartet: 'agenten' }
      schritte.push({ art: 'compact', befehl: review.compactBefehl, weiter: !frage })
    }
    return { schritte, wartet: null }
  }
  if (compact !== null) {
    if (l.agentenLaufen) return { schritte, wartet: 'agenten' }
    schritte.push({ art: 'compact', befehl: compact, weiter: !frage })
  }
  return { schritte, wartet: null }
}

/** The kind of hint auto mode acts on that an answer carries, or null: what the protocol records. */
export type HinweisArt = 'review' | 'compact' | 'next' | 'eskalation'

export function hinweisArt(antwort: string): HinweisArt | null {
  if (eskaliert(antwort)) return 'eskalation'
  if (modellAus(antwort)) return 'next'
  if (/REVIEW RECOMMENDATION|REVIEW-EMPFEHLUNG/.test(antwort) && /(?:Opus review recommended|Opus-Review empfohlen):\s*(?:Yes|Ja)/i.test(antwort)) return 'review'
  if (/Compact now|Jetzt komprimieren/.test(antwort)) return 'compact'
  return null
}

/**
 * Why auto mode did or did not act at a turn's end that carried a hint (2026-12-05: "it does not always
 * take hold", on the laptop, cause not evidenced). `ok`: a chain started; `frage`, `agenten`: a step held
 * back, with its toast; `pause`: the pause holds it; the rest used to pass in silence.
 */
export type AutoGrund = 'ok' | 'frage' | 'agenten' | 'pause' | 'person' | 'schritt' | 'sperre' | 'abbruch' | 'leer' | 'nichts'

/** The reasons that passed without a word before 2026-12-05: now they get a toast. */
type StillerGrund = keyof typeof DE.autoGrund
const istStill = (g: AutoGrund): g is StillerGrund => Object.prototype.hasOwnProperty.call(DE.autoGrund, g)

export type AutoEintrag = { at: number; sitzung: string; art: HinweisArt; grund: AutoGrund; version: string }
const PROTOKOLL_KEY = 'autoProtokoll'
export const PROTOKOLL_MAX = 50

/** The protocol with one entry more, the oldest dropped past PROTOKOLL_MAX; anything unreadable starts it over. */
export function protokollNeu(alt: unknown, eintrag: AutoEintrag): AutoEintrag[] {
  const liste = Array.isArray(alt) ? (alt.filter(x => typeof x === 'object' && x !== null) as AutoEintrag[]) : []
  return [...liste, eintrag].slice(-PROTOKOLL_MAX)
}

/** Whether a submitted prompt is the person's own: typed, sent from a phone, from Slack or by the host, not a plugin's or a notification. */
export const vonPerson = (e: { isMeta?: boolean; origin?: { kind: string } }) =>
  !e.isMeta && (e.origin === undefined || ['composer', 'bridge', 'sdk', 'unclassified', 'slack-ping'].includes(e.origin.kind))

// Local commands with which the person takes the session's course into their own hands. Any other
// local command (/cost, /context, /status) only looks: it stops no chain and spends no turn's end.
const EINGRIFF = new Set(['clear', 'compact', 'effort', 'fast', 'model', 'resume', 'rewind'])

/**
 * What a submitted prompt is to a chain of auto mode: the person stepping in, another source's message
 * (a notification, a peer, a schedule: its turn's answer wants reading before anything goes on), or
 * nothing (the panel's own orders and commands, a local command that only looks).
 */
export function eingriff(e: { isMeta?: boolean; origin?: { kind: string; name?: string }; command?: { name: string } }): 'person' | 'andere' | null {
  if (vonPerson(e)) return e.command && LOKALE_BEFEHLE.has(e.command.name) && !EINGRIFF.has(e.command.name) ? null : 'person'
  return e.origin?.kind === 'plugin' && e.origin.name === 'may-kit-panel' ? null : 'andere'
}

/** Reads the panel language, the repo's mode and its release script into the atoms; at session start and after each turn. */
async function umgebungLesen($: Dollar) {
  // A read by key answers the key's value; a host that answers the whole settings object (the test
  // kit does) is read the same way.
  const sp = await $.settings.read({ key: 'language' }).then(
    wert => spracheAus(typeof wert === 'object' && wert !== null ? (wert as { language?: unknown }).language : wert),
    () => 'en' as Sprache,
  )
  // `.claude/working-mode` first; projects that predate it keep `.claude/arbeitsmodus`
  const m = await $.fs
    .read('.claude/working-mode')
    .then(
      t => modusAus(String(t)),
      () => $.fs.read('.claude/arbeitsmodus').then(t => modusAus(String(t)), () => null),
    )
  const r = await $.fs.exists('scripts/merge.ps1').catch(() => false)
  const hs = await $.fs.exists('.claude/hooks/sperren.mjs').catch(() => false)
  const sa = await $.fs.read('.claude/sperren.local').then(t => schwerlastAusAus(String(t)), () => false)
  if ((await read($, hatSperren)) !== hs) await update($, hatSperren, () => hs).catch(() => undefined)
  if ((await read($, schwerlastAus)) !== sa) await update($, schwerlastAus, () => sa).catch(() => undefined)
  if ((await read($, sprache)) !== sp) await update($, sprache, () => sp).catch(() => undefined)
  if ((await read($, modus)) !== m) await update($, modus, () => m).catch(() => undefined)
  if ((await read($, hatRelease)) !== r) await update($, hatRelease, () => r).catch(() => undefined)
}

// Live and lightning: the order goes out as the person's own prompt, like the review's. The
// session runs it by the repo's CLAUDE.md (release procedure, mode switch with commit).
async function befehlSenden($: Dollar, text: string, s: Sperre, istRelease = false, spr: Sprache = 'en') {
  const t = TEXTE[spr]
  try {
    if (istRelease) await update($, releaseLaeuft, () => true).catch(() => undefined)
    const r = await $.prompt.submit({ text, asUser: true })
    if (r.drop !== undefined) {
      if (istRelease) await update($, releaseLaeuft, () => false).catch(() => undefined)
      $.ui.toast(t.nichtGesendet(r.drop))
    }
  } catch (err) {
    if (istRelease) await update($, releaseLaeuft, () => false).catch(() => undefined)
    $.ui.toast(t.nichtGesendet(err instanceof Error ? err.message : String(err)))
  } finally {
    freigeben(s)
  }
}

/** The ids of the subagents the main loop started that are still at work. */
async function laufendeAgenten($: Dollar): Promise<string[]> {
  const agenten = await $.agent.list().catch(() => [])
  return agenten.filter(a => a.parentId === undefined && (a.status === 'pending' || a.status === 'running' || a.status === 'waiting')).map(a => a.id)
}

/** Whether a subagent the main loop started is still at work. */
async function agentenLaufen($: Dollar): Promise<boolean> {
  return (await laufendeAgenten($)).length > 0
}

/**
 * The review in the background once its own turn has ended: the reviewer is what that turn started, the
 * agents running now that did not run when the order went out (review 2026-12-09, M4: taking any single
 * running agent for it let a long test run hold up nothing). Already known: unchanged.
 */
export function reviewerFestlegen(h: ReviewHintergrund, laufend: readonly string[]): ReviewHintergrund {
  if (h.reviewer) return h
  return { ...h, reviewer: laufend.filter(id => !(h.vorher ?? []).includes(id)) }
}

/**
 * Whether a subagent other than the review in the background works: those are what holds compaction and
 * switches back. While the review's own turn still runs (reviewer not yet known) one new agent is taken
 * for it, the ones that ran before never.
 */
export function andereAgenten(laufend: readonly string[], h: ReviewHintergrund | null): boolean {
  if (!h) return laufend.length > 0
  if (h.reviewer) return laufend.some(id => !h.reviewer!.includes(id))
  const vorher = h.vorher ?? []
  return laufend.some(id => vorher.includes(id)) || laufend.filter(id => !vorher.includes(id)).length > 1
}

/** Whether the review in the background is over: its table came, or its reviewer runs no more (none started counts too). */
export function hintergrundVorbei(antwort: string, laufend: readonly string[], h: ReviewHintergrund): boolean {
  if (meldetReview(antwort)) return true
  if (!h.reviewer) return laufend.length === 0
  return !h.reviewer.some(id => laufend.includes(id))
}

/** Whether an answer carries something the row acts on: a review recommendation, a compact or switch hint, a review's result table. */
const traegtHinweis = (text: string) =>
  /REVIEW RECOMMENDATION|REVIEW-EMPFEHLUNG|Compact now|Jetzt komprimieren|\*\*(?:Weiter|Next):\*\*/.test(text) || meldetReview(text)

/** Feedback of a blocking Stop hook (may-kit's own model-line.mjs did this until it was removed), handed to the model as a user message: part of the turn, no prompt. */
const istHookRueckmeldung = (text: string) => /^\s*Stop hook feedback:|may-kit, CLAUDE\.md §3:/.test(text)

/**
 * The answer the row reads: within the last turn the newest assistant message that carries a hint,
 * else the turn's newest text; a turn without any text falls back to the newest text before it
 * (not with `rueckgriff` false: then '', so an earlier turn's hint is not taken for this one's).
 * The turn reaches back to the person's last prompt; tool results and hook feedback lie inside it.
 * 2026-11-08: the Stop hook model-line.mjs made the model add a lone "**Model:**" line after the
 * REVIEW RECOMMENDATION. Read alone, that last message hid the recommendation, and the Review
 * button had nothing to send.
 */
export function antwortDerRunde(msgs: readonly { role: string; text: string; toolResults?: readonly unknown[] }[], rueckgriff = true): string {
  let i = msgs.length - 1
  let neueste = ''
  for (; i >= 0; i--) {
    const m = msgs[i]
    if (!m) continue
    if (m.role === 'user') {
      if (m.toolResults?.length || !m.text.trim() || istHookRueckmeldung(m.text)) continue
      break
    }
    if (m.role !== 'assistant' || !m.text.trim()) continue
    if (traegtHinweis(m.text)) return m.text
    if (!neueste) neueste = m.text
  }
  if (neueste || !rueckgriff) return neueste
  for (; i >= 0; i--) {
    const m = msgs[i]
    if (m && m.role === 'assistant' && m.text.trim()) return m.text
  }
  return ''
}

async function letzteAntwort($: Dollar): Promise<string> {
  const msgs = await $.session.messages()
  return Array.isArray(msgs) ? antwortDerRunde(msgs) : ''
}

/** The answer the row reads, and the same without falling back before the turn: what this turn itself said. */
async function rundeLesen($: Dollar): Promise<{ antwort: string; inRunde: string }> {
  const msgs = await $.session.messages()
  if (!Array.isArray(msgs)) return { antwort: '', inRunde: '' }
  return { antwort: antwortDerRunde(msgs), inRunde: antwortDerRunde(msgs, false) }
}

const zurueck = ($: Dollar, alt: Hinweis | null) => update($, hinweis, () => alt).catch(() => undefined)

// Review: the order goes out as the person's own prompt, nothing lands in the prompt box.
// The state flips first so the spinner shows at once, and flips back if the prompt is refused.
async function reviewSenden($: Dollar, stand: Hinweis, befehl: string, s: Sperre, spr: Sprache = 'en') {
  try {
    await reviewAbschicken($, stand, befehl, spr)
  } finally {
    freigeben(s)
  }
}

/** The row once a review in the background has started: the compaction of its answer is due, else nothing. */
export const nachParallelStart = (stand: Hinweis): Hinweis | null =>
  stand.compactBefehl ? { ...stand, phase: 'compact', reviewErledigt: false } : null

/** Sends the review order; true once it entered the session. */
async function reviewAbschicken($: Dollar, stand: Hinweis, befehl: string, spr: Sprache): Promise<boolean> {
  const t = TEXTE[spr]
  const parallel = stand.parallel === true && startetParallelReview(befehl)
  await update($, hinweis, (): Hinweis | null => (parallel ? nachParallelStart(stand) : { ...stand, phase: 'review-laeuft' })).catch(() => undefined)
  if (parallel) {
    const vorher = await laufendeAgenten($)
    await update($, reviewHintergrund, (): ReviewHintergrund => ({ befehl, seit: Date.now(), vorher })).catch(() => undefined)
  }
  const zuruecknehmen = async () => {
    await zurueck($, stand)
    if (parallel) await update($, reviewHintergrund, () => null).catch(() => undefined)
  }
  try {
    // without wait: false it resolves once the session rests: in auto mode the compaction of a review in
    // the background follows only after the review's own turn
    const r = await $.prompt.submit({ text: befehl, asUser: true })
    if (r.drop !== undefined) {
      await zuruecknehmen()
      $.ui.toast(t.reviewNichtGestartet(r.drop))
      return false
    }
    return true
  } catch (err) {
    await zuruecknehmen()
    $.ui.toast(t.reviewNichtGestartet(err instanceof Error ? err.message : String(err)))
    return false
  }
}

// The end of the main loop's next turn, for a chain that must not act while that turn runs (the compaction
// after a review in the background: `$.prompt.submit` resolves as the order enters, not when its turn ends).
// Released by turn.complete a moment after the turn's end, or by the time limit. Module variables: a reload
// starts them over, and the chain they belonged to ends with it.
const RUNDE_MS = 10 * 60_000
/** How the awaited turn ended: with an answer, interrupted or failed (review 2026-12-09, M1), or not within the time. */
export type RundenEnde = 'antwort' | 'abbruch' | 'zeit'
let rundenWarter: Array<(ende: RundenEnde) => void> = []
function rundeAbwarten($: Dollar, ms = RUNDE_MS): Promise<RundenEnde> {
  return new Promise(resolve => {
    let fertig = false
    const einmal = (ende: RundenEnde) => {
      if (fertig) return
      fertig = true
      rundenWarter = rundenWarter.filter(w => w !== einmal)
      resolve(ende)
    }
    rundenWarter.push(einmal)
    try {
      $.clock.after(ms, () => einmal('zeit'))
    } catch {
      einmal('zeit')
    }
  })
}
/** Called at a turn's end of the main loop: the waiting chains go on a moment later, once the turn has wound up. */
function rundenWarterWecken($: Dollar, ende: RundenEnde) {
  if (rundenWarter.length === 0) return
  const alle = rundenWarter
  try {
    $.clock.after(AUTO_START_MS, () => alle.forEach(w => w(ende)))
  } catch {
    alle.forEach(w => w(ende))
  }
}

// Compact: straight through the engine, as /compact does. The session.compact hook
// below shows the spinner and clears the hint once the compaction stands. With `weiter` the order
// to go on follows a compaction that ran (see gehtWeiter); a skipped or failed one sends nothing.
export async function komprimieren($: Dollar, befehl: string | null, s?: Sperre, spr: Sprache = 'en', weiter = false, halt?: Halt) {
  const t = TEXTE[spr]
  try {
    if (!(await verdichten($, befehl, spr)) || !weiter) return
    // a compaction takes a while: what the person wrote meanwhile comes before the order to go on
    if (await halt?.()) return
    const r = await $.prompt.submit({ text: t.weiter, asUser: true })
    if (r.drop !== undefined) $.ui.toast(t.nichtGesendet(r.drop))
  } catch (err) {
    $.ui.toast(t.nichtGesendet(err instanceof Error ? err.message : String(err)))
  } finally {
    if (s) freigeben(s)
  }
}

/** Compacts; true when the compaction ran (a skip or a failure is toasted). */
async function verdichten($: Dollar, befehl: string | null, spr: Sprache): Promise<boolean> {
  const nr = schrittBeginn()
  try {
    return await verdichtenLauf($, befehl, spr)
  } finally {
    schrittEnde(nr)
  }
}

async function verdichtenLauf($: Dollar, befehl: string | null, spr: Sprache, zweiter = false): Promise<boolean> {
  const t = TEXTE[spr]
  try {
    const r = await $.session.compact({ instructions: compactAnweisung(befehl) })
    if (r.skip !== undefined) $.ui.toast(t.nichtKomprimiert(r.skip))
    return r.skip === undefined
  } catch (err) {
    const grund = err instanceof Error ? err.message : String(err)
    // `$.session.compact` rejects while a turn runs; auto mode asks right after one ended. Once more,
    // a moment later.
    if (!zweiter && /\bturn\b/i.test(grund) && !/headless/i.test(grund)) {
      await $.clock.sleep(1500).catch(() => undefined)
      return verdichtenLauf($, befehl, spr, true)
    }
    // The VS Code extension runs an SDK session: there compaction only runs as a /compact prompt
    // inside a turn ("not available in a headless (-p / SDK) session"). Run /compact as the
    // person would type it ($.prompt.submit refuses a text starting with "/").
    // Matched on "headless" alone: "SDK" also stands in API errors (@anthropic-ai/sdk), which a
    // second attempt would only hide.
    if (/headless/i.test(grund)) {
      return $.command
        .run({ command: 'compact', args: compactAnweisung(befehl) ?? '' })
        .then(
          () => true,
          (e2: unknown) => ($.ui.toast(t.nichtKomprimiert(e2 instanceof Error ? e2.message : String(e2))), false),
        )
    }
    $.ui.toast(t.nichtKomprimiert(grund))
    return false
  }
}

// Model: the steps the hint names, in its order (CLAUDE.md §3a: compact first, so the stronger
// model still writes the summary), each as the person would type it. A step that fails stops the
// rest: carrying out the task on the wrong model is what the button exists to prevent.
export async function modellWechseln($: Dollar, wahl: Modellwahl, s?: Sperre, aktuell?: Vorher | null, spr: Sprache = 'en', halt?: Halt) {
  const t = TEXTE[spr]
  const nr = schrittBeginn()
  try {
    const vorWechsel = aktuell === undefined ? await aktuellLesen($) : aktuell
    if (wahl.compactOffen && !(await verdichten($, wahl.compactBefehl, spr))) return
    // no order point: /model and /effort need no network, so a pause lets them run and holds the order
    if (await halt?.(false)) return
    // saved only now: a switch that stopped before /model leaves nothing to go back from. And only on a
    // switch that does not go up: auto mode goes "back up" to it for an escalation, and from a switch up
    // (Sonnet → Opus for a planning) that would lead down
    const gemerkt = vorWechsel && modellRang(wahl.modell) <= modellRang(vorWechsel.modell) ? await vorherMerken($, vorWechsel) : false
    try {
      await $.command.run({ command: 'model', args: wahl.modell })
    } catch (err) {
      // nothing was switched: what this call saved would be a way "back" to where the session stands
      if (gemerkt) await update($, vorher, () => null).catch(() => undefined)
      throw err
    }
    zuletzt = nachBefehl(zuletzt ?? vorWechsel, 'model', wahl.modell)
    // back up to (or above) the model saved before the first switch: "↺" would have nothing to restore,
    // and the next switch down saves the state from here (Opus xhigh, not Opus high)
    if (!gemerkt) {
      const bisAuf = (v: Vorher | null) => v !== null && modellRang(wahl.modell) >= modellRang(v.modell)
      if (bisAuf(await read($, vorher).catch(() => null))) await update($, vorher, v => (bisAuf(v) ? null : v)).catch(() => undefined)
    }
    const befehle = await $.command.list().catch(() => [])
    if (befehle.some(c => c.name === 'effort')) {
      await $.command.run({ command: 'effort', args: wahl.effort })
      zuletzt = nachBefehl(zuletzt, 'effort', wahl.effort)
    } else $.ui.toast(t.effortNichtGesetzt(wahl.effort))
    await update($, modellwahl, () => null).catch(() => undefined)
    if (await halt?.()) return
    const r = await $.prompt.submit({ text: umsetzBefehl(wahl, spr), asUser: true })
    if (r.drop !== undefined) $.ui.toast(t.nichtGesendet(r.drop))
  } catch (err) {
    $.ui.toast(t.nichtGewechselt(err instanceof Error ? err.message : String(err)))
  } finally {
    schrittEnde(nr)
    if (s) freigeben(s)
  }
}

// The model and effort of the main loop's last request (turn.step): what actually ran. The merged
// settings are no stand-in for it, as a project's effortLevel hides the one /effort wrote. A module
// variable: a reload starts it over, and until the next request the settings answer.
let zuletzt: Vorher | null = null

/**
 * What runs after a /model or /effort (typed, or run by the switch buttons): the prompt line must name
 * it before the next request reports it. An argument that names no model or effort changes nothing.
 */
export function nachBefehl(basis: Vorher | null, befehl: 'model' | 'effort', args: string): Vorher | null {
  const wert = args.trim().split(/\s+/)[0]?.toLowerCase() ?? ''
  if (befehl === 'model') return /opus|sonnet|haiku|fable/.test(wert) ? { modell: wert, effort: basis?.effort ?? null } : basis
  if (!basis) return basis
  if (wert === 'auto') return { ...basis, effort: null }
  return /^(?:low|medium|high|xhigh|max)$/.test(wert) ? { ...basis, effort: wert } : basis
}

// Built-in commands that run locally and start no model turn: they get no prompt line.
const LOKALE_BEFEHLE = new Set([
  'add-dir', 'agents', 'clear', 'compact', 'config', 'context', 'cost', 'doctor', 'effort', 'exit', 'export', 'fast',
  'help', 'hooks', 'ide', 'login', 'logout', 'mcp', 'memory', 'model', 'permissions', 'plugin', 'plugins', 'quit',
  'resume', 'rewind', 'status', 'statusline', 'theme', 'usage', 'vim',
])

/**
 * Model and effort for the prompt line. The model live, as /model shows it: the VS Code dropdown,
 * /model without arguments or a fallback model leave `zuletzt` behind, and a line naming a model the
 * system prompt contradicts would cause exactly the wrong stop it exists to prevent. The effort from
 * the last request while that ran on the same model, else the setting.
 */
async function laufendLesen($: Dollar): Promise<Vorher | null> {
  const live = await $.session.model().catch(() => '')
  const modell = /opus|sonnet|haiku|fable/i.test(live) ? live : (zuletzt?.modell ?? live)
  if (!modell) return null
  const gleich = zuletzt !== null && modellKurz(zuletzt.modell) === modellKurz(modell)
  const effort = (gleich ? zuletzt?.effort : null) ?? (await $.settings.read({ key: 'effortLevel' }).then(w => (typeof w === 'string' ? w : null), () => null))
  return { modell, effort }
}

/**
 * The line the panel puts beside each prompt, unseen by the person (CLAUDE.md §3 "Compare before you
 * recommend"): the system prompt names the model, but nothing names the effort, and a guessed one made
 * Claude stop with "**Next:**" for nothing. Since 2026-11-11 it also reminds of the compaction hint at a
 * cut point (§3a), which a review recommendation used to block for good. Since 2026-11-17 it names the order
 * "choose, then compare": "Same model → carry on" as the first words read as "stay where you are", and a
 * switch to Sonnet was hardly ever recommended. About 110 tokens, behind the prompt: no extra request, the
 * prompt cache stays. Since 2026-12-05 it names the planning and both directions: it spoke only of
 * Opus → Sonnet, and a session switched down planned the next task on Sonnet. It also says that the panel's
 * own order has settled the choice: it carries this line too, and without that two models could hand the
 * phase back and forth.
 */
export function kontextZeile(aktuell: Vorher | null): string {
  const lauf = aktuell ? `running ${modellKurz(aktuell.modell)}${aktuell.effort ? ` ${aktuell.effort}` : ''}. ` : ''
  return `may-kit: ${lauf}A new task that needs planning (CLAUDE.md §1) and every turn that changes files start with the model choice (§3, for planning §2): pick by the criteria as if nothing ran, then compare — same model → **Model:** line and carry on; other model, either way → **Next:** (before planning with the line Phase: planning). The panel's order "… (now <model> <effort>)." has settled the choice for its phase. At a cut point end with **Compact now:** (§3a); a review recommendation or an open question does not block it.`
}

/** What the session runs on now: the last request's, else /model and the effort setting; null if unreadable. */
async function aktuellLesen($: Dollar): Promise<Vorher | null> {
  if (zuletzt) return zuletzt
  try {
    const modell = await $.session.model()
    const effort = await $.settings.read({ key: 'effortLevel' }).catch(() => undefined)
    return { modell, effort: typeof effort === 'string' ? effort : null }
  } catch {
    return null
  }
}

// Only the first switch saves: after Sonnet high → Sonnet medium, "back" still means the
// model the person had before the switches, not the one in between.
async function vorherMerken($: Dollar, aktuell: Vorher | null): Promise<boolean> {
  if (!aktuell) return false
  try {
    if ((await read($, vorher)) !== null) return false
    await update($, vorher, () => aktuell)
    return true
  } catch {
    // not saved: the reset button just stays away
    return false
  }
}

/** Back to the model and effort from before the first switch; sends no order. True when it worked. */
export async function modellZuruecksetzen($: Dollar, v: Vorher, s?: Sperre, spr: Sprache = 'en'): Promise<boolean> {
  const t = TEXTE[spr]
  try {
    await $.command.run({ command: 'model', args: v.modell })
    zuletzt = nachBefehl(zuletzt ?? v, 'model', v.modell)
    const befehle = await $.command.list().catch(() => [])
    if (v.effort && befehle.some(c => c.name === 'effort')) {
      await $.command.run({ command: 'effort', args: v.effort })
      zuletzt = nachBefehl(zuletzt, 'effort', v.effort)
    }
    await update($, vorher, () => null).catch(() => undefined)
    $.ui.toast(t.zurueckAuf(`${modellKurz(v.modell)}${v.effort ? ` ${v.effort}` : ''}`))
    return true
  } catch (err) {
    $.ui.toast(t.nichtZurueckgestellt(err instanceof Error ? err.message : String(err)))
    return false
  } finally {
    if (s) freigeben(s)
  }
}

// A step that runs past a turn's end of its own: in VS Code a compaction runs as a /compact turn, and
// a switch compacts before its order goes out. While one runs, that turn's end is no answer for auto
// mode to act on (it would take the model back up in the middle of the switch down), and no button
// starts a second one beside it. Each step with its own start: one that never comes back stops counting
// after its time (SCHRITT_MS unless given) and holds up nothing else. Module variables: a reload starts
// them over.
const SCHRITT_MS = 10 * 60_000
const offeneSchritte = new Map<number, number>()
let schrittNr = 0
const schrittBeginn = (ms = SCHRITT_MS) => {
  const nr = ++schrittNr
  offeneSchritte.set(nr, Date.now() + ms)
  return nr
}
const schrittEnde = (nr: number) => void offeneSchritte.delete(nr)
const schrittLaeuft = () => {
  const jetzt = Date.now()
  for (const [nr, bis] of offeneSchritte) {
    if (jetzt < bis) return true
    offeneSchritte.delete(nr)
  }
  return false
}

// What came last, in order: a prompt of the person's, another source's message, or the start of a turn
// of the main loop. A prompt typed into a running turn comes after that turn's start: its end is then
// not auto mode's to act on, and a chain already under way stops before its next step (2026-11-17,
// review: "Stop, don't implement yet" typed into the turn was followed by the switch and the order all
// the same). A notification that comes in while a chain is under way stops it too: the turn it starts
// may report what changes everything, and that turn's end would not be read while the chain runs.
let folge = 0
let personBei = 0
let andereBei = 0
let rundeBei = 0
/**
 * Asked before a step; true stops the chain. `auftrag` false: no step that needs the network follows
 * at once (between a switch's compaction and its /model), so a pause does not stop it there.
 */
type Halt = (auftrag?: boolean) => Promise<boolean>
export type AutoAbbruch = 'person' | 'runde' | 'aus' | 'pause'
// Counts the pauses begun (review 2026-12-09, L4): a pause that began and ended while a chain waited sends
// its own order to go on; the chain must not act beside it.
let pauseFolge = 0
const AUTO_START_MS = 250

// Bounds for auto mode, counted from the person's last own prompt: a model that answers every order
// with the same switch hint, or that keeps recommending, must not run on for good.
export const AUTO_MAX = 30
let autoFolge = 0
let autoLetzteWahl: string | null = null
let autoLetzterReview: string | null = null
/** The person's own prompt starts auto mode's count over. */
export function autoNeu() {
  autoFolge = 0
  autoLetzteWahl = null
  autoLetzterReview = null
}

/**
 * Carries out auto mode's steps in order; each is the same action its button runs. `abbruch` is asked
 * before every step and before an order goes out: the person wrote, another message came in, auto
 * mode was switched off, or the pause is on.
 */
export async function autoAusfuehren(
  $: Dollar,
  plan: { schritte: AutoSchritt[]; wartet: AutoWartet },
  spr: Sprache = 'en',
  abbruch?: (auftrag?: boolean) => Promise<AutoAbbruch | null>,
) {
  const t = TEXTE[spr]
  if (plan.wartet) $.ui.toast(plan.wartet === 'frage' ? t.autoPause.frage : t.autoHalt.agenten)
  if (plan.schritte.length === 0) return
  let gemeldet = false
  const halt: Halt = async auftrag => {
    const grund = (await abbruch?.(auftrag)) ?? null
    if (grund && !gemeldet) $.ui.toast(t.autoHalt[grund])
    gemeldet = gemeldet || grund !== null
    return grund !== null
  }
  const nr = schrittBeginn()
  let nachReviewFrage = false
  try {
    for (const s of plan.schritte) {
      if (await halt()) return
      // The way back up sends no order and starts no turn: it is not counted. If it fails, nothing
      // follows: the escalation must not be taken over by the model that raised it.
      if (s.art === 'zurueck') {
        if (!(await modellZuruecksetzen($, s.auf, undefined, spr))) return
        continue
      }
      if (autoFolge >= AUTO_MAX) return $.ui.toast(t.autoPause.grenze(AUTO_MAX))
      if (s.art === 'modell') {
        // without the /compact text: a model that repeats its hint words the command anew each time
        const marke = JSON.stringify([s.wahl.modell, s.wahl.effort, s.wahl.plan, s.wahl.planung])
        if (marke === autoLetzteWahl) return $.ui.toast(t.autoPause.gleich)
        autoLetzteWahl = marke
        autoFolge++
        $.ui.toast(t.autoSchritt.modell(`${modellName(s.wahl.modell)} ${s.wahl.effort}`))
        await modellWechseln($, s.wahl, undefined, undefined, spr, halt)
        continue
      }
      // anything else lies between two switches: the same hint after it is a new stage's, not a loop
      autoLetzteWahl = null
      if (s.art === 'review') {
        if (s.befehl === autoLetzterReview) return $.ui.toast(t.autoHalt.review)
        autoLetzterReview = s.befehl
        autoFolge++
        $.ui.toast(t.autoSchritt.review)
        if (!(await reviewAbschicken($, s.stand, s.befehl, spr))) return
        // a review in the background: what follows (its compaction) waits for the end of the review's own
        // turn; if that turn ends asking the person something, the compaction sends no order to go on
        if (s.stand.parallel && startetParallelReview(s.befehl)) {
          const ende = await rundeAbwarten($)
          // interrupted or failed: the review may never have started, the person decides (as at any turn's end)
          if (ende === 'abbruch') return $.ui.toast(t.autoNicht(t.autoGrund.abbruch))
          if (ende === 'zeit') return $.ui.toast(t.autoHalt.reviewRunde)
          // M2: a subagent other than the reviewer holds the compaction back, as without "Parallel"
          const h = await read($, reviewHintergrund).catch(() => null)
          if (andereAgenten(await laufendeAgenten($), h)) return $.ui.toast(t.autoHalt.agenten)
          nachReviewFrage = await letzteAntwort($).then(offeneFrage, () => true)
        }
      } else if (s.art === 'compact') {
        autoFolge++
        const weiter = s.weiter && !nachReviewFrage
        $.ui.toast(weiter ? t.autoSchritt.compact : t.autoSchritt.compactWartet)
        await komprimieren($, s.befehl, undefined, spr, weiter, halt)
      } else {
        autoFolge++
        $.ui.toast(t.autoSchritt.eskalation)
        const name = `${modellKurz(s.auf.modell)}${s.auf.effort ? ` ${s.auf.effort}` : ''}`
        const r = await $.prompt.submit({ text: t.eskalation(name), asUser: true })
        if (r.drop !== undefined) $.ui.toast(t.nichtGesendet(r.drop))
      }
    }
  } catch (err) {
    $.ui.toast(t.nichtGesendet(err instanceof Error ? err.message : String(err)))
  } finally {
    schrittEnde(nr)
  }
}

type AutoPlan = { schritte: AutoSchritt[]; wartet: AutoWartet }

/**
 * Starts a chain a moment from now. Held as a running step from now on, so no button starts beside it.
 * Started by the clock, not from the calling hook: a command is refused inside a hook the turn waits on,
 * and a compaction while the turn still runs. The hold covers the wait alone and lapses by itself: a
 * callback that never runs must not block the row. The chain holds its own step from its first line on.
 */
function ketteStarten($: Dollar, plan: AutoPlan, spr: Sprache) {
  const stand = personBei
  const standAndere = andereBei
  const standPause = pauseFolge
  const abbruch = async (auftrag = true): Promise<AutoAbbruch | null> => {
    if (personBei !== stand) return 'person'
    if (andereBei !== standAndere) return 'runde'
    if ((pauseAn || pauseFolge !== standPause) && auftrag) return 'pause'
    // unreadable: off, the chain stops rather than acting on a guess
    return (await read($, auto).catch(() => false)) ? null : 'aus'
  }
  const nr = schrittBeginn(AUTO_START_MS + 10_000)
  try {
    $.clock.after(AUTO_START_MS, () => {
      const lauf = autoAusfuehren($, plan, spr, abbruch)
      schrittEnde(nr)
      void lauf.catch(() => undefined)
    })
  } catch {
    schrittEnde(nr)
  }
}

// ---------- Pause (2026-12-05) ----------
// One switch in the store for every chat on this machine ("gleich kein Internet mehr"). Soft: a running
// turn gets an order into it, after the tool calls under way, to secure its state and end; its subagents
// get their next tool calls refused; no chain of auto mode starts. Nothing is aborted the way Escape does.
// When the pause is lifted only the chats it stopped carry on, and not one the person wrote to meanwhile.
// The store has no watch: each session polls it. Module variables: a reload starts them over.

const PAUSE_POLL_MS = 2000
// the orders go out by the clock, never awaited inside the hook that noticed the switch
const PAUSE_SENDEN_MS = 50
let pauseAn = false
// Since 2026-12-09 two kinds: "netz" (the internet may go) and "konto" (an account switch with claude-switch:
// the thinking is gone afterwards, so the order asks for a note of state and reasoning). The kind of the pause
// last seen on; it stays when the pause ends, so the order to go on knows which pause that was. A value
// without `art` (an older panel on this machine) is "netz".
export type PauseArt = 'netz' | 'konto'
let pauseArt: PauseArt = 'netz'
/** The account file's content when the account-switch pause began, and the file; null when unreadable. */
let pauseKonto: string | null = null
let pauseDatei: string | null = null
/** The main loop's running turn, and whether the pause order is in it (sent into it, or the turn it started). */
let laufend: { turnId: string; gewarnt: boolean } | null = null
/** This chat was stopped by the pause: what it carries on with afterwards (a held chain, else the order to go on), and after which kind of pause. */
type Pausiert = { personBei: number; plan?: AutoPlan; spr?: Sprache; art?: PauseArt }
let pausiert: Pausiert | null = null
/** The person wrote to this chat (or pressed one of its buttons) during the pause: it is theirs until the pause ends. */
let pauseUebernommen = false
/** Lifted while a turn still ran: whether to carry on is decided at that turn's end, on its answer. */
let weiterNachRunde: Pausiert | null = null
let pauseUhr: { cancel: () => void } | null = null
// reads that overtake each other: only the newest one applied counts
let pauseLeseNr = 0
let pauseAngewandt = 0

const istPauseBefehl = (text: string) => [DE.pauseBefehl, EN.pauseBefehl, DE.kontoBefehl, EN.kontoBefehl].includes(text)

/** The store's pause switch as read: on or off, its kind, and the account it began on. */
export function pauseWert(w: unknown): { an: boolean; art: PauseArt; konto: string | null; datei: string | null } {
  const o = (typeof w === 'object' && w !== null ? w : {}) as { an?: unknown; art?: unknown; konto?: unknown; datei?: unknown }
  const text = (x: unknown) => (typeof x === 'string' && x.trim() ? x.trim() : null)
  return { an: o.an === true, art: o.art === 'konto' ? 'konto' : 'netz', konto: text(o.konto), datei: text(o.datei) }
}

/**
 * The account claude-switch has active: `current` in its store (`CLAUDE_SWITCH_STORE`, else
 * `~/.claude-accounts`), trimmed; null when unreadable or empty, which never counts as a switch.
 */
async function kontoDateiPfad($: Dollar): Promise<string | null> {
  const lesen = (p: Promise<string | undefined>) => p.then(w => (w && w.trim() ? w.trim() : null), () => null)
  const eigen = await lesen($.env.get('CLAUDE_SWITCH_STORE'))
  const heim = eigen ? null : ((await lesen($.env.get('USERPROFILE'))) ?? (await lesen($.env.get('HOME'))))
  const ordner = eigen ?? (heim ? `${heim.replace(/[\\/]+$/, '')}/.claude-accounts` : null)
  return ordner ? `${ordner.replace(/[\\/]+$/, '')}/current` : null
}

/** The account in the file: `datei` as the pause names it (review 2026-12-09, L6: one file for every chat), else this process's own. */
async function kontoLesen($: Dollar, datei?: string | null): Promise<string | null> {
  const pfad = datei ?? (await kontoDateiPfad($))
  if (!pfad) return null
  return $.fs.read(pfad).then(t => String(t).trim() || null, () => null)
}

/**
 * An account-switch pause ends by itself once the account file names another account than at its start
 * (claude-switch has run). Every chat on the machine checks; several writing the same end is harmless.
 * The same account again, or an unreadable file, leaves the pause to be lifted by hand.
 */
async function kontoPruefen($: Dollar) {
  if (!pauseAn || pauseArt !== 'konto' || pauseKonto === null) return
  const jetzt = await kontoLesen($, pauseDatei)
  if (jetzt === null || jetzt === pauseKonto) return
  // still the pause this chat knows (not lifted, nor begun anew meanwhile)
  const w = pauseWert(await $.store.get(PAUSE_KEY).catch(() => undefined))
  if (!w.an || w.art !== 'konto' || w.konto !== pauseKonto) return
  await $.store.set(PAUSE_KEY, { an: false, seit: Date.now(), art: 'konto' })
  $.ui.toast(TEXTE[await read($, sprache).catch((): Sprache => 'en')].kontoGewechselt(jetzt))
}

const spaeter = ($: Dollar, fn: () => Promise<unknown>) => {
  try {
    $.clock.after(PAUSE_SENDEN_MS, () => void fn().catch(() => undefined))
  } catch {
    void fn().catch(() => undefined)
  }
}

async function auftragSenden($: Dollar, text: (t: typeof DE) => string, wait: boolean) {
  const t = TEXTE[await read($, sprache).catch((): Sprache => 'en')]
  try {
    const r = wait ? await $.prompt.submit({ text: text(t), asUser: true }) : await $.prompt.submit({ text: text(t), wait: false, asUser: true })
    if (r.drop !== undefined) $.ui.toast(t.nichtGesendet(r.drop))
  } catch (err) {
    $.ui.toast(t.nichtGesendet(err instanceof Error ? err.message : String(err)))
  }
}

/**
 * Reads the switch; on a change starts or ends the pause for this chat, else checks the running turn again.
 * `amEnde`: read at a turn's end, which itself decides what follows (no order into the turn that ends).
 */
async function pauseLesen($: Dollar, amEnde = false) {
  const nr = ++pauseLeseNr
  const wert = await $.store.get(PAUSE_KEY).then(pauseWert, () => null)
  // unreadable: nothing changes; overtaken by a newer read: that one decides
  if (wert === null || nr < pauseAngewandt) return
  pauseAngewandt = nr
  const an = wert.an
  const warAn = pauseAn
  pauseAn = an
  // a running pause may change its kind (⇄ during a pause for the internet): no second order, the next
  // line and the order to go on take the new kind
  if (an) {
    pauseArt = wert.art
    pauseKonto = wert.konto
    pauseDatei = wert.datei
  }
  // the transition first, before any wait: a read at the same moment then sees it done
  if (an && !warAn) await pauseBeginnt($, amEnde)
  else if (!an && warAn) pauseEndet($, amEnde)
  else if (an && !amEnde) pauseWarnen($)
  const zeigen = an ? pauseArt : false
  if ((await read($, pause).catch(() => null)) !== zeigen) await update($, pause, () => zeigen).catch(() => undefined)
}

/**
 * The order into the running turn, once per turn; none while the chat is the person's. Checked and
 * marked without a wait in between: two reads at the same moment send it once.
 */
function pauseWarnen($: Dollar): boolean {
  const l = laufend
  if (!pauseAn || !l || l.gewarnt || pauseUebernommen) return false
  l.gewarnt = true
  pausiert ??= { personBei }
  const art = pauseArt
  spaeter($, () => auftragSenden($, t => (art === 'konto' ? t.kontoBefehl : t.pauseBefehl), false))
  return true
}

async function pauseBeginnt($: Dollar, amEnde: boolean) {
  pauseFolge++
  pauseUebernommen = false
  weiterNachRunde = null
  if (!amEnde && pauseWarnen($)) return
  // no turn runs, but a subagent in the background or a step of auto mode's (a compaction) does
  const arbeitet = schrittLaeuft() || (await agentenLaufen($))
  // lifted again meanwhile: nothing left to mark
  if (arbeitet && pauseAn) pausiert ??= { personBei }
}

function pauseEndet($: Dollar, amEnde: boolean) {
  // the kind of the pause that ended decides the order to go on (an account switch: read the note first)
  const p: Pausiert | null = pausiert ? { ...pausiert, art: pauseArt } : null
  pausiert = null
  pauseUebernommen = false
  // only a chat the pause stopped, and only if the person has not written to it since
  if (!p || p.personBei !== personBei) return
  // the turn the pause order ended still runs (or ends right now): its answer decides
  if (laufend || amEnde) weiterNachRunde = p
  else void weiterMachen($, p).catch(() => undefined)
}

/**
 * After the pause: the chain it held, else the order to go on, but not over an answer that asks the person
 * something (review 2026-12-05, H1: "Carry on" went out after "Shall I implement plan X?").
 */
async function weiterMachen($: Dollar, p: Pausiert, antwort?: string) {
  const text = antwort ?? (await letzteAntwort($).catch(() => '?'))
  const t = TEXTE[await read($, sprache).catch((): Sprache => 'en')]
  // paused again meanwhile: it waits for that one; written to meanwhile: it is the person's
  if (pauseAn) {
    pausiert ??= p
    return
  }
  if (p.personBei !== personBei) return
  if (p.plan && p.spr) {
    $.ui.toast(t.pauseWeiter)
    return ketteStarten($, p.plan, p.spr)
  }
  if (offeneFrage(text)) return $.ui.toast(t.pauseFrage)
  $.ui.toast(t.pauseWeiter)
  // without wait: false, so it waits until the session rests
  spaeter($, () => auftragSenden($, t => (p.art === 'konto' ? t.kontoFortsetzen : t.pauseFortsetzen), true))
}

/** Starts the poll; a reload stops the old one and runs session.start again. */
function pauseUhrStarten($: Dollar) {
  pauseUhr?.cancel()
  try {
    pauseUhr = $.clock.every(PAUSE_POLL_MS, () =>
      void kontoPruefen($)
        .catch(() => undefined)
        .then(() => pauseLesen($))
        .catch(() => undefined),
    )
  } catch {
    pauseUhr = null
  }
}

// ---------- Protocol (2026-12-05) ----------
// Each turn's end with a hint while auto mode is on, with the reason it did or did not act: the store is
// this machine's, so the laptop's own protocol shows what happened there.

let versionGelesen: string | null = null
async function version($: Dollar): Promise<string> {
  versionGelesen ??= await $.fs.read(`${$.plugin.root}/.claude-plugin/plugin.json`).then(
    t => String((JSON.parse(String(t)) as { version?: unknown }).version ?? '?'),
    () => '?',
  )
  return versionGelesen
}

async function protokollieren($: Dollar, art: HinweisArt, grund: AutoGrund) {
  const sitzung = (await $.session.id().catch(() => '')).slice(0, 8)
  const eintrag: AutoEintrag = { at: Date.now(), sitzung, art, grund, version: await version($) }
  const alt = await $.store.get(PROTOKOLL_KEY).catch(() => undefined)
  await $.store.set(PROTOKOLL_KEY, protokollNeu(alt, eintrag)).catch(() => undefined)
}

// /clear starts the conversation without the values kept with it: auto mode stays as it was in the chat.
let autoNachClear: boolean | null = null

/**
 * Writes this chat's auto switch, kept with the conversation. `lasts` came with Claude Code 2.1.337: an
 * engine before it that refuses the option gets the plain write (the switch then holds until the
 * process ends, not past a resume).
 */
async function autoSetzen($: Dollar, wert: boolean) {
  try {
    await update($, auto, () => wert, { lasts: 'transcript' })
  } catch {
    await update($, auto, () => wert)
  }
}

// The mode button: the bolt emoji (the person's choice, 2026-11-03). A Button holds only text, so
// no SVG icon; a bolt-shaped glyph (U+03DF) and a word were tried and dropped.
const BLITZ = '⚡'
// The heavy-load button (weightlifter). Highlighted: this machine runs without the lock.
const SCHWER = '🏋'
// The pause button while no pause holds; during one it reads "▶ Resume" and is highlighted.
const PAUSE = '⏸'
// The account-switch pause, right of it (2026-12-09); highlighted while that pause holds.
const KONTO = '⇄'

// A small turning arc, grey at half strength so it reads on light and dark themes.
const SPINNER =
  '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 16 16">' +
  '<circle cx="8" cy="8" r="6" fill="none" stroke="#888" stroke-opacity="0.3" stroke-width="2"/>' +
  '<path d="M8 2a6 6 0 0 1 6 6" fill="none" stroke="#888" stroke-width="2" stroke-linecap="round">' +
  '<animateTransform attributeName="transform" type="rotate" from="0 8 8" to="360 8 8" dur="0.9s" repeatCount="indefinite"/>' +
  '</path></svg>'

// ---------- Daily update (2026-11-08) ----------
// Once a day the panel brings the may-kit clone it was loaded from up to date: git and the installer,
// run by the panel itself — no prompt, no model, so no tokens. Only a clean `main` with nothing of
// its own ahead is pulled; anything else is left alone with a toast. Running chats keep the old
// state: mod, CLAUDE.md and style load at session start.

const UPDATE_KEY = 'updateGeprueft'
export const UPDATE_ABSTAND_MS = 24 * 60 * 60 * 1000

/** Whether the daily check is due: never checked, a day passed, or the clock went back. */
export function updateFaellig(letzte: unknown, jetzt: number): boolean {
  const at = typeof letzte === 'object' && letzte !== null ? (letzte as { at?: unknown }).at : undefined
  if (typeof at !== 'number' || !Number.isFinite(at)) return true
  return jetzt - at >= UPDATE_ABSTAND_MS || at - jetzt > 60_000
}

export type UpdateLage = { branch: string; sauber: boolean; voraus: number; zurueck: number }
export type UpdateGrund = { grund: 'branch' | 'aenderungen' | 'voraus' }

/** What becomes of the clone: nothing new, pull, or leave it with a reason. */
export function updateEntscheidung(l: UpdateLage): 'aktuell' | 'ziehen' | UpdateGrund {
  if (l.zurueck <= 0) return 'aktuell'
  if (l.branch !== 'main') return { grund: 'branch' }
  if (!l.sauber) return { grund: 'aenderungen' }
  if (l.voraus > 0) return { grund: 'voraus' }
  return 'ziehen'
}

/**
 * The line of a git or installer error worth a toast: git's "fatal:"/"error:" line (hints come before
 * it), else the first line — a PowerShell `throw` puts its message first and its "+ …" noise after.
 */
export function meldung(text: string): string {
  const zeilen = text.split(/\r?\n/).map(z => z.trim()).filter(Boolean)
  return zeilen.find(z => /^(?:fatal|error):/i.test(z)) ?? zeilen[0] ?? ''
}

// Git never asks: a background session must not open a login window or wait on a console prompt.
const GIT_ENV = { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' }

type Lauf = (argv: string[], timeoutMs?: number) => Promise<{ exitCode: number; stdout: string; stderr: string }>

/** Runs a command; a start failure or a timeout reads as exit -1 with its message, never as a rejection. */
const laeufer = ($: Dollar): Lauf => (argv, timeoutMs = 30_000) =>
  $.process
    .run(argv, { timeoutMs, env: GIT_ENV })
    .catch((e: unknown) => ({ exitCode: -1, stdout: '', stderr: e instanceof Error ? e.message : String(e) }))

const pfad = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()

/**
 * The may-kit clone the panel was loaded from, or null. Only a repo that holds the plugin under
 * `mods/` and tracks the installer counts: a copy of the mod inside another repo (dotfiles, a vendored
 * folder) must never be pulled, nor its install.ps1 run.
 */
export async function kitFinden($: Dollar, lauf: Lauf = laeufer($)): Promise<string | null> {
  const top = await lauf(['git', '-C', $.plugin.root, 'rev-parse', '--show-toplevel'])
  if (top.exitCode !== 0) return null
  const repo = top.stdout.trim()
  if (!repo || !pfad($.plugin.root).startsWith(`${pfad(repo)}/mods/`)) return null
  const kit = await lauf(['git', '-C', repo, 'ls-files', '--error-unmatch', 'install.ps1', 'set-user-settings.cjs'])
  return kit.exitCode === 0 ? repo : null
}

/** Claims `key` for this session: write, wait, read back; false when another session wrote last. */
async function beanspruchen($: Dollar, key: string, wert: Record<string, unknown>, pause: number): Promise<boolean> {
  const ich = { ...wert, von: `${await $.session.id().catch(() => '')}-${Math.random()}` }
  await $.store.set(key, ich)
  if (pause > 0) await $.clock.sleep(pause)
  const stand = (await $.store.get(key).catch(() => undefined)) as { von?: unknown } | undefined
  return stand?.von === ich.von
}

/**
 * The daily network part: fetch, and fast-forward a clean `main` with nothing of its own ahead.
 * `jetzt` and `pause` are parameters for the tests; resolves to what happened (the person sees only
 * the toast). One fetch, then `merge --ff-only @{u}`: no second contact with the remote, so count and
 * subject in the toast are what came in, and the person's pull.rebase setting plays no part.
 */
export async function aktualisieren($: Dollar, repo: string, spr: Sprache = 'en', jetzt = Date.now(), pause = 2000, lauf: Lauf = laeufer($)): Promise<string> {
  const t = TEXTE[spr]
  if (!updateFaellig(await $.store.get(UPDATE_KEY).catch(() => undefined), jetzt)) return 'nicht-faellig'
  // Claimed before git runs: offline, the next try comes the next day, not with every turn. The store
  // gives no promise across processes; two sessions that both go on are harmless (see the merge).
  if (!(await beanspruchen($, UPDATE_KEY, { at: jetzt }, pause))) return 'andere-session'
  const git = (args: string[], timeoutMs?: number) => lauf(['git', '-C', repo, ...args], timeoutMs)

  if ((await git(['fetch', '--quiet', 'origin'], 60_000)).exitCode !== 0) return 'offline'
  const zaehlung = await git(['rev-list', '--left-right', '--count', 'HEAD...@{u}'])
  const [voraus, zurueck] = zaehlung.stdout.trim().split(/\s+/).map(Number)
  if (zaehlung.exitCode !== 0 || !Number.isInteger(voraus) || !Number.isInteger(zurueck)) return 'kein-upstream'
  const kopf = await git(['rev-parse', '--abbrev-ref', 'HEAD'])
  const status = await git(['status', '--porcelain', '--untracked-files=no'])
  if (kopf.exitCode !== 0 || status.exitCode !== 0) return 'kein-upstream'
  const branch = kopf.stdout.trim()
  const was = updateEntscheidung({ branch, sauber: status.stdout.trim() === '', voraus: voraus!, zurueck: zurueck! })
  if (was === 'aktuell') return 'aktuell'
  if (was !== 'ziehen') {
    const g = t.updateGrund
    $.ui.toast(t.updateWartet(was.grund === 'branch' ? g.branch(branch) : g[was.grund]))
    return was.grund
  }

  const betreff = (await git(['log', '-1', '--format=%s', '@{u}'])).stdout.trim()
  const merge = await git(['merge', '--ff-only', '--quiet', '@{u}'], 120_000)
  if (merge.exitCode !== 0) {
    // a second session merging at the same moment holds the index: it does the update
    if (/index\.lock/.test(merge.stderr)) return 'andere-session'
    $.ui.toast(t.updateWartet(t.updateGrund.pull(meldung(merge.stderr || merge.stdout))))
    return 'pull-fehler'
  }
  // At once after the merge: where the mod folder is watched, the new files reload this module about a
  // quarter second later, and what still awaits here may not run. The installer is no part of this:
  // installerPruefen catches it, after a reload in its session.start.
  $.ui.toast(t.updateFertig(zurueck!, betreff))
  return 'aktualisiert'
}

const INSTALL_KEY = 'installiert'

/**
 * Runs the installer whenever the clone's installer state differs from the last successful run: the
 * blobs of install.ps1 and set-user-settings.cjs plus the list of mods. State, not the diff of one
 * pull: a failed or interrupted run, a reload, or a pull by hand is caught at the next session start.
 * Local git only, no network. A failed run is retried at most once a day; elsewhere than Windows the
 * installer needs paths the panel does not know, so a toast asks for it, once per state.
 */
export async function installerPruefen($: Dollar, repo: string, spr: Sprache = 'en', jetzt = Date.now(), pause = 2000, lauf: Lauf = laeufer($)): Promise<string> {
  const t = TEXTE[spr]
  const git = (args: string[]) => lauf(['git', '-C', repo, ...args])
  const blobs = await git(['rev-parse', 'HEAD:install.ps1', 'HEAD:set-user-settings.cjs'])
  const mods = await git(['ls-tree', '-d', '--name-only', 'HEAD', 'mods/'])
  if (blobs.exitCode !== 0 || mods.exitCode !== 0) return 'unlesbar'
  const stand = `${blobs.stdout.trim()}\n${mods.stdout.trim()}`.replace(/\r/g, '')
  const alt = (await $.store.get(INSTALL_KEY).catch(() => undefined)) as { stand?: unknown; ok?: unknown; at?: unknown } | undefined
  if (alt?.stand === stand && (alt.ok === true || (typeof alt.at === 'number' && jetzt - alt.at < UPDATE_ABSTAND_MS))) return 'aktuell'
  if (!(await beanspruchen($, INSTALL_KEY, { stand, ok: false, at: jetzt }, pause))) return 'andere-session'
  if (!/^[A-Za-z]:[\\/]/.test(repo)) {
    $.ui.toast(t.updateInstallerSelbst)
    await $.store.set(INSTALL_KEY, { stand, ok: true, at: jetzt })
    return 'selbst'
  }
  const inst = await lauf(['powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', `${repo}/install.ps1`], 120_000)
  if (inst.exitCode !== 0) {
    $.ui.toast(t.updateInstallerFehler(meldung(inst.stderr || inst.stdout)))
    return 'installer-fehler'
  }
  await $.store.set(INSTALL_KEY, { stand, ok: true, at: jetzt })
  return 'installiert'
}

/**
 * The upkeep: the daily update, then (at session start, or right after an update) the installer
 * check. After a turn only the daily update is asked, one store read when nothing is due.
 */
async function pflegen($: Dollar, spr: Sprache, sitzungsstart: boolean) {
  if (!sitzungsstart && !updateFaellig(await $.store.get(UPDATE_KEY).catch(() => undefined), Date.now())) return
  const repo = await kitFinden($)
  if (!repo) return
  const r = await aktualisieren($, repo, spr)
  if (sitzungsstart || r === 'aktualisiert') await installerPruefen($, repo, spr)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const r = await next(e)
    pauseUhrStarten($)
    void pauseLesen($).catch(() => undefined)
    void umgebungLesen($)
      .catch(() => undefined)
      .then(async () => pflegen($, await read($, sprache), true))
      .catch(() => undefined)
    return r
  })

  // /clear: the conversation ends, the process goes on without a new session.start. Auto mode is carried
  // over to the next prompt; what the pause knew of this conversation's turns is over.
  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear') {
      autoNachClear = await read($, auto).catch(() => null)
      laufend = null
      pausiert = null
      pauseUebernommen = false
      weiterNachRunde = null
    }
    return next(e)
  })

  // Only watches the request go out (model, effort) and passes the stream through untouched.
  on('turn.step', async function* ($, e, next) {
    if (e.agentId === undefined) zuletzt = { modell: e.model, effort: typeof e.effort === 'string' ? e.effort : null }
    return yield* next(e)
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      rundeBei = ++folge
      // the pause order that came too late for the turn before starts a turn of its own: that one is
      // warned already (review 2026-12-05, M1: it got a second order)
      laufend = { turnId: e.turnId, gewarnt: istPauseBefehl(e.text) }
      // a turn that started after the pause began (a notification's, a chain order's): warned here
      await pauseLesen($).catch(() => undefined)
    }
    return next(e)
  })

  // During the pause a subagent's next tool call is refused: it reports and ends, and the turn waiting
  // on it reaches the pause order. The main loop keeps its tools (it secures its state with them), and so
  // do the engine's own forks (compaction, memory), whose ids no agent list names. Outside a pause no
  // wait at all. A guard that fails lets the call through: the pause coordinates the person's own
  // sessions and is no security boundary; a fault in it must not take tools away.
  on('tool.call', async ($, e, next) => {
    if (pauseAn && pausiert !== null && e.agentId !== undefined) {
      const agenten = await $.agent.list().catch(() => [])
      if (agenten.some(a => a.id === e.agentId)) {
        const t = TEXTE[await read($, sprache).catch((): Sprache => 'en')]
        return { deny: pauseArt === 'konto' ? t.kontoAgent : t.pauseAgent }
      }
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  on('prompt.submit', async ($, e, next) => {
    const wer = eingriff(e)
    if (wer === 'person') personBei = ++folge
    else if (wer === 'andere') andereBei = ++folge
    // after the count: a pause lifted at this very moment does not send its order to go on beside the
    // person's own prompt
    await pauseLesen($).catch(() => undefined)
    if (autoNachClear !== null) {
      const war = autoNachClear
      autoNachClear = null
      if (war) await autoSetzen($, true).catch(() => undefined)
    }
    // a typed /model or /compact is no prompt of the person's that would start auto mode's count over
    if (vonPerson(e) && !(e.command && LOKALE_BEFEHLE.has(e.command.name))) autoNeu()
    if (startetRelease(e.text)) await update($, releaseLaeuft, () => true).catch(() => undefined)
    // the person answered otherwise (or the switch's own order went out): the hint is spent
    if (!gehoertZumWechsel(e.command?.name)) await update($, modellwahl, () => null).catch(() => undefined)
    if (startetParallelReview(e.text)) {
      // typed or sent: the review runs in the background, the row moves on to the compaction (the panel's own
      // start has done both already, this changes nothing then)
      await update($, hinweis, (alt): Hinweis | null => (alt && alt.phase === 'review' ? nachParallelStart(alt) : alt)).catch(() => undefined)
      if ((await read($, reviewHintergrund).catch(() => null)) === null) {
        const vorher = await laufendeAgenten($)
        await update($, reviewHintergrund, (): ReviewHintergrund => ({ befehl: e.text, seit: Date.now(), vorher })).catch(() => undefined)
      }
    } else if (startetReview(e.text, e.command?.name)) {
      await update($, hinweis, (alt): Hinweis | null => (alt && alt.phase === 'review' ? { ...alt, phase: 'review-laeuft' } : alt)).catch(() => undefined)
    }
    const befehl = e.command?.name
    if (befehl === 'model' || befehl === 'effort') {
      const basis = zuletzt ?? (await aktuellLesen($))
      zuletzt = nachBefehl(basis, befehl, e.command?.args ?? '') ?? zuletzt
    }
    const lokal = befehl !== undefined && LOKALE_BEFEHLE.has(befehl)
    const eigen = e.origin?.kind === 'plugin' && e.origin.name === 'may-kit-panel'
    const pauseAuftrag = eigen && istPauseBefehl(e.text)
    const zusatz: string[] = []
    if (pauseAn && !lokal) {
      // a press on one of the panel's buttons hands its order over while its lock holds; a chain's order
      // (one that slipped past its last check) and the pause order are no step of the person's
      const knopf = eigen && !pauseAuftrag && sperre() !== null
      if (wer === 'person' || knopf) {
        // the chat is theirs until the pause ends: no order, no refused subagents, nothing after it
        pauseUebernommen = true
        pausiert = null
      } else if (wer === 'andere' && !pauseUebernommen) {
        // a notification, a peer, another plugin: told of the pause where a rewrite is taken (an engine
        // message that starts a turn takes none: that turn gets the order at its start)
        if (!e.isMeta || e.turnId !== undefined) {
          const t = TEXTE[await read($, sprache).catch((): Sprache => 'en')]
          zusatz.push(pauseArt === 'konto' ? t.kontoZeile : t.pauseZeile)
        }
        // it wakes a resting chat: that one carries on afterwards, unless it waits for the person's answer
        if (laufend === null && pausiert === null && !(await letzteAntwort($).then(offeneFrage, () => true))) pausiert = { personBei }
      }
    }
    // The engine's own message (a notification) and a local built-in command get no line: no model
    // turn of the person's begins with them. Skills and prompt commands (/code-review, …) do.
    if (!lokal && !e.isMeta && !pauseAuftrag) zusatz.push(kontextZeile(await laufendLesen($).catch(() => null)))
    return zusatz.length > 0 ? next({ ...e, context: [...(e.context ?? []), ...zusatz] }) : next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) {
      // the turn the pause order went into: what it ends with is the pause's, not a stage's
      const warGewarnt = laufend?.gewarnt === true
      laufend = null
      await pauseLesen($, true).catch(() => undefined)
      // lifted while this turn ran: what follows is decided on its answer, below
      let nachPause = weiterNachRunde
      weiterNachRunde = null
      let gelesen: string | undefined
      let kette = false
      try {
        // the language first: the review order a recommendation turns into is worded in it
        await umgebungLesen($).catch(() => undefined)
        const spr = await read($, sprache)
        const alt = await read($, hinweis)
        const ids = await laufendeAgenten($)
        const laufen = ids.length > 0
        const { antwort, inRunde } = await rundeLesen($)
        gelesen = antwort
        // A review in the background: the first turn's end after its order is its own turn's, which started the
        // reviewer; it ends with its result table, or once its reviewer runs no more.
        let hintergrund = await read($, reviewHintergrund).catch(() => null)
        if (hintergrund) {
          const jetzt = reviewerFestlegen(hintergrund, ids)
          if (hintergrundVorbei(inRunde, ids, jetzt)) {
            await update($, reviewHintergrund, () => null).catch(() => undefined)
            hintergrund = null
          } else if (jetzt !== hintergrund) {
            await update($, reviewHintergrund, () => jetzt).catch(() => undefined)
            hintergrund = jetzt
          }
        }
        const neu = nachAntwort(alt, antwort, alt?.phase === 'review-laeuft' && laufen, spr)
        const wahlAlt = await read($, modellwahl)
        const wahlNeu = wahlNachAntwort(wahlAlt, antwort)
        if (wahlNeu !== wahlAlt) await update($, modellwahl, () => wahlNeu).catch(() => undefined)
        // a release runs within its turn (merge script, deploys); once no subagent works on, it is done
        if (!laufen && (await read($, releaseLaeuft))) await update($, releaseLaeuft, () => false).catch(() => undefined)
        if (JSON.stringify(neu) !== JSON.stringify(alt)) await update($, hinweis, () => neu)
        // Auto mode: only after an answer (not an interrupt, an error or a refusal), not when the person
        // wrote into the turn, and never while a step of its own or a button's still hands over. During
        // the pause the chain is held for afterwards. Each reason is said and logged (2026-12-05).
        let grund: AutoGrund | null = null
        if (await read($, auto)) {
          if (e.reason !== 'answer') grund = 'abbruch'
          else if (e.answer.trim() === '') grund = 'leer'
          else if (personBei > rundeBei) grund = 'person'
          else if (schrittLaeuft()) grund = 'schritt'
          else if (sperre() !== null) grund = 'sperre'
          else {
            // a review in the background holds up neither compaction nor a switch; any other subagent does
            const andere = andereAgenten(ids, hintergrund)
            const plan = autoSchritte({ antwort, schluss: e.answer, alt, neu, wahl: wahlNeu, vorher: await read($, vorher), agentenLaufen: andere })
            const mitSchritt = plan.schritte.length > 0
            grund = !mitSchritt ? (plan.wartet ?? 'nichts') : pauseAn || warGewarnt ? 'pause' : 'ok'
            if (grund === 'pause') {
              // held for after the pause, not in a chat the person took over during it (review, L4)
              if (pauseAn) {
                if (!pauseUebernommen) pausiert = { personBei, plan, spr }
              } else if (nachPause) nachPause = { ...nachPause, plan, spr }
            } else if (mitSchritt || plan.wartet) {
              kette = mitSchritt
              ketteStarten($, plan, spr)
            }
          }
        }
        const art = grund === null ? null : hinweisArt(inRunde)
        if (art !== null && grund !== null) {
          // a step or a press of the panel's own: said only if this turn's closing text carries the hint
          // (an own compaction turn in VS Code must not report itself)
          const eigeneArbeit = grund === 'schritt' || grund === 'sperre'
          if (istStill(grund) && (!eigeneArbeit || hinweisArt(e.answer) !== null)) $.ui.toast(TEXTE[spr].autoNicht(TEXTE[spr].autoGrund[grund]))
          void protokollieren($, art, grund).catch(() => undefined)
        }
        // The daily update, one store read when nothing is due; not awaited, git may take a while. Not
        // beside a chain: after a pull the module reloads and would cut the chain off in the middle.
        // nor beside a chain that waits for this turn's end (review 2026-12-09, L3)
        if (!kette && !schrittLaeuft()) void pflegen($, spr, false).catch(() => undefined)
      } catch {
        // reading the transcript failed: keep the buttons as they were
      }
      // after the pause: a chain started on this answer carries on in place of the order to go on; without
      // the answer read, weiterMachen reads it itself
      if (nachPause && !kette) void weiterMachen($, nachPause, gelesen).catch(() => undefined)
      // a chain that waited for this turn to end (the compaction after a review in the background)
      rundenWarterWecken($, e.reason === 'answer' ? 'antwort' : 'abbruch')
    }
    return next(e)
  })

  // Any compaction (button, /compact, automatic): spinner while it runs; a compaction
  // that stands starts the row over, a skipped or failed one leaves the hint as it was.
  on('session.compact', async ($, e, next) => {
    if (e.trigger === 'precompute' || e.agentId !== undefined) return next(e)
    await update($, komprimiert, () => true).catch(() => undefined)
    try {
      const r = await next(e)
      if (r.skip === undefined) {
        await update($, hinweis, () => null).catch(() => undefined)
        // the switch's compaction is done (by its button or by hand); model and effort remain
        await update($, modellwahl, (w): Modellwahl | null => (w ? { ...w, compactOffen: false } : w)).catch(() => undefined)
      }
      return r
    } finally {
      await update($, komprimiert, () => false).catch(() => undefined)
    }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    // Never name a variable `h`: JSX compiles to the global `h`, a local one shadows it.
    const spr = await read($, sprache)
    const t = TEXTE[spr]
    const stand = await read($, hinweis)
    const laeuftCompact = await read($, komprimiert)
    const modusJetzt = await read($, modus)
    const mitRelease = await read($, hatRelease)
    const laeuftRelease = await read($, releaseLaeuft)
    const schnell = modusJetzt === 'schnell'
    const mitSperren = await read($, hatSperren)
    const schwerOhne = await read($, schwerlastAus)
    const hilfeOffen = await read($, hilfe)
    const wahl = await read($, modellwahl)
    const zurueckZu = await read($, vorher)
    const autoJetzt = await read($, auto)
    // false, or the kind of pause (a `true` an older version left in the session reads as "netz")
    const pauseWertJetzt = (await read($, pause)) as boolean | PauseArt
    const pauseJetzt = pauseWertJetzt !== false
    const kontoPauseJetzt = pauseWertJetzt === 'konto'
    const hintergrundJetzt = await read($, reviewHintergrund)
    const els = $.ui.resolve(e)
    const { Box, Text, Button } = els
    const Svg = 'Svg' in els ? (els.Svg as ElementConstructor<SvgProps>) : undefined
    const arbeitet = e.props.isWorking

    const reviewDran = stand?.phase === 'review'
    const reviewLaeuft = stand?.phase === 'review-laeuft'
    const reviewErledigt = stand?.reviewErledigt === true
    const compactDran = stand?.phase === 'compact'
    const reviewBefehl = stand?.reviewBefehl ?? null
    const compactBefehl = stand?.compactBefehl ?? null

    // Spinner plus the running action's name as a plain button: pressed, it clears the indicator
    // by hand, the way out when the end never got reported (a reload, a process that died).
    const laedt = (key: 'review' | 'compact' | 'live', text: string, onPress: () => void) => (
      <Box key={`${key}-laeuft`} flexDirection="row" alignItems="center" columnGap={1}>
        {Svg ? <Svg source={SPINNER} alt="" width={12} height={12} /> : <Text dimColor>◌</Text>}
        <Button key={key} label={text} plain dimColor onPress={onPress} />
      </Box>
    )

    // Nothing stored (a reload or rename lost it, or the answer came before the mod loaded):
    // the press reads the last answer itself, so the buttons never depend on what was stored.
    const reviewDruecken = async () => {
      if (arbeitet) return $.ui.toast(t.arbeitet)
      if (schrittLaeuft()) return $.ui.toast(t.schrittLaeuftNoch)
      const r = sperre()
      if (r) return $.ui.toast(t.unterwegs[r])
      const s = sperren('review')
      const jetzt = stand && reviewBefehl ? stand : nachAntwort(null, await letzteAntwort($).catch(() => ''), false, spr)
      if (!jetzt?.reviewBefehl || jetzt.phase !== 'review') {
        freigeben(s)
        return $.ui.toast(t.keinReview)
      }
      void reviewSenden($, jetzt, jetzt.reviewBefehl, s, spr) // not awaited, as with compacting below
    }
    // A double click's second press lands here once the row redrew (the spinner keeps the
    // button's key): right after the start it is that press, not a tick-off.
    const reviewAbhaken = () => {
      if (doppelklick('review')) return
      void update($, hinweis, (alt): Hinweis | null => (alt ? { ...alt, phase: 'compact', reviewErledigt: true } : alt)).catch(() => undefined)
      $.ui.toast(t.reviewErledigt)
    }
    // Always compacts at once (the person's choice, 2026-11-03): with the instructions of the
    // stored hint, else of the last answer's /compact line, else with none. A review that is
    // merely due does not stand in the way (the person may skip it); a running one does, as the
    // reviewer's commits and findings would be compacted away under it.
    const compactDruecken = async () => {
      if (reviewLaeuft) return $.ui.toast(t.reviewLaeuftNoch)
      if (arbeitet) return $.ui.toast(t.arbeitet)
      if (schrittLaeuft()) return $.ui.toast(t.schrittLaeuftNoch)
      const r = sperre()
      if (r) return $.ui.toast(t.unterwegs[r])
      const s = sperren('compact')
      const antwort = await letzteAntwort($).catch(() => '')
      const befehl = compactBefehl ?? compactAus(antwort)
      // Not awaited: a press has 10 s, a compaction takes longer (2026-11-03 "ui.press hook
      // skipped: ran past its 10s budget"). The engine lets work a press leaves running finish.
      // after a review in the background the last answer is its one-line turn: the compact hint that is due
      // stood beside the recommendation, and the next stage goes on after it (review 2026-12-09, L5)
      const nachParallel = compactDran && stand?.parallel === true && wahl === null && !offeneFrage(antwort)
      void komprimieren($, befehl, s, spr, gehtWeiter(antwort, wahl !== null) || nachParallel)
    }

    // As with the review: nothing stored, the press reads the last answer itself.
    const modellDruecken = async () => {
      if (arbeitet) return $.ui.toast(t.arbeitet)
      if (schrittLaeuft()) return $.ui.toast(t.schrittLaeuftNoch)
      const r = sperre()
      if (r) return $.ui.toast(t.unterwegs[r])
      const s = sperren('modell')
      const jetzt = wahl ?? modellAus(await letzteAntwort($).catch(() => ''))
      if (!jetzt) {
        freigeben(s)
        return $.ui.toast(t.keinWechsel)
      }
      void modellWechseln($, jetzt, s, undefined, spr) // not awaited: a compaction runs past the press's 10 s
    }
    const wahlName = wahl ? `${modellName(wahl.modell)} ${wahl.effort}` : null
    const vorherName = zurueckZu ? `${modellKurz(zurueckZu.modell)}${zurueckZu.effort ? ` ${zurueckZu.effort}` : ''}` : null
    const zurueckDruecken = () => {
      if (arbeitet) return $.ui.toast(t.arbeitet)
      if (schrittLaeuft()) return $.ui.toast(t.schrittLaeuftNoch)
      const r = sperre()
      if (r) return $.ui.toast(t.unterwegs[r])
      if (!zurueckZu) return $.ui.toast(t.nichtsZurueck)
      void modellZuruecksetzen($, zurueckZu, sperren('zurueck'), spr)
    }

    const liveDruecken = () => {
      if (arbeitet) return $.ui.toast(t.arbeitet)
      if (schrittLaeuft()) return $.ui.toast(t.schrittLaeuftNoch)
      const r = sperre()
      if (r) return $.ui.toast(t.unterwegs[r])
      void befehlSenden($, releaseBefehl(spr), sperren('release'), true, spr)
    }
    const releaseAbhaken = () => {
      if (doppelklick('release')) return
      void update($, releaseLaeuft, () => false).catch(() => undefined)
    }
    const blitzDruecken = () => {
      if (arbeitet) return $.ui.toast(t.arbeitet)
      if (schrittLaeuft()) return $.ui.toast(t.schrittLaeuftNoch)
      const r = sperre()
      if (r) return $.ui.toast(t.unterwegs[r])
      void befehlSenden($, modusBefehl(modusJetzt, spr), sperren('modus'), false, spr)
    }

    // Unlike the other buttons nothing goes through the session: the press rewrites this machine's
    // untracked `.claude/sperren.local` itself; the lock hook reads it afresh with every command.
    const schwerDruecken = async () => {
      try {
        const alt = await $.fs.read('.claude/sperren.local').then(String, () => '')
        const neu = schwerlastUmschalten(alt)
        await $.fs.write('.claude/sperren.local', neu)
        const aus = schwerlastAusAus(neu)
        await update($, schwerlastAus, () => aus).catch(() => undefined)
        $.ui.toast(aus ? t.schwerToastAus : t.schwerToastAn)
      } catch (err) {
        $.ui.toast(t.schwerNichtGeschrieben(err instanceof Error ? err.message : String(err)))
      }
    }

    // Like the heavy-load button nothing goes through the session: the press switches this chat's auto
    // mode, kept with the conversation. A hint already on the row is not carried out by the press; its
    // own button is right beside.
    const autoDruecken = async () => {
      try {
        const neu = !autoJetzt
        autoNachClear = null
        await autoSetzen($, neu)
        $.ui.toast(neu ? t.autoAn : t.autoAus)
      } catch (err) {
        $.ui.toast(t.autoNichtGeschrieben(err instanceof Error ? err.message : String(err)))
      }
    }

    // Works while Claude works, that is its point. The press writes the store for every chat on this
    // machine (each reads it every 2 s) and acts on this chat at once.
    const pauseDruecken = async () => {
      try {
        const neu = !pauseJetzt
        await $.store.set(PAUSE_KEY, neu ? { an: true, seit: Date.now(), art: 'netz' } : { an: false, seit: Date.now(), art: kontoPauseJetzt ? 'konto' : 'netz' })
        $.ui.toast(neu ? t.pauseAnToast : t.pauseAusToast)
      } catch (err) {
        return $.ui.toast(t.pauseNichtGeschrieben(err instanceof Error ? err.message : String(err)))
      }
      void pauseLesen($).catch(() => undefined)
    }
    // The account-switch pause (2026-12-09): the same switch with the kind "konto" and the account it began
    // on; it ends by itself once claude-switch has changed the account (kontoPruefen). During it a press lifts
    // it as ▶ does; during a pause for the internet a press turns that one into an account-switch pause,
    // without a second order to the chats it has stopped already.
    const kontoDruecken = async () => {
      try {
        if (kontoPauseJetzt) {
          await $.store.set(PAUSE_KEY, { an: false, seit: Date.now(), art: 'konto' })
          $.ui.toast(t.pauseAusToast)
        } else {
          const datei = await kontoDateiPfad($)
          const konto = await kontoLesen($, datei)
          await $.store.set(PAUSE_KEY, { an: true, seit: Date.now(), art: 'konto', ...(konto && datei ? { konto, datei } : {}) })
          // a pause for the internet turned into this one sends no second order: no note gets written (L7)
          $.ui.toast(!konto ? t.kontoNichtLesbar : pauseJetzt ? t.kontoUmgestellt : t.kontoAnToast)
        }
      } catch (err) {
        return $.ui.toast(t.pauseNichtGeschrieben(err instanceof Error ? err.message : String(err)))
      }
      void pauseLesen($).catch(() => undefined)
    }
    const hintergrundAbhaken = () => {
      // the second press of the double click that started it (review 2026-12-09, L1)
      if (doppelklick('review')) return
      void update($, reviewHintergrund, () => null).catch(() => undefined)
      $.ui.toast(t.reviewErledigt)
    }

    // Hover help: each button sits in a Box of its hover group; the matching text, drawn hidden
    // right of the row, shows while the pointer rests on the button (no hook runs, BoxHoverProps).
    const tipps: Array<[string, string]> = [
      ['modell', wahl && wahlName ? t.tipp.modellMit(wahlName, wahl.compactOffen, wahl.plan, wahl.planung) : t.tipp.modellOhne],
      ['zurueck', t.tipp.zurueck(vorherName)],
      ['review', reviewDran ? t.tipp.review : reviewLaeuft ? t.tipp.reviewLaeuft : hintergrundJetzt ? t.tipp.reviewHintergrund : t.tipp.review],
      ['compact', laeuftCompact ? t.tipp.compactLaeuft : t.tipp.compact],
      ['auto', autoJetzt ? t.tippAutoAn : t.tippAutoAus],
      ['pause', pauseJetzt ? t.tippPauseAn : t.tippPauseAus],
      ['konto', kontoPauseJetzt ? t.tippKontoAn : t.tippKonto],
      ['live', laeuftRelease ? t.tipp.liveLaeuft : t.tipp.live],
      ['blitz', schnell ? t.tipp.blitzAn : t.tipp.blitzAus],
      ['schwer', schwerOhne ? t.tipp.schwerAn : t.tipp.schwerAus],
    ]
    // The same texts as a list beneath the row, for the buttons drawn now; "?" opens and closes it.
    const namen: Record<string, string> = {
      modell: t.modell,
      zurueck: t.zurueck,
      review: t.review,
      compact: t.compact,
      auto: t.auto,
      pause: PAUSE,
      konto: KONTO,
      live: t.live,
      blitz: BLITZ,
      schwer: SCHWER,
    }
    const sichtbar = tipps.filter(
      ([id]) =>
        (id !== 'live' || mitRelease) &&
        (id !== 'blitz' || modusJetzt !== null) &&
        (id !== 'schwer' || mitSperren) &&
        (id !== 'zurueck' || zurueckZu !== null),
    )
    const hilfeUmschalten = () => {
      void update($, hilfe, offen => !offen).catch(() => undefined)
    }

    const mitTipp = (id: string, inhalt: RenderChildren) => (
      <Box key={`tipp-${id}`} hover={{ scope: `may-kit-panel-${id}` }}>
        {inhalt}
      </Box>
    )

    const compactAbhaken = () => {
      if (doppelklick('compact')) return
      void update($, komprimiert, () => false).catch(() => undefined)
    }

    return (
      <Box flexDirection="column">
      <Box flexDirection="row" alignItems="center" columnGap={1}>
        {mitTipp(
          'modell',
          <Button
            key="modell"
            label={wahlName ? `→ ${wahlName}` : t.modell}
            variant={wahl ? 'primary' : 'secondary'}
            dimColor={!wahl}
            onPress={modellDruecken}
          />,
        )}
        {zurueckZu ? mitTipp('zurueck', <Button key="zurueck" label={`↺ ${vorherName}`} variant="secondary" onPress={zurueckDruecken} />) : null}
        {mitTipp(
          'review',
          // a review that is due comes first, then one running in the foreground, then the one in the
          // background (review 2026-12-09, M3: the spinner hid a new recommendation)
          !reviewDran && reviewLaeuft ? (
            laedt('review', t.reviewLaeuft, reviewAbhaken)
          ) : !reviewDran && hintergrundJetzt ? (
            laedt('review', t.reviewHintergrund, hintergrundAbhaken)
          ) : (
            <Button
              key="review"
              label={reviewErledigt ? `✓ ${t.review}` : t.review}
              variant={reviewDran ? 'primary' : 'secondary'}
              dimColor={!reviewDran}
              onPress={reviewDruecken}
            />
          ),
        )}
        {mitTipp(
          'compact',
          laeuftCompact ? (
            laedt('compact', t.compactLaeuft, compactAbhaken)
          ) : (
            <Button
              key="compact"
              label={t.compact}
              variant={compactDran ? 'primary' : 'secondary'}
              dimColor={!compactDran || reviewLaeuft}
              onPress={compactDruecken}
            />
          ),
        )}
        {mitTipp('auto', <Button key="auto" label={t.auto} variant={autoJetzt ? 'primary' : 'secondary'} dimColor={!autoJetzt} onPress={autoDruecken} />)}
        {mitTipp(
          'pause',
          <Button
            key="pause"
            label={pauseJetzt ? t.pauseWeiterLabel : PAUSE}
            variant={pauseJetzt ? 'primary' : 'secondary'}
            dimColor={!pauseJetzt}
            onPress={pauseDruecken}
          />,
        )}
        {mitTipp(
          'konto',
          <Button key="konto" label={KONTO} variant={kontoPauseJetzt ? 'primary' : 'secondary'} dimColor={!kontoPauseJetzt} onPress={kontoDruecken} />,
        )}
        {mitRelease
          ? mitTipp(
              'live',
              laeuftRelease ? (
                laedt('live', t.liveLaeuft, releaseAbhaken)
              ) : (
                <Button key="live" label={t.live} variant="secondary" dimColor onPress={liveDruecken} />
              ),
            )
          : null}
        {modusJetzt !== null
          ? mitTipp(
              'blitz',
              // Right beside "?" (the person, 2026-11-03). Only the emoji, no "an"/"aus": the label
              // drew as a long button. An emoji keeps its own colour, so the button's state says the
              // mode: highlighted is fast mode (every finished change goes to production unasked),
              // dim is careful mode.
              <Button key="blitz" label={BLITZ} variant={schnell ? 'primary' : 'secondary'} dimColor={!schnell} onPress={blitzDruecken} />,
            )
          : null}
        {mitSperren
          ? mitTipp(
              'schwer',
              <Button key="schwer" label={SCHWER} variant={schwerOhne ? 'primary' : 'secondary'} dimColor={!schwerOhne} onPress={schwerDruecken} />,
            )
          : null}
        <Button key="hilfe" label={hilfeOffen ? t.hilfeZu : '?'} variant="secondary" dimColor onPress={hilfeUmschalten} />
        {tipps.map(([id, text]) => (
          <Box key={`tipptext-${id}`} display="none" hover={{ display: 'flex', scope: `may-kit-panel-${id}` }}>
            <Text dimColor>{text}</Text>
          </Box>
        ))}
      </Box>
      {hilfeOffen
        ? sichtbar.map(([id, text]) => (
            <Box key={`hilfe-${id}`}>
              <Text dimColor wrap="wrap">
                {namen[id]}: {text}
              </Text>
            </Box>
          ))
        : null}
      {hilfeOffen ? (
        <Box key="hilfe-update">
          <Text dimColor wrap="wrap">
            {t.hilfeUpdate}
          </Text>
        </Box>
      ) : null}
      </Box>
    )
  })
}
