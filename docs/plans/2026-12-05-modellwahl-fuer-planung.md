# Modellwahl auch für die Planung (may-kit 0.7.0)

## Kontext

Der Automodus des Panels geht oft auf Sonnet runter, plant danach aber auf Sonnet weiter. Gründe (belegt):
- CLAUDE.md §3 verlangt die Modellzeile nur vor Dateiänderungen und nimmt Plan-Dateien aus; §2 setzt sie ans Ende des Plans. Wer gerade läuft, plant.
- Die Kontextzeile ([register.tsx:914](mods/may-kit-panel/hooks/register.tsx#L914)) nennt nur die Richtung Opus → Sonnet. In den Transkripten: ~4261 `**Next:**` → Sonnet gegen ~149 → Opus.
- Das Panel geht nur am Stufenende (Review, Compact, Eskalation) zurück hoch ([register.tsx:570](mods/may-kit-panel/hooks/register.tsx#L570)).
- `modellAus` kennt nur Opus|Sonnet; `/model → Fable` wird ignoriert.

Ziel: Bei einer neuen Aufgabe mit Planungs-Trigger wählt die erste Antwort das Modell **für die Planung** (gleiche Kriterien, gleiche Marker). Läuft schon das richtige → `**Model:**`-Zeile und planen. Sonst `**Next:**` mit neuer Markerzeile `Phase: planning`; das Panel (Knopf oder Automodus) wechselt und schickt „Plane …“ statt „Umsetzen …“. Fable: nur lesbar (Entscheidung des Nutzers), Kriterien bleiben Opus/Sonnet.

## Änderungen

### 1. `CLAUDE.md` (Repo-Datei, per Symlink = `~/.claude/CLAUDE.md`)

- **§0 Markerliste:** `Phase: planning` ergänzen (hinter `Plan:`).
- **§2, neuer erster Absatz „Model for the planning“:**
  > Before a planning phase, the first answer to the new task makes the model choice for the planning (§3) — from the request and at most a glance at one or two files; exploring belongs to the planning itself. Same model → the `**Model:**` line names the planning (`**Model:** Opus xhigh fits for planning, because …`) and the planning starts in the same answer. Other model → `**Next:**` with the line `Phase: planning` below it, no `/compact` (the request is the context the planning needs), end the answer; nothing is explored or written before the switch.
- **§3 „When“:** ergänzen: „… and in the first answer to a task that needs a planning phase (§1, see §2), for the planning.“ Ausnahmen bleiben.
- **§3 „Choose first, compare second“:** Satz symmetrisch machen: „Running model differs from the one chosen → `**Next:**`, in either direction: Opus running and a Sonnet criterion met, or Sonnet running and an Opus criterion met — the planning of a new task included.“
- **§3 Next-Vorlage:** zweite Zeile als Alternative: `Plan: <path> [· then Opus review]` **oder** `Phase: planning` (Wechsel vor einer Planung, nie zusammen mit `Plan:`).
- **§3 Kriterien, neuer Punkt „Planning“:**
  > **Planning** — Opus xhigh as soon as an Opus criterion applies to the planning work (open architecture, unclear requirement or behavior, cause not understood, new pattern, a highest-level topic of the project). Sonnet high plans only what is fully specified and follows a known pattern (e.g. the same change across many files).
- **Fußzeile:** „§2/§3 model choice for the planning, `Phase: planning`, switch up named 2026-12-05.“

### 2. `output-styles/marius.md`

- Markerliste: `Phase: planning` ergänzen.
- Unter „Model switch and compaction“ ein zweites Beispiel:
  > **Next:** `/model` → Opus, Effort xhigh. The architecture is still open.
  > Phase: planning

### 3. `mods/may-kit-panel/types/index.d.ts`

`Modellwahl`: `modell: 'opus' | 'sonnet' | 'fable'`, neues Feld `planung: boolean` (Doc-Kommentar: Wechsel vor einer Planung, der Auftrag lautet dann „Plane“).

### 4. `mods/may-kit-panel/hooks/register.tsx`

- `modellName` (Z. 56): `fable` → `Fable`.
- `modellAus` (Z. 347): Regex `(Opus|Sonnet|Fable)`; `planung: /^[ \t]*Phase:\s*planning\b/im.test(antwort)`.
- `wahlNachAntwort` (Z. 374): Gleichheit auch über `planung`.
- `TEXTE` de/en: neues `planen: (modell, effort) => 'Planen (jetzt ${modell} ${effort}).'` / `'Plan the task (now ${modell} ${effort}).'`; Tooltip des Modellknopfs (Z. 102 und en-Pendant) bekommt einen Planungsfall: „… und schickt den Auftrag zur Planung.“ / „… and sends the order to plan.“
- `umsetzBefehl` (Z. 365): bei `w.planung` den `planen`-Text.
- `HINWEISZEILE` (Z. 486): `^Phase:` ergänzen.
- `autoAusfuehren` (Z. 1054): `marke` enthält `s.wahl.planung`.
- `modellWechseln` (nach erfolgreichem `/model`, Z. ~845): Ist `vorher` gesetzt und `modellKurz(vorher.modell) === modellKurz(wahl.modell)`, wird `vorher` gelöscht — der Chat steht wieder auf dem Modell von vor dem ersten Wechsel, der ↺-Knopf hätte nichts zurückzustellen, und der nächste Wechsel nach unten merkt sich den neuen Stand (z. B. Opus xhigh statt Opus high).
- `kontextZeile` (Z. 914), neuer Text (≈ gleiche Länge):
  > `may-kit: running X. A new task that needs planning (CLAUDE.md §1) and every turn that changes files start with the model choice (§3, for planning §2): pick by the criteria as if nothing ran, then compare — same model → **Model:** line and carry on; other model, either way → **Next:** (before planning with the line Phase: planning). At a cut point end with **Compact now:** (§3a); a review recommendation or an open question does not block it.`
- `autoSchritte`: keine Änderung. Ein Planungs-`**Next:**` ist ein normaler Schritt `modell`; eine Frage in der Antwort hält ihn wie bisher an.

### 5. Tests `mods/may-kit-panel/tests/hinweis.test.ts`

- `modellAus` mit `Phase: planning` → `planung: true`; ohne → `false` (bestehende `toEqual`-Erwartungen um `planung: false` ergänzen); `/model → Fable` → `modell: 'fable'`.
- `umsetzBefehl` planend de/en.
- `wahlNachAntwort`: gleiche Wahl, aber anderes `planung` → neue Wahl.
- `kontextZeile`: neue `regel`.
- `modellWechseln`: Attrappe mit `vorher = Opus high`, Wahl Opus xhigh planend → `vorher` danach null, Auftrag „Plan the task (now Opus xhigh).“; mit Wahl Sonnet → `vorher` bleibt.
- `autoSchritte(lage(PLANUNG))` → ein Schritt `modell` mit `planung: true`; mit Frage → `wartet: 'frage'`.

### 6. Doku und Version

- `README.md`, Abschnitt Auto mode: ein Satz „Before planning a new task, the answer may switch the model up (or down) first; the panel then sends the order to plan.“ Mermaid-Diagramm (Z. 24) prüfen, ob ein Knoten „Model for planning“ vor „Planning trigger?“ → Plan passt; falls ja ergänzen.
- `plugin.json`: `0.6.0` → `0.7.0`.

## Invarianten / Randfälle

- `Phase: planning` und `Plan:` nie gemeinsam; kommt beides, gilt `planung: true` und `plan` wird trotzdem gelesen (schadet nicht, der Planungsauftrag nennt keinen Plan).
- Kein `/compact` vor einem Planungswechsel (Regeltext); liefert ein Modell doch eins, führt das Panel es wie bisher aus.
- Planfreigabe bleibt Sache der Person: Der Plan endet mit Frage/ExitPlanMode → der Automodus wechselt erst nach der Antwort nach unten.
- Schleifenschutz `autoLetzteWahl`: Hoch (planend) und Runter (umsetzend) unterscheiden sich in der Marke.
- Englisch/Deutsch: Marker verbatim, nur Auftragstexte übersetzt.

## Verifikation

- `claude plugin validate mods/may-kit-panel` und `claude plugin test mods/may-kit-panel` grün (mit aktuellem claude ≥ 2.1.337).
- Manuell im VS Code: Chat auf Sonnet, Auto an, Aufgabe mit Planungs-Trigger schicken → Antwort `**Next:** … Opus … Phase: planning`, Panel wechselt, schickt „Planen (jetzt Opus xhigh).“, Opus plant. (Gerätetest, offen bis du ihn machst.)

**Next:** `/model` → Sonnet, Effort high. Der Plan legt Regeltexte und Code fest, keine Architekturentscheidung bleibt offen.
Plan: `docs/plans/2026-12-05-modellwahl-fuer-planung.md` · then Opus review
