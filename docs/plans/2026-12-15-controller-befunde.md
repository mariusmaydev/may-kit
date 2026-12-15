# Befunde aus dem ersten Einsatz Controller/Arbeiter (15.12., Panel 0.12.0)

Notiz, kein freigegebener Plan: Am Panel ist nichts geändert. Vor einer Umsetzung braucht jeder Punkt einen Plan (CLAUDE.md §1).

Fundstellen gegen `main` `cfae256`. `register.tsx` und `kern.ts` liegen unter `mods/may-kit-panel/hooks/`.

## Übersicht

| Nr | Befund | Im Code belegt | Vorschlag | Entscheidung offen |
|---|---|---|---|---|
| 1 | Antwort auf die offene Frage wartet auf „Ausführen“ | ja, so geplant | Durchlass mit `· answer` (Plan `2026-12-15-antwort-durchlass.md`) | nein, Marius 15.12.: Durchlass |
| 2 | Reviews laufen doppelt | ja | Regel in §3c, Teamzeile zeigt offene Empfehlung | nein |
| 3 | Teamzeile zeigt alte Meldung, alten Auftrag, „idle“ | ja | Meldung je Turn mit Uhrzeit, Auftrag nur solange er läuft | nein |
| 4 | Absender ist der Tab-Titel | ja | Absender „Controller“ | nein |
| 5 | Neuer Auftrag, während ein Hintergrund-Befehl läuft | ja (Code), einmal beobachtet | erst API prüfen | nein |
| 6 | Derselbe Auftrag kommt mehrfach an (jede Peer-Runde sendet ihn neu) | Code und Transkripte (Ursache im Rücklauf vermutet) | Controller merkt sich, bis wohin er verteilt hat; Arbeiter hält gleichen Text | ja: Arbeiter-Seite (Klick) |

## 1. Auftrag wartet, obwohl er die offene Frage beantwortet

**Beobachtet:** Arbeiter „8“ fragte wegen `tar`, der Controller gab Marius' Antwort als `WORKER ORDER` weiter, Marius musste im Tab „8“ bestätigen.

**Code:** `register.tsx:1915–1918` hält den Auftrag bei offener Frage (`frageOffen`), abgebrochenem Turn oder getippter Eingabe. Die Kopfzeile kennt keine Kennung „Antwort“ (`kern.ts:801`), `Befehl` kein solches Feld. So geplant (`2026-12-15-controller-und-arbeiter.md` §3f).

**Vorschlag:** Kein Durchlass über eine Kennung im Header. Die Kennung schriebe das Controller-Modell selbst; das Panel kann nicht prüfen, ob der Text Marius' Antwort wiedergibt, und §3c sagt „An order is no approval by the person“. Stattdessen:

- §3c ergänzen: Eine Antwort auf die Frage eines Arbeiters tippt die Person in dessen Tab; der Controller nennt den Tab und schickt keinen Auftrag.
- `auftraegeZustellen` (`register.tsx:1713`): Steht beim Ziel `frage`, ein Toast „‚8‘ fragt dich: der Auftrag wartet dort auf ‚Ausführen‘“.

**Alternative, falls Marius den Klick sparen will:** Kennung `· answer`, die nur gilt, wenn im Controller-Chat nach der Frage des Arbeiters eine getippte Eingabe kam (das misst der Code, nicht das Modell). Sie belegt weiterhin nicht den Inhalt. Braucht einen eigenen Plan und eine ausdrückliche Entscheidung.

**Entscheidung (Marius, 15.12.):** Durchlass, also die Alternative. Der Vorschlag oben entfällt. Plan: `2026-12-15-antwort-durchlass.md`. Eine Antwort läuft ohne Klick, wenn drei Bedingungen gelten: Der Kopf trägt `· answer`, die Person hat nach der Frage im Controller-Chat geschrieben, und genau diese Frage ist beim Arbeiter noch offen. Eine Freigabe ersetzt die Antwort weiterhin nicht.

## 2. Doppelte Steuerung der Reviews

**Beobachtet:** Arbeiter im Auto-Modus starteten ihre `REVIEW RECOMMENDATION` selbst, der Controller schickte zusätzlich Review-Aufträge: `2b3c729c3` lief in „2“ und „7“, E1 in „4“ doppelt.

**Code:** Auto startet das Review selbst (`register.tsx:792–797`). Die Teamzeile sagt nichts über eine offene Empfehlung (`kern.ts:977–1008`, `Mitglied` hat kein Feld dafür), und `auftraegeZustellen` (`register.tsx:1713–1761`) prüft nichts davon. §3c der `CLAUDE.md` hat keine Regel dazu.

**Vorschlag:**

- §3c: „Der Controller schickt keinen Review-Auftrag zu einer Empfehlung, die der Arbeiter selbst ausgesprochen hat; er startet nur Neues.“ Im planner-Repo gilt das schon (`.claude/memory/feedback_controller_kein_next_fuer_andere.md`).
- `Mitglied` um `offen?: 'review' | 'compact'` aus dem Atom `hinweis` erweitern, in der Teamzeile als „review pending (auto)“ zeigen.
- `auftraegeZustellen`: Beginnt der Auftragstext wie ein Review (`startetReview`, `kern.ts:555`) und hat das Ziel `offen: 'review'` bei Auto an, nicht zustellen und das im Toast sagen.

## 3. Teamzeile zeigt Veraltetes

**Beobachtet:** „4“ meldete „E1 vorbereitet, noch nicht geschrieben“, als E1 schon live war; „2“ stand mit altem Bericht auf „idle“, während sie arbeitete; als Auftragstitel erschien der alte Auftrag statt des laufenden.

**Code:**

- `meldung` entsteht nur am Ende des Turns, den ein Auftrag gestartet hat (`register.tsx:1960`, `2254–2255`), und bleibt bis zum nächsten Auftrag stehen (`register.tsx:1627–1628`). Spätere Turns (eigene Eingaben, Auto-Schritte, Ergebnis eines Hintergrundlaufs) ändern sie nicht. §3c verspricht „its latest closing line“.
- `auftrag` bleibt ebenfalls stehen (`register.tsx:1625`); `teamZeile` hängt ihn an jeden laufenden Turn (`kern.ts:984`), auch an einen ohne Auftrag.
- `ruht` heißt nur „kein Turn, kein Panel-Schritt“ (`register.tsx:1614`). Ein Arbeiter, dessen Subagent im Hintergrund läuft, gilt als „idle“. `ruhtGanz` prüft Subagenten (`register.tsx:1860–1865`), der Mitglieds-Eintrag nicht. Ob das bei „2“ der Fall war, ist nicht nachgestellt.

**Vorschlag:**

- `meldung` an jedem Turn-Ende mit Antwort neu schreiben (`kernzeile`), mit Zeitstempel; Teamzeile: „reported 14:02: …“.
- `auftrag` nur anzeigen, solange der von ihm gestartete Turn läuft (Merker am Turn statt am Eintrag).
- Dritter Zustand „waiting on subagent“, wenn `andereAgenten` wahr ist.
- Tests in `tests/team.test.ts` für die drei Zeilen.

## 4. Absender heißt wie der Tab

**Beobachtet:** Die Arbeiter lasen „Auftrag von Controller „Übergabe Rechnerwechsel per Controller/Arbeiter““.

**Code:** `/team controller` nimmt keinen Namen, nur den Teamnamen (`kern.ts:1040`). Der Name kommt dann aus dem Tab-Titel (`register.tsx:1619`), wird `vonName` (`register.tsx:1744`) und steht im Kopf des Auftrags (`kern.ts:223`, `429`, `938`).

**Vorschlag:** Kopf ohne Namen: „Auftrag vom Controller (jetzt Sonnet high):“, mit Teamnamen „Auftrag vom Controller ‚planner‘ …“. Die Wendung „(jetzt …)“ bleibt, §3 hängt an ihr. `vonName` kann für die Wartezeile bleiben.

## 5. Auftrag während eines Hintergrund-Befehls

**Beobachtet:** Arbeiter „5“ wartete noch per Hintergrund-Befehl auf die `git`-Sperre (Commit offen), da lief schon der nächste Auftrag ein.

**Code:** `ruhtGanz` (`register.tsx:1860–1865`) sieht Turns, Panel-Schritte, Sperren, Komprimieren und Subagenten, aber keine Hintergrund-Befehle.

**Vorschlag:** Zuerst prüfen, ob die Mod-API laufende Hintergrund-Befehle zeigt (nicht geprüft). Wenn ja: wie Subagenten behandeln. Ein Dauerlauf (Dev-Server) darf Aufträge aber nicht für immer aufhalten, deshalb erst mit dieser Antwort planen. Wenn nein: liegen lassen.

## 6. Derselbe Auftrag kommt mehrfach an

Der Controller nannte das „Befund 5“ (Doppelte Zustellung); die Nummer 5 ist hier schon vergeben. Fundstellen gegen `main` `cfae256`.

**Beobachtet (Transkripte, 15.12., alle Zeiten UTC):** Der Controller schrieb jeden Block **einmal** (kein Block mit gleichem Ziel und gleichem Anfang kommt in seinen Antworten zweimal vor). Bei den Arbeitern kam er mehrfach an:

| Arbeiter | Block des Controllers | Zustellungen |
|---|---|---|
| „9“ (Exposé) | 22:07:01 | 22:07:57, 22:38:32 (dort 30 min gehalten, weil „9“ noch am ersten lief) |
| „6“, „7“ (je ein Block) | 22:36:25 | je 4×: 22:36:5x, 22:39:xx, 22:40:xx, 22:43:xx |
| „1“, „2“ | je einer | je 2× |

Die Zustellung an „9“ trägt die Id `1797372528160` = 22:08:48.160. Der Controller beendete um 22:08:48.088 eine Runde, die eine **Peer-Nachricht** beantwortete (Antwort eines Arbeiters per `SendMessage`, `origin: peer`, `isMeta`, 22:08:43). Der Controller hatte in der Sitzung 47 Eingaben von Marius, 25 Peer-Nachrichten und 6 Plugin-Aufträge.

**Code, wie ein Auftrag zweimal zugestellt wird:**
- `auftraegeVerteilen` läuft bei **jedem** Ende einer Antwort (`register.tsx:2334`) und liest `textDerRunde(msgs)` (`:1774`). Das geht von hinten bis zur letzten User-Nachricht mit Text zurück und überspringt solche ohne Text, mit Tool-Ergebnis und Hook-Rückmeldungen (`:331`, `:368`).
- Eine Peer-Nachricht stoppt den Rücklauf offenbar nicht. Dann liest die Runde der Peer-Antwort den Block der Antwort davor noch einmal. **Nicht belegt:** warum (vermutlich liefert `session.messages()` Meta-Nachrichten nicht als `user` mit Text). Der Zeitpunkt (72 ms nach dem Ende der Peer-Runde) und die Zahl der Zustellungen passen nur dazu.
- Jede Zustellung bekommt eine neue Id (`:1741`) und wird mit `ifVersion: 0` geschrieben (`:1753`). Das schützt nur, solange der Arbeiter den Vorgänger noch nicht abgeholt hat; danach ist der Schlüssel frei.
- Der Arbeiter erkennt Doppeltes nur an der **Id** (`kern.ts:928`, Quittung `auftrag` in `register.tsx:1959`). Die Wiederholung hat eine neue Id und läuft.

**Wann ein Auftrag mit gleicher Id nochmals zugestellt werden kann:**
- Reload oder zweites Fenster des Arbeiters: nein. Abholen löscht mit `ifVersion` (`:1854`), der Eintrag behält `auftrag` (`:1625`). Nur wenn der Host die versionierte Lesung verweigert, löscht `:1851` ohne Bedingung und beide Prozesse könnten laufen (Rückfall, im Test-Kit üblich, in der Engine nicht beobachtet).
- Kontowechsel: nein, die Pause hält ab, es schreibt niemand zurück.
- `zurueckLegen` (`:1947`) und `nachClear` (`:2020`) legen denselben Auftrag zurück, aber nur einen, der noch nicht lief.

**Vorschlag (Plan nötig, §1: Zustand über Zustellgrenze):**
1. **Controller:** Nach jedem Ende einer Antwort die Zahl der gelesenen Nachrichten merken und nur Nachrichten **danach** nach Blöcken durchsuchen. Beim Laden des Panels auf die aktuelle Zahl setzen (nichts aus der Zeit davor nachliefern), bei kleinerer Zahl (`/clear`, Komprimieren) von vorn. Das behebt die Ursache, ohne die Peer-Nachricht deuten zu müssen.
2. **Arbeiter, zusätzlich:** Den vollen Text (Hash) des zuletzt ausgeführten Auftrags in `auftrag` speichern. Ein gleicher Text binnen 6 h **wartet auf „Ausführen“**, statt zu laufen. Das fängt auch den Fall, dass das Modell einen Block selbst wiederholt. Kosten: Ein bewusst wiederholter Auftrag (`Review starten`) braucht einen Klick. **Entscheidung offen:** Marius soll sagen, ob der Klick tragbar ist; ohne Punkt 2 bleibt der Befund bei Punkt 1 stehen, solange das Modell nicht doppelt schreibt.
3. **Prüfen vor dem Bau:** Was liefert `session.messages()` in einer Peer-Runde (Rolle, Text, Meta)? Ein Test mit dieser Form hält die Ursache fest.
