# Review im Hintergrund, Kontowechsel-Pause (may-kit-panel 0.8.0)

Stand 2026-12-09. Auftrag von Marius: (1) während das Review läuft schon weiterarbeiten, (2) Kontowechsel mit `claude-switch` unterstützen: Sessions halten an und sichern vorher ihr Thinking, weil es nach dem Wechsel weg ist.

Entscheidungen (AskUserQuestion 2026-12-09):
- Kontowechsel: **zweiter Knopf ⇄** neben ⏸, gleiche Pause-Mechanik, eigener Auftrag. ⏸ bleibt die schnelle Internet-Pause.
- Die Kontowechsel-Pause **endet von selbst**, sobald sich `~/.claude-accounts/current` ändert.
- Ob parallel weitergearbeitet wird, **entscheidet das Modell** im Review-Block: neues Feld `- Parallel: Yes|No`.
- Befunde, die während der nächsten Stufe ankommen: **das laufende Modell** behebt Low/Medium, bei **Critical/High** schreibt es sie in den Plan und eskaliert (§4).

## Teil 0: Vorab prüfen (Gate, vor jedem Code)

1. **Komprimieren mit laufendem Hintergrund-Subagenten:** In einer Wegwerf-Session einen Subagenten im Hintergrund starten (z. B. `sleep 90`), sofort `/compact` ausführen. Kommt die Abschluss-Benachrichtigung danach als eigene Runde an, mit dem Ergebnis? Wenn **nein**: Teil A ist so nicht umsetzbar → `OPUS ESCALATION RECOMMENDED`. Teil B geht trotzdem.
2. **Datei außerhalb des Repos lesen:** Liest `$.fs.read(<absoluter Pfad>/.claude-accounts/current)` aus der Mod? Falls nicht: Fallback `$.process.run(['node', '-e', 'process.stdout.write(require("fs").readFileSync(process.argv[1],"utf8"))', <pfad>])`. Das Home-Verzeichnis einmal je Prozess über `$.process.run(['node', '-p', 'require("os").homedir()'])` holen und zwischenspeichern.

Die Ergebnisse kommen als Notiz unter diesen Abschnitt.

**Ergebnis 2026-12-09 (Claude Code 2.1.340, Wegwerf-Session `claude -p` mit stream-json, Skript im Scratchpad):**
1. **Bestanden.** Ein Subagent lief 81 s (`node -e "setTimeout(…,75000)"` im Vordergrund; `sleep` im Vordergrund blockiert das Bash-Werkzeug). `/compact` lief von 13:36:56 bis 13:37:08, der Agent wurde um 13:38:14 fertig. Seine `task_notification` startete danach eine eigene Runde, die das Ergebnis (`GATE-MARKER-4711`) kannte. Ein zweiter Lauf, in dem der Agent schon **während** des Komprimierens fertig wurde, lieferte seine Benachrichtigung ebenfalls als Runde nach dem Komprimieren. Teil A ist umsetzbar.
2. **Bestanden, ohne Fallback.** Laut API (`$.fs`: „An absolute path is used as given“) liest `$.fs.read` absolute Pfade. Das Home-Verzeichnis kommt aus `$.env.get('USERPROFILE')`, sonst `$.env.get('HOME')`. `claude-switch` nimmt `CLAUDE_SWITCH_STORE` vor `~/.claude-accounts` (`claude-switch.mjs:50`), das Panel liest dieselbe Variable zuerst. `$.process.run(['node', …])` wird nicht gebraucht.

Nebenbefund: Im Ausgangsstand war `claude plugin test` einmal 94/95 und gleich danach 95/95 grün. Ein Test ist zeitabhängig und wackelt.

## Teil A: Review im Hintergrund

### Regel (CLAUDE.md §5, Output-Style)

Der Block REVIEW RECOMMENDATION bekommt **nach** `Check in particular` und **vor** `Commits:` ein Feld:

```
- Parallel: Yes | No
```

`Yes` nur, wenn alles davon gilt:
- Eine nächste Stufe steht im Plan fest.
- Sie ändert **keine** Datei der zu prüfenden Commits.
- Sie baut nicht auf Schnittstellen auf, die diese Commits neu einführen oder ändern.
- Die Commits enthalten kein Auth, keine RLS und keine Sicherheitslogik (§5: so etwas wird sofort geprüft).

Sonst `No`. Fehlt das Feld, gilt `No` (alte Antworten, andere Projekte).

**Ablauf bei `Parallel: Yes`** (neuer Absatz in §5 „Procedure“):
1. Die Session startet den Review-Subagenten im Hintergrund und beendet die Runde mit einer Zeile, ohne auf ihn zu warten.
2. Danach greift der Compact-Hinweis derselben Antwort (Schnittpunkt §3a). Die Session macht mit der nächsten Stufe weiter, auch nach einem Modellwechsel.
3. Kommt das Ergebnis: Die Session bringt den laufenden Schritt in einen sauberen Zustand. Low/Medium in den geprüften Dateien behebt sie selbst und committet sie getrennt (`git commit --only <dateien>`). Dann meldet sie die Tabelle `| Finding | Result |` und macht mit der Stufe weiter.
4. Ist ein Befund **Critical/High**: Die Session schreibt die Befunde in die Plandatei (Abschnitt „Review-Befunde <SHAs>“) und eskaliert per §4 (`OPUS ESCALATION RECOMMENDED`, „Problem: Review-Befund …“). Läuft schon Opus, behebt sie selbst.
5. Muss die nächste Stufe doch eine geprüfte Datei anfassen, bevor das Ergebnis da ist: anhalten, eine Zeile „wartet auf das Review“ schreiben, Runde beenden. Die Benachrichtigung des Reviews startet die nächste Runde.

§3a „Not a cut point … a background run is working“ bekommt die Ausnahme: *außer einem Review mit `Parallel: Yes`*.

### Panel

**Typ** `Hinweis` (`types/index.d.ts`): neues Feld `parallel: boolean`, Shape `hinweis-3` (alter Shape → `parallel: false`).

**Neues Atom** `reviewHintergrund: { befehl: string; seit: number } | null`. Es zeigt, dass ein paralleles Review läuft, unabhängig von `hinweis.phase`. Kein `lasts`: Ein Reload vergisst es, und der Spinner lässt sich wie bisher von Hand abhaken.

**`reviewAus(antwort, sprache)`**: liest `Parallel:\s*(Yes|Ja)` im Block. Bei Yes wird der Auftrag `t.reviewStartenParallel(shas, modell, effort)`:
- DE: `Review starten (parallel): Commits <shas>, Subagent <M>/<E>, im Hintergrund. Warte nicht darauf, beende die Runde mit einer Zeile. Kommt das Ergebnis: Low/Medium in deinen Dateien beheben und getrennt committen; Critical/High in den Plan schreiben und eskalieren (CLAUDE.md §5).`
- EN sinngemäß, beginnt mit `Start review (parallel):`.
- `startetReview` erkennt beide Formen (Regex wie bisher, `\b` reicht).

Damit `nachAntwort` den Merker kennt, wird `reviewAus` aufgeteilt: `reviewInfo(antwort) → { shas, modell, effort, parallel } | null`. `reviewAus` baut daraus den Text.

**`nachAntwort`**:
- Empfehlung mit `parallel` → `{ phase: 'review', reviewBefehl, compactBefehl, reviewErledigt: false, parallel: true }`.
- `alt.phase === 'review-laeuft' && alt.parallel` gibt es nicht: Bei parallel springt der Review-Start direkt auf `phase: 'compact'` (siehe unten). Der Spinner kommt aus `reviewHintergrund`.
- Eine Antwort mit Ergebnistabelle (`meldetReview`), während `reviewHintergrund` gesetzt ist, ändert `hinweis` **nicht** auf `compact`. Das Ergebnis eines parallelen Reviews ist kein Schnittpunkt. Nur ein eigener Compact-Hinweis in dieser Antwort zählt. Dafür bekommt `nachAntwort` den Parameter `hintergrund: boolean`.

**`reviewAbschicken`** bei `stand.parallel`:
- statt `phase: 'review-laeuft'` → `hinweis = { ...stand, phase: 'compact', reviewErledigt: false }`, sofern `stand.compactBefehl` da ist, sonst `null`;
- `reviewHintergrund = { befehl, seit: Date.now() }`;
- schlägt das Senden fehl: beides zurücksetzen (wie heute `zurueck`).

**`autoSchritte`**: neues Feld `AutoLage.hintergrund: boolean` (`reviewHintergrund !== null`).
- Review-Schritt bei `parallel`: `schritte = [zurueck?, review, compact?]`. Der Compact-Schritt (aus `stand.compactBefehl`, `weiter: !frage`) folgt **in derselben Kette**, nachdem die Review-Runde zu Ende ist. `autoAusfuehren` muss dafür nach `reviewAbschicken` auf das Rundenende warten. `reviewAbschicken` wartet schon auf `$.prompt.submit` ohne `wait: false`, also bis die Runde ruht; prüfen, dass das genügt, sonst wie `komprimieren` über `halt` gehen.
- `wartet: 'agenten'` beim Compact entfällt, wenn `hintergrund` gilt und `agentenLaufen` nur deshalb wahr ist. Unterscheidung: `$.agent.list()` liefert genau einen laufenden Hauptschleifen-Agenten und `reviewHintergrund` ist gesetzt. Laufen mehr, bleibt `wartet: 'agenten'`.
- Gleiche Ausnahme für den Modellwechsel (`modell`-Zweig) und `hoch`: Ein laufendes paralleles Review hält weder `**Next:**` noch den Weg nach oben an.
- Ergebnis-Antwort eines parallelen Reviews: Mit Eskalation greift der bestehende Eskalationszweig. Ohne Hinweis passiert nichts.

**`turn.complete`**: `reviewHintergrund` wird `null`, wenn die Antwort die Ergebnistabelle trägt **oder** kein Hauptschleifen-Agent mehr läuft und die Antwort älter ist als der Start (Review ohne Tabelle beendet, wie die Regel von 2026-11-03).

**Zeile (`ui.render`)**: Ist `reviewHintergrund` gesetzt, zeigt der Review-Platz den Spinner mit `t.reviewHintergrund` („Review läuft im Hintergrund“), unabhängig von der Phase. Der Compact-Knopf ist daneben normal bedienbar. Ein Klick auf den Spinner hakt ihn von Hand ab (`reviewHintergrund = null`), wie heute. Tipptext ergänzen.

**Pause und Review**: Die Pause verweigert die Werkzeuge der Subagenten (`pauseAgent`). Der Reviewer meldet dann einen Teilstand. Der Fortsetzen-Auftrag (beide Pause-Arten) bekommt den Satz: „War ein Review unterbrochen, starte es für die noch nicht geprüften Commits neu.“

## Teil B: Kontowechsel-Pause

### Store und Zustand

`PAUSE_KEY` bekommt den Wert `{ an: boolean; seit: number; art?: 'netz' | 'konto'; konto?: string }`. Fehlt `art`, gilt `'netz'` (alte Werte, ältere Mod-Version auf dem anderen Rechner).

Modulvariable `pauseArt: 'netz' | 'konto'`, gesetzt in `pauseLesen` mit `pauseAn`. Das Atom `pause` wird `false | 'netz' | 'konto'` (Typ anpassen; die Zeile liest `!== false`).

### Texte (DE; EN sinngemäß)

- `kontoBefehl`: „Pause für einen Kontowechsel: Gleich wechselt das Claude-Konto. Dein Thinking aus dieser Session ist danach weg, nur Chat und Dateien bleiben. Beginne keinen neuen Schritt. Bring die angefangene Änderung in einen sauberen Zustand und committe deine fertigen eigenen Änderungen (`git commit --only`). Schreib dann unter der Überschrift „Stand vor Kontowechsel“ in die Plandatei, oder ohne Plandatei als deine Antwort: was erledigt ist, woran du gerade warst, deine Hypothesen mit Begründung, verworfene Wege mit Grund, offene Entscheidungen, den nächsten konkreten Schritt. Beende die Runde mit einer Zeile Stand und dem Ort der Notiz.“
- `kontoZeile`: „may-kit: PAUSE (Kontowechsel) ist an. Beginne nichts Neues; sichere den Stand samt deinen Überlegungen (Notiz ‚Stand vor Kontowechsel‘) und beende die Runde mit einer Zeile Stand.“
- `kontoAgent`: „may-kit: PAUSE (Kontowechsel). Keine weiteren Werkzeugaufrufe; melde, was fertig und was offen ist, mit deinen Zwischenergebnissen und ihrer Begründung, und beende dich.“
- `kontoFortsetzen`: „Konto gewechselt, Pause vorbei. Dein früheres Thinking ist weg: Lies zuerst deine Notiz ‚Stand vor Kontowechsel‘ (Plandatei oder deine letzte Antwort), dann mach da weiter. War ein Review unterbrochen, starte es für die noch nicht geprüften Commits neu.“
- Toasts: `kontoAnToast` „Kontowechsel-Pause: Sessions sichern ihr Thinking. Wenn alle ihre Zeile Stand haben: claude-switch“, `kontoGewechselt(k)` „Konto gewechselt (→ <k>): Pause aufgehoben“, `kontoNichtLesbar` „Kontodatei nicht lesbar: Pause bitte von Hand aufheben“.
- Tipps: `tippKonto` „Pause vor einem Kontowechsel, für alle Chats auf diesem Rechner: Jede laufende Runde sichert Stand und Überlegungen in einer Notiz und hält an. Sobald claude-switch das Konto gewechselt hat, geht es von selbst weiter.“ Während der Pause: `tippKontoAn` „Wartet auf claude-switch. Klick hebt die Pause von Hand auf.“

`istPauseBefehl` erkennt `pauseBefehl` und `kontoBefehl` in beiden Sprachen. `pauseWarnen` und die Kontextzeile in `prompt.submit` wählen den Text nach `pauseArt`. Der Wächter für `tool.call` wählt `pauseAgent` oder `kontoAgent`. `weiterMachen` schickt `kontoFortsetzen` statt `pauseFortsetzen`, wenn die beendete Pause eine Kontopause war. Dafür bekommt `Pausiert` das Feld `art`, gesetzt beim Anhalten.

### Knopf

`key="konto"`, direkt rechts von ⏸, Label `⇄`, `secondary`, dim.
- Keine Pause → Druck: Kontodatei lesen (Teil 0.2). Dann `$.store.set(PAUSE_KEY, { an: true, seit, art: 'konto', konto })`, Toast `kontoAnToast`, `void pauseLesen($)`. Ist die Datei nicht lesbar: trotzdem pausieren, `konto: undefined`, Toast `kontoNichtLesbar`.
- Pause an (beide Arten): ⏸ zeigt wie heute `▶ Weiter`. ⇄ ist bei `art === 'konto'` `primary` mit Tipp `tippKontoAn`; ein Druck hebt die Pause auf wie ▶. Bei einer Internet-Pause bleibt ⇄ dim; ein Druck stellt die laufende Pause auf `art: 'konto'` um (kein Ende) und schickt den Sessions, die schon den Netz-Auftrag hatten, **keinen** zweiten Auftrag. Sie haben schon angehalten; nach dem Wechsel kommt `kontoFortsetzen`.

### Selbst aufheben

Im Pause-Poll (alle 2 s), nur bei `pauseAn && pauseArt === 'konto'` und gesetztem `konto`: Kontodatei lesen. Ist der Inhalt (getrimmt) anders als `konto`, schreibt die Session `{ an: false, seit: Date.now(), art: 'konto' }` und zeigt `kontoGewechselt`. Mehrere Sessions dürfen das gleichzeitig tun; das Ergebnis ist dasselbe. Der Rest läuft über `pauseEndet` wie heute. Gleiches Konto nochmal gewählt oder Datei nicht lesbar → kein Selbst-Ende, Hand-Aufheben bleibt.

Lesefehler zählen nicht als Wechsel. Den Inhalt einer leeren Datei als „unbekannt“ behandeln.

## Dateien

| Datei | Änderung |
|---|---|
| `mods/may-kit-panel/hooks/register.tsx` | A und B |
| `mods/may-kit-panel/types/index.d.ts` | `Hinweis.parallel`, Atome `reviewHintergrund`, `pause` als Art |
| `mods/may-kit-panel/tests/hinweis.test.ts` | `reviewInfo`/`reviewAus` mit und ohne Parallel, `nachAntwort` mit `hintergrund`, `autoSchritte`: parallel → review + compact; Agenten-Ausnahme; Ergebnis ohne Hinweis → nichts |
| `mods/may-kit-panel/tests/zeile.test.tsx` | ⇄ an/aus; Spinner bei `reviewHintergrund` neben bedienbarem Compact; Kontopause hebt sich beim Wechsel der Kontodatei selbst auf; gleiche Datei → bleibt; Fortsetzen-Text je Art; Agenten-Text je Art |
| `mods/may-kit-panel/.claude-plugin/plugin.json` | 0.7.0 → 0.8.0 |
| `CLAUDE.md` | §5 Feld `Parallel`, Ablauf; §3a Ausnahme; §3 „Mechanics“: Kontowechsel-Pause (Notiz „Stand vor Kontowechsel“, nach dem Fortsetzen zuerst lesen); Fußzeile Datum |
| `output-styles/marius.md` | Review-Block mit `- Parallel:`; ein Satz zum Ablauf |
| `README.md`, `INSTALL.md` | Knopftabelle (⇄), Abschnitt Pause/Kontowechsel, Review parallel |

## Invarianten

- Ohne `Parallel: Yes` verhält sich das Review exakt wie heute (Tests von 0.7.0 bleiben grün).
- Ein paralleles Review hält weder Komprimieren noch Modellwechsel an. Jeder **andere** laufende Hauptschleifen-Agent tut das weiterhin.
- Die Ergebnis-Antwort eines parallelen Reviews löst kein Komprimieren aus, solange sie keinen eigenen Compact-Hinweis trägt.
- Die Kontopause bricht so wenig hart ab wie die Netzpause: Die Hauptschleife behält ihre Werkzeuge, ein Auftrag je Runde.
- Das Selbst-Ende greift nur bei einer **Änderung** der Kontodatei gegenüber dem Wert beim Anhalten.
- Fortsetzen nur in Sessions, die die Pause angehalten hat, wie bisher.

## Randfälle

- Review-Ergebnis kommt während des Komprimierens: Die Benachrichtigung wird zur nächsten Runde, Teil 0.1 prüft genau das.
- Review-Ergebnis kommt mitten in einer Sonnet-Runde: Es landet nach den laufenden Werkzeugaufrufen. Die Regel (Schritt 3) lässt Sonnet erst den Schritt abschließen.
- Critical-Befund auf Sonnet: Eskalation → `zurueck` + Eskalationsauftrag (bestehender Pfad). Danach ist Opus bis zur nächsten `**Next:**` dran.
- Paralleles Review und Kontowechsel: Der Reviewer bekommt `kontoAgent`, meldet einen Teilstand. `kontoFortsetzen` lässt das Review für den Rest neu starten.
- `claude-switch` wechselt, bevor alle Sessions ihre Notiz geschrieben haben: Ihre laufende Runde geht auf dem neuen Konto weiter, ohne das Thinking dieser Runde; die Notiz entsteht aus dem Sichtbaren. Das ist hinnehmbar, der Toast sagt, worauf man warten soll. Eine Anzeige „n Sessions laufen noch“ ist **nicht** Teil dieses Plans (der Store kennt kein atomares Lesen-Ändern-Schreiben über Sessions).
- TOKEN-Modus von `claude-switch` (andere Rechner): `current` wird in beiden Modi geschrieben (`~/.claude/claude-switch.mjs:816`, geprüft 2026-12-09). Im TOKEN-Modus gilt das neue Konto aber erst für neu gestartete Prozesse (Umgebungsvariable); laufende Sessions bleiben auf dem alten. Das Selbst-Ende schadet dort nicht.
- Netzpause in Kontopause umgestellt: Sessions, die nach dem Umstellen erst eine Runde starten, bekommen `kontoZeile`.

## Verifikation

- `npm test` im Mod-Ordner (wie bei 0.7.0) grün.
- Hand-Test in VS Code, zwei Chats: ⇄ drücken → beide schreiben „Stand vor Kontowechsel“ und halten an. `claude-switch toggle` → beide setzen innerhalb ~2 s fort und lesen ihre Notiz zuerst.
- Hand-Test parallel: eine Antwort mit `Parallel: Yes` und Compact-Hinweis, Auto an → Review-Auftrag, Spinner „im Hintergrund“, Komprimieren, Weiter-Auftrag; später Ergebnis-Tabelle ohne Komprimieren.

**Next:** first `/compact`, then `/model` → Sonnet, Effort high. Der Plan legt Zustände, Texte und Tests fest; offen ist nur das Gate in Teil 0, und das eskaliert, wenn es scheitert.
Plan: `docs/plans/2026-12-09-review-parallel-und-kontowechsel.md` · then Opus review

## Umsetzungsnotizen (2026-12-09, Sonnet high)

Kleine technische Abweichungen vom Plan, Architektur unverändert:
- **`$.prompt.submit` wartet nicht auf das Rundenende.** Es wartet auf eine ruhende Session und löst auf, sobald der Auftrag eingeht (API-Doku zu `wait`). Die Kette wartet deshalb nach dem parallelen Review-Auftrag mit `rundeAbwarten` auf das nächste `turn.complete` der Hauptschleife (geweckt 250 ms danach, Grenze 10 min). Erst dann komprimiert sie. Endet die Review-Runde mit einer Frage, schickt das Komprimieren keinen Weiter-Auftrag.
- **`nachAntwort` hat keinen Parameter `hintergrund`.** Ein paralleles Review betritt nie `review-laeuft`, die Ergebnistabelle ändert die Zeile also schon ohne den Parameter nicht. Ein Test belegt das.
- **Agenten-Ausnahme:** Statt `AutoLage.hintergrund` rechnet `turn.complete` mit `andereAgenten(zahl, hintergrund)` und reicht das Ergebnis als `agentenLaufen` an `autoSchritte`. `autoSchritte` selbst bleibt dadurch unverändert, die Ausnahme greift für Komprimieren, Modellwechsel und den Weg nach oben gleich.
- **`Pausiert.art`** wird beim Ende der Pause gesetzt, aus der zuletzt gesehenen Pausenart. Damit bekommt eine Netzpause, die auf ⇄ umgestellt wurde, `kontoFortsetzen`.
- **Shape `hinweis-3`:** Ein unter `hinweis-2` gespeicherter Hinweis liest sich nach dem Update als `null`. Die Knöpfe lesen dann die letzte Antwort selbst. `parallel` ist optional und steht nur bei `Parallel: Yes` im Objekt.
- **`kontoNichtLesbar`** sagt zusätzlich, dass die Pause trotzdem an ist.
- **`pauseFortsetzen`** hat den Satz zum unterbrochenen Review bekommen. Die Pause verweigert die Werkzeuge jedes Subagenten, auch eines normalen Reviewers.

## Review-Befunde e803c5c (2026-12-09, Opus high)

Kein Critical/High. Behoben:
- **Reviewer an der Agenten-ID erkannt (M4):** `reviewHintergrund` merkt sich die Agenten, die vor dem Auftrag liefen (`vorher`). Am Ende der Review-Runde merkt es sich die Agenten, die diese Runde gestartet hat (`reviewer`). `andereAgenten` und `hintergrundVorbei` rechnen mit diesen IDs, nicht mehr mit der Zahl der laufenden Agenten.
- **Abgebrochene Review-Runde (M1):** Eine Review-Runde, die mit Escape oder einem Fehler endet, beendet die Kette. **Zeitgrenze (L2):** Läuft die Wartezeit ab, kommt ein Toast. **Anderer Agent (M2):** Läuft ein anderer Agent, hält er das Komprimieren an, vor und nach der Review-Runde. **Pause während der Wartezeit (L4):** Eine Pause, die beginnt, während die Kette wartet, beendet die Kette (`pauseFolge`).
- **Fälliges Review vor dem Hintergrund-Spinner (M3):** Ein fälliges Review steht vor dem Spinner. **Doppelklick (L1):** Der Spinner hat einen Doppelklick-Schutz. **Komprimieren von Hand (L5):** Danach geht der Weiter-Auftrag raus.
- **Tägliches Update (L3):** Es läuft nicht neben einer wartenden Kette.
- **Kontodatei (L6):** Der Pfad steht im Pausenwert (`datei`), alle Chats lesen dieselbe Datei. **Umstell-Toast (L7):** Er sagt, dass kein neuer Auftrag kommt.
- **Parallel-Feld (L8):** Es zählt nur im Block. **Doku (L9):** README und CLAUDE.md §3a korrigiert.

Bekannte Grenze: Startet die Review-Runde selbst weitere Agenten, gelten alle als Reviewer.
