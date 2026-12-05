---
status: abgelöst
date: 2026-09-10
deciders: [Team Plattform]
covers: src/Messaging/**
---
# 2. Kafka für alle Ereignisse

## Kontext und Problem

Bestellungen, Zahlungen und Versand sollen sich über Ereignisse benachrichtigen statt sich gegenseitig aufzurufen.

## Entscheidung

Gewählt: Kafka, weil das Team damit Erfahrung hatte.

## Folgen

- Gut, weil Ereignisse wiederholt gelesen werden können.
- Schlecht, weil der Betrieb des Clusters viel Zeit kostet.
