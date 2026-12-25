# may-kit

[English](README.md) · **Deutsch**

**Ein meinungsstarkes Claude-Code-Setup, das entscheidet, _wann_ geplant wird, _welches_ Modell die Arbeit macht, _wann_ geprüft und _wann_ komprimiert wird – und Claudes eigene Hinweise zu Knöpfen macht, die man nur drückt.**

![Claude Code](https://img.shields.io/badge/Claude%20Code-user%20config-D97757?logo=claude&logoColor=white)
![Lizenz: MIT](https://img.shields.io/badge/license-MIT-blue)
![Plattform](https://img.shields.io/badge/install-Windows%20%7C%20macOS%20%7C%20Linux-lightgrey)

![Das may-kit-Panel über der Eingabe von Claude Code](docs/panel.png)

Ohne Vorgaben überlässt Claude Code das Vorgehen dem Modell: Es plant womöglich eine Änderung von einer Zeile und springt direkt in eine Migration, rechnet alles auf dem teuersten Modell, prüft die eigene Arbeit, indem es sich selbst zustimmt, und schleppt einen aufgeblähten Kontext von einer Aufgabe in die nächste. may-kit fasst dieses Vorgehen in Bausteine, die zusammenwirken. Sie liegen in `~/.claude/` und gelten damit in **jedem** Repository auf **jedem** Rechner.

| Baustein | Aufgabe |
|---|---|
| [`CLAUDE.md`](CLAUDE.md) | Globale Arbeitsregeln: Planungsauslöser, Modellwahl, Komprimieren, Review |
| [`output-styles/marius.md`](output-styles/marius.md) | Wie Claude antwortet: Ergebnis zuerst, kurz, jeder Hinweis in fester Form |
| [`mods/may-kit-panel`](mods/may-kit-panel) | Eine Knopfleiste über der Eingabe, die diese Hinweise liest und ausführt |
| [`mods/may-kit-sperren`](mods/may-kit-sperren/hooks/sperren.mjs) | Sperren zwischen parallelen Sessions auf einem Arbeitsbaum (nur was wirklich kollidiert, wartet) und Schutz der ungesicherten Arbeit der anderen (je Repo einschalten), siehe [Session-Sperren](#4-session-sperren--may-kit-sperren) |
| [`tools/chrome-geteilt.mjs`](tools/chrome-geteilt.mjs) | Ein Chrome für die Browsertests aller Sessions, statt eines je Session, die sich um das Profil streiten (auf Wunsch: `install.ps1 -Chrome`, zurück mit `-RemoveChrome`; Paketordner und Profil bleiben). Eine Session arbeitet nur in Tabs, die sie selbst geöffnet hat. Jede Session erreicht die Anmeldungen des Profils: dort nur mit Konten anmelden, die jede Session benutzen darf (Testkonten) |

Die Regeln und der Stil sind englisch geschrieben; Claude folgt ihnen in jeder Sprache.

## So funktioniert es

```mermaid
flowchart LR
  T[Aufgabe] --> P{Planungsauslöser?}
  P -- ja --> PM[Modellzeile für die Planung<br/>bleiben oder erst wechseln]
  PM --> PL[Plan-Modus<br/>Plan als Datei]
  P -- nein --> M
  PL --> M[Modellzeile<br/>bleiben oder wechseln]
  M --> I[Umsetzen]
  I --> R{Review nötig?}
  R -- ja --> RV[Frischer Subagent prüft<br/>genau die Commits dieser Session]
  R -- nein --> C
  RV --> C[Komprimieren an der<br/>Abschnittsgrenze]
```

### 1. Regeln – `CLAUDE.md`

- **Planen nach Liste, nicht nach Gefühl.** Der Plan-Modus ist Pflicht, sobald ein Auslöser zutrifft: drei oder mehr Dateien, eine Datenbank-Migration, Auth oder Sicherheit, gemeinsamer Fundament-Code, Nebenläufigkeit, Geldlogik, ein neues Muster – oder ein Fehler, dessen Ursache noch nicht verstanden ist. Die Liste schlägt die Selbsteinschätzung: Ein Modell, das einen Fehler nicht verstanden hat, hält ihn meist für einfach.
- **Eine Modellzeile vor jeder Änderung – und vor jeder Planung.** Entweder *„Opus xhigh passt, weil …“* mit genanntem Grund, oder ein ausführbarer Wechsel: `/model` → Sonnet, Effort high. Opus trifft die Entscheidungen, Sonnet high führt einen fertigen Plan aus. Eine neue Aufgabe, die einen Plan braucht, bekommt zuerst die Wahl; eine auf Sonnet stehende Session schaltet so vor dem Planen hoch (der Hinweis trägt dann die Zeile `Phase: planning`). Jeder andere Wechsel komprimiert zuerst, weil er den Prompt-Cache neu aufbaut. Fable zählt wie Opus.
- **Pläne liegen in Dateien** (`docs/plans/<datum>-<kurzname>.md`). Sie überstehen Komprimieren und Sitzungsende, und ein anderes Modell kann sie ausführen, ohne die Architektur neu zu entwerfen.
- **Ein Eskalationsweg**, wenn das ausführende Modell merkt, dass der Plan nicht trägt: anhalten, die Arbeit in einem benennbaren Zustand lassen, an das stärkere Modell zurückgeben.
- **Komprimieren an Abschnittsgrenzen, nicht bei einer Token-Zahl.** Plan freigegeben, Stufe committet, Fehlerursache gefunden: Dann bietet Claude ein `/compact` mit genau den Angaben an, die der nächste Abschnitt braucht.
- **Reviews, die Fehler suchen, statt zu bestätigen.** Ein frischer Subagent prüft genau die eigenen Commits der Session (`git show <sha>`); parallele Sessions im selben Arbeitsbaum geraten so nicht in das Review der anderen. Funde sind nach *Critical / High / Medium / Low* abgestuft.
- **Beleg vor Behauptung.** Nichts heißt „behoben“ oder „grün“, bevor die Prüfung gelaufen und ihre Ausgabe gelesen ist.

Projektregeln gehen immer vor: Die `CLAUDE.md` eines Repositorys übersteuert diese, may-kit füllt die Lücken.

**Wo die Regeln stehen.** `CLAUDE.md` enthält, was jede Session braucht; der Rest wird nur dort geladen, wo er gilt. Die Regeln für Controller und Arbeiter stehen in [`regeln/team.md`](regeln/team.md) (ein Chat im Team liest sie; Teamzeile und jeder Auftrag nennen den Pfad), die Branch-Regeln dieses Repositorys in [`.claude/rules/may-kit.md`](.claude/rules/may-kit.md) (nur hier geladen), und die Regeln für das gemeinsame Chrome kommen als Anweisungen seines MCP-Servers (nur wo der Server läuft).

### 2. Ausgabestil – `Marius`

Ergebnis zuerst, kurze ganze Sätze, keine Erzählung, welche Datei als Nächstes gelesen wird, keine Schlusszusammenfassung. Nie gekürzt werden `datei:zeile`, Fehlermeldungen, Zahlen und Warnungen. Hinweise zu Modell, Komprimieren und Review haben immer dieselbe feste Form – nur so ist das Panel möglich:

````
**Next:** erst `/compact`, dann `/model` → Sonnet, Effort high. Der Plan ist verbindlich.
Plan: `docs/plans/2026-11-03-checkout.md` · dann Opus-Review
```
/compact Stufe 4 umsetzen; Grundlage docs/plans/…-checkout.md §3
```
````

Die Marker (`**Next:**`, `**Model:**`, `**Compact now:**`, `REVIEW RECOMMENDATION`, `Plan:`, `WORKER ORDER`) bleiben englisch, in welcher Sprache Claude auch antwortet; das Panel liest genau sie.

### 3. Panel – `may-kit-panel`

Ein Claude-Code-Mod, der nach jeder Runde die letzte Antwort liest und den fälligen Schritt hervorhebt. Ein Klick führt ihn aus.

Die Knöpfe in der Reihenfolge der Leiste von links nach rechts; was mit einer Session kommt und geht, steht rechts von ⚙. Ein Zustand, der an oder aus ist, steht auch in der Beschriftung (● / ○). Die deutschen Beschriftungen erscheinen bei `"language": "german"`.

| Knopf | Sichtbar | Beim Klick |
|---|---|---|
| **Modell + Effort** | immer; hervorgehoben nach einem `**Next:**`-Hinweis | führt `/compact` (falls genannt), `/model` und `/effort` aus und schickt den Auftrag, den Plan umzusetzen |
| **Review** | immer; hervorgehoben nach einer `REVIEW RECOMMENDATION` | schickt *„Review starten“* mit den empfohlenen Commits; ein Subagent prüft, die Session behebt. Mit `Parallel: Yes` läuft das Review im Hintergrund, siehe unten |
| **Komprimieren** | immer; hervorgehoben nach einem Compact-Hinweis | komprimiert mit den Angaben der letzten `/compact`-Zeile; direkt nach einem Compact-Hinweis gedrückt, schickt er danach den Auftrag weiterzumachen (nicht bei anstehendem Modellwechsel, nicht über eine Frage oder eine inzwischen eingegangene Nachricht hinweg) |
| **Auto** | immer; *Auto ●* = an, *Auto ○* = aus | Auto-Modus nur für diesen Chat: Nach jeder Antwort drückt das Panel den fälligen Knopf selbst, siehe unten |
| **⏸** | immer; *▶ Weiter* = pausiert | Pause für **alle Chats auf diesem Rechner**, z. B. bevor das Internet wegfällt: Laufende Runden sichern ihren Stand und halten an; *▶ Weiter* hebt sie auf |
| **⇄** | immer; *⇄ ●* = Konto-Pause | dieselbe Pause vor dem Wechsel des Claude-Kontos mit `claude-switch`: Jede Runde schreibt zusätzlich eine Notiz ihres Arbeitsstands, die Pause endet von selbst, sobald das Konto gewechselt ist |
| **⏏** | immer; *⏏ ●* = Rechner-Pause, *⏏ n* = n Übergaben liegen im Repo | Pause, bevor du **an einem anderen Rechner** weitermachst: Jeder Chat mit Verlauf schreibt eine Übergabedatei ins Repo, committet und pusht; der Start braucht einen zweiten Druck binnen 5 s. Am neuen Rechner übernimmt ein Druck eine Übergabe |
| **Live** | wenn das Repo `scripts/merge.ps1` hat | erst ein zweiter Druck binnen 5 s schickt *„Release nach production“* (ein Release lässt sich nicht zurücknehmen); was das heißt, legt die `CLAUDE.md` des Projekts fest |
| **⚡** | wenn das Repo `.claude/working-mode` hat; *⚡ ●* = schnell, *⚡ ○* = sorgfältig | schaltet für alle Sessions zwischen sorgfältig und schnell. Zu schnell braucht einen zweiten Druck binnen 5 s, zurück reicht einer |
| **🏋** | wenn das Repo `.claude/hooks/sperren.mjs` hat; *🏋 ●* = Sperre an, *🏋 ○* = aus (hervorgehoben) | schaltet die Sperre „schwerlast“ (Typecheck, volle Tests: nur eine Session zur Zeit) **nur für diesen Rechner** aus oder ein, über die nicht versionierte `.claude/sperren.local` |
| **?** | immer | erklärt jeden sichtbaren Knopf unter der Leiste |
| **⚙** | immer | öffnet das Einstellungsfenster: **Haiku für mechanische Arbeit** (Pilot) und **Sonnet xhigh für verzahnte Plan-Stufen**, beide standardmäßig aus, dazu ein Protokoll der letzten Haiku-Runden mit ↑, wo Haiku abgegeben hat. Die Schalter gelten für alle Chats auf diesem Rechner; ist einer an, sagt das die Zeile am Prompt (`Settings: Haiku on.`), und Claude darf das Modell nach den Kriterien in `CLAUDE.md` §3 wählen |
| **↺** | nach einem Wechsel | stellt Modell und Effort von vor dem ersten Wechsel wieder her, nach oben wie nach unten |
| **Team** | in einem Chat mit Team-Rolle | zeigt Rolle und Team, beim Controller auch die Zahl der lebenden Arbeiter und der gehaltenen oder wartenden Aufträge, mit ⚠ bei einem zweiten Controller. Ein Klick öffnet die Erklärungen |
| **Aufträge senden (n)** | beim Controller mit ausgeschaltetem Auto-Modus und gehaltenen Aufträgen | schickt die gehaltenen Aufträge an die Arbeiter |

Die Bestätigungsknöpfe (Live, ⚡, ⏏) zählen den zweiten Druck erst 600 ms nach dem ersten; ein Doppelklick löst also nichts aus. Während ein Review, eine Komprimierung oder ein Release läuft, steht statt des Knopfs ein Drehkreis; ein Klick darauf räumt die Anzeige von Hand weg.

**Auto-Modus.** Mit „Auto“ an handelt das Panel nach den Hinweisen einer Antwort selbst; die Regeln für Claude bleiben dieselben. Der Schalter gehört zum Chat: Ein neuer Chat beginnt damit aus, ein fortgesetzter oder komprimierter behält ihn, `/clear` ebenso.

- **Herunter:** Ein `**Next:**`-Hinweis führt `/compact`, `/model` und `/effort` aus und schickt den Auftrag.
- **Vor einer Planung:** Ein `**Next:**`-Hinweis mit `Phase: planning` schaltet genauso, meist hoch, und schickt den Auftrag zu planen.
- **Hinauf:** Nur eine `OPUS ESCALATION RECOMMENDED` schaltet hoch, mit dem Auftrag, sie zu übernehmen: auf Modell und Effort von vor dem ersten Wechsel, wenn das Opus-Rang hat (Opus oder Fable), sonst auf Opus xhigh.
- **Review:** Eine `REVIEW RECOMMENDATION` mit Commits startet das Review auf dem Modell des Chats; der Prüf-Subagent läuft auf dem Modell des Blocks, die Session behebt Low und Medium selbst, Critical und High kommen in den Plan und werden eskaliert.
- **Komprimieren:** Ein Compact-Hinweis komprimiert mit seinen Angaben und schickt danach den Auftrag weiterzumachen.
- **Deins bleibt:** Planfreigabe, Release und Arbeitsmodus laufen nie automatisch. Eine Antwort, die dich etwas fragt, hält den Modellwechsel zurück (ein Hinweis erscheint); jedes Fragezeichen am Satzende zählt. Ein `**Open:**`, das nur festhält, was aussteht, zählt nicht.
- **Du gehst vor:** Ein Prompt, den du in die Runde oder während eines Schritts tippst, stoppt das Vorhaben des Auto-Modus, ebenso `/model`, `/effort`, `/compact` von dir, eine inzwischen eingegangene Meldung und das Ausschalten von „Auto“.
- **Grenzen:** Derselbe Wechsel zweimal in Folge empfohlen pausiert ihn, ebenso 30 Schritte ohne eigenen Prompt (beim Arbeiter beginnt die Zählung mit jedem Auftrag neu). Solange ein Subagent arbeitet, wird weder gewechselt noch komprimiert.
- **Warum nicht:** Trägt eine Antwort einen Hinweis und der Auto-Modus tut nichts, sagt eine Meldung den Grund. Jedes solche Rundenende steht auch im Speicher des Panels auf diesem Rechner: `node tools/auto-analyse.cjs protokoll` zeigt es, `node tools/auto-analyse.cjs transkripte` liest die Verläufe.

**Pause.** „⏸“ schaltet eine Pause für alle Chats auf diesem Rechner. Sie ist sanft: Nichts wird abgeschnitten wie mit Escape.

- Eine laufende Runde bekommt nach den laufenden Werkzeugaufrufen einen Auftrag: nichts Neues anfangen, die angefangene Änderung sauber abschließen, eigene fertige Änderungen committen oder den Stand im Plan notieren, mit einer Zeile Stand enden.
- Subagenten werden beim nächsten Werkzeugaufruf abgewiesen und melden sich zurück; eine eingehende Meldung erfährt von der Pause; keine Kette des Auto-Modus startet.
- Ein Chat, in den du während der Pause schreibst, gehört bis zu ihrem Ende dir.
- *▶ Weiter* hebt die Pause auf. Nur die angehaltenen Chats machen weiter; ein Chat, dessen letzte Antwort dich etwas fragt, wartet auf deine Antwort.
- Der Pausenauftrag braucht Claude Code 2.1.337 oder neuer.

**Kontowechsel.** „⇄“ ist dieselbe Pause für den Wechsel des Claude-Kontos mit `claude-switch`: Danach zählt für eine laufende Session nur, was im Chat und in Dateien steht.

- Jede laufende Runde schreibt vor dem Ende eine Notiz „State before account switch“ in die Plandatei (sonst als Antwort).
- Warte, bis jeder Chat seine Standzeile geschrieben hat, dann `claude-switch`. Das Panel liest `~/.claude-accounts/current` (oder `$CLAUDE_SWITCH_STORE/current`) alle 2 Sekunden und hebt die Pause auf, sobald dort ein anderes Konto steht.
- Eine unlesbare oder leere Kontodatei zählt nie als Wechsel; dann hebt nur ein Druck die Pause auf.

**Rechnerwechsel.** „⏏“ ist die Pause, wenn du an einem anderen Rechner weitermachst: Dort existiert nur, was in git auf origin liegt.

- *Am alten Rechner* „⏏“ zweimal drücken (der zweite Druck binnen 5 s). Jeder offene Chat mit Verlauf bekommt einen Auftrag: eigene fertige Änderungen committen, den Stand in die Plandatei unter „State before machine switch“ schreiben, die Übergabedatei `.claude/uebergabe/<schlüssel>-<id8>.md` schreiben, committen und pushen, eigene Sperren freigeben, mit einer Zeile enden. Warte, bis jeder Chat seine Zeile hat, dann VS Code schließen.
- *Das Aufheben schickt nie einen Auftrag weiterzumachen:* Die Arbeit liegt jetzt am anderen Rechner.
- *Am neuen Rechner* `git pull`, die Chats öffnen (möglichst mit denselben Tab-Titeln) und in jedem neuen Chat „⏏“ drücken, der dann *⏏ n* zeigt. Der Chat nimmt die Übergabe mit seinem Tab-Titel, sonst die nächste freie, und übernimmt eine Team-Rolle aus der Datei, wenn er keine hat.
- Das Panel selbst schreibt keine Datei und führt kein git aus: Es schickt nur die Aufträge.

**Review im Hintergrund.** Eine `REVIEW RECOMMENDATION` darf `- Parallel: Yes` tragen (nur wenn die nächste Stufe keine geprüfte Datei anfasst und auf keiner neuen Schnittstelle aufbaut, nie bei Auth oder Sicherheit). Dann startet die Session den Prüfer und beendet ihre Runde sofort, die Leiste zeigt das Review im Hintergrund neben einem freien Komprimieren-Knopf, und die nächste Stufe läuft weiter. Kommt das Ergebnis, schließt die Session den laufenden Schritt ab, behebt Low und Medium und committet sie getrennt.

**Controller und Arbeiter.** Ein Chat kann die anderen führen: Er schreibt Aufträge, die Panels der anderen führen sie aus. Die Rollen vergibst du je Chat mit `/team`:

- `/team controller [teamname]` macht diesen Chat zum Controller; `/team arbeiter [name] [teamname]` (englisch `/team worker …`) macht ihn zum Arbeiter mit einem Namen wie `1`; ohne Namen gilt der Chat-Titel. `/team` allein zeigt die Rolle, `/team aus` (`off`) entfernt sie. Nur du kannst das setzen: kein Modell, keine Nachricht einer anderen Session, kein Plugin.
- **Ein Team ist ein Repository-Ordner.** Ein Chat in einem Git-Worktree ist ein eigenes Team. Mit Teamnamen (`/team controller api`) laufen mehrere Teams in einem Ordner. Chats auf anderen Rechnern werden nicht unterstützt.
- **Der Controller** schreibt Blöcke `WORKER ORDER → <Arbeiter | free> · <Modell> <Effort>[ · compact][ · answer]` in seine Antwort, darunter den Auftrag in einem Codeblock ([`regeln/team.md`](regeln/team.md)). `· answer` gibt deine Antwort auf die Frage eines Arbeiters weiter, oder eine Entscheidung für einen Arbeiter, der nichts gefragt hat. Das Panel setzt deine im Controller getippten Worte unter die Überschrift „The person's word …“ (höchstens drei, höchstens 6 h alt, mit Uhrzeit, und, wenn seit deinem letzten Tippen genau eine Controller-Runde mit sichtbarer Antwort endete, deren Ende). Diese Worte, nicht der Text des Controllers, zählen als dein Wort, soweit sie genau diesen Auftrag decken: Sie heben die Freigabe auf, auf die der Arbeiter wartet (ein Merge- oder Release-Wort höchstens 30 min alt; mit Bedingung wie „merge, sobald 1, 3 und 4 ruhen“ gilt es bis zum Eintritt und noch 30 min danach). Sie heben **nicht** auf: eine Eskalation, die Bestätigung für Produktivdaten, einen Geheimwert, das Aufheben aller Sperren, den Wechsel des Arbeitsmodus, einen zerstörenden Schritt mit Datenverlust oder alles, was du selbst außerhalb des Chats tun musst. Mit Auto-Modus sendet das Panel die Aufträge am Ende der Antwort (höchstens 100 ohne eigenen Prompt, danach werden sie gehalten), ohne Auto-Modus der Knopf **Aufträge senden (n)**.
- **Kein Auftrag geht still verloren.** Was noch nicht zustellbar ist, wartet beim Controller und wird alle 10 s höchstens 30 Minuten lang erneut versucht; was verworfen wird, meldet das Panel dem Controller.
- **Das Panel eines Arbeiters** prüft jeden Auftrag (gleiches Team, vom einen lebenden Controller, jünger als 6 h, noch nicht gelaufen, gültiges Modell und Effort, höchstens 8000 Zeichen), führt `/compact` (falls verlangt), `/model` und `/effort` aus und gibt den Text als Nachricht eines Teamkollegen ein. Nichts wartet auf einen Klick. Nach einem Update die Arbeiter-Chats neu laden.
- **Nie:** Ein Auftrag trägt keine Freigabe von dir außer deinen eigenen Worten, die das Panel darunter setzt; er läuft nicht in einem Chat ohne Arbeiter-Rolle, erreicht kein anderes Team und läuft nicht zweimal.

Das Panel spricht die Sprache deiner `language`-Einstellung: deutsche Knöpfe, Meldungen und Aufträge bei `german`, sonst englisch. Die deutschen Aufträge heißen *„Review starten“*, *„Release nach production“* und *„Modus schnell“* / *„Modus sorgfältig“*; die älteren deutschen Marker (`**Weiter:**`, `REVIEW-EMPFEHLUNG`, `.claude/arbeitsmodus`) werden weiter erkannt.

### 4. Session-Sperren – `may-kit-sperren`

Für mehrere Sessions auf einem Arbeitsbaum, git-Index und einer Entwicklungsdatenbank. Je Repository einschalten: eine Datei `.claude/sperren`, deren erstes Wort `an` ist.

- **Gesperrt wird nur, wo Arbeit kollidiert:** git, die entfernte Entwicklungsdatenbank, die Tests gegen die lokale Datenbank, jede Edge Function, ein Release, Paket-Installationen, Typecheck und volle Tests. Die Sperre eines Befehls hält für sein `timeout` plus eine Minute, höchstens 20 Minuten (20 ohne Timeout oder im Hintergrund); die git-Sperre 5 Minuten je Aufruf. Ein im Hintergrund weiterlaufender Befehl behält seine Sperre, bis sein Ende angezeigt ist, höchstens 20 Minuten ab Start. `sperren.mjs nehmen <bereich> "<grund>" [--min 1-20]` nimmt eine von Hand (verfällt nach 15 bzw. N Minuten, jeder Befehl im Bereich erneuert sie); git und Release lassen sich nicht von Hand nehmen.
- **Die Arbeit der anderen ist geschützt.** Ein git-Befehl wird angehalten, wenn er eine Datei träfe, die eine andere Session bearbeitet (Edit/Write) und seither niemand committet oder zurückgesetzt hat, ob die Session arbeitet, ruht oder weg ist: `stash`, `checkout`, `switch`, `restore`, `reset --hard`, `pull`, `clean`; das Vormerken oder Committen (`add -A`, `commit -a`, ein Commit des Vorgemerkten); und das Umschreiben eines fremden Commits (`commit --amend`, `reset` auf einen früheren Commit; ein `rebase` darüber wird nicht geprüft). Ein Befehl mit Pfadangaben zählt nur für diese. Außerhalb von Edit/Write geänderte Dateien zählen, solange eine andere Session aktiv ist.
- **Nur du gibst frei.** `baum frei` als erste Zeile eines Prompts in diesem Chat: Es gilt bis zum Ende der Antwort, höchstens 30 Minuten, und nur für das, was dann schon fremd war. `sperren aufheben` als erste Zeile hebt alle Sperren auf. Das Wort wird gegen den Verlauf des Chats geprüft: Von einem Plugin, einem Teamkollegen oder aus einer Datei eines Modells zählt es nicht.
- **Abschalten:** eine Zeile `ohne: baum` (oder andere Bereiche, z. B. `ohne: schwerlast, pakete`) in `.claude/sperren` oder in der nicht versionierten `.claude/sperren.local`; `aus` als erstes Wort schaltet alles ab. Ein defekter Sperr-Hook hält nie die Arbeit auf.

## Schnellstart

**Claude machen lassen.** In einer beliebigen Claude-Code-Session:

> Richte may-kit ein nach https://github.com/mariusmaydev/may-kit/blob/main/INSTALL.md

Claude installiert alles, prüft es und bietet die optionalen Projektteile an (Arbeitsmodus, Release-Knopf, Sperren). Die Anleitung gibt es auch [auf Deutsch](INSTALL.de.md).

**Windows, von Hand** (braucht Node, `gh` und für den Datei-Link den Entwicklermodus oder eine Shell mit erhöhten Rechten):

```powershell
cd $env:USERPROFILE\Documents\GitHub
gh repo clone mariusmaydev/may-kit
cd may-kit
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

**macOS / Linux, von Hand** (vorhandene `~/.claude/CLAUDE.md` oder `~/.claude/output-styles` zuerst wegschieben):

```sh
git clone https://github.com/mariusmaydev/may-kit.git ~/may-kit
ln -s ~/may-kit/CLAUDE.md ~/.claude/CLAUDE.md
ln -s ~/may-kit/output-styles ~/.claude/output-styles
node ~/may-kit/set-user-settings.cjs ~/.claude/settings.json "$(date +%Y%m%d%H%M%S)" Marius ~/may-kit/mods/*/
```

Der Installer verlinkt `CLAUDE.md` und `output-styles/` nach `~/.claude/` und sichert Vorhandenes als `*.bak-<Zeitstempel>`; ohne das Recht, Links anzulegen, bricht er ab, bevor er etwas ändert. In `~/.claude/settings.json`

- setzt er `outputStyle`;
- setzt `env.CLAUDE_CODE_PLUGIN_DIRS` auf alle Mods unter `mods/` und entfernt Einträge eines umbenannten oder entfernten Mods oder eines anderen may-kit-Klons;
- setzt `language` aus der Systemsprache, nur wenn noch keine gesetzt ist (Windows: Anzeigesprache, sonst `LC_ALL` / `LC_MESSAGES` / `LANG`);
- entfernt den Stop-Hook-Eintrag für `hooks/model-line.mjs` einer früheren Version;
- setzt `autoCompactWindow` auf 600000, auf oberster Ebene und in jedem `modelSettings.<modell>`, das einen Wert nennt: Mit einem kleineren Fenster komprimiert Claude Code mitten im Schritt, bevor das Panel den nächsten sauberen Schnitt erreicht.

Er schreibt die Datei nur, wenn sich etwas ändert, sichert `settings.json.bak-<Zeitstempel>` (die neuesten 5 eigenen) und lässt eine Datei mit ungültigem JSON unangetastet. Mit gesetztem `CLAUDE_CONFIG_DIR` gilt dieser Ordner statt `~/.claude`. Danach einen **neuen** Chat öffnen: Stil und Mod laden beim Sitzungsstart.

## Updates

Einmal am Tag prüft das Panel selbst GitHub, beim Start eines Chats oder nach einer Runde: `git fetch`, und wenn `main` zurückliegt, ein Fast-Forward. Eine Meldung nennt, was ankam. Neue Chats laden die neuen Regeln und den Stil; wo Claude Code den Mod-Ordner beobachtet (Terminal), laden laufende Sessions das Panel sofort neu. Nichts wird angefasst, solange der Klon auf einem anderen Branch steht, lokale Änderungen oder eigene Commits hat; dann nennt eine Meldung den Grund, höchstens einmal am Tag. Offline bleibt es still.

Der Installer läuft erneut, wenn `install.ps1`, `set-user-settings.cjs` oder die Liste der Mods vom letzten erfolgreichen Lauf abweicht, geprüft bei jedem Chatstart. Unter Windows startet ihn das Panel, aber nur aus einem sauberen `main`; sonst bittet eine Meldung, ihn selbst zu starten. Ein fehlgeschlagener Lauf wird am nächsten Tag wiederholt. Ohne Tokens: Das Panel führt git selbst aus.

**Vertrauensgrenze.** Was `main` erreicht, läuft innerhalb eines Tages ohne Rückfrage auf jedem Rechner mit dem Kit: Das Panel zieht den Klon nach und führt `install.ps1` aus (mit `-ExecutionPolicy Bypass`), und jede neue Session lädt Regeln, Stil und Mods, die Code darin ausführen. Schreibzugriff auf `main` ist also Codeausführung auf all diesen Rechnern. `main` ist durch ein GitHub-Ruleset geschützt: Änderungen nur per Pull Request, kein Force-Push, kein Löschen; eine zweite Freigabe ist nicht verlangt, wer Schreibzugriff hat, kann also mergen. In einem Fork `main` genauso schützen; um Updates auf einem Rechner anzuhalten, den Klon auf einem anderen Branch lassen.

Das Panel setzt zudem jedem Prompt eine für dich unsichtbare Zeile bei: `may-kit: running Opus high. Model choice per CLAUDE.md §3 (choose, then compare), compact hint per §3a.` So kennt Claude das laufende Modell und den Effort.

## Anpassen

- **Forken.** Die Dateien sind verlinkt, nicht kopiert: im Klon bearbeiten, committen, auf den anderen Rechnern `git pull`.
- **Sprache.** Standard ist Englisch. Auf einem deutschen, tschechischen oder anderssprachigen System setzt der Installer `"language"` in `~/.claude/settings.json` (`german`, `czech`, …), und Claude Code antwortet und arbeitet in dieser Sprache. Um selbst zu wählen, den Wert dort setzen – der Installer überschreibt nie einen vorhandenen. Die Marker bleiben englisch; Knöpfe und Aufträge des Panels gibt es englisch und deutsch, weitere Sprachen in [`register.tsx`](mods/may-kit-panel/hooks/register.tsx).
- **Rechnerspezifisches.** Die Regeln für das gemeinsame Chrome stehen in den Anweisungen seines MCP-Servers ([`tools/chrome-geteilt-kern.mjs`](tools/chrome-geteilt-kern.mjs)); Port und Profil dort anpassen.
- **Modellnamen.** Die Regeln sprechen von Opus, Sonnet und Haiku mit den Stufen `medium | high | xhigh`, und das Panel schaltet über die Namen `opus`, `sonnet`, `haiku`. Eine neue Modellversion kommt daher mit dem Update von Claude Code, ohne Release von may-kit.

## Aufbau des Repositorys

```
CLAUDE.md                 globale Regeln, verlinkt nach ~/.claude/CLAUDE.md
regeln/team.md            Regeln für Controller und Arbeiter, gelesen von Chats im Team
.claude/rules/may-kit.md  Branch-Regeln dieses Repositorys
INSTALL.md                Einrichtungs-Prompt für Claude (Rechner + Projekt), deutsch: INSTALL.de.md
install.ps1               Windows-Installer
set-user-settings.cjs     setzt die Einstellungsschlüssel, fasst sonst nichts an
output-styles/marius.md   der Ausgabestil
mods/may-kit-panel/       die Knopfleiste (hooks/register.tsx, tests/); hooks/kern.ts liest eine Antwort als reine Funktionen
mods/may-kit-sperren/     Sperren zwischen parallelen Sessions (hooks/sperren.mjs, tests/)
tools/auto-analyse.cjs    warum der Auto-Modus handelte oder nicht
tools/chrome-geteilt.mjs  das gemeinsame Chrome als MCP-Server; chrome-eintrag.cjs sagt dem Installer, wem der Eintrag gehört
tools/chrome-geteilt-kern.mjs  sein Proxy: eigene Tabs, Messsperre, Regeln für Sessions als MCP-Anweisungen
tools/verbrauch-analyse.cjs  wohin das Token-Budget eines Projekts geht
tools/tests/              Tests der Werkzeuge und Installer-Skripte
docs/                     Pläne, Reviews, panel.png
```

## Entwicklung

**Branches:** nur `main` (Produktion, das zieht das Auto-Update) und `dev` (Arbeitsbranch). Keine Feature-Branches: Arbeit auf `dev`, Release per Pull Request `dev` → `main`. Der Klon, aus dem die Mods laufen, bleibt auf `main`. `install.ps1` in einem anderen Klon oder Worktree stellt den Rechner darauf um; zurück durch erneuten Lauf im Hauptklon.

```sh
claude plugin validate mods/may-kit-panel
claude plugin test mods/may-kit-panel
claude plugin validate mods/may-kit-sperren
node --test mods/may-kit-sperren/tests/sperren.test.mjs
# je Datei einzeln: Node 24 nimmt keinen Ordner
node --test tools/tests/chrome-geteilt.test.mjs
node --test tools/tests/set-user-settings.test.mjs
node --test tools/tests/install.test.mjs        # Windows
node --test tools/tests/verbrauch-analyse.test.mjs
node --test tools/tests/auto-analyse.test.mjs
```

`hooks/kern.ts` enthält, was das Panel aus einer Antwort liest (Marker, Aufträge, die Schritte des Auto-Modus), als reine Funktionen ohne Import aus `claude-code`, damit auch reines Node es laden kann (`node -e "import('./mods/may-kit-panel/hooks/kern.ts')"`, Type Stripping, Node 22.18 oder neuer). So lassen: nur löschbare Typ-Syntax (kein `enum`, kein `namespace`, kein `<T>x`) und kein Import außer anderen reinen Dateien. Andere Programme, die `claude -p` antreiben (die Splint-Werkstatt), beziehen ihre Hinweise daraus.

Das Panel nutzt `lasts` und `wait: false`, die mit Claude Code 2.1.337 kamen: Ein älteres `claude` im PATH meldet Typfehler und lässt die Auto-Modus-Tests scheitern. Die Prüfungen mit einem aktuellen ausführen.

Nie Zugangsdaten, Tokens oder Token-Präfixe committen. Rechnerspezifisches (Pfade, SSH-Hosts, Anmeldungen) bleibt außerhalb dieses Repos; Projektregeln gehören in die `CLAUDE.md` des Projekts.

## Lizenz

[MIT](LICENSE)
