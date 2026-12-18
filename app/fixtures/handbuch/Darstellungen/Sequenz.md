# Sequenz

Ein Sequenzdiagramm zeigt Nachrichten zwischen Beteiligten in zeitlicher Reihenfolge. Gut für Schnittstellen, Event-Flüsse und Fehlerfälle.

<sequence numbered="ja">
  Kundin [person]
  Shop
  API
  DB [db]
  Queue [queue]
  Kundin -> Shop: bestellt
  Shop -> API: POST /orders
  API -> API: prüft Bestand
  alt: Bestand reicht
    API -> DB: speichern
    API --> Queue: order.created
    API --> Shop: 201 Created
  else: Bestand fehlt
    note API: Bestand reicht nicht
    API --> Shop: 409 Conflict
  end
  Shop --> Kundin: Bestätigung
</sequence>

## Schreibweise

| Zeile | Bedeutung |
|---|---|
| `A -> B: Aufruf` | synchrone Nachricht, durchgezogen mit gefüllter Spitze |
| `B --> A: Antwort` | asynchrone Nachricht oder Antwort, gestrichelt mit offener Spitze |
| `A -> A: rechnet` | Nachricht an sich selbst |
| `== Fehlerfall ==` | Abschnitt mit Titel |
| `alt: Bedingung` … `else: sonst` … `end` | Rahmen um Nachrichten: `alt` Alternativen, `opt` optional, `loop` Schleife, `par` parallel; `else` trennt bei `alt` und `par` die Fälle. Rahmen lassen sich verschachteln. Deutsch auch `alternative`, `optional`, `schleife`, `parallel`, `sonst`, `ende` |
| `note A: Text` | Notiz über einem Beteiligten, `note A, B: …` über mehreren |
| `Name [person]` | Beteiligter vorab; die Reihenfolge der ersten Nennung bestimmt die Spalten |
| `[person]` `[extern]` `[queue]` `[db]` | Art des Beteiligten |
| `numbered="ja"` | Nachrichten durchnummerieren |
| `colored="ja"` | jede Nachricht in der Farbe ihres Absenders zeichnen |

**Farben:** Jeder Beteiligte hat eine eigene Farbe, die Kopf, Lebenslinie und Aktivierungsbalken tragen. Personen sind in der Personenfarbe des Themes, externe Systeme grau mit gestricheltem Kopf, alle anderen bekommen der Reihe nach die Farben der Datenreihen. Mit `colored="ja"` tragen auch die Pfeile die Farbe ihres Absenders, so sieht man auf einen Blick, wer spricht. Bei vielen Beteiligten wird es damit bunt.

**Aktivierungsbalken** entstehen von selbst: Ein Aufruf `A -> B` öffnet einen Balken auf der Lebenslinie von B, die nächste Nachricht von B zurück an A schließt ihn. Ein Aufruf ohne Antwort bekommt keinen Balken.

**Schritt für Schritt** unter dem Diagramm spielt die Nachrichten der Reihe nach ab: Nur die aktuelle ist hervorgehoben. Weiter und zurück mit ‹ und ›, den Pfeiltasten, der Leertaste oder einem Klick auf eine Nachricht, ✕ zeigt wieder alle.

**In der Vorschau der Eigenschaften** ziehst du eine Nachricht an eine andere Stelle, auch in einen Rahmen hinein oder heraus, und einen Beteiligten in eine andere Spalte; ein Doppelklick auf eine Nachricht ändert ihre Beschriftung. Dabei ändern sich nur die betroffenen Zeilen; für die Spaltenfolge kommt, wo nötig, eine Zeile mit dem Namen eines Beteiligten dazu.
