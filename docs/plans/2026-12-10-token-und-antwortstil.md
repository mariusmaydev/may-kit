# Token-Effizienz und Antwortstil (may-kit + planner-pro-abm)

## Kontext

Messung: planner-pro-abm, letzte 14 Tage, 38 Hauptsessions. Kosten nach API-Preisen gerechnet, nur als Näherung.

| Befund | Wert |
|---|---|
| Opus-Anteil an den Kosten | 85 % (Stufe 3/DB 33 %, Review-Befunde 18 %, Ursache 10,5 %, sonstige 10,6 %, Planung 9,8 %); Sonnet 8 %, Fable 7 % |
| Kontext je Aufruf | Ø ~290k; **Sockel jeder Session ~120k** (zum Vergleich eine may-kit-Session: ~59k) |
| Sockel planner | CLAUDE.md 39,5k Token (davon 50 % „Aktuelle Großaufgaben“), Memory-Index ~11k, Skill-Liste, Tool-Namen von higgsfield/notion/vercel, MCP-Anweisungen |
| Wachstum | Read = 48 % aller Werkzeug-Ausgaben (Ø 24k Zeichen, 527 Reads > 20k); 332 Screenshots |
| Cache-Neuaufbau | 331× nach Komprimieren, 156× nach Modellwechsel, 49× nach Pause > 1 h |
| Antworten | Schlusstext: Median 1 221 Zeichen, p90 3 464; 30 % reine Prosa; bis 16 Zwischentexte je Turn; offene Punkte werden in jeder Antwort wiederholt |

Warum Opus so oft läuft:
- CLAUDE.md §3 koppelt „höchste Stufe“ an „keine Delegation an Sonnet“, und planner stuft jede Migration als Stufe 3 ein.
- Das Panel schaltet bei Review-Empfehlung und Compact-Hinweis zurück auf Opus; dort werden dann auch die Befunde behoben.

Komprimiert wird schon oft. Der Hebel ist deshalb, wie groß der Sockel ist und wie schnell der Kontext danach wieder wächst, nicht wie oft komprimiert wird.

Ziel:
- Opus nur noch für Planung, Entwurf, Sicherheitslogik, Ursachenanalyse und das Review im Subagent.
- Kleinerer Sockel, langsameres Wachstum.
- Antworten kurz und formatiert, ohne Wiederholung, Erklärung am Ende.

## Entscheidungen (von Marius bestätigt, 2026-12-10)

- **D1:** Review und Komprimieren am Etappenende laufen auf dem laufenden Modell (meist Sonnet). Das Panel schaltet nur noch bei einer Eskalation hoch. Auf Opus geht es über `**Next:** … Phase: planning`, dann schon auf dem kleinen Kontext.
- **D2:** higgsfield und linkedin verlassen den User-Scope. Sie werden nur noch lokal in `C:\Users\avatis` eingetragen.
- **D3 (mit Freigabe des Plans):** Im planner gehen die Plugins stripe, session-report, skill-creator, claude-security und context7 aus (0 Aufrufe in 14 Tagen; context7 ist zudem nicht angemeldet). Der MCP-Server notion geht ebenfalls aus (0 Aufrufe). vercel bleibt (18 Aufrufe). **Korrektur 2026-12-10 (Marius): stripe bleibt an**, es wird im planner selten, aber doch gebraucht (planner `2fabf6648`).

## E0 Messwerkzeug (may-kit)

Neu: `tools/verbrauch-analyse.cjs`, in CommonJS wie `tools/auto-analyse.cjs`.

- **Aufruf:** `node tools/verbrauch-analyse.cjs <Ordner unter ~/.claude/projects> [Tage=14]`
- **Was gelesen wird:** nur Einträge mit `isSidechain` false, je `message.id` nur einmal.

Ausgabe:
1. Kosten je Modell und je Begründung. Maßgeblich ist die letzte `**Model:**`- oder `**Next:**`-Zeile davor, mit den Kategorien Planung, Review-Befunde, Stufe 3/DB/Sicherheit, Ursache unklar, sonstige, ohne Zeile.
2. Kontextgröße je Aufruf in Stufen; dazu der Sockel (Kontext des ersten Aufrufs je Session, min und Median).
3. Cache-Neuaufbau > 40k, aufgeteilt nach Sessionstart, Komprimieren, Modellwechsel, Pause.
4. Werkzeug-Ergebnisse je Werkzeug: Zeichen, Anteil, Anzahl > 20k.
5. Antworten: Länge des Schlusstexts (Median, p75, p90), Anteil reiner Prosa, Texte je Turn (Median, p90).

Preise stehen als Konstante mit Datum im Skript:
- Opus 5.5: 4 / 20 $ je 1M Token, Cache-Read 0,20 $
- Sonnet 5.5: 2 / 10 $, Cache-Read 0,10 $
- Fable 5.2: 8 / 40 $, Cache-Read 0,20 $
- Cache-Write (1 h): 2 × Input

Die Ausgabe sagt dazu, dass API-Preise nur eine Näherung sind.

Vorlagen liegen unter `C:\Users\avatis\AppData\Local\Temp\claude\s\239398046929\scratchpad\` (`zuordnung.mjs`, `cache-und-antworten.mjs`, `werkzeuge.mjs`). Fehlen sie, reicht diese Beschreibung. Die README bekommt eine Zeile unter „Repository layout“.

## E1 Einstellungen

1. **may-kit `set-user-settings.cjs`:** Jede `modelSettings.<m>.autoCompactWindow` über 400000 wird auf 400000 gesetzt, mit der Meldung `capped     autoCompactWindow <m>`. Danach eine README-Zeile mit dem Grund (Sicherheitsnetz, 22 % der Kosten fallen über 400k) und `install.ps1` ausführen.
2. **planner `.claude/settings.json`:**
   - `enabledPlugins` für stripe, session-report, skill-creator, claude-security und context7 auf `false`.
   - notion abschalten, über `disabledMcpjsonServers: ["notion"]`. Den Schlüssel vorher per claude-code-guide-Agent prüfen.
   - Die CLAUDE.md-Zeile „MCP-Server“ und `.claude/PLUGINS.md` nachziehen.
3. **D2:** `claude mcp remove --scope user higgsfield` und `… linkedin`. Danach in `C:\Users\avatis` mit `--scope local` neu anlegen, mit denselben Werten aus `~/.claude.json`. Die Konfiguration vorher sichern. Keine Werte ausgeben: Sie können Tokens enthalten.

## E2 planner: CLAUDE.md und Memory-Index verschlanken

1. **Großaufgaben verschieben:** Den Abschnitt „## Aktuelle Großaufgaben“ (bis vor „## Umgebungsvariablen“) Punkt für Punkt **wörtlich** nach `docs/grossaufgaben.md` übernehmen.
   - Gibt es dort `## n. …` schon, kommt der Text als erster Absatz darunter, mit dem Vorspann „**Stand und Invarianten (bis 2026-12-10 in CLAUDE.md):**“.
   - Fehlt die Überschrift, `## n. <Name>` in Nummernfolge anlegen.
2. **Was in CLAUDE.md bleibt:**
   - Die Regel: „Wer in einem dieser Bereiche arbeitet, liest vorher § n in `docs/grossaufgaben.md`: dort stehen die Invarianten (fett).“
   - Darunter die Tabelle `| Nr | Großaufgabe | Stand | Bereiche |`. „Stand“ hat höchstens vier Wörter, ggf. mit Zusatz „Stufe 3“. „Bereiche“ nennt Code-Orte oder Stichwörter aus dem Text, höchstens 40 Zeichen.
3. **Prüfskript** (im Scratchpad, nicht committen): Jede `**…**`-Spanne des alten Abschnitts muss wörtlich in `docs/grossaufgaben.md` stehen. Erwartet: 0 fehlend.
4. **Widerspruch zum Antwortstil beheben:**
   - Streichen: den ersten Punkt unter „Antwortformat“ (Analyse-Zusammenfassung vor der Änderung) und den ersten Satz unter „Workflow-Disziplin“.
   - Ersetzen durch: „Stufe-3-Entwurf zur Freigabe als kurze Liste nach dem Output-Style.“
5. **Memory-Index** `.claude/memory/MEMORY.md` auf höchstens 10 000 Zeichen bringen (heute 21 760):
   - Indexzeilen von Übergaben mit vergangenem Datum und von abgeschlossenen Ständen wandern nach `.claude/memory/ARCHIV.md`, ohne @-Einbindung. Beispiele: „Übergabe PC → Laptop 16.11./01.12./05.12.“, „Offene Fragen 2026-11-02“.
   - Zeilen über 130 Zeichen kürzen, Anlass zuerst.
   - Eine Indexzeile verweist auf `ARCHIV.md`. Keine Memory-Datei löschen.
6. **Ziel und Commit:** CLAUDE.md höchstens 42 000 Zeichen (heute 76 289). Commit mit `git commit --only` (CLAUDE.md, `docs/grossaufgaben.md`, `.claude/memory/MEMORY.md`, `.claude/memory/ARCHIV.md`, `.claude/settings.json`, `.claude/PLUGINS.md`). Danach `merge.ps1` nach den Regeln des Arbeitsmodus; es sind nur Docs, kein Schema.

**Risiko:** Eine Session kennt eine Invariante nicht, weil sie § n nicht liest. Dagegen hilft die Spalte „Bereiche“. Rückweg: `git revert`.

## E3 may-kit CLAUDE.md (wirkt in allen Repos)

1. **§3 Kopplungstabelle, Zeile „highest level“:** Opus xhigh plant und schreibt den Entwurf. Nach dessen Freigabe setzt Sonnet high um. Opus setzt nur Sicherheitslogik selbst um (RLS-Policies, Rechteprüfung, Auth, Signatur- und Hash-Siegel) und Arbeit, deren Ursache nicht verstanden ist. Das Opus-Review ist Pflicht.
2. **§3 Kriterien:** xhigh nur für Planung und Ursachenanalyse. Opus-Umsetzung und Befunde laufen mit `high`.
3. **§3 „Don't omit it“:** „‚Ein Wechsel kostet mehr, als er spart‘ zählt nur, wenn genau ein kleiner Schritt übrig ist.“
4. **§3 „Mechanics“:**
   - Hochschalten nur noch bei Eskalation; Review und Komprimieren laufen auf dem laufenden Modell (D1).
   - Der Absatz behält nur, was das Modell braucht: Der Panel-Auftrag entscheidet die Phase, eine Frage hält den Wechsel an, dazu Pause und Pause für den Kontowechsel.
   - Knöpfe und Datumsangaben gehen in die README.
5. **§5 Ablauf, Schritt 2:** Low und Medium behebt die Session selbst auf dem laufenden Modell. Critical und High kommen in die Plan-Datei unter „Review findings <SHAs>“, danach Eskalation nach §4; auf Opus behebt die Session sie selbst. Das gilt für Parallel Ja wie Nein.
6. **§3a:** „first `/compact`, then `/model`“ bleibt für den Wechsel nach unten. Nach oben gilt D1.
7. **Neu: §3b „Token hygiene“,** höchstens sechs Zeilen:
   - Grep vor Read; Dateien über ~400 Zeilen nur mit offset/limit lesen.
   - Eine unveränderte Datei nicht erneut lesen.
   - Browser: `take_snapshot` vor `take_screenshot`; Screenshots nur für visuelle Prüfungen.
   - Lange Befehlsausgaben filtern (nur Fehler, `tail`).
   - Breite Suchen über einen Explore-Subagent.
8. **Kürzen:** Datums- und Herkunftsklammern streichen („since …“, „user instruction …“), ebenso die Fußzeile mit der Historie; die steht in git. Ziel höchstens 19 000 Zeichen (heute 25 021). Alle Marker aus §0 bleiben wörtlich.

## E4 Panel (`mods/may-kit-panel`)

1. **`hooks/register.tsx`, `autoSchritte`** (Zeile ~657): `const hoch = l.vorher !== null && !l.agentenLaufen && eskalation ? l.vorher : null`. Den Doc-Kommentar (Zeile ~631–639) und den Kommentar zu §3a auf D1 umschreiben.
2. **Review-Auftrag** DE (`reviewStarten`, Zeile ~104) und EN (Zeile ~252): „Behebe Low/Medium in deinen Dateien, teste, committe; Critical/High in den Plan schreiben und eskalieren (CLAUDE.md §5).“ Für den parallelen Auftrag bleibt es, wie es ist.
3. **Tests:**
   - In `tests/hinweis.test.ts` die Erwartungen mit `'zurueck'` bei Review und Compact streichen (Zeilen ~747, 749, 767–773, 1162, 1195). Die Eskalation (~806) bleibt.
   - Testnamen und Kommentare angleichen.
   - In `tests/zeile.test.tsx` nach Ketten mit Hochschalten suchen und angleichen.
4. **README „Auto mode“:**
   - „Up“: nur bei Eskalation.
   - „Review“: Die Session bleibt auf ihrem Modell; der Prüfer läuft auf dem Modell aus dem Block.
   - „Compact“: auf dem laufenden Modell.
5. **Version:** in `.claude-plugin/plugin.json` die Minor-Nummer erhöhen.

## E5 Antwortstil (`output-styles/marius.md`)

„Principle“, „Leave out“ und „Pattern per situation“ werden durch ein festes Gerüst ersetzt. Die Datei wird nicht länger als heute (7 223 Zeichen). Der Abschnitt zu den Markern bleibt inhaltlich gleich.

**Gerüst** (Reihenfolge fest):
1. `**Model:**`-Zeile, wenn sie fällig ist.
2. Kernsatz: eine Zeile mit fettem Label (Done/Cause/Answer/Blocked, übersetzt). Er beantwortet die Frage.
3. Details: höchstens fünf Spiegelstriche mit je einer Zeile, oder eine Tabelle. Kein Prosa-Absatz mit mehr als zwei Sätzen.
4. Checks: eine Zeile, wenn alles grün ist. Rot immer mit der entscheidenden Fehlerzeile.
5. `**Open:**` nur mit Neuem oder Geändertem seit der letzten Antwort. Höchstens eine Frage.
6. Hintergrund (übersetzt): optional, am Ende des Textes, höchstens drei Sätze.
7. Maschinenblöcke zuletzt: erst REVIEW RECOMMENDATION, dann der Compact-Hinweis.

**Grenzen:**
- Routineantwort höchstens 8 Zeilen Text, Analyse höchstens 15. Tabellen und Maschinenblöcke zählen nicht mit.

**Keine Wiederholung:**
- Kein Status, den die vorige Antwort schon nannte, z. B. „nicht im Browser geprüft“ zur selben Änderung.
- Keine Zusammenfassung der Zwischentexte, keine Wiederholung der Aufgabe.

**Zwischentexte:**
- Standardmäßig keine.
- Eine Zeile nur bei einer Blockade, einem Phasenwechsel nach langer Strecke oder wenn das System ein Lebenszeichen verlangt.

**Review-Ergebnis:**
- Eine Zählzeile („19 Befunde: 17 behoben, 1 teilweise, 1 verworfen“).
- `| Finding | Result |` nur mit Critical/High und allem, was nicht „fixed“ ist; Befundtext höchstens 12 Wörter.

**Compact-Zeile:**
- Nur, was nicht schon in Plan- oder TODO-Datei steht; höchstens 350 Zeichen.

**Beispiel:** Ein kurzes Gutbeispiel (Etappenbericht, höchstens acht Zeilen) ersetzt die bisherigen Einzelbeispiele.

Dazu CLAUDE.md §0 (Untergrenze ohne Style): „Ergebnis zuerst, Erklärung am Ende“.

## Reihenfolge und Commits

E0 → E1 → E2 → E3 → E4 → E5.

- **may-kit:** ein Commit je Etappe, sofort pushen; danach `install.ps1` ausführen und prüfen, dass es „ok“ meldet.
- **planner:** `git commit --only`.
- **Vorher:** Plan-Datei `docs/plans/2026-12-10-token-und-antwortstil.md` anlegen und die Baseline aus dem Kontext dort eintragen.

## Verifikation

| Etappe | Prüfung |
|---|---|
| E0 | Das Skript zeigt die Baseline: Opus ~85 %, Sockel ~120k, Schlusstext-Median ~1 221. |
| E1 | `set-user-settings.cjs` meldet „capped“. Neue planner-Session: `/context` zeigt keine stripe-, skill-creator- oder notion-Einträge und keine higgsfield- oder linkedin-Tools. |
| E2 | Prüfskript: 0 fehlend. CLAUDE.md ≤ 42 000 Zeichen, MEMORY.md ≤ 10 000. Sockel einer neuen Session laut E0 ≤ 90k. |
| E3 | Jeder Marker aus §0 ist per grep vorhanden. Datei ≤ 19 000 Zeichen. |
| E4 | `claude plugin validate mods/may-kit-panel` und `claude plugin test mods/may-kit-panel` grün, mit aktuellem `claude` (README Zeile 174). Von Hand im Auto-Modus: Eine Review-Empfehlung auf Sonnet startet das Review ohne Modellwechsel. |
| E5 | Nach 2–3 Arbeitstagen E0 neu laufen lassen. Ziel: Schlusstext-Median ≤ 700, p90 ≤ 1 800, reine Prosa ≤ 10 %, Texte je Turn p90 ≤ 6, Opus-Anteil ≤ 60 %. |

## Später (eigener Auftrag)

- Dieselbe Verschlankung für `C:\xampp\htdocs\AVATIS_blackboard\CLAUDE.md`: 69 KB, 20 Sessions in 14 Tagen.

**Next:** first `/compact`, then `/model` → Sonnet, Effort high. Plan fest, keine Architekturentscheidung offen. · then Opus review
