---
status: angenommen
date: 2026-10-01
deciders: [Team Shop]
covers: src/*/Persistence/**
---
# 3. Eine Postgres-Datenbank je Service

## Kontext und Problem

Bestellservice und Versandservice haben in dieselben Tabellen geschrieben. Jede Änderung am Schema musste zwischen zwei Teams abgestimmt werden.

## Optionen

1. Gemeinsame Datenbank, getrennte Schemata
2. Eigene Datenbank je Service

## Entscheidung

Gewählt: Option 2. Daten anderer Services kommen über Ereignisse, siehe [Pulsar statt Kafka](0004-pulsar-statt-kafka.md).

## Folgen

- Gut, weil jedes Team sein Schema allein ändert.
- Schlecht, weil Berichte über mehrere Services eine eigene Auswertung brauchen.
