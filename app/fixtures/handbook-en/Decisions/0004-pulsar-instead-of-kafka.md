---
status: accepted
date: 2026-11-20
deciders: [Team Platform]
supersedes: [0002-kafka-for-all-events.md]
covers: src/Messaging/**
---
# 4. Pulsar instead of Kafka

## Context and problem

Our own Kafka cluster ([decision 2](0002-kafka-for-all-events.md)) had three outages last quarter. The company already runs Pulsar centrally.

## Options

1. Keep Kafka and improve operations
2. Switch to the central Pulsar

## Decision

Chosen: option 2, because operations then lie with the platform team and topics can be separated by tenant.

<messaging>
  Order service -> order.created [topic]: publishes
  order.created -> Shipping service: subscribes
  order.created -> Payment service: subscribes
</messaging>

## Consequences

- Good, because there is no cluster of our own to run anymore.
- Bad, because the clients have to be rebuilt.
