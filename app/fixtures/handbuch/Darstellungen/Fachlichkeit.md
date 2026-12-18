# Fachlichkeit erkunden

Bevor jemand Dienste schneidet oder Tabellen entwirft, muss klar sein, wie das Geschäft eigentlich funktioniert. Zwei Workshop-Methoden haben sich dafür bewährt: **Event Storming** und **Domain Storytelling**. Beide kommen aus dem Domain-Driven Design und werden mit Fachleuten zusammen gemacht, an der Wand oder am Whiteboard. Dyadox ist der Ort, an dem das Ergebnis danach festgehalten und weiter gepflegt wird.

Beide Beispiele unten erzählen denselben Fall aus einer Stadtbücherei: Eine Leserin merkt ein ausgeliehenes Buch vor, wird benachrichtigt, sobald es zurück ist, und holt es ab. So siehst du, was jede Methode zeigt und was nicht.

## Welche Methode wann?

| | Domain Storytelling | Event Storming |
|---|---|---|
| Frage | Wer macht was womit, und wem gibt er es weiter? | Was passiert im Geschäft, und was löst es aus? |
| Sicht | ein **konkreter Fall**, so erzählt, wie die Fachleute ihn erleben | der **ganze Ablauf** einer Domäne mit allen Ereignissen |
| Lesart | nummerierte Sätze: „2 Leser gibt Buch zurück an der Ausleihtheke“ | Zeitstrahl aus Ereignissen, Befehlen und Regeln |
| Gut für | Einstieg mit Fachleuten, Ist-Zustand verstehen, Begriffe klären | Grenzen zwischen Bereichen finden, Ereignisse für die Technik ableiten |
| Typischer nächster Schritt | Event Storming für die Abläufe dahinter | [Context Map](Diagramme.md#context-map) und [Story Map](Planung.md) |

Oft passt die Reihenfolge: erst ein paar Domain Stories, um die Sprache der Fachleute zu lernen, dann ein Event Storming über den ganzen Ablauf.

## Domain Storytelling

Eine Domain Story ist eine Folge von Sätzen. Jeder Satz hat die Form **Akteur → Tätigkeit → Arbeitsobjekt → an anderen Akteur**. Die Nummer vorn an der Tätigkeit ist die Reihenfolge der Sätze und erscheint als Kreis.

<domain-story>
  Leserin [person] -> Vormerkung [dokument]: 1 legt an
  Vormerkung -> Katalog [system]: im
  Leser [person] -> Buch [ding]: 2 gibt zurück
  Buch -> Ausleihtheke [gruppe]: an der
  buch2 = Buch [ding]
  Ausleihtheke -> $buch2: 3 legt zurück
  Katalog -> Benachrichtigung [nachricht]: 4 schickt
  Benachrichtigung -> Leserin: an
  Leserin -> Ausweis [dokument]: 5 zeigt
  Ausweis -> Ausleihtheke: an der
  Ausleihtheke -> Ausleihe [information]: 6 verbucht
  Ausleihe -> Katalog: im
  Wie lange bleibt ein Buch liegen? [notiz] --> Ausleihtheke
</domain-story>

**Akteure** handeln: `[person]`, `[gruppe]` (ein Team oder eine Abteilung), `[system]`.

**Arbeitsobjekte** werden weitergegeben oder bearbeitet: `[dokument]`, `[nachricht]`, `[anruf]`, `[gespraech]`, `[information]`, `[ding]`.

**Notizen** (`[notiz]`) sind Anmerkungen zur Geschichte, zum Beispiel offene Fragen. Sie hängen mit `-->` an einem Element.

So schreibst du die Sätze:

- `Leser -> Buch: 2 gibt zurück` ist die Tätigkeit mit der Nummer des Satzes. Die Zahl steht vorn in der Beschriftung, danach das Verb.
- `Buch -> Ausleihtheke: an der` setzt denselben Satz fort und bekommt keine eigene Nummer.
- Ein Arbeitsobjekt steht in jedem Satz neu, auch wenn es dasselbe Buch ist. Sonst laufen die Pfeile im Kreis und die Geschichte ist nicht mehr lesbar. Ein zweites Element mit gleichem Namen bekommt einen Schlüssel: `buch2 = Buch [ding]`, danach heißt es `$buch2`.
- Akteure stehen dagegen nur einmal im Bild, auch wenn sie mehrmals handeln.
- Bereiche oder Firmen fasst du als Gruppe zusammen: eine Zeile mit Doppelpunkt, darunter eingerückt die Elemente (siehe [gemeinsame Kurzschreibweise](../Darstellungen.md#die-gemeinsame-kurzschreibweise)).

### Mit der Maus zusammenklicken

Domain Stories entstehen am besten im Gespräch. Deshalb geht alles auch ohne Tippen der Kurzschreibweise:

1. Mit **＋ Diagramm** eine *Domain Story* einfügen, dann mit **✎ Bearbeiten** den Graph-Editor öffnen. Die Beispielgeschichte kannst du löschen oder als Anfang nehmen.
2. **＋ Element** oder ein Doppelklick auf eine freie Stelle legt ein Element an. Rechts im Bereich des Elements wählst du die Art per Klick, zum Beispiel *Person* oder *Dokument*.
3. Einen **blauen Punkt** am Rand des Akteurs auf das Arbeitsobjekt ziehen. Dyadox schreibt die **nächste freie Nummer** in die Beschriftung, der Cursor steht dahinter. Du tippst nur noch das Verb, etwa „schickt“.
4. Vom Arbeitsobjekt weiter zum nächsten Akteur ziehen. Hier schlägt Dyadox keine Nummer vor, weil der Satz weitergeht. Du tippst die Präposition, etwa „an das“.
5. Ist ein Element markiert, legt **＋ Element** das neue gleich verbunden an, ebenfalls mit Nummer.

Wie Elemente verschoben, umbenannt und gelöscht werden, steht unter [Bearbeiten](../Bearbeiten.md).

<card title="Nummern ändern" tone="info">
Die Nummer ist einfach der Anfang der Beschriftung. Fügst du einen Satz in der Mitte ein, änderst du die folgenden Nummern von Hand, im Text oder per Doppelklick auf die Linie. Die Reihenfolge der Zeilen im Text spielt keine Rolle.
</card>

## Event Storming

Beim Event Storming klebt das Team Zettel an eine lange Wand: zuerst alle **Ereignisse** („Buch vorgemerkt“), dann was sie auslöst. Jede Art hat eine eigene Farbe und Form.

<eventstorming>
  Leserin [akteur] -> Buch vormerken [command]
  Buch vormerken -> Vormerkung [aggregat]
  Vormerkung -> Buch vorgemerkt [event]
  Buch vorgemerkt -> Bei Rückgabe benachrichtigen [policy]
  Bei Rückgabe benachrichtigen -> Abholung ankündigen [command]
  Abholung ankündigen -> Mailversand [extern]
  Mailversand -> Leserin benachrichtigt [event]
  Leserin --> Verfügbarkeit [readmodel]
  Wie lange bleibt ein Buch liegen? [hotspot]
</eventstorming>

| Art | Zettel im Workshop | Bedeutung |
|---|---|---|
| `[event]` | orange | etwas ist passiert, in der Vergangenheit formuliert |
| `[command]` | blau | jemand will etwas tun |
| `[akteur]` | gelb, klein | wer den Befehl gibt |
| `[aggregat]` | gelb, groß | was den Befehl prüft und den Zustand hält |
| `[policy]` | lila | „Immer wenn … dann …“: Regel zwischen Ereignis und nächstem Befehl |
| `[readmodel]` | grün | was jemand sieht, bevor er entscheidet; mit `-->` verbunden |
| `[extern]` | rosa | ein fremdes System |
| `[hotspot]` | rot | offene Frage, Streitpunkt, Risiko |

<card title="Ehrlich gesagt" tone="info">
Event Storming lebt vom Workshop: viele Leute, viele Zettel, viel Durcheinander. Das macht man nicht am Bildschirm nach. In Dyadox hält man das <b>Ergebnis</b> fest, wenn sich der Ablauf gesetzt hat, und pflegt es weiter, wenn sich der Prozess ändert.
</card>

## Aussehen anpassen

Beide Typen sind Dateien im Ordner `components/` der Doku: in diesem Handbuch unter `components/prozesse/`, in einer eigenen Doku unter `components/processes/`, wenn du sie über **+ Diagrammtyp → Beispiele** übernimmst. Farben, Symbole und Arten kannst du dort ändern, siehe [Anpassen](../Anpassen.md). Die nummerierten Pfeile schaltet in jedem Diagrammtyp diese Zeile ein:

```yaml
numbered:
  continue: [dokument, nachricht]   # ab diesen Arten geht der Satz ohne neue Nummer weiter
```

Mit `numbered: true` bekommt jeder neue Pfeil die nächste Nummer.

## Schritt für Schritt erzählen

Unter einer Domain Story mit zwei oder mehr Sätzen steht **Schritt für Schritt**. Damit spielst du die Geschichte Satz für Satz ab: Nur der aktuelle Satz mit seinen Akteuren und Arbeitsobjekten ist hervorgehoben, der Rest gedämpft. Weiter und zurück geht es mit ‹ und ›, mit den Pfeiltasten, der Leertaste oder mit einem Klick auf eine Nummer, ✕ zeigt wieder alles. Das funktioniert beim Lesen, im Vollbild und in der gebauten Seite, und in jedem Diagrammtyp mit `numbered:`. Auch Event Storming und der Ablauf lassen sich so abspielen, dort ist jeder Pfeil ein Schritt, in der Reihenfolge, in der er im Text steht.
