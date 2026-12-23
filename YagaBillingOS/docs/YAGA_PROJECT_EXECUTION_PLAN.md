# YAGA Billing OS — execution plan

## Confirmed product decisions

- One white-label, multi-tenant retail POS platform for India.
- Initial verticals are configurable retail profiles: supermarket, mobile/electronics, bakery/food counter, general retail, pharmacy-style retail, jewellery-style retail, clinic counter and lab counter.
- The seven-day MVP centres on sales/billing, product catalogue, GST, receipts, basic stock, roles, reporting, tenant branding and English/Tamil UI.
- The same application supports two modes: offline-only and cloud-connected hybrid.
- Billing is local-first: a sale must be usable and printable without internet. Cloud is used for backup, owner reporting, configuration distribution and multi-device coordination.
- A reseller can white-label branding and administer only its assigned customer tenants.

## Target architecture

```text
Windows POS client (React + Tauri)
  ├─ SQLite: products, customers, sales, payments, stock, audit, sync queue
  ├─ Receipt/printer integration
  ├─ Licence verifier
  └─ Sync worker
           │ HTTPS whenever connectivity exists
           ▼
Cloud API (TypeScript)
  ├─ Authentication and tenant permissions
  ├─ Tenant, reseller, licence and device activation
  ├─ Idempotent sync endpoints
  └─ Reporting/admin APIs
           │
           ▼
PostgreSQL + object storage
```

## Phase 1 — local POS foundation

**Goal:** establish the core that can safely complete a local sale independent of network status.

- Create shared domain types and validation rules.
- Model tenant, store, user, product, sale, payment, inventory movement and audit event.
- Generate immutable transaction IDs and invoice references.
- Commit sale, payment, stock movement, audit event and pending sync event together in one local database transaction.
- Add local licence state interfaces and UI-ready sync status states.
- Define locale keys; no customer-facing POS string is hard-coded in a component.

**Exit test:** a local test data store completes a sale, deducts stock, creates exactly one sync event and preserves the historical price/tax snapshot.

## Phase 2 — usable counter POS

**Goal:** make the local desktop workflow usable for a small pilot store.

- Login/roles: owner, manager, cashier.
- Product and category management; barcode/SKU search; CSV import.
- Cart, line/bill discounts, GST, round-off, cash/UPI/card/split payments.
- Customer mobile/name capture; held bills; manager-approved void/return.
- Thermal receipt print view; English and Tamil packs; business/receipt branding.
- Daily sales, payment totals and stock report.

**Exit test:** a cashier completes, prints, returns and reports a day of sample transactions while offline.

## Phase 3 — cloud provisioning and hybrid sync

**Goal:** turn a local POS into a tenant-managed hybrid product.

- PostgreSQL schema with strict tenant scoping.
- Admin/reseller tenant, store, user and plan provisioning.
- Hybrid activation code service; device registry and device revocation.
- Signed offline licence file generation and public-key verification in the desktop client.
- Upload and download sync streams with cursor/checkpoint, event idempotency and retry/backoff.
- Conflict policy: server-controlled configuration is versioned; completed sale records are append-only; inventory uses ledger movements.
- Cloud backup and owner dashboard APIs.

**Exit test:** take a POS offline, create bills, restore internet and verify exactly-once cloud appearance plus accurate owner report.

## Phase 4 — release and pilot operations

**Goal:** deploy safely to the first shop.

- Windows installer, versioned database migration, signed update packages and rollback/backup procedure.
- Printer/scanner testing on target hardware.
- Device replacement, licence renewal, offline-to-hybrid migration and support runbooks.
- End-to-end security/tenant isolation tests and pilot feedback loop.

## Provisioning playbooks

### Hybrid customer

1. Reseller/admin creates tenant, plan, store and initial owner.
2. System creates an activation code limited by plan/device availability.
3. Technician installs YAGA POS and enters the activation code online.
4. The cloud registers the device and sends tenant configuration.
5. POS creates its local encrypted data store and starts billing.
6. The sync worker keeps local and cloud data aligned when connected.

### Offline-only customer

1. Admin creates the tenant and assigns Offline-only plan.
2. System issues a signed licence file with permitted features/device count/expiry.
3. Technician installs the same POS app from USB and imports the licence file.
4. POS verifies the signature locally, initializes SQLite and configures printer/users/catalogue.
5. Customer takes an encrypted daily backup to external media.
6. Later upgrade to hybrid imports the local backup into a new cloud tenant under a controlled migration.

## Non-negotiable engineering rules

- All money uses decimal arithmetic, never JavaScript floating point.
- All operational data is tenant-scoped server-side.
- A complete sale is never edited; a return/void creates linked compensating records.
- Never mark a local item synced until the cloud confirms it.
- Never trust totals, taxes, tenant IDs or permission claims sent by a UI.
- Never block a valid local sale solely because the network is unavailable.
