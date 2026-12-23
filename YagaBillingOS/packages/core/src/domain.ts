/** Domain types shared by the desktop POS and cloud API. */

export type Id = string;
export type DecimalString = `${number}`;

export type DeploymentMode = "offline_only" | "hybrid";
export type SyncState = "offline" | "pending" | "syncing" | "synced" | "attention";
export type UserRole = "owner" | "manager" | "cashier" | "reseller_admin" | "platform_admin";
export type PaymentMethod = "cash" | "upi" | "card" | "bank_transfer" | "credit";
export type SaleStatus = "completed" | "held" | "voided" | "returned";

export interface TenantContext {
  tenantId: Id;
  storeId: Id;
  deviceId: Id;
  userId: Id;
}

export interface ProductSnapshot {
  productId: Id;
  name: string;
  sku: string;
  barcode?: string;
  unit: "piece" | "kg" | "gram" | "litre" | "service";
  unitPrice: DecimalString;
  gstRate: DecimalString;
  trackStock: boolean;
}

export interface SaleLine {
  id: Id;
  product: ProductSnapshot;
  quantity: DecimalString;
  discount: DecimalString;
  taxableAmount: DecimalString;
  taxAmount: DecimalString;
  total: DecimalString;
}

export interface Payment {
  id: Id;
  method: PaymentMethod;
  amount: DecimalString;
  reference?: string;
}

export interface CompletedSale {
  id: Id;
  tenantId: Id;
  storeId: Id;
  deviceId: Id;
  invoiceNumber: string;
  customerId?: Id;
  status: "completed";
  lines: SaleLine[];
  payments: Payment[];
  subtotal: DecimalString;
  discountTotal: DecimalString;
  taxTotal: DecimalString;
  roundOff: DecimalString;
  grandTotal: DecimalString;
  completedAt: string;
  createdBy: Id;
}

export interface InventoryMovement {
  id: Id;
  tenantId: Id;
  storeId: Id;
  productId: Id;
  quantityDelta: DecimalString;
  sourceType: "sale" | "return" | "opening_balance" | "adjustment";
  sourceId: Id;
  occurredAt: string;
  actorId: Id;
}

export interface AuditEvent {
  id: Id;
  tenantId: Id;
  actorId: Id;
  action: "sale_completed" | "sale_voided" | "return_created" | "price_changed" | "licence_changed";
  entityType: "sale" | "product" | "licence";
  entityId: Id;
  reason?: string;
  occurredAt: string;
}

export interface SyncEnvelope {
  id: Id;
  tenantId: Id;
  deviceId: Id;
  eventType: "sale.completed" | "sale.returned" | "catalogue.updated";
  aggregateId: Id;
  occurredAt: string;
  payloadVersion: 1;
  payload: unknown;
}

export interface LicenceEntitlements {
  licenceId: Id;
  tenantId: Id;
  deploymentMode: DeploymentMode;
  enabledModules: string[];
  allowedStores: number;
  allowedDevices: number;
  expiresAt?: string;
  gracePeriodDays: number;
}
