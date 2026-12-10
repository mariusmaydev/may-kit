# Parallele Sessions mit Tab-Titel statt ID nennen (may-kit-sperren)

## Kontext

Eine planner-Session meldete: „Session 9c6543c1 hält die Git-Sperre“. Mit der ID kann Marius nichts anfangen. Er kennt die Sessions an ihren Tab-Titeln.

**Ursache, belegt:**
- `beschreibung()` liefert in `mods/may-kit-sperren/hooks/sperren.mjs:466-469`: `Session 9c6543c1 („ich will heute hier die Sachen macehn die explizit das Übergabeprotokoll betreff“)`.
- Das Label in Klammern ist der erste Prompt, nach 80 Zeichen abgeschnitten (`lebenszeichen`, Zeile 458). Die meldende Session hat es weggekürzt, die ID blieb übrig.
- Den Tab-Titel schreibt Claude Code ins Transkript, als `{"type":"ai-title","aiTitle":"Übergabeprotokoll-Todos","sessionId":…}`. Bei 9c6543c1 steht er 14-mal in 1,6 MB, die größte Lücke zwischen zwei Einträgen ist ~140 KB.
- In ~41 800 Transkript-Einträgen gibt es keinen `custom-title`; das Format für selbst umbenannte Sessions ist unbelegt.
- Der Rückfall-Hook im planner (`.claude/hooks/sperren.mjs:70`) reicht stdin unverändert weiter, `transcript_path` kommt also mit.

**Ziel:**
- Jede Meldung des Hooks nennt eine fremde Session mit ihrem Tab-Titel.
- Gibt es keinen Titel, nennt sie den ersten Prompt.
- Die ID erscheint nur noch, wenn es weder Titel noch Prompt gibt.

## Änderungen

### 1. `mods/may-kit-sperren/hooks/sperren.mjs`

**Neu: `export function titelAusTranskript(pfad)`**
- Liest die letzten 512 KB der Datei (`openSync`/`fstatSync`/`readSync`/`closeSync` in den Import von Zeile 56 aufnehmen).
- Geht die Zeilen von hinten durch:
  - Die letzte Zeile mit `"type":"custom-title"` liefert `customTitle` mit `eigen: true`. Das Format ist unbelegt; ein Fund wird nur akzeptiert, wenn das Feld ein String ist.
  - Sonst liefert die letzte Zeile mit `"type":"ai-title"` `aiTitle` mit `eigen: false`.
- Jede Kandidatenzeile kommt einzeln in `JSON.parse` mit `try`. Die erste Zeile des Ausschnitts kann abgeschnitten sein.
- Rückgabe: `{ titel, eigen }`, Leerraum zusammengezogen, höchstens 60 Zeichen. Gibt es keinen Fund oder einen Fehler, ist die Rückgabe `null`. Fail-open wie der ganze Hook.

**`lebenszeichen(id, aufgabe, transkript)`**
- Der dritte Parameter ist optional.
- Ist er gesetzt, ruft die Funktion `titelAusTranskript` auf.
- `s.titel` und `s.titelEigen` übernimmt sie, wenn `t.eigen` gilt oder `!s.titelEigen`. Ein selbst vergebener Titel bleibt also, auch wenn er aus dem Ausschnitt gefallen ist.
- Den Titel liest nur `prompt(event)` (Zeile 828), mit `event.transcript_path`, einmal je Prompt. Die anderen Aufrufer bleiben unverändert.

**`beschreibung(id)`**, in dieser Reihenfolge:
- `Session „<titel>“`
- sonst `Session „<aufgabe>“`
- sonst `Session <kurz(id)>`

Alle Meldungen gehen über diese Funktion (Zeilen 681, 698, 793, 812, 839, 921, 943, 964, 968) und ändern sich dadurch mit.

**`blockieren`, Zeile 688:** „dem User melden, er entscheidet“ wird zu „dem User melden, die Session mit ihrem Namen in „…“, nie mit der ID; er entscheidet“.

**Kopfkommentar, Zeile 46:** „task label“ wird zu „name (tab title from the transcript, else the first prompt)“.

### 2. `mods/may-kit-sperren/tests/sperren.test.mjs`

Die neuen Tests kommen ans Ende, im Stil der Prozesstests ab Zeile 103 (`repo()`, `hook()`, `OPT`). Hilfsfunktion:

```js
const promptHook = (d, sitzung, prompt, transcript_path) =>
  spawnSync(process.execPath, [SKRIPT, "prompt"], {
    input: JSON.stringify({ session_id: sitzung, prompt, transcript_path }),
    encoding: "utf8", env: umgebung(d), timeout: KIND_MS,
  });
```

Tests:
1. **„a session is named by its tab title, not by its id“**
   - Transkript im Temp-Ordner mit Nutzer-Zeile, `ai-title` „Alter Titel“, Füllzeilen und `ai-title` „Übergabeprotokoll-Todos“.
   - `promptHook` für `aaaa1111-…` mit einem Prompt ≥ 25 Zeichen.
   - `hook(d,"pre","aaaa1111-…","git add a.ts")` nimmt git.
   - `hook(d,"pre","bbbb…","git add b.ts")` gibt Status 2; stderr passt auf `/Sperre hält Session „Übergabeprotokoll-Todos“/`, aber nicht auf `/aaaa1111/`.
2. **„a custom title beats the ai title and survives a tail without it“**
   - Erst ein Transkript mit `custom-title` „Mein Name“ nach dem ai-title; der Name ist „Mein Name“.
   - Dann ein zweites Transkript nur mit ai-title, ein zweiter Prompt derselben Session; der Name bleibt „Mein Name“.
   - Geprüft über `node SKRIPT status` (CLI, Zeile 968) oder die Sperrmeldung.
3. **„without a transcript the first prompt names the session“**
   - `transcript_path` fehlt; die Meldung enthält den Prompt und nicht die ID.
4. **Unit: `titelAusTranskript`**
   - Datei fehlt: `null`.
   - Datei > 512 KB, Titel nur in den letzten Zeilen: gefunden.
   - Abgeschnittene erste Zeile: kein Wurf.
   - Import oben um `titelAusTranskript` ergänzen.

### 3. `mods/may-kit-sperren/.claude-plugin/plugin.json`

Version 1.1.3 → 1.2.0.

### 4. `output-styles/marius.md`, Abschnitt „Never shorten“

Ein Satz kommt dazu: „Another session is named the way the user sees it, by its title in „…“ as the lock hook gives it, never by its ID.“

## Nicht im Umfang

- Panel (`register.tsx`): Es zeigt keine Session-Labels.
- CLAUDE.md: „foreign: <session>“ bleibt, und der Style-Satz deckt es ab.

## Verifikation

- `node --test mods/may-kit-sperren/tests`: grün, die alten Tests unverändert grün.
- `claude plugin validate mods/may-kit-sperren`, mit der aktuellen Binary 2.1.341 laut README.
- Zwei Commits, sofort pushen: erst Code, Tests und Version, dann den Style. Danach `install.ps1` und auf „Done“ prüfen.
- Live im planner, nach dem nächsten Prompt der laufenden Sessions: `node <plugin>/hooks/sperren.mjs status` bzw. die `prompt`-Kontextzeile nennt Titel wie „Übergabeprotokoll-Todos“.

**Review:** nein. Die Änderung ist klein und eindeutig prüfbar; es ändert sich keine Sperrlogik, nur ein Feld in der vorhandenen Sitzungsdatei.

**Next:** first `/compact`, then `/model` → Sonnet, Effort high. Plan fest, keine Architekturentscheidung offen.
Plan: `docs/plans/2026-12-10-sitzungsname-statt-id.md`
