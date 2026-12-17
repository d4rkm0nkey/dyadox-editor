# Planung und Regeln

Darstellungen in Zeilen und Spalten statt Kästen und Pfeilen. Wie bei allen Darstellungen steht nur der Inhalt im Text. Bearbeiten geht im Quelltext oder über **Eigenschaften**. In der Vorschau der Eigenschaften ziehst du Karten der Story Map und des Kanban in eine andere Zelle oder Spalte und Punkte der 2×2-Matrix an eine neue Stelle, dabei ändert sich nur die Zeile des Eintrags.

## User Story Map

Oben das Rückgrat: Aktivitäten, darunter ihre Schritte. Darunter die Stories, geschnitten nach Release. Die Art in `[ ]` ist das Release, `releases="…"` legt Reihenfolge und Namen fest.

<story-map releases="mvp=Erste Version, r2=Release 2">
  Finden:
    Suchen
      Volltextsuche [mvp]
      Filter nach Größe [r2]
    Stöbern
      Kategorien [mvp, fertig]
  Kaufen:
    Warenkorb
      Artikel ablegen [mvp]
    Bezahlen
      Rechnung [mvp]
      PayPal [r2, risiko]: Vertrag noch offen
</story-map>

| Schreibweise | Bedeutung |
|---|---|
| `Aktivität:` → `Schritt` → `Story` | drei Ebenen durch Einrückung |
| `Story [mvp]` | Release der Story; Stories ohne Release landen in der letzten Zeile |
| `[fertig]`, `[in-arbeit]`, `[risiko]` | Status ✓ ◐ ⚠, zählt nicht als Release |
| `Story: Text` | Beschreibung unter der Story |

## Kanban

Aufgaben als Karten in Spalten nach Status. Jede Zeile ist eine Karte, die Art in `[ ]` ist ihre Spalte. Eine Karte wandert also, indem sich ein Wort in ihrer Zeile ändert. `columns="…"` legt Reihenfolge und Namen der Spalten fest, so erscheint auch eine leere Spalte.

<kanban columns="offen=Offen, in-arbeit=In Arbeit, fertig=Fertig">
  Release planen [offen]
  Tests schreiben [in-arbeit] @anna
  Login reparieren [in-arbeit, risiko] @ben: wartet auf die API
  CI einrichten [fertig] @anna
</kanban>

| Schreibweise | Bedeutung |
|---|---|
| `Aufgabe [in-arbeit]` | Spalte der Karte; ohne Status steht sie in der ersten Spalte |
| `@anna` | zuständige Person, auch mehrere |
| `[fertig]`, `[in-arbeit]`, `[risiko]` | Status ✓ ◐ ⚠ wie in der Story Map, weitere Arten stehen als Marke auf der Karte |
| `Aufgabe: Text` | Beschreibung unter der Aufgabe |

## Customer Journey

Phasen ohne Einrückung, darunter Zeilen als `Zeile: Inhalt`. Die Zeilen heißen, wie du willst.
Zeilen mit „Schmerz“ oder „Problem“ im Namen sind rot hinterlegt, mit „Chance“ oder „Idee“ grün. Eine Zeile nur mit Zahlen wird zur Kurve mit Gesichtern (Skala 1 bis 5 oder eigene).

<journey>
  Entdecken: Instagram, Google
    Tun: sieht Werbung, vergleicht Preise
    Schmerz: zu viele ähnliche Artikel
    Stimmung: 3
  Bestellen
    Tun: wählt Größe, bezahlt
    Schmerz: unsicher bei der Größe
    Chance: Größenberater
    Stimmung: 2
  Erhalten
    Tun: packt aus
    Stimmung: 4
  Zurücksenden
    Tun: druckt Label
    Schmerz: kein Drucker
    Chance: QR-Code statt Label
    Stimmung: 1
</journey>

## 2×2-Matrix

Jeder Eintrag hat zwei Werte: `Name: x, y`. Achsen und Quadranten stehen in den Attributen, die Quadranten in der Reihenfolge oben links, oben rechts, unten links, unten rechts. Die erste Art in `[ ]` bestimmt die Farbe.

<matrix x="Aufwand" y="Nutzen" quadrants="Quick Wins, Große Projekte, Lückenfüller, Zeitfresser">
  Größenberater: 3, 8 – Daten liegen schon vor
  Foto-Upload: 6, 7
  QR-Code statt Label: 2, 6
  Neues Design: 9, 4
  Newsletter-Umfrage: 2, 2
</matrix>

## Risikomatrix

Dieselbe Schreibweise wie die 2×2-Matrix, gezeichnet als Raster aus 5 × 5 Feldern: Wahrscheinlichkeit nach rechts, Schaden nach oben. Die Farbe eines Feldes folgt dem Produkt der beiden Stufen, bis 4 grün, bis 9 gelb, darüber rot. Damit man die Stufen auch ohne Farbe unterscheidet, etwa bei einer Farbsehschwäche, werden sie nach oben kräftiger, mittlere Felder sind schraffiert, hohe kreuzschraffiert, und eine Legende unter dem Raster nennt sie. Jedes Risiko bekommt eine Nummer in der Reihenfolge im Text, das Feld zeigt die Nummern (bei mehr als sechs die ersten fünf und die Zahl der übrigen), darunter steht die Liste mit Werten und Notiz.

Mit `max="5"` ist jede ganze Zahl von 1 bis 5 eine Stufe, Zwischenwerte werden gerundet. Ohne `max` gilt wie bei der Matrix 0 bis 10, dann zählen je zwei Punkte eine Stufe. So bleiben Risikomatrizen in der älteren Schreibweise gültig, `quadrants` wird übergangen.

<risk-matrix x="Wahrscheinlichkeit" y="Schaden" max="5">
  Paketdienst-API fällt aus: 3, 4 – kein zweiter Anbieter
  Datenbank voll: 1, 5
  Zertifikat wird ungültig: 4, 2 – Erinnerung fehlt
  Alte Bibliothek: 4, 3
  Lastspitze am Black Friday: 4, 4 – Lasttest fehlt
  Phishing-Angriff: 4, 2
</risk-matrix>

## Entscheidungstabelle

Eine Tabelle wie in Markdown, auch im Rohtext gut lesbar. Spalten mit `→` sind Ergebnisse, alle davor Bedingungen. In der Vorschau der Eigenschaften schreibst du direkt in die Zellen und Spaltennamen und fügst mit `+` und `−` Regeln und Spalten hinzu oder entfernst sie, der Text ändert sich mit. Dyadox prüft die Regeln und meldet unter der Tabelle:

- **Widersprüche:** zwei Regeln passen auf denselben Fall, aber mit anderem Ergebnis,
- **Doppelte:** zwei Regeln passen auf denselben Fall mit gleichem Ergebnis,
- **Lücken:** für eine Kombination der genannten Werte passt keine Regel.

<decisions>
  | Kundentyp | Bestellwert | → Versand | → Rabatt |
  |-----------|-------------|-----------|----------|
  | Neu       | < 50 €      | 4,95 €    | 0 %      |
  | Neu       | >= 50 €     | frei      | 5 %      |
  | Stamm     | -           | frei      | 10 %     |
</decisions>

| Bedingung | Bedeutung |
|---|---|
| `-` | egal |
| `< 50`, `>= 50`, `50..100` | Zahlen; eine Einheit dahinter ist erlaubt (`50 €`) |
| `DE, AT` | einer der Werte |
| `nicht DE` | alles außer DE |

Mit `policy="first"` gilt die erste passende Regel. Überschneidungen sind dann gewollt und werden nicht gemeldet, Lücken schon.

<card title="Probier's aus" tone="erfolg">
Ändere in der Entscheidungstabelle <code>&gt;= 50 €</code> in <code>&gt; 50 €</code>. Unter der Tabelle erscheint sofort die Lücke bei genau 50.
</card>
