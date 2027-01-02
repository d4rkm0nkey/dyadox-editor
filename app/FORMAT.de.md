# Format 1

*[English version](FORMAT.md)*

Diese Seite legt fest, wie eine Dyadox-Doku auf der Platte aussieht. Was hier steht, liest jede künftige Version von Dyadox unverändert und mit derselben Bedeutung. Die Musterdoku `fixtures/format-1/` enthält jede Regel mindestens einmal. Der Test `tests/format.test.ts` prüft bei jeder Änderung am Code, dass sie fehlerfrei und gleich gelesen wird.

Nicht zum Format gehören Einstellungen und App-Zustand (`~/.config/dyadox`, `~/.local/state/dyadox`) sowie der Ordner `.dyadox/` mit Erzeugtem wie Bildern von `diff` oder dem Ergebnis von `build`.

## Versprechen

**Erlaubt ohne neue Formatversion.** Diese Änderungen lassen alte Dateien unverändert gültig und gleichbedeutend:

- neue Diagrammtypen, neue Attribute und neue Werte
- neue Felder in Beschreibungsdateien und neue Schlüssel im Seitenkopf
- neue Platzhalter-Filter und neue Theme-Variablen

**Formatbruch.** Diese Änderungen brauchen eine neue Formatversion:

- etwas entfernen oder umbenennen
- die Bedeutung einer vorhandenen Schreibweise ändern
- etwas zur Pflicht machen, das bisher freiwillig war

Kommt es dazu, kennzeichnen sich neue Dateien mit `format: 2`. Dyadox liest Format 1 dann weiter oder bringt eine Umstellung mit.

**Formatversion.** Alles ohne Angabe ist Format 1. Die Angabe steht im Seitenkopf einer Seite oder oben in einer Beschreibungsdatei: `format: 1`. Verlangt eine Datei eine neuere Version, als die installierte kennt, meldet `dyadox check` den Fehler `format-newer`, statt die Datei still falsch zu lesen.

**Mitgelieferte Typen.** Die Diagrammtypen, die `dyadox init` nach `components/` kopiert, sind Dateien der Doku, kein fester Teil des Programms. Eine Doku behält ihre Kopie, auch wenn spätere Versionen andere Vorlagen mitbringen. Neuere Fassungen kommen nur auf Wunsch in die Doku (`dyadox types update` oder in der App), nie automatisch. Fest eingebaut sind nur `<code-file>`, `<web-panel>` und die Verhalten, auf die `extends:` verweist (siehe unten).

## Ordner

| Pfad | Bedeutung |
|---|---|
| `README.md` | Startseite |
| `README/` | Unterseiten und Dateien der Startseite |
| `X.md` und `X/` | Seite `X` und ihr Ordner: Unterseiten, Darstellungen, Bilder, Anhänge. In der App ein Eintrag. Ein Ordner ohne `X.md` ist ein reiner Ordner. |
| `*.viz` | Darstellung zum Einbetten, keine eigene Seite |
| `X/layout.json` | gespeicherte Positionen der Diagramme in `X.viz` oder `X.md` |
| `components/**/*.plugin.yaml` | Diagrammtypen. Unterordner sind frei wählbar, Namen gelten über alle Ordner hinweg. |
| `templates/*.md` | Seitenvorlagen: Seiten mit dem Schlüssel `template:` im Seitenkopf, siehe unten. Sie erscheinen nicht in Navigation und statischem Build. |
| `theme.css` | eigenes Aussehen über Theme-Variablen |
| `dyadox.yaml` | Einstellungen der Doku. Bisher nur `lang:`, die Doku-Sprache, siehe [Sprache](#sprache-und-schlüsselwörter). |
| `AGENTS.md` | von `dyadox docs` erzeugt, Abschnitt zwischen `<!-- dyadox:begin -->` und `<!-- dyadox:end -->` |

Übergangen werden `.git`, `node_modules`, `.obsidian`, `.trash`, `.dyadox`, `AGENTS.md` und `CLAUDE.md`.

**Reihenfolge.** Die Reihenfolge der Einträge steht im Seitenkopf der Seite, der sie gehören: `order: [Retoure, Betrieb, "Name, mit Komma"]`. Bei Einträgen im Doku-Ordner selbst ist das `README.md`. Einträge ohne Angabe folgen danach: Seiten und Ordner, dann Darstellungen, dann Dateien, jeweils alphabetisch.

## Seiten

Eine Seite ist CommonMark mit Tabellen und HTML. Ein Absatz steht in einer Zeile. `dyadox check` warnt bei Zeilenumbrüchen mitten im Satz.

**Seitenkopf.** Der Seitenkopf ist YAML zwischen zwei Zeilen `---` ganz am Anfang. Bekannt sind:

| Schlüssel | Bedeutung |
|---|---|
| `format` | Formatversion, siehe oben |
| `title` | Titel der Seite in Baum, Brotkrumen, Suche und Navigation, wenn er von der Überschrift abweichen soll. Ohne `title` gilt die Überschrift `#` am Anfang der Seite, ohne beide der Dateiname. |
| `lang` | Sprache der Seite, z. B. `de` oder `en`, wenn sie von der Doku abweicht, siehe [Sprache](#sprache-und-schlüsselwörter) |
| `order` | Reihenfolge der Unterseiten |
| `covers` | Code, den die Seite beschreibt: ein Muster oder eine Liste, relativ zum Git-Root, z. B. `src/Retoure/**`. Gilt für `dyadox drift`. |
| `status` | freies Wort, z. B. `proposed`, `accepted`, `superseded` (deutsch `vorgeschlagen`, `angenommen`, `abgelöst`). Abgelöste, veraltete und abgelehnte Seiten meldet `dyadox drift` nicht mehr. |
| `supersedes` | Seite oder Liste von Seiten, die diese ablöst, relativ zur Seite: `supersedes: [0002-kafka.md]` |
| `properties` | `false` blendet die Eigenschaften-Leiste über der Seite aus |
| `width` | Breite der Seite, wenn sie von der Einstellung abweicht: `readable`, `wide` oder `full` (deutsch `lesbar`, `breit`, `voll`). Gilt im Editor und in der mit `dyadox build` gebauten Seite, nicht im Druck. Andere Werte meldet `dyadox check` (`page-width`). |
| `template` | nur in `templates/`: macht die Seite zur Vorlage, siehe unten |

Andere Schlüssel sind erlaubt. Sie erscheinen in der Eigenschaften-Leiste über der Seite und als Spalten in `<page-list>`.

**Pfade im Seitenkopf.** Ein Wert, der auf `.md` endet (allein oder in einer Liste), ist ein Link auf eine Seite, relativ zur Seite und ohne Prozent-Kodierung. `dyadox check` meldet ihn, wenn die Seite fehlt (`frontmatter-link`), und beim Umbenennen passt Dyadox ihn an. Ausgenommen sind `covers` und `order`.

**Seitenvorlagen.** Eine Seite in `templates/` mit dem Schlüssel `template:` ist eine Vorlage. Der Dateiname ohne `.md` ist ihr Name für `dyadox new <name>`.

```yaml
template:
  title: Entscheidung (ADR)        # Name im Dialog
  description: …                   # Beschreibung im Dialog und in AGENTS.md
  folder: Entscheidungen           # vorgeschlagener Zielordner
  name: "{{number}}-{{title|slug}}" # Muster für den Dateinamen ohne .md
  digits: 4                        # Stellen der Nummer
```

Alle Felder sind freiwillig. Beim Anlegen fällt `template:` weg, der Rest der Seite wird übernommen. Platzhalter in Seitenkopf und Text: `{{title}}`, `{{number}}` (höchste Zahl am Anfang der Dateinamen im Zielordner plus 1), `{{date}}` (`JJJJ-MM-TT`), `{{author}}` (Name aus der Git-Konfiguration). Filter: `|slug` (für Dateinamen), `|number` (ohne führende Nullen), `|lower`, `|upper`. Die deutschen Formen `{{titel}}`, `{{nummer}}`, `{{datum}}`, `{{autor}}`, `|zahl`, `|klein`, `|gross` gelten weiter. Groß- und Kleinschreibung spielt keine Rolle. Ein Platzhalter, der außerhalb von `templates/` stehen bleibt, ist ein Fehler (`template-placeholder`).

**Links** sind relativ zur Seite: `[Gutschrift](Retoure/Gutschrift.md)`. Ein Anker zeigt auf eine Überschrift, gebildet wie bei GitLab: klein, Satzzeichen weg, Leerraum wird `-`, Umlaute bleiben (`## Größe & Gewicht` → `#größe-gewicht`). Gibt es dieselbe Überschrift mehrmals, bekommt sie `-1`, `-2` … angehängt. Ein Link aus dem Doku-Ordner hinaus zeigt auf Code im Repo, die Zeilen stehen wie bei GitHub und GitLab im Anker: `[Gutschrift](../src/Retoure/Gutschrift.cs#L40-L72)`. Dyadox prüft Datei und Zeilen wie bei `<code-file>` und zeigt die Datei mit markierten Zeilen.

**Bilder und Anhänge** liegen im Ordner der Seite. Ein Bild in einer eigenen Zeile darf eine Breite im Titel haben: `![Etikett](Retoure/etikett.png "=200 Etikett zum Ausdrucken")`. Erlaubt sind `=200`, `=200px` und `=50%`, Text danach ist der Titel. Ein Link auf eine Datei, die keine Seite ist, allein in einer Zeile, wird als Anhang gezeigt.

**Videos und Audio** aus dem Seitenordner bettet man wie Bilder ein: `![Einrichtung](Retoure/einrichtung.mp4 "=600")`. Daraus wird ein Player, auch in GitLab. Abspielbar sind `.mp4`, `.m4v`, `.webm`, `.mov` und `.ogv` sowie `.mp3`, `.m4a`, `.wav`, `.ogg`, `.oga`, `.opus` und `.flac`. Als Link (`[Einrichtung](Retoure/einrichtung.mp4)`) bleibt es eine Anhang-Karte, mitten im Satz ein Link zum Abspielen. Beim Drucken erscheint statt des Players eine Karte mit dem Pfad.

**Videos bei YouTube und Vimeo** stehen als Link allein in einer Zeile: die Adresse selbst, `<https://youtu.be/…>` oder `[Titel](https://www.youtube.com/watch?v=…)`. Daraus wird eine Karte mit Abspielknopf, Breite wie bei Bildern über den Titel (`"=400"`). Bis zum Klick lädt die Seite nichts von YouTube oder Vimeo. Erst dann kommt der Player, von `youtube-nocookie.com` bzw. von Vimeo mit `dnt=1`. Eine Startzeit (`?t=90`, `&t=1m30s`) gilt mit. Ohne JavaScript (statischer Build), im Druck und in GitLab ist es ein Link auf das Video.

**Code-Blöcke** haben nach der Sprache optionale Angaben: ` ```cs title="Program.cs" {2,4-6} lines collapse=false`.

- `title` (auch `file`, `filename`): Kopfzeile
- `{…}`: markierte Zeilen
- `lines`: Zeilennummern
- `collapse`: eingeklappt
- ` ```diff ts` färbt `+` und `-` am Zeilenanfang, mit Hervorhebung für TypeScript

Ab 16 Zeilen sind Blöcke ohne Angabe eingeklappt und nummeriert. Unbekannte Angaben werden übergangen.

**Einklappbare Abschnitte** sind HTML-`<details>` mit `<summary>` als Zeile, die Leser sehen. Der Inhalt ist Markdown und darf Komponenten, Codeblöcke und weitere Abschnitte enthalten:

```markdown
<details>
<summary>Vollständige Fehlerliste</summary>

| Code | Bedeutung |
|---|---|
| 404 | Nicht gefunden |

</details>
```

- Der Abschnitt ist eingeklappt. Mit `<details open>` ist er anfangs aufgeklappt.
- `</details>` steht allein in einer Zeile. Nach der Kopfzeile kommt eine Leerzeile, sonst zeigen GitLab und GitHub den Inhalt als Rohtext. `dyadox check` meldet beides, ebenso einen Abschnitt ohne `<summary>`.
- `<summary>` ist reiner Text, kein Markdown.
- Steht alles in einer Zeile (`<details><summary>A</summary>kurz</details>`), ist es ein gewöhnlicher HTML-Block.
- Beim Drucken und als PDF sind alle Abschnitte aufgeklappt. Die Suche findet auch eingeklappten Text und klappt den Abschnitt beim Sprung auf.

Für Zusatzmaterial gedacht (lange Listen, Logs, Herleitungen), nicht für Aussagen, die jeder lesen muss: Eingeklappter Text wird selten gelesen.

## Komponenten

Eine Komponente ist ein HTML-Tag, dessen Name ein Diagrammtyp ist: `<flow>`, `<c4-context>`, `<kpi>`. Das schließende Tag ist Pflicht, außer bei `<code-file>`. Der Inhalt wird nicht als Markdown gelesen, sondern unverändert an den Typ übergeben, ohne die gemeinsame Einrückung. Komponenten dürfen in Seiten und in `.viz`-Dateien stehen, in HTML und in anderen Komponenten, die HTML als Inhalt haben (`<columns>`, `<card>`, `<board>`, Bausteine mit `{{content}}`).

**Attribute** stehen in der Beschreibung des Typs. Zusätzlich sind diese HTML-Attribute immer erlaubt:

- `id`, `class`, `style`, `title`, `hidden`, `lang`, `dir`, `slot`, `tabindex`, `role`
- `data-*` und `aria-*`

**`id`** benennt eine Komponente. Positionen in `layout.json` hängen an ihr. Verschiebt man in der App ein Element, legt Dyadox die `id` selbst an (`flow-1`, …).

**Wo eine Komponente steht, ist eine Komponente.** Ausnahme: Code-Blöcke, Inline-Code und der Seitenkopf. Soll ein Tag als Text erscheinen, gehört es in Backticks.

**Mermaid:** Ein Codeblock mit der Sprache `mermaid` ist ein Diagramm in der Schreibweise von [Mermaid](https://mermaid.js.org). Diese Schreibweise ist kein Teil dieses Formats: Mermaid selbst liest und zeichnet den Block, in den Farben des Themes, wenn der Block kein eigenes Theme setzt. `dyadox check` warnt, wenn Mermaid einen Block nicht lesen kann. In `.viz`-Dateien ist so ein Block auch erlaubt, GitHub und GitLab zeichnen ihn aber nur in Seiten.

### Kurzschreibweise der Graph-Diagramme

Alle Graph-Typen (Kästen, Pfeile, Gruppen) teilen sich eine Schreibweise. Eine Zeile ist eins davon:

```text
# Kommentar
Name                                  Element
Name [tag, tag]: Beschreibung         Element mit Tags und Beschreibung
A -> B                                Verbindung; welche Pfeile es gibt, legt der Typ fest
A -> B: Beschriftung [tag]            Verbindung mit Beschriftung und Tags
A [extern] -> B                       Tags am Namen gelten für das Element
A "1" -- "*" B                        Texte an den Enden der Verbindung (Multiplizitäten), in Anführungszeichen neben dem Pfeil
Gruppe:                               Gruppe, wenn darunter eingerückte Zeilen folgen
  A -> B
Klasse:                               bei Typen mit Mitgliedern: eingerückte Zeilen mit + - ~
  +total(): decimal
kennung = Name [tags]: Beschreibung   Element mit Kennung, verbunden über $kennung
[Name](Seite.md) [tags]: Text        Element oder Gruppe mit Link zu einer Seite oder Darstellung
Name [tag, @Team]: Text               zuständiges Team; an einer Gruppe für alles darin
[@Team](Seite.md)                     Seite des Teams, einmal im Diagramm; zeichnet kein Element
```

**Verlinkte Elemente:** Steht der Name einer Deklaration als Markdown-Link da (`[Bestell-API](Bestell-API.md)`, auch `kennung = [Name](…)` und Gruppen `[Lumora](Lumora.md):`), heißt das Element weiter `Bestell-API` und Verbindungen nennen es ohne Link. Der Name im Kasten wird zum Link auf das Ziel, relativ zur Datei, in der das Diagramm steht. Beim Bearbeiten in der Vorschau ist er nur markiert. Das Ziel darf wie jeder Link eine Überschrift (`Seite.md#abschnitt`) oder Code mit Zeilen (`../src/X.cs#L42`) sein. Beim Überfahren zeigt der Name den Titel der Zielseite und des Abschnitts. Das Ziel prüft und verschiebt Dyadox wie jeden anderen Link.

Gleicher Name heißt gleiches Element. Soll derselbe Name mehrmals als eigenes Element vorkommen, bekommt jedes eine Kennung. Kennungen bleiben beim Umbenennen stabil, Positionen und `<part>` hängen an ihnen. Ein Pfeil enthält `--`, `..` oder `->` und kein Leerzeichen (`->`, `-->`, `o--`, `..>`). Verbindungen mit demselben Pfeil, deren offenes Dreieck (`triangle-open`) auf denselben Kasten zeigt, laufen dort als ein Stamm zusammen (Vererbung zu einer Oberklasse).

**Teams:** Ein Tag, der mit `@` beginnt, nennt das zuständige Team (`[db, @Shop]`, mehrere mit Komma). Es steht als letzte Zeile im Kasten, bei einer Gruppe neben dem Titel. Das Team einer Gruppe gilt für alle Elemente darin, auch in inneren Gruppen; nennt ein Element oder eine innere Gruppe selbst ein Team, gilt nur dieses. Eine Zeile `[@Shop](Teams/Shop.md)` legt für das ganze Diagramm die Seite des Teams fest, die erste zählt. Sie zeichnet kein Element, und jede Nennung des Teams wird zum Link. Ohne Link ist `@Shop` am Zeilenanfang ein gewöhnliches Element. Start- und Endpunkte ohne Text zeigen kein Team. Der Filter nach Tags zeigt Teams als Chips, einschließlich der von der Gruppe übernommenen.

**Gemeinsame Elemente:** Gleicher Name heißt gleiches Element auch über Diagramme und Seiten hinweg; Elemente mit Kennung zählen nur in ihrem Diagramm. Das erste Vorkommen (nach Pfad, dann Zeile) legt die Schreibweise fest, je Diagrammtyp auch die Art und, als erstes mit Beschreibung, die Beschreibung. Andere Vorkommen nennen das Element nur beim Namen, gern mit Art. `dyadox check` warnt bei einer abweichenden Schreibweise, die sich nur in Groß- und Kleinschreibung, Leer- oder Satzzeichen unterscheidet (`element-name`), bei anderer Art im selben Diagrammtyp (`element-kind`) und bei anderer Beschreibung im selben Diagrammtyp (`element-description`) und bei einem anderen Team, egal in welchem Diagrammtyp (`element-team`). Fehlt das Team an einer Stelle, ist das kein Befund. Verschiedene Diagrammtypen dürfen ein Element verschieden beschreiben, etwa der Kontext den Zweck und das Deployment die Instanzen.

**Eigenes HTML in einem Element:** `<part for="Name">…</part>` im Inhalt ersetzt das Innere eines Kastens, `<part for="$kennung">` das eines Elements mit Kennung. `<part name="…">` ist für benannte Bereiche eines Typs reserviert.

**Legende:** Nutzt ein Graph zwei oder mehr Pfeilarten oder drei oder mehr Arten von Elementen, steht darunter eine Legende mit dem `label` aus der Beschreibung des Typs, in der Doku-Sprache. Es zählen nur Pfeile und Arten, die im Diagramm vorkommen. Arten mit `kind` oder `badge` zählen nicht, ihr Name steht schon im Kasten. Die Mindmap hat keine Legende. `legend="no"` (`nein`) schaltet sie ab.

**Filter nach Tags:** Tragen Elemente freie Tags, also Tags, die keine Art des Typs sind (etwa `[personenbezogen]`), stehen über dem Graph Chips mit diesen Tags, beim Lesen und in der gebauten Seite. Ein Klick hebt die Elemente mit dem Tag und die Verbindungen zwischen ihnen hervor und dämpft den Rest, ein zweiter Klick zeigt wieder alles. `dyadox check` warnt bei einem Tag, das fast eine Art des Typs ist (`[farge]` für `[frage]`), denn so ein Tippfehler würde still zu einem freien Tag.

**Varianten:** Eine Zeile `variant: Soll` (`Variante:`), so weit eingerückt wie die am wenigsten eingerückte Zeile, beginnt eine Variante des Graphen, etwa Ist und Soll oder Normal- und Fehlerfall. Alles vor der ersten solchen Zeile ist die Basis; jede Variante erbt sie und nennt nur die Unterschiede: neue Zeilen kommen hinzu, eine Zeile `- Name` nimmt ein Element der Basis mit seinen Verbindungen weg, `- A -> B` eine Verbindung (gleich mit welchem Pfeil und Text). Eine Variantenzeile vor allem anderen gibt nur der Basis einen Namen, sonst heißt sie „Basis“. Über dem Graphen wechseln Knöpfe zwischen Basis und Varianten, beim Lesen, im Vollbild und in der gebauten Seite; die Vorschau bearbeitet nur die Basis, neue Zeilen kommen in die Basis. Ein Element, das selbst `variant` oder `Variante` heißt und eine Beschreibung hat, braucht deshalb eine Kennung (`v = Variante: …`).

**Schritt für Schritt:** Hat ein Typ mit `numbered:` zwei oder mehr Schritte, steht unter dem Diagramm „Schritt für Schritt“, ebenso unter jedem Sequenzdiagramm (jede Nachricht ist ein Schritt) und unter Ablauf und Eventstorming (jeder Pfeil ist ein Schritt, in der Reihenfolge des Textes). Beim Abspielen ist nur der aktuelle Schritt mit seinen Elementen hervorgehoben, der Rest gedämpft. Ein Pfeil ohne eigene Nummer gehört zum Schritt des letzten Pfeils, der dort ankommt, wo er beginnt. Weiter und zurück mit den Knöpfen, den Pfeiltasten oder einem Klick auf einen Schritt. Das geht beim Lesen, im Vollbild und in der mit `dyadox build` gebauten Seite, nicht im Druck und nicht im exportierten Bild.

**Aussehen:** `look` wählt eins von drei festen Aussehen für den ganzen Graphen: `clear` (`klar`, Standard), `mono` (`einfarbig`: Flächen neutral, Linien und Schrift in der Textfarbe, für den Druck) und `sketch` (`skizze`: zittrige Linien und Ränder, für einen Entwurf, zu dem Rückmeldung erwünscht ist). Ein Aussehen je Element gibt es nicht.

### Code aus dem Repo

```html
<code-file src="../src/Retoure/Gutschrift.cs" lines="40-72" title="Gutschrift"></code-file>
```

`src` ist relativ zur Seite und darf aus dem Doku-Ordner hinaus bis zum Git-Root zeigen. `lines` ist optional (`40-72`, `40-`, `40`). Fehlt die Datei oder der Bereich, ist das ein kaputter Verweis. Wird die Datei im MR umbenannt oder verschoben, meldet `dyadox drift` den neuen Pfad und `dyadox drift --fix` trägt ihn ein, ebenso bei Markdown-Links auf Code.

### Webseite im Rahmen

```html
<web-panel src="https://grafana.example.com/d/abc?kiosk" title="Bestellungen" height="420"></web-panel>
```

Zeigt eine Webseite in einem Rahmen in der Seite, z. B. ein Grafana-Dashboard oder ein Ticket-Board. `src` muss eine `https`-Adresse sein, `http` nur für `localhost`. `title` steht über dem Rahmen (ohne Angabe der Host), `height` ist die Höhe in px (120 bis 2000, Standard 420). Der Rahmen ist abgeschirmt (`sandbox`) und sendet keinen Referrer. Ob die Seite erscheint, entscheidet auch die Seite selbst: Verbietet sie das Einbetten, bleibt der Rahmen leer, der Link „In neuem Tab öffnen“ geht immer. Ein Server, der den Editor einbettet, kann die erlaubten Quellen beschränken; andere Adressen zeigen dann einen Hinweis statt des Rahmens. Im Druck steht nur der Kopf mit dem Link.

## Darstellungen (.viz)

Eine `.viz`-Datei hat dieselbe Schreibweise wie eine Seite, ist aber zum Einbetten gedacht. Sie liegt im Ordner der Seite und wird wie ein Bild eingebunden. Die Höhe ist optional:

```markdown
![Retouren-Kontext](Retoure/kontext.viz "height=320")
```

**Positionen** stehen in `layout.json` in einem Ordner mit dem Namen der Darstellung (`Retoure/kontext.viz` → `Retoure/kontext/layout.json`). Für Diagramme direkt in einer Seite gilt dieselbe Regel: `Retoure.md` → `Retoure/layout.json`. Schlüssel ist die `id` des Diagramms. Ist kein Eintrag mehr übrig, entfernt die App die Datei.

```json
{
  "kontext": {
    "Retourenportal": { "x": 0, "y": 0 },
    "Datenbank": { "x": 260, "y": 160, "w": 180, "h": 80 }
  }
}
```

- Erste Ebene: die `id` der Komponente.
- Zweite Ebene: das Element. Das ist der Name, `$kennung` oder bei `<board>` die `id` des Kinds.
- Werte: Pixel, `w` und `h` sind optional.
- Elemente ohne Eintrag ordnet Dyadox selbst an.
- Schlüssel der Form `typ#n` (die n-te Komponente dieses Typs in der Datei, ab 0) stammen aus der Zeit vor den automatischen `id`s. Sie werden weiter gelesen, aber nicht mehr geschrieben.

## Eigenes HTML, CSS und JavaScript

HTML ist überall erlaubt. Text zwischen HTML-Blöcken ist wieder Markdown (Regeln von CommonMark für HTML-Blöcke). Ausnahme ist `<details>`, dessen Inhalt immer Markdown ist (siehe „Einklappbare Abschnitte“).

**CSS.** `<style>` auf oberster Ebene gilt für die ganze Seite und für das Innere ihrer Komponenten, nicht für andere Seiten.

**JavaScript.** `<script>` läuft erst, wenn der Nutzer dem Ordner vertraut. Im Skript zeigt `root` auf den gerenderten Inhalt der Seite oder Darstellung. `document.querySelector`, `querySelectorAll` und `getElementById` suchen nur darin.

`<script type="text/x-sd">` ist für Dyadox selbst reserviert.

## Diagrammtypen (components/*.plugin.yaml)

Es gibt drei Arten. Gemeinsam sind:

- `name` (das Tag: Kleinbuchstaben, Ziffern, `-`)
- `title`, `icon`, `description`, `useWhen`. Texte dürfen ein einfacher Text oder ein Text je Sprache sein: `title: { en: Org chart, de: Organigramm }`. Ein einfacher Text gilt für alle Sprachen.
- `template` (Beispiel für „Neu einfügen“, ebenfalls je Sprache möglich; eingefügt wird das Beispiel in der Doku-Sprache)
- `syntax` (Spickzettel: Liste aus `code` und `text`)
- `css`
- `format`
- `origin` (setzt Dyadox beim Kopieren eines mitgelieferten Typs, z. B. `origin: erd@3` oder `origin: card@2/de`: die Fassung, von der die Kopie ausgeht. Grundlage für Updates, beim Zeichnen ohne Bedeutung)
- `requires` (kleinste Dyadox-Version, die die Beschreibung versteht, z. B. `requires: 0.9.0`. Eine ältere Version meldet das, statt an einem unbekannten Feld zu scheitern)

Unbekannte Felder werden bei Graph-Typen und Bausteinen übergangen. Bei `extends` sind sie ein Fehler.

**Graph-Typ** (ohne `kind`, ohne `extends`):

- `direction`: `tb` oder `lr`
- `layout`: `layered`, `tree`, `radial` oder `list` (eingerückte Liste mit Linien wie ein Dateibaum)
- `outline`: `true` macht die Einrückung zum Baum: Jede Zeile ist ein Element und hängt unter der nächsten weniger eingerückten Zeile darüber (bei `tree` und `file-tree`). Gruppen gibt es dann nicht. Ein Element mit Kindern hat die Klasse `sd-parent` (Ordner im Dateibaum).
- `lanes`: Gruppen als Bahnen
- `transitions`: `true` liest Beschriftungen der Verbindungen als Übergang `Ereignis [Bedingung] / Aktion` und setzt die Teile unterschiedlich: Ereignis in mittlerer Stärke, Bedingung gedämpft in Monospace, Aktion kursiv (bei `states`)
- `members`: `true` oder `uml`. Bei `true` ist jede eingerückte Zeile eine Spalte `name: typ PK FK`: Name und Typ stehen in zwei Spalten, `PK` und `FK` am Ende als Marken. Eine Verbindung setzt an der Zeile des Fremdschlüssels an, der nach der anderen Tabelle heißt (`kunde_id` → `Kunde`), und dort am Primärschlüssel.
- `node`: Aussehen ohne Tag
- `tags`: Aussehen je Tag. `aliases` nennt weitere Schreibweisen je Sprache: `external: { aliases: { de: extern } }` macht `[extern]` gleichbedeutend mit `[external]`. Eine einfache Liste `aliases: [extern]` gilt für alle Sprachen. `rank: first` stellt Elemente der Art an den Anfang des Ablaufs, `rank: last` ans Ende (bei `start` und `end` in `flow`, `states` und `swimlane`), `rank: side` im Baum (`layout: tree`) neben die Linie unter ihrem Vorgänger (bei `staff` in `org-chart`). Führt ein Pfeil in ein solches erstes Element hinein oder aus einem letzten heraus, gilt die Vorgabe für dieses Element nicht.
- `arrows`: Pfeile mit `label`, `dashed`, `start`, `end`

Das Aussehen hat die Felder:

- `label`, `kind`, `badge`, `style`. Trägt eine Gruppe den Tag (`Produktion [umgebung]:`), steht ihr `kind` als Marke neben dem Titel; das übrige Aussehen gilt nur für Elemente.
- `color`: Theme-Farbe `primary`, `system`, `person`, `external`, `success`, `warning`, `danger`, `surface`, `plain`, oder eine CSS-Farbe
- `shape`: `box` (Ecken `--doc-node-radius`), `pill` (ganz rund, nur für Start, Ende und Topics), `circle`, `hexagon` (Entscheidung), `cylinder` (Datenbank, Speicher), `queue` (Warteschlange), `person` oder `document`. `rounded` zeichnet wie `box`. Die Formen ab `hexagon` sind als SVG hinter den Text gezeichnet; Fläche und Linie kommen aus `color`, nicht aus `background` oder `border` in `style`.
- `html`: Vorlage mit `{{name}}`, `{{desc}}`, `{{kind}}`, `{{badge}}` und `{{tags}}`

Spitzen der Pfeile: `arrow`, `triangle-open`, `diamond`, `diamond-open`, `crowfoot`, `one` (Querstrich, die „eins“-Seite im ER-Diagramm), `none`. `arrow` ist ein kleines gefülltes Dreieck, an einem gestrichelten Pfeil ein offener Winkel (asynchron, optional), wie im Sequenzdiagramm.

**Baustein** (`kind: block`, deutsch `kind: baustein`): HTML-Vorlage mit Attributen.

- `attributes`: je Attribut `label`, `type`, `values`, `default`, `help`. `type` ist `text`, `number`, `enum`, `color` oder `textarea`.
- `html` (Pflicht): die Vorlage.

In der Vorlage gilt:

- `{{attribut}}` setzt den Wert als Text ein.
- `{{#attribut}}…{{/attribut}}` erscheint nur, wenn der Wert gesetzt ist, `{{^attribut}}…{{/attribut}}` nur, wenn er leer ist.
- `{{content}}` (deutsch `{{inhalt}}`) ist der Inhalt zwischen den Tags, als Markdown und HTML.
- Filter: `{{wert|direction}}` (up, down, same), `|arrow` (▲ ▼ ▶), `|lower`, `|upper`, `|number`, `|sparkline` (Punkte für `<polyline>` in `viewBox="0 0 100 24"` aus Zahlen wie `12, 15, 14`). Die deutschen Filter `|richtung` (steigt, fällt, gleich), `|pfeil`, `|klein`, `|gross`, `|zahl`, `|verlauf` gelten weiter. Der Name des Filters bestimmt die Sprache der Ausgabe.

**Eingebautes Verhalten** (`extends:`): Ein fester Typ mit Code bekommt eigene Texte, ein eigenes Beispiel und eigenes CSS, auf Wunsch unter eigenem `name`. Erlaubt sind nur die gemeinsamen Felder. Verhalten gibt es für:

- `board`, `columns`: In `<columns>` ist jedes Element eine Spalte. Steht darin mindestens ein `<column>`, ist stattdessen jedes `<column>` eine Spalte, sein Inhalt ist Markdown und HTML. Text außerhalb von `<column>` wird dann nicht angezeigt. Attribute `widths`, `gap`, `align`.
- `sequence`, `pipeline`, `bars`, `timeline` (Abhängigkeit zwischen Balken als eigene Zeile `A -> B` ohne Doppelpunkt, rot und von `dyadox check` als Warnung gemeldet, wenn B vor dem Ende von A beginnt; `scale="day|week|month|quarter|year"` für die Einteilung der Achse)
- `gantt`: Kurzschreibweise und Attribute von `timeline`, gezeichnet mit einer Zeile je Eintrag. Die Achse zeigt nur die Zeit, in der die Einträge liegen, und ihre Einteilung wird ohne `scale` so fein, wie es die Breite erlaubt, bis hin zu Tagen.
- `git-graph`: eine Zeile je Schritt, in zeitlicher Reihenfolge. `branch: Text` ist ein Commit, der Text darf fehlen. `a -> b` legt den Branch `b` an, wenn es ihn noch nicht gibt, sonst mergt die Zeile `a` in `b`. `a --> b: Text` ist ein Cherry-Pick: Er übernimmt den Commit mit diesem Text von `a`, ohne Text den letzten. Tags stehen in `[ ]` am Zeilenende, ein neuer Branch hat weder Text noch Tags. Ein Pfeil zählt nur vor dem ersten Doppelpunkt. Vom zuerst genannten Branch geht alles aus. Attribut `direction` mit `lr` oder `tb`, ohne Angabe entscheidet die Breite.
- `story-map`, `kanban` (eine Karte je Zeile, die Art in `[ ]` ist die Spalte, `@name` die zuständige Person, `columns="…"` legt Reihenfolge und Namen der Spalten fest), `journey`, `matrix`, `risk-matrix` (die Kurzschreibweise der Matrix als Raster 5 × 5), `decisions`
- `page-list`: Übersicht über die Seiten eines Ordners mit Werten aus ihrem Seitenkopf (Attribute `from`, `columns`, `sort`, `where`, `group`, `view` mit `table`, `list`, `cards` oder `board` als Kanban mit einer Spalte je Gruppe, `depth`, `empty`). Der Typ `<page-list>` wird mitgeliefert.

**Was ein einzelner Typ kann**, also Attribute, Werte und Beispiel, steht in seiner Beschreibungsdatei. `dyadox docs` erzeugt daraus die Übersicht in `AGENTS.md`.

## Sprache und Schlüsselwörter

**Doku-Sprache.** Jede Seite hat eine Sprache. Sie gilt für Rechtschreibprüfung, Silbentrennung, Zahlen und Daten in Diagrammen, Sortierung, Suche, den statischen Build und erzeugte Dateien wie `AGENTS.md`. Es gilt die erste Angabe aus dieser Liste:

1. `lang:` im Seitenkopf der Seite
2. `lang:` in `dyadox.yaml`
3. erkannt aus dem Text
4. Englisch

Die Sprache der Oberfläche ist davon unabhängig und eine Einstellung der Person, die Dyadox nutzt.

**Schlüsselwörter.** Wörter mit fester Bedeutung in Diagrammen und Vorlagen haben eine englische Hauptform und deutsche Gleichwerte. Beide Formen gelten immer, egal welche Sprache eingestellt ist, und Groß- und Kleinschreibung spielt keine Rolle. Beim Bearbeiten schreibt Dyadox die Form, die der Block schon benutzt, in einem neuen Block die Form der Doku-Sprache. Die englischen Formen sind neue Werte im Sinne der [Versprechen](#versprechen): Jede deutsche Doku bleibt unverändert gültig.

| Wo | Englisch | Deutsch |
|---|---|---|
| Zeitachse: Monate | `Jan` … `Dec`, `January` … | `Mär`/`Mrz`, `Mai`, `Okt`, `Dez`, `Januar`, `März` … |
| Zeitachse: Zeitraum, Tag | `Jan to Mar`, `15 Jun`, `Jun 15` | `Jan bis Mär`, `15. Jun` |
| Zeitachse und Gantt-Diagramm: Einteilung (`scale`) | `day`, `week`, `month`, `quarter`, `year` | `tag`, `woche`, `monat`, `quartal`, `jahr` |
| Zeitachse: Status | `planned`, `in-progress`, `done`, `risk`, `critical`, `blocked`, `idea`, `open` | `geplant`, `läuft`/`in-arbeit`, `fertig`/`erledigt`, `risiko`, `kritisch`, `blockiert`, `idee`, `offen` |
| Story Map: Status | `done`, `in-progress`, `risk` | `fertig`, `in-arbeit`, `risiko` |
| Journey: Zeilen | `Pain`, `Problem`, `Opportunity`, `Idea` (auch als Teil des Namens) | `Schmerz`, `Problem`, `Chance`, `Idee` |
| Entscheidungstabelle | `any`, `not`, `or`, `to` | `egal`, `nicht`, `oder`, `bis` |
| Sequenz | `note A: …`, `[external]`, `alt`, `opt`, `loop`, `par`, `else`, `end` | `notiz A: …`, `[extern]`, `alternative`, `optional`, `schleife`, `parallel`, `sonst`, `ende` |
| Pipeline | `[external]`, `[ai]`, `[check]`, `[new]`, `[legacy]` | `[extern]`, `[ki]`, `[prüfung]`, `[neu]`, `[alt]` |
| Balken | `form="bars"`/`"columns"`/`"line"`/`"area"`, `scale="absolute"`/`"share"` | `balken`/`säulen`/`linie`/`fläche`, `absolut`/`anteil` |
| Seitenliste: Spalten | `number`, `title`, `path`, `links` | `nummer`, `titel`, `pfad` |
| Schalter in Attributen | `yes`/`on`/`true`, `no`/`off`/`false` | `ja`, `nein`/`aus` |
| Graph: Aussehen (`look`) | `clear`, `mono`, `sketch` | `klar`, `einfarbig`, `skizze` |
| Spalten: Ausrichtung (`align`) | `top`, `center`, `bottom` | `oben`, `mittig`/`mitte`, `unten` |
| Status im Seitenkopf | `proposed`, `draft`, `open`, `idea`, `accepted`, `active`, `rejected`, `deprecated`, `superseded`, `obsolete`, `closed` | `vorgeschlagen`, `entwurf`, `offen`, `idee`, `angenommen`/`akzeptiert`, `aktiv`/`gilt`, `abgelehnt`, `veraltet`, `abgelöst`, –, `abgeschlossen` |
| Seitenkopf: Schlüssel | `date`, `participants`, `author` | `datum`, `teilnehmende`, `autor` |
| Werte in `kpi`, `card`, `board` | `good`, `warning`, `bad`, `danger`, `success` | `gut`, `warnung`, `schlecht`, `gefahr`, `erfolg` |
| Bausteine, Vorlagen | siehe oben (`kind: block`, `{{content}}`, Filter, Platzhalter) | |

In den mitgelieferten Diagrammtypen haben Arten englische Namen mit deutschem Alias, z. B. `[external]`/`[extern]`, `[ai]`/`[ki]`, `[end]`/`[ende]`, `[decision]`/`[frage]`, `[goal]`/`[ziel]`. Wo ein Schlüsselwort eine CSS-Klasse erzeugt, setzt Dyadox beide Klassen (`.t-fertig` und `.t-done`), damit eigenes CSS weiter greift.

## Theme (theme.css)

`theme.css` setzt Theme-Variablen auf `:root`. Diese Namen gehören zum Format:

| Gruppe | Variablen |
|---|---|
| Eingaben | `--doc-hue` (Grundton der Grautöne, OKLCH-Farbton), `--doc-primary` (Akzent), `--doc-contrast` (0 normal, 1 hoch) |
| Flächen und Text | `--doc-bg`, `--doc-surface`, `--doc-surface-2`, `--doc-border`, `--doc-border-strong` (Linien in Diagrammen, die man sehen muss, etwa Lebenslinien und Ränder schlichter Knoten; mindestens 3 : 1), `--doc-text`, `--doc-muted` (die Grautöne im Standard aus `--doc-bg` und `--doc-text` gemischt) |
| Farben | `--doc-primary`, `--doc-on-primary`, `--doc-system`, `--doc-person`, `--doc-external`, `--doc-success`, `--doc-warning`, `--doc-warning-bg`, `--doc-danger` |
| Flächen mit Schrift | je Rolle ein Paar `--doc-<rolle>-fill` (Fläche) und `--doc-<rolle>-ink` (Schrift darauf, mindestens 4,5 : 1) für `primary`, `person`, `system`, `external`, `success`, `warning`, `danger`, `dark` |
| Datenreihen | `--doc-series-1` bis `--doc-series-4`, `--doc-series-ink` (Schrift der Werte in Balken) |
| Schrift und Linien | `--doc-font`, `--doc-font-mono`, `--doc-font-size`, `--doc-line-width` (Kanten in Diagrammen), `--doc-node-line-width` (Rand der Knoten), `--doc-node-tint` (Anteil der Farbe einer Art an der Fläche ihres Knotens; Standard 6 %, im dunklen Design 14 %) |
| Abstände und Ecken | `--doc-space-s`, `--doc-space-m`, `--doc-space-l`, `--doc-radius` (Blöcke und Gruppen in Diagrammen), `--doc-radius-s` (kleine Teile wie Inline-Code und Tasten), `--doc-node-radius` (Knoten in Diagrammen) |

Eigenes CSS in Seiten und Diagrammtypen soll diese Variablen nutzen statt fester Farben. `dyadox check` warnt bei festen Farben in Beschreibungsdateien.
