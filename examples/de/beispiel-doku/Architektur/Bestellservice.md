# Bestellservice

Der Bestellservice verwaltet Bestellungen vom Anlegen bis zur Rechnung.

## Domänenmodell

![Domänenmodell](Bestellservice/domaenenmodell.viz)

## Bestellstatus

Jede Bestellung durchläuft diese Zustände. Rückwärts geht es nur über eine Stornierung.

![Bestellstatus](Bestellservice/bestellstatus.viz)

## Schnittstellen

- `POST /orders` legt eine Bestellung an.
- `GET /orders/{id}` liefert Bestellung und Status.
- Ereignis `order.paid` geht an das Lager.
