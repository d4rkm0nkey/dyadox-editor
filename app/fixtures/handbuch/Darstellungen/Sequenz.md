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
  API -> DB: speichern
  API --> Queue: order.created
  API --> Shop: 201 Created
  == Fehlerfall ==
  Shop -> API: POST /orders
  note API: Bestand reicht nicht
  API --> Shop: 409 Conflict
</sequence>

## Schreibweise

| Zeile | Bedeutung |
|---|---|
| `A -> B: Aufruf` | synchrone Nachricht, durchgezogen mit gefüllter Spitze |
| `B --> A: Antwort` | asynchrone Nachricht oder Antwort, gestrichelt mit offener Spitze |
| `A -> A: rechnet` | Nachricht an sich selbst |
| `== Fehlerfall ==` | Abschnitt mit Titel |
| `note A: Text` | Notiz über einem Beteiligten, `note A, B: …` über mehreren |
| `Name [person]` | Beteiligter vorab; die Reihenfolge der ersten Nennung bestimmt die Spalten |
| `[person]` `[extern]` `[queue]` `[db]` | Art des Beteiligten |
| `numbered="ja"` | Nachrichten durchnummerieren |

**Schritt für Schritt** unter dem Diagramm spielt die Nachrichten der Reihe nach ab: Nur die aktuelle ist hervorgehoben. Weiter und zurück mit ‹ und ›, den Pfeiltasten oder einem Klick auf eine Nachricht, ✕ zeigt wieder alle.
