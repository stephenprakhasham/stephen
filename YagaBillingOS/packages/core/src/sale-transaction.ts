import type { AuditEvent, CompletedSale, InventoryMovement, SyncEnvelope, TenantContext } from "./domain.js";

export interface LocalSaleRepository {
  transaction<T>(work: () => Promise<T>): Promise<T>;
  saveCompletedSale(sale: CompletedSale): Promise<void>;
  saveInventoryMovements(movements: InventoryMovement[]): Promise<void>;
  saveAuditEvent(event: AuditEvent): Promise<void>;
  enqueueSync(event: SyncEnvelope): Promise<void>;
}

/**
 * Persists every effect of a completed sale atomically. The network is never
 * touched here: sync is a later, retryable responsibility of the local queue.
 */
export async function completeLocalSale(
  repository: LocalSaleRepository,
  context: TenantContext,
  sale: CompletedSale,
  createId: () => string,
): Promise<void> {
  if (sale.tenantId !== context.tenantId || sale.storeId !== context.storeId || sale.deviceId !== context.deviceId) {
    throw new Error("Sale context does not match the active tenant, store, or device.");
  }

  const movements: InventoryMovement[] = sale.lines
    .filter((line) => line.product.trackStock)
    .map((line) => ({
      id: createId(),
      tenantId: sale.tenantId,
      storeId: sale.storeId,
      productId: line.product.productId,
      quantityDelta: `-${line.quantity}` as `${number}`,
      sourceType: "sale",
      sourceId: sale.id,
      occurredAt: sale.completedAt,
      actorId: sale.createdBy,
    }));

  const audit: AuditEvent = {
    id: createId(),
    tenantId: sale.tenantId,
    actorId: sale.createdBy,
    action: "sale_completed",
    entityType: "sale",
    entityId: sale.id,
    occurredAt: sale.completedAt,
  };

  const syncEnvelope: SyncEnvelope = {
    id: createId(),
    tenantId: sale.tenantId,
    deviceId: sale.deviceId,
    eventType: "sale.completed",
    aggregateId: sale.id,
    occurredAt: sale.completedAt,
    payloadVersion: 1,
    payload: sale,
  };

  await repository.transaction(async () => {
    await repository.saveCompletedSale(sale);
    await repository.saveInventoryMovements(movements);
    await repository.saveAuditEvent(audit);
    await repository.enqueueSync(syncEnvelope);
  });
}
