---
status: proposed
date: 2026-12-01
deciders: [Team Shop]
---
# 5. Product search with OpenSearch

## Context and problem

The search in the shop runs on `LIKE` queries in Postgres and does not find “floor lamp” when you search for “standing lamp”.

## Options

1. Postgres full-text search
2. OpenSearch as a separate service

## Decision

Still open. Proposal: option 2. The data arrives via events, see [One Postgres database per service](0003-postgres-per-service.md).
