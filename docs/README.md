# Documentation

Welcome to the documentation for **stellar-creator-portfolio**. This index is the single entry point for all project documentation.

> **Note:** Historical issue write-ups have been archived under [`docs/issues/archive`](./issues/archive). They are kept for reference only and may describe outdated behaviour.

## Contents

- [Getting Started](#getting-started)
- [Architecture & Design](#architecture--design)
- [Contracts](#contracts)
- [Deployments](#deployments)
- [Operations & Runbooks](#operations--runbooks)
- [Architecture Decision Records (ADRs)](#architecture-decision-records-adrs)
- [Archive](#archive)

## Getting Started

- [Project README](../README.md) — overview, setup, and local development instructions.
- [Environment configuration](../.env.example) — required environment variables.

## Architecture & Design

- [Design docs](./design/) — design notes covering data models, APIs, and failure modes.
- [Architecture overview](./architecture.md) — high-level system architecture and component boundaries.

## Contracts

- [Contracts overview](./contracts/) — canonical smart contracts and their interfaces.
- [Backend API](../backend/) — Rust API workspace and contract integration.

## Deployments

- [Deployments](./deployments/) — deployment guides, environments, and release procedures.

## Operations & Runbooks

- [Runbooks](./operations/) — operational procedures, incident response, and on-call guides.
- [Monitoring & alerts](./operations/monitoring.md) — observability setup and alerting.

## Architecture Decision Records (ADRs)

- [ADR index](./adr/) — all architecture decision records, numbered and dated.

## Archive

- [Archived issue write-ups](./issues/archive/) — historical issue write-ups preserved for reference. These documents are not maintained and may reference removed code or superseded decisions.

---

If you are adding new documentation, please place it in the appropriate section above and link it from this index so that it remains the single entry point for docs navigation.