---
status: accepted
date: 2026-10-01
deciders: [Team Shop]
covers: src/*/Persistence/**
---
# 3. One Postgres database per service

## Context and problem

The order service and the shipping service wrote to the same tables. Every schema change had to be coordinated between two teams.

## Options

1. Shared database, separate schemas
2. A database of its own per service

## Decision

Chosen: option 2. Data from other services arrives via events, see [Pulsar instead of Kafka](0004-pulsar-instead-of-kafka.md).

## Consequences

- Good, because each team changes its schema on its own.
- Bad, because reports across several services need a separate evaluation.
