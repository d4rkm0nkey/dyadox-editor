---
status: superseded
date: 2026-09-10
deciders: [Team Platform]
covers: src/Messaging/**
---
# 2. Kafka for all events

## Context and problem

Orders, payments and shipping should notify each other via events instead of calling each other.

## Decision

Chosen: Kafka, because the team had experience with it.

## Consequences

- Good, because events can be read repeatedly.
- Bad, because running the cluster takes a lot of time.
