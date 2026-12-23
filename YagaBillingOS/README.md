# YAGA Billing OS

Offline-first, white-label retail POS for Indian businesses.

## Product promise

YAGA bills and prints receipts even when the internet is unavailable. Each POS device stores its operational data locally; when connected, it securely synchronizes sales and configuration with the cloud. One platform supports white-label resellers and tenant-isolated customers.

## Repository layout

- `apps/pos-desktop` — Windows POS client; local-first data and billing UI.
- `apps/api` — cloud API for tenant setup, licensing, sync and reporting.
- `packages/core` — shared business rules/types, independent of UI and database.
- `docs` — confirmed product decisions and delivery phases.

## Build order

1. Phase 1: Local POS foundation and deterministic billing transaction.
2. Phase 2: Catalogue, cart, receipts, stock and Tamil/English UI.
3. Phase 3: Cloud tenant service, provisioning, licensing and sync.
4. Phase 4: Reporting, QA, pilot deployment and operational tooling.

See [the execution plan](docs/YAGA_PROJECT_EXECUTION_PLAN.md) before changing product scope.
