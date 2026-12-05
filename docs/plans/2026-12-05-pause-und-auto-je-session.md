# Pause für alle Sessions, Automodus je Session (may-kit-panel)

Stand 2026-12-05. Auftrag von Marius: Pause-Knopf, damit jede Session so schnell wie möglich anhält (Internet gleich weg, Unterbrechung); Automodus je Session statt für alle; „greift in manchen Sessions nicht, ich muss noch auf Komprimieren klicken“.

Entscheidungen (AskUserQuestion 2026-12-05): Pause **sanft** (sicherer Punkt, kein Abbruch wie Esc). Pause aus → **nur unterbrochene Sessions machen weiter**, nicht wenn Marius dort inzwischen selbst geschrieben hat.

## 0. Befund „Auto greift nicht“

Ausgewertet: alle Turn-Enden mit Hinweis in `~/.claude/projects/*/*.jsonl` seit 2026-11-19 (Skript im Scratchpad, `auto-analyse.cjs`). 21 Fälle; Auto handelte in 15 nach 0–1 s (Review-Order, `/model`, `/compact`). Nicht gehandelt:

| Fall | Grund |
|---|---|
| 47b9cb63 05.12. 11:19, 3c773a54 30.11. 16:31 | echte Frage in der Antwort („Gibst du den Plan … frei?“, „**Offen:** Ist Tranche 2 frei …?“) → Komprimieren absichtlich gehalten, Marius drückte von Hand (288 s) |
| 61c15022 30.11. 16:55 | `**Next:**` + Planfreigabe-Frage → absichtlich gehalten |
| 3c773a54 30.11. 20:35 | Hinweis trägt `/clear` statt `/compact` → `compactAus` liest nur `/compact` |
| ec8fb25d 23.11. 16:20 | `Commits: (the merge commit, once it exists)` → keine SHAs |
| fac5c5da 23.11. 18:05 | Review mit SHAs, danach endet das Transkript (Chat geschlossen) → nicht beurteilbar |

**Ursache:** auf diesem PC kein Defekt nachgewiesen; hier hält vor allem die Regel aus Review 2026-11-19 an (jede Frage hält das Komprimieren an, obwohl §3a Frage **und** Compact-Hinweis erlaubt).

**Aber (Marius, 2026-12-05):** Den Automodus nutzt er fast nur auf dem **Laptop**, an diesem PC kaum. Die Auswertung oben sagt über den Laptop nichts; dort ist die Ursache **nicht belegt**. Kandidaten aus dem Code, die heute **ohne Toast** nichts tun (`turn.complete`, Bedingung vor `autoSchritte`):
- `personBei > rundeBei` — eine Nachricht der Person kam in die Runde,
- `schrittLaeuft()` — ein eigener Schritt gilt noch als laufend (bis 10 min),
- `sperre() !== null` — ein Knopfdruck übergibt noch (bis 30 s),
- `e.reason !== 'answer'` oder leere `e.answer`,
- `autoSchritte` liefert nichts, obwohl ein Hinweis dasteht (Review schon gestartet, keine SHAs, `/clear`, alter Stand `review-laeuft`),
- eine ältere Mod-Version auf dem Laptop (das tägliche Update wartet bei lokalen Änderungen, anderem Branch oder eigenen Commits nur mit einem Toast am Tag).

Deshalb Teil D: Gründe sichtbar machen und protokollieren, statt auf Verdacht zu reparieren (§6).

## A. Automodus je Session

- Atom `auto` wird Session-Wert, geschrieben mit `update($, auto, fn, { lasts: 'transcript' })`: Resume und Komprimieren behalten ihn. Der Store-Schlüssel `auto` (`AUTO_KEY`) wird nicht mehr gelesen noch geschrieben; `umgebungLesen` fasst `auto` nicht mehr an.
- Neuer Chat: aus.
- `/clear` (startet ohne gehaltene Werte): `session.end` mit `reason === 'clear'` merkt den Wert in der Modulvariablen `autoNachClear`; der nächste `prompt.submit` schreibt ihn zurück (mit `lasts`) und leert die Variable.
- `abbruch` der Kette fragt `read($, auto)` statt des Stores (Grund `'aus'` bleibt).
- Texte DE/EN: `autoAn` „Automodus an (dieser Chat)“, `tippAutoAn/Aus` ohne „alle Chats“.

## B. Frage am Schnittpunkt (umgesetzt 2026-12-05 mit dem Auftrag „B Frage+Compact ohne weiter“)

In `autoSchritte`, Zweig `compact`: Fragt die Antwort, wird trotzdem komprimiert, aber **ohne** Auftrag zum Weitermachen (`{ art: 'compact', befehl, weiter: false }`, `wartet: null`), Toast `autoSchritt.compactWartet` „Auto: komprimiere, danach wartet die Session auf deine Antwort“. Begründung: §3a erlaubt das Komprimieren mit offener Frage ausdrücklich; die Gefahr aus Review 2026-11-19 war der Auftrag „weiter“ über Marius' Kopf hinweg, und der entfällt. Unverändert: `**Next:**` mit Frage bleibt gehalten (Planfreigabe gehört Marius), laufende Subagenten halten weiter an, `/clear` bleibt Handarbeit.

## C. Pause für alle Sessions

**Schalter:** Store-Schlüssel `PAUSE_KEY = 'pause'`, Wert `{ an: boolean, seit: number }` (gilt für alle Chats auf dem Rechner). Atom `pause` (Kopie für die Zeile, Typ in `types/index.d.ts`).

**Knopf** `key="pause"`, direkt rechts von „Auto“: aus → Label `⏸`, `secondary`, dim; an → `▶ Weiter` / `▶ Resume`, `primary`. Druck: `$.store.set(PAUSE_KEY, { an: !jetzt, seit: Date.now() })`, Toast, dann `void pauseLesen($)` für die eigene Session. Schreibfehler → Toast, nichts sonst. Tipp- und Hilfetexte ergänzen.

**Modulzustand** (je Prozess, ein Reload setzt ihn zurück):
- `pauseAn: boolean` — zuletzt gelesener Schalter.
- `laufend: { turnId: string; gewarnt: boolean; vonPerson: boolean } | null` — laufende Runde der Hauptschleife; gesetzt in `turn.start` (ohne `agentId`), `null` in `turn.complete` (ohne `agentId`).
- `naechste: 'person' | 'gewarnt' | null` — vom `prompt.submit` während der Pause für die gleich startende Runde gesetzt, in `turn.start` verbraucht.
- `pausiert: { personBei: number } | null` — diese Session wurde angehalten und soll nach der Pause weitermachen.
- `pauseUhr` — Handle von `$.clock.every`.

**Erkennen:** `session.start` startet `pauseUhr = $.clock.every(2000, () => void pauseLesen($).catch(() => undefined))` (vorher altes `cancel()`). Zusätzlich `pauseLesen` am Anfang von `prompt.submit`, `turn.start`, `turn.complete`. `pauseLesen` liest den Store; bei Wechsel Atom aktualisieren und `pauseBeginnt` bzw. `pauseEndet`; ohne Wechsel und `pauseAn` die Nachprüfung (unten).

**`pauseBeginnt($)`:**
1. `laufend` und nicht `laufend.vonPerson` und nicht `laufend.gewarnt` → `laufend.gewarnt = true`, `pausiert = { personBei }`, `$.prompt.submit({ text: t.pauseBefehl, wait: false, asUser: true })` (landet nach den laufenden Werkzeugaufrufen in der Runde).
2. sonst `await agentenLaufen($)` oder `schrittLaeuft()` (Hintergrund-Subagent, Auto-Kette, Komprimieren) → `pausiert = { personBei }`.
3. sonst (Session ruht) → nichts.
4. Toast nur in der Session, die gedrückt hat (im Druck-Handler), nicht in allen.

**Nachprüfung während `pauseAn`** (jeder Poll und `turn.start`): `laufend && !laufend.gewarnt && !laufend.vonPerson` → wie Schritt 1. Fängt Runden, die nach dem Wechsel ohne Kontextzeile starteten.

**`prompt.submit` während `pauseAn`:**
- `eingriff(e) === 'person'` und kein lokaler Befehl → Marius übernimmt: `pausiert = null`, `naechste = 'person'`, keine Zeile.
- eigene Panel-Nachricht (`origin.kind === 'plugin'`, `name === 'may-kit-panel'`) → nichts (der Pause-Auftrag selbst, ein Befehl).
- sonst (Benachrichtigung, Hintergrundaufgabe, anderes Plugin), kein lokaler Befehl → Kontextzeile `t.pauseZeile` anhängen, `naechste = 'gewarnt'`, `pausiert ??= { personBei }`.

**`turn.start`** (Hauptschleife): `laufend = { turnId, gewarnt: naechste === 'gewarnt', vonPerson: naechste === 'person' }`, `naechste = null`, dann Nachprüfung.

**Subagenten:** `on('tool.call', …)` für alle Werkzeuge: `pauseAn && pausiert !== null && e.agentId !== undefined` → `{ deny: t.pauseAgent }`, sonst `next(e)`; `.catch(($, e, next) => next(e))` (eine Wache, die scheitert, sperrt nichts). Nur Modulvariablen, kein Store-Lesen je Aufruf. Werkzeuge der Hauptschleife bleiben frei: Sie braucht sie zum Sichern (Commit, Notiz).

**Automodus:** `turn.complete` startet keine Kette, solange `pauseAn` (Bedingung ergänzen). `abbruch` liefert zuerst `'pause'`, wenn `pauseAn` → Toast `autoHalt.pause` „Auto angehalten: Pause“. Der Typ des Abbruchgrunds wird um `'pause'` erweitert.

**`pauseEndet($)`:** `pausiert !== null && personBei === pausiert.personBei` → `pausiert = null`, Toast `pauseWeiter`, `$.prompt.submit({ text: t.pauseFortsetzen, asUser: true })` (ohne `wait: false`: wartet, bis die Session ruht). Sonst nur `pausiert = null`.

**Texte** (DE; EN sinngemäß):
- `pauseBefehl`: „Pause: Ich muss unterbrechen, gleich ist vielleicht das Internet weg. Beginne keinen neuen Schritt. Bring nur die angefangene Änderung in einen sauberen Zustand, committe deine fertigen eigenen Änderungen (`git commit --only`) oder notiere den Stand im Plan, und beende die Runde mit einer Zeile Stand.“
- `pauseZeile`: „may-kit: PAUSE ist an. Beginne nichts Neues; sichere höchstens den Stand und beende die Runde mit einer Zeile Stand.“
- `pauseAgent`: „may-kit: PAUSE. Keine weiteren Werkzeugaufrufe; melde knapp, was fertig und was offen ist, und beende dich.“
- `pauseFortsetzen`: „Pause vorbei. Mach da weiter, wo du aufgehört hast.“
- Toasts: `pauseAn` „Pause für alle Sessions: laufende Runden kommen zum Halt“, `pauseAus` „Pause aufgehoben“, `pauseWeiter` „Pause vorbei: diese Session macht weiter“, `pauseNichtGeschrieben(g)`.

## D. Warum Auto nicht handelt: sichtbar und protokolliert

- In `turn.complete` (Hauptschleife, Auto an): Trägt die Antwort einen Hinweis (`traegtHinweis`, `modellAus`, `eskaliert`), wird ein Grund bestimmt: `ok` (Kette gestartet), `frage`, `agenten`, `person`, `schritt`, `sperre`, `pause`, `abbruch` (`reason` ≠ `answer`), `leer`, `nichts` (`autoSchritte` ohne Schritt). Die bisher stillen Gründe (`person`, `schritt`, `sperre`, `abbruch`, `leer`, `nichts`) bekommen einen Toast „Auto handelt nicht: <Grund>“; `frage`/`agenten` behalten ihre Toasts.
- Protokoll im Store unter `autoProtokoll`: Liste der letzten 50 Einträge `{ at, sitzung (8 Zeichen der Session-ID), art ('review' | 'compact' | 'next' | 'eskalation'), grund, version (plugin.json) }`, bei jedem Turn-Ende mit Hinweis und Auto an. Liegt in `~/.claude/plugins/store/may-kit-panel_inline-<hash>.json`, auf jedem Rechner für sich. Schreibfehler schlucken.
- `tools/auto-analyse.cjs` ins Repo (aus dem Scratchpad, bereinigt): wertet `~/.claude/projects/*/*.jsonl` seit einem Datum aus, wie in §0. Auf dem Laptop: `node tools/auto-analyse.cjs %USERPROFILE%\.claude\projects 2026-11-19`.
- Auf dem Laptop zuerst prüfen, welche Version läuft: `git -C <may-kit-Klon> log -1 --oneline` und `git status`.

## Dateien

| Datei | Änderung |
|---|---|
| `mods/may-kit-panel/hooks/register.tsx` | A, B, C, D |
| `tools/auto-analyse.cjs` | neu (D) |
| `mods/may-kit-panel/types/index.d.ts` | `pause: boolean`; Doc von `auto` („dieser Chat“) |
| `mods/may-kit-panel/tests/zeile.test.tsx` | `autoBuehne` auf Atom statt Store; neue Tests (unten) |
| `mods/may-kit-panel/tests/hinweis.test.ts` | `autoSchritte` mit Frage + Compact → `weiter: false` |
| `mods/may-kit-panel/.claude-plugin/plugin.json` | 0.5.2 → 0.6.0 |
| `README.md`, `INSTALL.md` | Knopftabelle, Abschnitt Automodus (je Chat, Frage), Abschnitt Pause |
| `CLAUDE.md` §3 „Mechanics“ | Auto je Chat; ein Satz: Eine PAUSE-Nachricht des Panels heißt nichts Neues beginnen, Stand sichern, Runde mit einer Zeile Stand beenden |

## Invarianten

- Pause bricht nie hart ab und verweigert der Hauptschleife kein Werkzeug.
- Höchstens ein Pause-Auftrag je Runde (`gewarnt`).
- Eine Runde, die Marius während der Pause selbst startet, wird weder angehalten noch später fortgesetzt.
- Fortsetzen nur in Sessions, die die Pause tatsächlich angehalten hat.
- Während der Pause startet keine Auto-Kette, eine laufende bricht vor ihrem nächsten Schritt ab.

## Randfälle

- Pause an und aus innerhalb von 2 s: andere Sessions sehen sie evtl. nicht. Hinnehmbar.
- Langer Vordergrund-Subagent (Review): seine nächsten Werkzeugaufrufe werden verweigert, er meldet sich, dann sieht die Runde den Pause-Auftrag.
- Komprimieren läuft (VS Code: `/compact`-Runde): Auftrag landet danach als eigene Runde; die Kette schickt kein „weiter“.
- Reload während der Pause: `laufend` unbekannt → keine Nachprüfung bis zur nächsten Runde. Selten, hinnehmbar.
- Sperren-Hook: Das Rundenende gibt die Sperren der Session frei; Pause entsperrt also auch.
- Offline: Store und Uhr sind lokal, die Pause wirkt; das Fortsetzen schickt erst, wenn Marius „Weiter“ drückt.

## Tests (`claude plugin test mods/may-kit-panel`)

1. Auto-Knopf schreibt das Atom (mit `lasts`), der Store bleibt ohne `auto`; Auto aus über das Atom stoppt die Kette.
2. `/clear`: `session.end { reason: 'clear' }`, danach ein Prompt → Auto noch an.
3. `autoSchritte`: Frage + Compact → ein Schritt `compact` mit `weiter: false`; `**Next:**` + Frage → gehalten (wie bisher).
4. Pause während laufender Runde: Store `pause.an = true`, Uhr +2 s → genau ein Pause-Auftrag (`wait: false`); nach weiteren 4 s kein zweiter.
5. `tool.call` mit `agentId` während der Pause → `deny`; ohne `agentId` → durchgelassen.
6. `turn.complete` mit Review-Empfehlung während der Pause → keine Auto-Kette.
7. Pause aus → Fortsetzen-Auftrag genau einmal; hat Marius währenddessen geschrieben → keiner.
8. Pause, während die Session ruht → weder Auftrag noch Fortsetzen.
9. Benachrichtigung während der Pause → Kontextzeile `pauseZeile` am Prompt.
10. Knopf: Label und Variante für an/aus.
11. D: Turn-Ende mit Hinweis, Person schrieb in die Runde → Toast „Auto handelt nicht: …“ und Protokolleintrag `grund: 'person'`; gestartete Kette → Eintrag `ok`; Protokoll hält höchstens 50 Einträge.

## Prüfung

- `claude plugin validate mods/may-kit-panel`, `claude plugin test mods/may-kit-panel` grün.
- Von Hand (Marius): zwei VS-Code-Chats, einer arbeitet; Pause → er beendet die Runde mit Stand, der ruhende bleibt still; Weiter → nur der erste macht weiter.

## Mögliche Regressionen

- Bestehende Auto-Tests nutzen den Store-Schlüssel `auto` → auf Atom umstellen.
- `tool.call`-Hook auf allen Werkzeugen: muss bei Fehlern durchlassen.
- Der Kontext-Zeilen-Pfad in `prompt.submit` (Modellzeile) darf durch die Pause-Zeile nicht entfallen.

## Umsetzung 2026-12-05: Abweichungen vom Plan

- **Gehaltene Kette statt „weiter“:** Endet eine Runde mit Hinweis, während die Pause an ist, merkt sich `pausiert` den Plan der Kette (`{ personBei, plan, spr }`); nach der Pause läuft diese Kette (Review, Komprimieren …) statt des allgemeinen Fortsetzen-Auftrags. Sonst wäre der Hinweis verloren und die Session liefe ohne Komprimieren weiter.
- **Pause mitten im Modellwechsel:** `halt(false)` zwischen Komprimieren und `/model`: Die Pause hält dort nicht (`/model`, `/effort` brauchen kein Netz), erst vor dem Auftrag. So macht die Session nach der Pause auf dem richtigen Modell weiter. Person, fremde Nachricht und „Auto aus“ halten weiterhin auch dort.
- **Reihenfolge in `prompt.submit`:** erst den Prompt zählen (`personBei`), dann `pauseLesen`. Sonst schickte eine im selben Moment aufgehobene Pause ihr Fortsetzen neben Marius' Prompt (eigener Test).
- **Gelesene Zeitstände:** `pauseLesen` nummeriert die Lesungen; eine überholte Lesung (Poll und Hook gleichzeitig) ändert nichts, damit die Pause nicht kurz aus- und wieder angeht.
- **Versionen:** `lasts` und `prompt.submit({ wait: false })` gibt es erst ab Claude Code 2.1.337 (2.1.332 kennt sie nicht, das Terminal-`claude` hier ist 2.1.323). `autoSetzen` schreibt bei einem Fehler ohne `lasts`. Ältere Engines halten in der Pause nur Auto und Subagenten an. Tests und Typprüfung mit `…\.vscode\extensions\anthropic.claude-code-2.1.337-win32-x64\resources\native-binary\claude.exe`.
- **Test-Kit:** setzt bei `wait: false` keine `turnId`; dass der Auftrag in die laufende Runde geht, prüft nur der Handtest.
- **`tools/auto-analyse.cjs`:** zwei Modi, `transkripte [<dir>] [<seit>]` (wie §0) und `protokoll` (liest `autoProtokoll` aus dem Store dieses Rechners).

## Review 2026-12-05 (3354d46, 0b4cdc0)

- **H1:** Nach der Pause kein „weiter“ über eine Antwort, die Marius fragt (`weiterMachen` prüft `offeneFrage`, sonst Toast „wartet auf deine Antwort“). Endet die Pause, während die angehaltene Runde noch läuft, entscheidet ihr Ende (`weiterNachRunde`).
- **M1:** Der Pause-Auftrag, der eine eigene Runde startet, markiert sie über `turn.start`-Text als gewarnt; `naechste` entfällt.
- **M2/L4:** `pauseUebernommen`: Schreibt Marius während der Pause (oder drückt einen Knopf, erkannt an der Knopfsperre), gehört der Chat ihm bis zum Ende der Pause: keine Pause-Zeile, keine Absage an Subagenten, keine gehaltene Kette, kein Fortsetzen.
- **M3:** kaputte Steuerzeichen im Windows-Pfad in README/INSTALL repariert.
- **L1:** Eigene Panel-Aufträge ohne Knopfsperre (eine Kette im Zeitfenster) zählen nicht als Eingriff; ihre Runde bekommt den Pause-Auftrag.
- **L2:** `pauseBeginnt` setzt `pausiert` nur, wenn die Pause nach dem Warten noch an ist.
- **L5:** Text „kein Schritt“ nennt alle Fälle.
- **L6:** Absage nur für Agenten aus `$.agent.list()`, Engine-Forks (Komprimieren, Memory) behalten ihre Werkzeuge. Verworfen: verlorener Protokolleintrag bei zwei gleichzeitigen Turn-Enden (Diagnose, selten); alter Store-Schlüssel `auto` (harmlos).
- **L3 verworfen:** Pause zwischen `/effort` und Umsetzauftrag: das allgemeine Fortsetzen genügt, die letzte Antwort nennt Plan und Ziel, das Modell steht schon.
- **Ungeprüft entschärft:** Toast für `schritt`/`sperre` nur, wenn der Schlusstext der Runde selbst den Hinweis trägt (eigene Komprimier-Runde in VS Code). Benachrichtigung, die eine Runde startet (`isMeta`, kein Umschreiben): keine Kontextzeile, die Runde bekommt den Auftrag bei `turn.start`.
- **Sicherheits-Hinweise:** Pause-Auftrag an der Herkunft erkannt; unlesbarer Auto-Schalter gilt als aus; Sprache der Absage mit Rückfall. Die Wache für Werkzeugaufrufe lässt bei einem eigenen Fehler bewusst durch: Die Pause stimmt eigene Sessions ab und ist keine Sicherheitsgrenze.

**Model:** Opus xhigh fits, because die Pause über Prozessgrenzen mit Runden-Grenzen und laufenden Auto-Ketten zusammenspielt (Nebenläufigkeit, Wettläufe).
