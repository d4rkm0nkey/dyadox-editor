# Zahlen

## Balkendiagramm

Eine Zeile ist ein Balken. Mehrere Werte in einer Zeile werden gestapelt. Zahlen schreibst du deutsch (`1.240` heißt tausendzweihundertvierzig).

<bars title="Bestellungen" series="Online, Filiale">
  Januar: 1.240, 310
  Februar: 1.105, 290
  März: 1.390, 335
  April: 1.512, 301
</bars>

Als Säulen, z. B. für Tage:

<bars title="Tickets pro Tag" form="säulen" series="Automatisch, Manuell">
  Mo: 42, 12
  Di: 38, 9
  Mi: 51, 14
  Do: 47, 8
  Fr: 33, 6
</bars>

| Attribut | Wirkung |
|---|---|
| `series="A, B"` | Namen der Werte (Legende) |
| `form="säulen"` | senkrechte Säulen |
| `scale="anteil"` | Anteile in Prozent. Mit einem Wert je Zeile ist jeder Balken sein Anteil an der Summe, also das, wofür man sonst ein Tortendiagramm nimmt. Mit mehreren Werten geht jede Zeile auf 100 %, rechts steht der Anteil der letzten Reihe |

Gestapelte Werte stehen in ihrem Abschnitt, wenn er breit genug ist. Säulen haben eine Achse mit runden Werten und tragen ihre Summe oben; fährst du über eine Säule, zeigt eine Linie ihre Höhe an der Achse, der Hinweis die einzelnen Werte. Was nicht hineinpasst, steht dort und in der Tabelle darunter.

Die Farben der Reihen kommen aus dem Theme (`--doc-series-1` bis `--doc-series-4`, die Schrift in den Abschnitten aus `--doc-series-ink`).

## Pipeline

Verarbeitungsketten mit Schritten in Reihenfolge und einem Messwert je Schritt. Gut, um zu zeigen, welcher Schritt wie oft etwas ändert.

<pipeline unit="% geändert">
  Inland: DE, 1.200 Läufe
    Normalisieren: 12
    Straße prüfen [extern]: 64 – Abgleich mit Referenzdaten
    Plausibilität [ki, pruefung]
  Ausland: alle anderen Länder
    Normalisieren: 9
    Geocoding [extern]: 31
</pipeline>

| Zeile | Bedeutung |
|---|---|
| `Kette: Beschreibung` + eingerückte Schritte | eine Kette |
| `Schritt: 42 – Hinweis` | Wert und Hinweis (beim Darüberfahren) |
| `[extern]` `[ki]` `[pruefung]` | ruft externen Dienst · KI-Modell · prüft nur |
| `unit="…" max="100"` | Einheit und Wert für den vollen Balken |
