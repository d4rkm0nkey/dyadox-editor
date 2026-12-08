---
status: angenommen
date: 2026-11-20
deciders: [Team Plattform]
supersedes: [0002-kafka-fuer-alle-ereignisse.md]
covers: src/Messaging/**
---
# 4. Pulsar statt Kafka

## Kontext und Problem

Der eigene Kafka-Cluster ([Entscheidung 2](0002-kafka-fuer-alle-ereignisse.md)) hat im letzten Quartal drei Ausfälle gehabt. Die Firma betreibt Pulsar bereits zentral.

## Optionen

1. Kafka behalten und den Betrieb verbessern
2. Zum zentralen Pulsar wechseln

## Entscheidung

Gewählt: Option 2, weil der Betrieb dann beim Plattform-Team liegt und Topics mit Mandanten getrennt werden können.

<messaging>
  Bestellservice -> bestellung-angelegt [topic]: veröffentlicht
  bestellung-angelegt -> Versandservice: abonniert
  bestellung-angelegt -> Zahlungsservice: abonniert
</messaging>

## Folgen

- Gut, weil kein eigener Cluster mehr zu betreiben ist.
- Schlecht, weil die Clients umgebaut werden müssen.
