# may-kit einrichten – Prompt für Claude

[English](INSTALL.md) · **Deutsch**

Gib Claude in einem neuen oder bestehenden Workspace diesen Satz:

> Richte may-kit ein nach https://github.com/mariusmaydev/may-kit/blob/main/INSTALL.de.md

oder kopiere den Teil unter der Linie direkt in den Chat.

---

Du richtest **may-kit** ein, eine meinungsstarke Claude-Code-Konfiguration: globale Arbeitsregeln (`CLAUDE.md`), den Ausgabestil `Marius`, den Mod `may-kit-panel` (Knöpfe über der Eingabe: Modell + Effort, Review, Komprimieren, Auto, ⏸, ⇄, ⏏, Live, ⚡, 🏋, ?, ⚙, ↺) und den Mod `may-kit-sperren` (Sperren zwischen parallelen Sessions, je Repo einschalten). Arbeite die Schritte der Reihe nach ab, berichte am Ende eine Tabelle `Schritt | Ergebnis` und frage nur dort, wo unten „fragen“ steht.

## 1. Rechner (einmal je Rechner)

1. **Repo holen.** Liegt `may-kit` schon neben den anderen Repos (Windows: `%USERPROFILE%\Documents\GitHub\may-kit`), führe dort `git pull` aus. Sonst dorthin klonen: `gh repo clone mariusmaydev/may-kit`. Ein alter Ordner `claude-user-config` ist derselbe Stand unter altem Namen: in `may-kit` umbenennen, nicht doppelt klonen. Danach hält das Panel den Klon selbst aktuell, einmal am Tag (README.de.md, „Updates“).
2. **Installieren.** Braucht Node und unter Windows für den Datei-Link den Entwicklermodus oder eine Shell mit erhöhten Rechten (ohne das bricht das Skript ab, bevor es etwas ändert). Windows: `powershell -ExecutionPolicy Bypass -File install.ps1` im Repo. Das Skript verlinkt `CLAUDE.md` und `output-styles/` nach `~/.claude/`, sichert vorhandene Dateien als `.bak-<Datum>` und ändert `~/.claude/settings.json`: Es setzt `outputStyle`, `env.CLAUDE_CODE_PLUGIN_DIRS` (jeder Mod-Ordner unter `mods/`; Einträge eines umbenannten Mods oder eines anderen may-kit-Klons fallen weg) und `language` aus der Windows-Anzeigesprache, nur wenn noch keine gesetzt ist; es entfernt einen `hooks.Stop`-Eintrag für `hooks/model-line.mjs` aus einer früheren Version und setzt `autoCompactWindow` auf 600000, auf oberster Ebene und in jedem `modelSettings.<modell>`, das einen Wert nennt. Beim Ändern entsteht eine Sicherung `settings.json.bak-<Datum>`; die neuesten 5 bleiben. Mit gesetztem `CLAUDE_CONFIG_DIR` geht alles dorthin statt nach `~/.claude`. Ohne Windows: dieselben zwei Links mit `ln -s` anlegen und dann `node set-user-settings.cjs ~/.claude/settings.json "$(date +%Y%m%d%H%M%S)" Marius <repo>/mods/*/` ausführen (liest auch `LC_ALL` / `LC_MESSAGES` / `LANG` für `language`); vorher fragen.
   - **Gemeinsames Chrome für Browsertests** (optional, **fragen**: „Soll ein Chrome mit Debug-Port eingerichtet werden, das alle Sessions für Browsertests nutzen? Jedes Konto, das dort angemeldet ist, kann jedes Modell in jeder Session in jedem Repository auf diesem Rechner benutzen, und jedes Programm auf diesem Rechner kann es über den Port steuern. Melde dich dort nur mit Konten an, die so benutzt werden dürfen, z. B. Testkonten. Braucht Google Chrome.“). Ja → `powershell -ExecutionPolicy Bypass -File install.ps1 -Chrome`: verlinkt `tools/chrome-geteilt.mjs` nach `~/.claude/tools/`, installiert `chrome-devtools-mcp` in fester Version nach `~/.claude/tools/chrome-devtools-mcp` und trägt den MCP-Server `chrome-devtools` (User Scope) ein; ein vorhandener Server dieses Namens, der etwas anderes ausführt, bleibt unangetastet, die Ausgabe nennt den Befehl zum Umstellen. Jeder spätere Lauf hält eine bestehende Einrichtung aktuell. `-RemoveChrome` nimmt MCP-Server und Link wieder heraus (der Paketordner bleibt); das Chrome-Profil mit seinen Anmeldungen (`~/.cache/chrome-devtools-mcp/chrome-profile`) wird nie angefasst. Der Wrapper setzt einen kleinen Proxy zwischen Claude Code und `chrome-devtools-mcp`: Er schließt die Tabs einer Session, wenn sie endet, lässt nur eine Session zur Zeit messen, weist eine `pageId` ab, die die Session nicht selbst mit `new_page` geöffnet hat, weist `resize_page` ab (stattdessen `emulate` mit `viewport`) und gibt die Regeln für Sessions als MCP-Anweisungen weiter. Macht er Ärger, startet `CHROME_GETEILT_PROXY=aus` in der Umgebung des MCP-Servers ohne ihn (dann ohne Regeln und Tab-Schutz); `node --test tools/tests/chrome-geteilt.test.mjs` prüft ihn. Ohne Windows, nach Rückfrage: `mkdir -p ~/.claude/tools && ln -s <repo>/tools/chrome-geteilt.mjs ~/.claude/tools/`, `npm install --prefix ~/.claude/tools/chrome-devtools-mcp chrome-devtools-mcp@<Version aus install.ps1> --save-exact`, `claude mcp add -e CHROME_DEVTOOLS_MCP_NO_USAGE_STATISTICS=1 --scope user chrome-devtools -- node ~/.claude/tools/chrome-geteilt.mjs`.
3. **Prüfen**, jede Zeile mit Beleg:
   - `~/.claude/CLAUDE.md` und `~/.claude/output-styles` zeigen ins Repo.
   - `~/.claude/settings.json`: `"outputStyle": "Marius"`, `CLAUDE_CODE_PLUGIN_DIRS` nennt `…/may-kit/mods/may-kit-panel` und `…/may-kit/mods/may-kit-sperren`, kein `hooks.Stop`-Eintrag nennt `model-line.mjs`.
   - `~/.claude/settings.json`: `"language"` enthält die Systemsprache (z. B. `german`, `czech`) oder fehlt auf einem englischen System. Nie einen Wert überschreiben, den der Benutzer gesetzt hat.
   - Mit gemeinsamem Chrome: `~/.claude/tools/chrome-geteilt.mjs` zeigt ins Repo und `claude mcp list` zeigt `chrome-devtools … Connected`.
   - `claude plugin validate` für beide Mods, `claude plugin test <repo>/mods/may-kit-panel` und `node --test <repo>/mods/may-kit-sperren/tests/sperren.test.mjs` sind grün. Sie brauchen Claude Code 2.1.337 oder neuer; ist `claude --version` älter, melde das und nimm das `claude` der VS-Code-Extension (Windows: `%USERPROFILE%\.vscode\extensions\anthropic.claude-code-<Version>-win32-x64\resources\native-binary\claude.exe`).
4. **Hinweis an den Benutzer:** Mod und Stil wirken erst in einem **neuen** Chat. Claudes Antworten und das Panel folgen der Einstellung `language`: standardmäßig Englisch, deutsche Knöpfe und Aufträge bei `german`.

## 2. Projekt (je Workspace)

Lies zuerst die `CLAUDE.md` des Projekts, falls vorhanden. Sie geht allem hier vor; überschreibe darin nichts, ergänze nur.

Die Knöpfe hängen vom Projekt ab:

| Knopf | Erscheint | Was er auslöst |
|---|---|---|
| Modell + Effort | immer; hervorgehoben nach einem `**Next:**`-Hinweis | führt `/compact` (falls genannt), `/model` und `/effort` aus und schickt den Auftrag zur Umsetzung (§3) |
| Review | immer | schickt „Review starten“ mit den Commits der letzten REVIEW RECOMMENDATION (globale `CLAUDE.md` §5); mit `Parallel: Yes` läuft das Review im Hintergrund |
| Komprimieren | immer | komprimiert mit der Angabe des letzten `/compact`-Hinweises (§3a) und schickt direkt nach einem solchen Hinweis danach den Auftrag weiterzumachen |
| Auto ● / ○ | immer | Auto-Modus für diesen Chat |
| ⏸ | immer | Pause für alle Chats auf diesem Rechner; „▶ Weiter“ hebt sie auf |
| ⇄ | immer | Pause vor einem Kontowechsel mit `claude-switch`; endet von selbst, sobald das Konto gewechselt ist |
| ⏏ | immer | Pause, bevor du an einem anderen Rechner weitermachst (zweiter Druck binnen 5 s): jeder Chat schreibt eine Übergabedatei nach `.claude/uebergabe/`, committet und pusht |
| Live | `scripts/merge.ps1` existiert | zweiter Druck binnen 5 s schickt „Release nach production“; die `CLAUDE.md` des Projekts muss sagen, was das heißt |
| ⚡ ● / ○ | `.claude/working-mode` existiert | schickt „Modus schnell“ (zweiter Druck binnen 5 s) / „Modus sorgfältig“; ● = schnell |
| 🏋 ● / ○ | `.claude/hooks/sperren.mjs` existiert | schaltet die Schwerlast-Sperre für diesen Rechner aus oder ein; ● = Sperre an |
| ? | immer | öffnet die Erklärungen |
| ⚙ | immer | Einstellungsfenster: Haiku für mechanische Arbeit, Sonnet xhigh für verzahnte Plan-Stufen |
| ↺ | nach einem Wechsel | stellt Modell und Effort von vor dem ersten Wechsel wieder her |
| Team | der Chat hat eine Team-Rolle (`/team`) | Rolle, Team und beim Controller Arbeiter und gehaltene oder wartende Aufträge |
| Aufträge senden (n) | Controller ohne Auto-Modus mit gehaltenen Aufträgen | schickt die gehaltenen Aufträge an die Arbeiter |

(Bei englischer `language` zeigt das Panel englische Beschriftungen und schickt englische Aufträge. Ein Projekt, das noch `.claude/arbeitsmodus` mit `schnell` / `sorgfaeltig` hat, funktioniert weiter.)

Richte Fehlendes ein, **nach Rückfrage** (eine Frage mit allen Punkten, je mit deinem Vorschlag):

1. **Arbeitsmodus.** Datei `.claude/working-mode` mit dem Wort `careful` anlegen und in der `CLAUDE.md` des Projekts einen Abschnitt „Arbeitsmodus – schnell oder sorgfältig“ ergänzen: was `fast` erlaubt (eine fertige Änderung ohne Prüfung committen und nach Produktion bringen; die Prüfpflichten aus Specs und Review-Ablauf entfallen mit, außer Datenbanktests bei Migrationen; die Review-Empfehlung selbst bleibt) und was in beiden Modi gilt (kein Datenverlust, Produktion nie nebenbei, Schema vor Code, nur eigene Dateien committen). Umschalten: „Modus schnell“ / „Modus sorgfältig“ → Claude schreibt das Wort und committet nur diese Datei.
2. **Release.** Nur wenn das Projekt einen Weg nach Produktion hat: ein Skript `scripts/merge.ps1` (oder den vorhandenen Release-Befehl dort einbinden) und in der `CLAUDE.md` des Projekts ein Abschnitt, was „Release nach production“ Schritt für Schritt auslöst. Ohne Release-Weg nichts anlegen; der Live-Knopf bleibt dann weg.
3. **Review-Regel.** Sagt die `CLAUDE.md` des Projekts nichts zu Reviews, eine Zeile ergänzen: Reviews laufen auf Anforderung, nach globaler `CLAUDE.md` §5 (ein Subagent prüft genau die Commits der Empfehlung, die Session behebt). Laufen parallele Sessions im Workspace, zusätzlich: kein `/code-review`.
4. **Session-Sperren.** Nur wenn mehrere Sessions im selben Arbeitsbaum arbeiten: die Datei `.claude/sperren` mit dem ersten Wort `an` anlegen (README.de.md, „Session-Sperren“).

Danach nur die eigenen Dateien committen (`git commit --only <pfade>`), nie andere Änderungen im Arbeitsbaum.

## 3. Grenzen

- Keine Klartext-Zugangsdaten in Dateien oder `settings.json`.
- `~/.claude/settings.json` nur über `install.ps1` oder `set-user-settings.cjs` ändern; keine eigenen Schlüssel hinzufügen.
- Im `may-kit`-Repo selbst nichts ändern, außer der Benutzer sagt es; Anpassungen gehören ins Projekt.
