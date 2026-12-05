---
status: accepted
date: 2026-09-02
deciders: [Team Shop, Team Platform]
---
# 1. Record decisions as pages

## Context and problem

Until now, only those who were there knew why a service is built the way it is. Reasons were scattered across chats, tickets and people's heads. New colleagues and AI agents kept asking the same questions.

## Decision

Every architecture decision gets its own page in this folder, created with the template “Decision (ADR)”. A decision is not rewritten afterwards: if something changes, a new page is created that supersedes the old one.

## Consequences

- Good, because the reasoning lives next to the code in the repo and is reviewed in the MR.
- Good, because the [overview](../Decisions.md) maintains itself.
- Bad, because recording takes a few minutes.
