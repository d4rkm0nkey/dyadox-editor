---
status: vorgeschlagen
date: 2026-12-01
deciders: [Team Shop]
---
# 5. Produktsuche mit OpenSearch

## Kontext und Problem

Die Suche im Shop läuft über `LIKE`-Abfragen in Postgres und findet „Stehlampe“ nicht, wenn man „Stehleuchte“ sucht.

## Optionen

1. Volltextsuche von Postgres
2. OpenSearch als eigener Dienst

## Entscheidung

Noch offen. Vorschlag: Option 2. Die Daten kommen über Ereignisse, siehe [Eine Postgres-Datenbank je Service](0003-postgres-je-service.md).
