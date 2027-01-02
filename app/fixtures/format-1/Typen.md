# Alle mitgelieferten Typen

Jeder Typ mit seiner Vorlage aus Format 1. Diese Seite muss mit jeder späteren Version fehlerfrei lesbar bleiben.

## C4-Komponente

<c4-component>
  Web-Shop [container]
  Bestell-API:
    Bestell-Controller [api]: ASP.NET · REST-Endpunkte
    Bestell-Dienst: Regeln und Preise
    Bestell-Repository [repo]: EF Core
    Bestell-Controller -> Bestell-Dienst
    Bestell-Dienst -> Bestell-Repository
  Bestell-DB [db]: PostgreSQL
  Web-Shop -> Bestell-Controller: REST
  Bestell-Repository -> Bestell-DB: SQL
  Bestell-Dienst --> order.created [topic]: veröffentlicht
</c4-component>

## C4-Container

<c4-container>
  Kundin [person]
  Shop:
    Web-Shop [web]: Vue.js · Katalog und Kasse
    Bestell-API: .NET · Bestellungen
    Bestell-DB [db]: PostgreSQL
    Web-Shop -> Bestell-API: REST
    Bestell-API -> Bestell-DB: liest und schreibt
  Kundin -> Web-Shop: bestellt
  Bestell-API --> order.created [topic]: veröffentlicht
</c4-container>

## C4-Kontext

<c4-context>
  Kunde [person]: kauft im Shop
  Kunde -> Shop: bestellt
  Shop -> Zahlungsanbieter [extern]: zieht Betrag ein
</c4-context>

## Context Map

<context-map>
  Bestellung [kern]: Warenkorb, Kasse, Status
  Versand [unterstuetzend]: Sendungen, Paketdienste
  Retoure [unterstuetzend]
  Zahlung [extern]
  Katalog [generisch]
  Bestellung -> Versand: OHS / ACL
  Katalog -> Bestellung: PL
  Zahlung -> Bestellung: CF
  Bestellung <-> Retoure: Partnerschaft
</context-map>

## Deployment

<deployment>
  Kundin [person]
  Produktion:
    Cluster prod-1:
      shop:
        Ingress [lb]: nginx · :443
        Web-Shop: 2× · Vue.js
        Bestell-API: 3× · .NET 8
        Ingress -> Web-Shop
        Ingress -> Bestell-API: /api
    Datenbank-Server:
      Bestell-DB [db]: PostgreSQL 16 · primär
      Bestell-DB-Replik [db]: PostgreSQL 16 · lesend
      Bestell-DB --> Bestell-DB-Replik: Streaming-Replikation
  Kundin -> Ingress: HTTPS
  Bestell-API -> Bestell-DB: :5432
</deployment>

## Messaging

<messaging>
  Bestell-API -> order.created [topic]: OrderCreated
  order.created -> Versand-Dienst: sub versand
  order.created -> Rechnungs-Dienst: sub rechnung
  Rechnungs-Dienst ..> order.created.dlq [dlq]: nach 3 Versuchen
</messaging>

## Risikomatrix

<risk-matrix x="Wahrscheinlichkeit" y="Schaden" quadrants="beobachten, sofort handeln, hinnehmen, vorbeugen">
  Paketdienst-API fällt aus: 6, 8 – kein zweiter Anbieter
  Datenbank voll: 2, 9
  Zertifikat wird ungültig: 8, 3 – Erinnerung fehlt
  Alte Bibliothek: 7, 6
</risk-matrix>

## Board

<board>
  <kpi id="k1" label="Bestellungen heute" value="1.284" trend="+6 %" status="gut"></kpi>
  <card id="c1" title="Hinweis">Inhalt</card>
</board>

## Karte

<card title="Hinweis" tone="info">
  Inhalt mit **Markdown** oder <em>HTML</em>.
</card>

## Spalten

<columns>
  <card title="Links">Inhalt</card>
  <card title="Rechts">Inhalt</card>
</columns>

## Klassendiagramm

<classes>
  Bestellung:
    +nummer: string
    +summe(): Geld
  Position:
    +menge: int
  Bestellung *-- Position: 1..*
</classes>

## Entscheidungstabelle

<decisions>
  | Kundentyp | Bestellwert | → Versand | → Rabatt |
  |-----------|-------------|-----------|----------|
  | Neu       | < 50 €      | 4,95 €    | 0 %      |
  | Neu       | >= 50 €     | frei      | 5 %      |
  | Stamm     | -           | frei      | 10 %     |
</decisions>

## ER-Diagramm

<erd>
  Kunde:
    id: uuid PK
    email: text
  Bestellung:
    id: uuid PK
    kunde_id: uuid FK
    angelegt: timestamptz
  Position:
    bestellung_id: uuid FK
    artikel_id: uuid FK
    menge: int
  Kunde --< Bestellung: gibt auf
  Bestellung --< Position [schwach]: enthält
</erd>

## Impact Map

<impact-map>
  Retourenquote -20 % [ziel]
  Retourenquote -20 % -> Kundin [akteur]
  Retourenquote -20 % -> Service-Team [akteur]
  Kundin -> wählt die richtige Größe [wirkung]
  Kundin -> meldet Mängel vor dem Rückversand [wirkung]
  Service-Team -> klärt Fälle ohne Rücksendung [wirkung]
  wählt die richtige Größe -> Größenberater [lieferung]
  wählt die richtige Größe --> mehr Produktfotos [lieferung]
  meldet Mängel vor dem Rückversand -> Foto-Upload im Retourenportal [lieferung]
  klärt Fälle ohne Rücksendung -> Teilerstattung per Klick [lieferung]
</impact-map>

## Customer Journey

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

<matrix x="Aufwand" y="Nutzen" quadrants="Quick Wins, Große Projekte, Lückenfüller, Zeitfresser">
  Größenberater: 3, 8 – Daten liegen schon vor
  Foto-Upload: 6, 7
  QR-Code statt Label: 2, 6
  Neues Design: 9, 4
  Newsletter-Umfrage: 2, 2
</matrix>

## Mindmap

<mindmap>
  Kundenportal [mitte]
  Kundenportal -- Bestellungen [ast]
  Kundenportal -- Retouren [ast]
  Kundenportal -- Konto [ast]
  Bestellungen -- Status verfolgen
  Bestellungen -- Rechnung laden
  Retouren -- Label drucken
  Retouren -- Foto hochladen
  Retouren -- Abholung? [offen]
  Konto -- Adressen
  Konto -- Newsletter
</mindmap>

## User Story Map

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

## Zeitachse

<timeline year="2026">
  ◆ Jahresplanung steht: Jan

  == Produkt ==
  Neue Suche [fertig]: Jan–Mär
    Filter nach Marke und Preis
  Checkout überarbeiten [läuft]: Mär–Jun
  ◆ Beta für Stammkunden: Mai

  == Betrieb ==
  Monitoring vereinheitlichen [geplant]: Q3
  Umzug Rechenzentrum [risiko]: Sep–Dez
</timeline>

## Ablauf

<flow>
  Eingang [start] -> Prüfung
  Prüfung [frage] -> Versand: ok
  Prüfung -> Klärung: unklar
  Versand -> Fertig [ende]
</flow>

## Sequenzdiagramm

<sequence numbered="ja">
  Shop [person]
  Shop -> API: POST /orders
  API -> DB [db]: speichern
  API --> Queue [queue]: order.created
  API --> Shop: 201 Created
</sequence>

## Zustandsautomat

<states>
  Start [start] -> Neu
  Neu -> Bezahlt: Zahlung da / Lager informieren
  Neu --> Storniert: nach 14 Tagen
  Bezahlt -> Versendet: [verpackt] / Mail an Kunde
  Versendet -> Klärung [fehler]: Adresse falsch
  Versendet -> Zugestellt
  Klärung --> Storniert: nicht erreichbar
  Zugestellt -> Ende [ende]
  Storniert -> Ende
</states>

## Swimlane

<swimlane>
  Mitarbeiterin:
    Urlaub beantragt [start]
    Abgelehnt [ende]
    Urlaub eingetragen [ende]
  Teamleitung:
    Vertretung geklärt [frage]
    Freigeben
  Personal:
    Resturlaub buchen [system]
  Urlaub beantragt -> Vertretung geklärt
  Vertretung geklärt -> Abgelehnt: nein
  Vertretung geklärt -> Freigeben: ja
  Freigeben --> Resturlaub buchen
  Freigeben --> Urlaub eingetragen
</swimlane>

## Balkendiagramm

<bars title="Bestellungen" series="Online, Filiale">
  Januar: 1.240, 310
  Februar: 1.105, 290
  März: 1.390, 335
</bars>

## Kennzahl

<kpi label="Bestellungen heute" value="1.284" trend="+6 %" status="gut"></kpi>

## Pipeline

<pipeline unit="% geändert">
  Inland: DE, 1.200 Läufe
    Normalisieren: 12
    Straße prüfen [extern]: 64 – Abgleich mit Referenzdaten
    Plausibilität [ki, pruefung]
  Ausland: alle anderen Länder
    Normalisieren: 9
    Geocoding [extern]: 31
</pipeline>

## Gantt-Diagramm

<gantt year="2027" from="2027-02-22" to="2027-04-04" scale="woche" today="aus">
  == Checkout ==
  Entwurf [fertig]: 1. Mär – 5. Mär
  Bauen [läuft]: 8. Mär – 19. Mär
    Erst Bezahlung, dann Gutscheine
  Testen [geplant]: 22. Mär – 26. Mär
  ◆ Release: 29. Mär

  == Betrieb ==
  ◆ Freigabe [fertig]: 2027-03-10
  Monitoring [risiko]: 10. Mär – 19. Mär
  Lasttest [geplant]: 22. Mär – 24. Mär

  Entwurf -> Bauen -> Testen -> Release
  Monitoring -> Lasttest
</gantt>

## Git-Graph

<git-graph direction="tb">
  main: Erste Version [v1.0]
  main -> develop
  develop: Suche ergänzt
  # Notfall
  main -> hotfix
  hotfix: Checkout repariert
  hotfix -> main [v1.0.1]
  hotfix -> develop
  main --> develop: Erste Version
  develop:
  develop -> main: Release: Frühjahr [v1.1, stabil]
</git-graph>

## Mermaid

```mermaid
flowchart LR
  A[Bestellt] --> B{Auf Lager?}
  B -->|ja| C[Versendet]
```
