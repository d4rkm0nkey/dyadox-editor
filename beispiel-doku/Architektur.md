# Architektur
Bezahlung und Versand übernehmen externe Partner.   asdassssssssssssssssssssssssss asdasdasdasdasd ad sadsa s asdasdasdasd
![Systemkontext](Architektur/systemkontext.viz)

## Grundsätze

1. Der **Bestellservice** ist die einzige Quelle für den Bestellstatus.
2. Externe Systeme werden nur asynchron angebunden, außer der Zahlung.
3. Jeder Dienst hat seine eigene Datenbank.

## Dienste

| Dienst | Aufgabe | Team |
|---|---|---|
| Web-Shop | Katalog, Warenkorb, Kasse | Frontend |
| Bestellservice | Bestellungen, Status, Rechnungen | Order |
| Lager | Bestand, Kommissionierung | Logistik |

Details zum Bestellservice: [Bestellservice](Architektur/Bestellservice.md)
