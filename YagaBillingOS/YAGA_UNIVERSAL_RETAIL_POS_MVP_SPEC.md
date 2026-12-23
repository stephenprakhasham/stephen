# YAGA Universal Retail POS
## White-label multilingual retail POS — seven-day MVP implementation specification

**Product intent.** YAGA is a configurable billing and sales application that can be white-labelled for Indian businesses. The first release prioritises reliable, fast retail billing across supermarket, mobile shop, bakery, tea shop, electrical shop, pharmacy-style retail, jewellery-style retail, clinic/hospital counter sales, laboratory counter sales, and similar businesses. It is not a full ERP or hospital/lab system in week one.

## 1. MVP outcome and boundary

At the end of seven working days, a merchant should be able to sign in, choose their business profile and language, add products, bill a customer, accept one or more payment methods, print/share a receipt, view the day’s sales, and manage the basic store configuration under their own brand.

### Included in the MVP

- Tenant-aware white-label setup: brand name, logo, primary colour, receipt header/footer, currency (`INR`), GSTIN, store address and contact number.
- One business profile per tenant at launch: General Retail, Supermarket, Mobile & Electronics, Bakery/Food Counter, Pharmacy-style Retail, Jewellery-style Retail, Clinic/Hospital Counter, or Lab Counter.
- Product catalogue with SKU/barcode, name, category, unit, selling price, GST rate, opening stock and low-stock threshold.
- Fast POS sale flow: barcode/search, cart, item discount, bill-level discount, GST calculation, customer name/mobile, split payment, hold/resume bill, return/void with manager PIN, and invoice number.
- Payments: cash, UPI, card, bank transfer and credit/udhaar. UPI is recorded manually in the MVP; do not claim a payment-gateway integration until it is actually connected and tested.
- Printable receipt and shareable invoice (PDF or print view), using the selected language where translations exist.
- Dashboard/report: today’s sales, bill count, payment-method totals, recent bills, sales by item, basic stock list, and downloadable CSV.
- Roles: owner/admin, cashier and manager. Manager approval is needed for voids and large discounts.
- Interface languages: English and Tamil ready on day one; architecture supports Hindi and any Indian language without code duplication.
- Audit trail for price overrides, discounts, returns, voids and settings changes.

### Explicitly deferred after MVP

- Accounting ledger, purchase workflows, supplier management, delivery/dispatch, e-way bill/e-invoice integration, payroll, loyalty, WhatsApp automation, advanced analytics, multi-branch stock transfer, payment gateway reconciliation, manufacturing/recipe costing, EMR/LIS/pharmacy compliance, and jewellery valuation/karat workflows.
- Industry-specific modules beyond configurable labels, units, categories, taxes, receipt branding and custom product fields.
- Offline-first sync across multiple devices. The MVP can support local browser caching only if it does not jeopardise billing correctness; full offline conflict handling is a later phase.

## 2. Product model: universal core with vertical configuration

Build one core and vary configuration—not a separate application for each vertical.

| Layer | Universal behaviour | Examples of configuration |
|---|---|---|
| Tenant/brand | Isolated business data and white-label presentation | `YAGA Mart`, reseller logo, brand colour, receipt terms |
| Business profile | Adjusts labels, optional product fields and defaults | `Patient` instead of `Customer`; `IMEI` for mobile; `Weight` for jewellery |
| Catalogue | Products, tax, price, stock, barcode | `piece`, `kg`, `gram`, `litre`, `service` |
| Sale | Cart, tax, discount, payment, invoice, return | Bakery weight entry; mobile IMEI note; counter service item |
| Language | UI and receipt strings selected per user/store | English, Tamil, Hindi language packs |

Each profile must be data-driven through a `business_profile` record and a small JSON configuration, for example labels, enabled fields, units, tax defaults, receipt wording and permission thresholds. Avoid `if businessType === ...` checks scattered through the POS code.

## 3. Core user journeys

### A. First-time owner setup

1. Owner creates the tenant/store and selects default language.
2. Owner chooses a business profile and enters brand/receipt/GST details.
3. Owner creates users and optional manager PIN.
4. Owner imports a CSV catalogue or adds products manually.
5. Owner tests a receipt using a sample sale.

### B. Cashier sale

1. Cashier signs in and selects the open register/session.
2. Cashier scans a barcode or searches product by code/name.
3. Cashier adjusts quantity, weight or allowed discount; optional customer is selected/created by mobile number.
4. POS displays taxable value, CGST/SGST or IGST, discount, round-off and grand total.
5. Cashier records one or more payment methods and completes the sale.
6. System creates a sequential invoice, records stock movement, writes the audit event, and prints/shares the receipt.

### C. Return/void

1. Cashier finds the original invoice.
2. System creates a linked return or void record; it never silently edits the completed sale.
3. Manager PIN is required according to configured policy.
4. Stock and payment/refund are recorded, with a mandatory reason.

## 4. Functional requirements and acceptance checks

| Area | Required MVP behaviour | Acceptance check |
|---|---|---|
| Login/roles | Owner, manager and cashier cannot access unauthorised screens/actions | Cashier cannot edit tax/store settings or void without approval |
| White label | Brand assets and receipt text are tenant-scoped | Two demo tenants show different logos/receipt headers without data leak |
| Catalogue | SKU/barcode unique within a tenant; product may be stock or service | Scan/search returns the correct tenant product only |
| Tax | GST percentage stored per product and snapshot on sale line | Historical invoice total remains unchanged if product tax later changes |
| Billing | Cart supports quantity, line and invoice discount, notes and split payments | Total equals lines − discounts + taxes + round-off |
| Inventory | Completed sale decrements stock; return restores it; void policy is explicit | Stock movement ledger reconciles with a sample sale and return |
| Receipts | Invoice number, store details, line items, tax summary, payment details and totals | Printed view matches completed sale and uses chosen locale strings |
| Reporting | Date-filtered daily sales and payment totals | Dashboard total equals sum of completed invoices for selected date |
| Localisation | No customer-facing UI string is hard-coded in components | English/Tamil switch works without reloading business data |
| Audit | Sensitive events include actor, time, entity, before/after or reason | Discount/void report names the actor and reason |

## 5. Recommended implementation architecture

Use a responsive web application that is comfortable on a desktop billing counter and tablet. Recommended baseline:

- **Frontend:** React/Next.js or React + Vite, TypeScript, a component library, browser print stylesheet, and a barcode scanner treated as keyboard input.
- **Backend:** TypeScript API (NestJS/Fastify/Express) or Next.js server routes, with clear service boundaries.
- **Database:** PostgreSQL. It provides safe transactions for sale completion and reliable tenant filtering.
- **Storage:** Local/S3-compatible object storage for tenant logos and generated invoices.
- **Deployment:** One managed web/API deployment plus managed PostgreSQL; use environment variables/secrets, HTTPS and automated backups.

The MVP can be implemented as a modular monolith. Do not introduce microservices in week one. Keep these modules separate in code: identity, tenant/branding, localisation, catalogue, inventory, POS, customers, reports, receipts and audit.

### Transaction rule for a completed sale

Complete a sale in one database transaction:

1. Validate tenant, user permissions, stock policy and payment total.
2. Lock/increment the tenant invoice sequence.
3. Create sale header, immutable sale lines and payment records.
4. Insert inventory movements for stock-tracked lines.
5. Write the audit event.
6. Commit; only then offer print/share.

This avoids duplicate invoice numbers and partially saved bills.

## 6. Data model (minimum viable tables)

All operational tables contain `tenant_id`; every query is scoped server-side from the authenticated tenant, never from a client-supplied tenant ID.

| Entity | Essential fields |
|---|---|
| tenants | id, legal_name, brand_name, business_profile, GSTIN, default_locale, timezone, currency, active |
| stores | id, tenant_id, name, address, phone, invoice_prefix, receipt_config |
| users | id, tenant_id, name, mobile/email, role, password_hash/identity_id, locale, active |
| products | id, tenant_id, sku, barcode, name, category_id, unit, sell_price, gst_rate, track_stock, active, custom_fields |
| inventory_balances | tenant_id, store_id, product_id, quantity, reorder_level |
| inventory_movements | id, tenant_id, store_id, product_id, quantity_delta, source_type, source_id, occurred_at, actor_id |
| customers | id, tenant_id, name, mobile, address, credit_limit, notes |
| sales | id, tenant_id, store_id, invoice_no, status, customer_id, subtotal, discount_total, tax_total, round_off, grand_total, created_by, completed_at |
| sale_lines | id, sale_id, product_id, product_name_snapshot, quantity, unit_price, discount, gst_rate, tax_amount, line_total, metadata |
| payments | id, sale_id, method, amount, reference, status |
| returns | id, tenant_id, original_sale_id, return_invoice_no, reason, approved_by, total, created_at |
| audit_events | id, tenant_id, actor_id, action, entity_type, entity_id, reason, before_json, after_json, created_at |
| translations | key, locale, value, namespace, updated_at (or version-controlled JSON locale packs) |

Use `NUMERIC/DECIMAL`, not floating point, for currency and tax. Store timestamps in UTC and display in each store’s Indian time zone. Store invoice line snapshots so catalogue edits cannot change history.

## 7. Multilingual strategy for India

### Language policy

- Ship English (`en-IN`) and Tamil (`ta-IN`) as complete MVP language packs.
- Prepare Hindi (`hi-IN`) as the next enabled language; add further languages by translation files, not source-code changes.
- Store user preference and tenant/store default separately. A cashier may use Tamil while the store receipt default is English or bilingual.
- Use Unicode end-to-end: UTF-8 database/app, fonts containing Tamil/Devanagari glyphs, and receipt/printer testing with each enabled script.

### Implementation pattern

Keep stable translation keys, contextual values and interpolation. Example:

```json
{
  "pos.completeSale": "Complete sale",
  "receipt.invoiceNumber": "Invoice no.: {{invoiceNumber}}",
  "common.cash": "Cash"
}
```

Product names, customer names and custom business labels are data, not translated UI keys. Support the merchant entering multilingual names where needed, for example `name_en` and `name_ta` (or a locale-value JSON field). Configure the desired receipt display language per store.

Use `Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })` and locale-aware date formatting. Never embed English date/currency formats in components. Translation copy needs a human reviewer fluent in the target language before release; automatic translation is only a draft aid.

## 8. White-label and security rules

- Enforce tenant isolation in API services and database access policy; add tests proving Tenant A cannot read Tenant B by guessed ID.
- Derive tenant/store from the authenticated session. Never trust a query-string tenant ID.
- Use secure authentication, hashed passwords, session expiry, least-privilege roles and manager PIN verification for protected actions.
- Record but do not expose secrets, card details, or unnecessary personal information in audit logs.
- Validate all prices, discounts, taxes and totals on the server. Treat client calculations as display-only.
- Set a configurable maximum discount and void/return approval policy by tenant.
- Back up the database daily and test a restore before production use.
- For India compliance, final tax-invoice wording, e-invoicing needs, and sector-specific requirements must be verified with the merchant’s CA/legal adviser. The MVP should not make compliance guarantees it cannot meet.

## 9. Seven-day delivery plan

| Day | Deliverable | Exit test |
|---|---|---|
| 1 | Project foundation, database schema, authentication, tenant/store setup, branding shell | Owner can sign in and create a branded demo tenant |
| 2 | Catalogue, category, units, CSV import and stock opening balance | Product can be created/imported and searched by SKU/barcode |
| 3 | POS cart, GST/discount calculation, customer capture and payment recording | A cash and split-payment bill completes correctly |
| 4 | Invoice sequencing, receipt print view, inventory movement, return/void controls | Sale reduces stock; linked return restores it with manager approval |
| 5 | Dashboard, sales/payment reports, CSV export, role restrictions and audit log | Report total matches completed invoice data; cashier permissions are enforced |
| 6 | English/Tamil language packs, locale switching, white-label settings, mobile/tablet polish | UI and receipt render in English/Tamil, with tenant branding preserved |
| 7 | End-to-end QA, backup/restore check, sample data, documentation and release candidate | All acceptance checks pass on a clean demo tenant |

### Non-negotiable scope discipline

If a day slips, retain the complete billing flow, tenant isolation, receipts, inventory ledger, English/Tamil support and QA. Defer optional polish, more business profiles, more reports and integrations. A smaller correct POS is more valuable than a broad but unreliable one.

## 10. MVP test checklist

- Create two tenants; confirm logo, data and invoices cannot cross tenant boundaries.
- Create products with 0%, 5%, 12%, 18% and 28% GST and verify tax totals/rounding.
- Scan/search, change quantity, apply permitted discount, save a hold bill and resume it.
- Complete cash, UPI, card and split-payment sales; ensure payments equal the invoice grand total.
- Print/share an English receipt and Tamil receipt using a font/printer that renders both correctly.
- Return a line from an invoice; verify linked history, reason, manager approval and stock movement.
- Attempt an excessive discount/void as cashier; confirm it is blocked or approval-gated.
- Change a product price after a sale; confirm historical invoice line prices remain unchanged.
- Filter today’s report and reconcile it to sample invoices and payment records.
- Use a narrow tablet-sized screen and a standard desktop billing-counter screen.

## 11. Post-MVP roadmap

**Phase 2:** purchases/suppliers, customer credit ledger, multi-store, barcode label printing, cloud backup dashboard, Hindi pack, WhatsApp receipt sharing and payment gateway integration.

**Phase 3:** industry packs (pharmacy batch/expiry, mobile IMEI/warranty, bakery recipes/weight scales, jewellery metal/weight/stone), advanced accounting, loyalty, e-invoice/e-way bill where applicable, offline sync and reseller administration portal.

## 12. Decisions needed before production build

- First target: browser-only cloud POS, Windows desktop wrapper, Android tablet app, or a combination.
- Whether billing must work during internet outages on day one.
- Hardware matrix: thermal printer model/interface, barcode scanner, cash drawer and weighing scale.
- Whether the reseller manages all tenants from one master console and what branding domains/subdomains are required.
- Final Tamil terminology and whether bilingual receipts are required by default.
- Exact business profile order for the first pilot customer.

---

**Definition of done for the seven-day MVP:** a pilot retailer can configure their own YAGA-branded store, create/import stock, safely bill and return items, print a legible English or Tamil receipt, and reconcile the day’s sales without data crossing to another white-label customer.

## 13. Confirmed delivery model (implementation agreement)

The product is one YAGA application with two deployment modes—not two separate codebases.

| Mode | Intended customer | Billing/data behaviour | Provisioning |
|---|---|---|---|
| Offline-only | Single shop with unreliable/no internet | All data is stored and processed locally in SQLite; no cloud reporting until migration | Windows installer + digitally signed `.lic` file |
| Hybrid | Most shops and multi-counter/branch customers | Billing always commits locally first; a durable sync queue sends changes to the cloud whenever the internet is available | Windows installer + cloud activation code |

### Local-first sync contract

- A completed bill is committed to the local database first, including its immutable line snapshots, payments, stock movements and audit event.
- The app adds an idempotent sync event to a local queue. Network failure never deletes or rolls back a completed bill.
- On reconnection, the app uploads queued events. The cloud uses the event/bill ID to accept a change once, even when the app retries.
- Cloud-to-device changes include catalogue, pricing, tax, branding, translation packs, users and permissions. Completed historical bills are never overwritten by later product changes.
- The UI always exposes `Offline`, `Pending sync`, `Syncing`, `Synced`, or `Sync needs attention` status, plus a last successful sync time.

### Licence and provisioning contract

- A **tenant licence** defines the customer plan: enabled modules, store/device/user limits, branding, deployment mode and expiry/grace policy.
- A **device activation** registers a specific billing computer under that tenant/store.
- Hybrid activation codes are opaque, server-validated, limited-use tokens. They do not embed database credentials or private customer data.
- Offline licences are signed files verified locally with YAGA's embedded public key. A modified file must fail verification.
- Resellers can create and renew licences only for their assigned tenants; a master admin can administer the full hierarchy.
- Device replacement is handled by admin deactivation followed by new-device activation—never by permanently binding a licence to a fragile hardware fingerprint.

### First implementation priority

The first build phase implements the local domain model, tenant boundaries, local sale transaction, inventory movement ledger, queued sync envelope, translation structure and licence interfaces. Cloud sync, reseller portal, payment integrations and vertical-specific workflows follow in the phase order recorded in `YAGA_PROJECT_EXECUTION_PLAN.md`.
