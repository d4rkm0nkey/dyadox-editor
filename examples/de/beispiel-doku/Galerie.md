---
width: wide
---

# Galerie

Alle Darstellungsarten mit einem kleinen Beispiel. Fahr mit der Maus über ein Beispiel und klick auf **✎ Bearbeiten**, um den Editor zu sehen, oder auf **</> Quelltext** für die Kurzschreibweise.

## Gemeinsame Kurzschreibweise

| Schreibweise | Bedeutung |
|---|---|
| `A -> B` | Verbindung |
| `A -> B: Text` | Verbindung mit Beschriftung |
| `A --> B` | asynchron / optional (gestrichelt) |
| `Name [tag]` | Art des Elements, z. B. `[person]`, `[extern]`, `[start]` |
| `Name: Text` | Beschreibung |
| `Gruppe:` + eingerückte Zeilen | Gruppe |
| `# Text` | Kommentar |

## C4-Kontext

<c4-context>
  Nutzer [person] -> App: benutzt
  App -> Mail-Dienst [extern]: verschickt Mails
</c4-context>

## Klassendiagramm

<classes direction="lr">
  Warenkorb:
    +positionen: Liste
    +summe(): Geld
  Artikel:
    +name: string
  Warenkorb o-- Artikel: 0..*
</classes>

## Ablauf

<flow>
  Start [start] -> Prüfen
  Prüfen [frage] -> Fertig [ende]: ok
  Prüfen -> Nacharbeit [fehler]: nicht ok
  Nacharbeit --> Prüfen
</flow>

## Kennzahl, Karte, Spalten

<columns widths="1fr 2fr">
  <kpi label="Antwortzeit" value="180" unit="ms" trend="-20" status="gut"></kpi>
  <card title="Karte" tone="info">Inhalt mit **Markdown** und <em>HTML</em>.</card>
</columns>

## Board

<board height="200">
  <kpi id="a" label="Links oben" value="1"></kpi>
  <card id="b" title="Daneben">Frei positionierbar</card>
</board>

## Zeitachse

<timeline year="2026" today="2026-05">
  ◆ Start: Feb
  == Team A ==
  Vorhaben [fertig]: Jan–Mär
  Läuft gerade [läuft]: Apr–Jul
  == Team B ==
  Geplant [geplant]: Q3
  Mit Risiko [risiko]: Mai–Okt
</timeline>

## Gantt-Diagramm

<gantt year="2027">
  == Checkout ==
  Entwurf [fertig]: 1. Mär – 5. Mär
  Bauen [läuft]: 8. Mär – 19. Mär
    Erst Bezahlung, dann Gutscheine
  Testen [geplant]: 22. Mär – 26. Mär
  ◆ Release: 29. Mär

  == Betrieb ==
  Monitoring [risiko]: 10. Mär – 19. Mär
  Lasttest [geplant]: 22. Mär – 24. Mär

  Entwurf -> Bauen -> Testen -> Release
  Monitoring -> Lasttest
</gantt>

## Git-Graph

<git-graph>
  main: Erste Version [v1.0]
  main -> develop
  develop: Suche ergänzt
  main -> hotfix
  hotfix: Checkout repariert
  hotfix -> main [v1.0.1]
  hotfix -> develop
  develop -> main: Release [v1.1]
</git-graph>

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

## ER-Diagramm

<erd>
  Kunde:
    id: uuid PK
    email: text
  Bestellung:
    id: uuid PK
    kunde_id: uuid FK
  Position:
    bestellung_id: uuid FK
    menge: int
  Kunde --< Bestellung: gibt auf
  Bestellung --< Position [schwach]: enthält
</erd>

## Context Map

<context-map>
  Bestellung [kern]: Warenkorb, Kasse, Status
  Versand [unterstuetzend]
  Katalog [generisch]
  Zahlung [extern]
  Bestellung -> Versand: OHS / ACL
  Katalog -> Bestellung: PL
  Zahlung -> Bestellung: CF
</context-map>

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

## Impact Map

<impact-map>
  Warenkorbabbrüche -15 % [ziel]
  Warenkorbabbrüche -15 % -> Kundin [akteur]
  Warenkorbabbrüche -15 % -> Service-Team [akteur]
  Kundin -> kennt Versandkosten früh [wirkung]
  Kundin -> bezahlt ohne Umwege [wirkung]
  Service-Team -> beantwortet Fragen sofort [wirkung]
  kennt Versandkosten früh -> Versandrechner am Artikel [lieferung]
  kennt Versandkosten früh --> Hinweis auf Gratisversand [lieferung]
  bezahlt ohne Umwege -> Express-Checkout [lieferung]
  beantwortet Fragen sofort -> Chat im Warenkorb [lieferung]
</impact-map>

## Mindmap

<mindmap>
  Kundenportal [mitte]
  Kundenportal -- Bestellungen [ast]
  Kundenportal -- Rücksendung [ast]
  Kundenportal -- Konto [ast]
  Bestellungen -- Status verfolgen
  Bestellungen -- Rechnung laden
  Rücksendung -- Label drucken
  Rücksendung -- Foto hochladen
  Rücksendung -- Abholung? [offen]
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

## Risikomatrix

<risk-matrix x="Wahrscheinlichkeit" y="Schaden" quadrants="beobachten, sofort handeln, hinnehmen, vorbeugen">
  Paketdienst-API fällt aus: 6, 8 – kein zweiter Anbieter
  Datenbank voll: 2, 9
  Zertifikat wird ungültig: 8, 3 – Erinnerung fehlt
  Alte Bibliothek: 7, 6
</risk-matrix>

## Entscheidungstabelle

<decisions>
  | Kundentyp | Bestellwert | → Versand | → Rabatt |
  |-----------|-------------|-----------|----------|
  | Neu       | < 50 €      | 4,95 €    | 0 %      |
  | Neu       | >= 50 €     | frei      | 5 %      |
  | Stamm     | -           | frei      | 10 %     |
</decisions>

## Eigenes HTML

<div style="padding: 16px; border-radius: var(--doc-radius); background: linear-gradient(120deg, var(--doc-primary), var(--doc-system)); color: #fff;">
  <strong>Freies HTML</strong> geht überall, auch direkt in einer Seite.
</div>
