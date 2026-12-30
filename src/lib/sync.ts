import { z } from 'zod';
import { db } from './db';
import { formatInvoiceNumber, makeEventId, randomId } from './clock';
import { signSyncEvent, verifySyncEventSignature } from './crypto';
import { formatDateKey, roundMoney } from './format';
import type {
  ActivityLog,
  ConflictRecord,
  Customer,
  DeviceRecord,
  DeviceRole,
  InventoryEvent,
  Invoice,
  InvoiceItem,
  Payment,
  PaymentMode,
  Product,
  StockEventType,
  StoreSettings,
  SyncEvent,
  SyncEventType,
} from './types';

export const syncEventSchema = z.object({
  id: z.string().min(4),
  type: z.enum([
    'PRODUCT_UPSERT',
    'CUSTOMER_UPSERT',
    'INVOICE_CREATE',
    'PAYMENT_CREATE',
    'INVENTORY_EVENT',
    'DEVICE_AUTHORIZE',
    'DEVICE_REVOKE',
    'SETTINGS_UPDATE',
  ]),
  entityId: z.string().min(1),
  storeId: z.string().min(1),
  deviceId: z.string().min(1),
  deviceName: z.string().min(1),
  employeeName: z.string().min(1),
  lamport: z.number().int().nonnegative(),
  baseVersion: z.number().int().nonnegative().optional(),
  timestamp: z.string().min(1),
  payload: z.record(z.unknown()),
  signature: z.string().min(10),
});

type EventBroadcastListener = (event: SyncEvent) => void;
const listeners = new Set<EventBroadcastListener>();

export function onLocalSyncEvent(listener: EventBroadcastListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notifyListeners(event: SyncEvent) {
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      // ignore listener errors
    }
  }
}

async function getSettingsOrThrow(): Promise<StoreSettings> {
  const s = await db.settings.get('local');
  if (!s) throw new Error('Store is not initialized yet.');
  return s;
}

async function nextLamportAndEvent<T extends Record<string, unknown>>(
  settings: StoreSettings,
  type: SyncEventType,
  entityId: string,
  payload: T,
  baseVersion?: number
): Promise<{ event: SyncEvent<T>; nextLamport: number }> {
  const nextLamport = settings.lamportClock + 1;
  const unsigned: Omit<SyncEvent<T>, 'signature'> = {
    id: makeEventId(settings.deviceId, nextLamport),
    type,
    entityId,
    storeId: settings.storeId,
    deviceId: settings.deviceId,
    deviceName: settings.deviceName,
    employeeName: settings.employeeName,
    lamport: nextLamport,
    ...(baseVersion !== undefined ? { baseVersion } : {}),
    timestamp: new Date().toISOString(),
    payload,
  };
  const signature = await signSyncEvent(unsigned as Omit<SyncEvent, 'signature'>, settings.privateKeyJwk);
  return {
    event: { ...unsigned, signature },
    nextLamport,
  };
}

export async function recordProductUpsert(
  input: Omit<Product, 'id' | 'version' | 'updatedByDeviceId' | 'updatedAt' | 'createdAt'> & {
    id?: string;
    openingStock?: number;
  }
): Promise<Product> {
  const settings = await getSettingsOrThrow();
  const now = new Date().toISOString();
  const existing = input.id ? await db.products.get(input.id) : undefined;
  const baseVersion = existing?.version;

  const id = existing?.id ?? randomId('prd');
  const nextLamport = settings.lamportClock + 1;
  const product: Product = {
    id,
    name: input.name.trim(),
    sku: input.sku.trim(),
    barcode: input.barcode.trim(),
    category: input.category.trim() || 'General',
    unit: input.unit.trim() || 'pcs',
    price: roundMoney(input.price),
    costPrice: roundMoney(input.costPrice),
    lowStockThreshold: Math.max(0, input.lowStockThreshold),
    active: input.active,
    version: nextLamport,
    updatedByDeviceId: settings.deviceId,
    updatedAt: now,
    createdAt: existing?.createdAt ?? now,
  };

  const { event } = await nextLamportAndEvent(
    settings,
    'PRODUCT_UPSERT',
    product.id,
    product as unknown as Record<string, unknown>,
    baseVersion
  );

  const log: ActivityLog = {
    id: randomId('log'),
    type: existing ? 'PRODUCT_UPDATE' : 'PRODUCT_CREATE',
    summary: `${existing ? 'Updated' : 'Added'} product "${product.name}" (₹${product.price})`,
    entityId: product.id,
    deviceId: settings.deviceId,
    deviceName: settings.deviceName,
    employeeName: settings.employeeName,
    syncStatus: 'local',
    createdAt: now,
  };

  await db.transaction(
    'rw',
    [db.settings, db.products, db.activityLogs, db.syncEvents, db.syncQueue, db.peerCheckpoints],
    async () => {
      await db.products.put(product);
      await db.activityLogs.put(log);
      await db.syncEvents.put(event);
      await db.syncQueue.put({
        eventId: event.id,
        lamport: event.lamport,
        createdAt: now,
        retries: 0,
        lastAttemptAt: null,
      });
      await db.settings.update('local', { lamportClock: nextLamport, updatedAt: now });
      await db.peerCheckpoints.put({
        deviceId: settings.deviceId,
        lastLamport: nextLamport,
        updatedAt: now,
      });
    }
  );

  notifyListeners(event);

  if (!existing && input.openingStock && input.openingStock > 0) {
    await recordInventoryAdjustment(product.id, 'OPENING', input.openingStock, 'Opening stock');
  }

  return product;
}

export async function recordInventoryAdjustment(
  productId: string,
  type: StockEventType,
  qtyAbsOrDelta: number,
  reason: string,
  refInvoiceId?: string
): Promise<InventoryEvent> {
  const settings = await getSettingsOrThrow();
  const product = await db.products.get(productId);
  if (!product) throw new Error('Product not found');

  const delta =
    type === 'SALE' || type === 'DAMAGE'
      ? -Math.abs(qtyAbsOrDelta)
      : type === 'PURCHASE' || type === 'RETURN' || type === 'OPENING'
        ? Math.abs(qtyAbsOrDelta)
        : qtyAbsOrDelta;

  const now = new Date().toISOString();
  const nextLamport = settings.lamportClock + 1;
  const invEv: InventoryEvent = {
    id: randomId('stk'),
    productId: product.id,
    productName: product.name,
    type,
    delta: roundMoney(delta),
    reason: reason.trim() || type,
    ...(refInvoiceId ? { refInvoiceId } : {}),
    deviceId: settings.deviceId,
    employeeName: settings.employeeName,
    lamport: nextLamport,
    createdAt: now,
  };

  const { event } = await nextLamportAndEvent(
    settings,
    'INVENTORY_EVENT',
    invEv.id,
    invEv as unknown as Record<string, unknown>
  );

  const log: ActivityLog = {
    id: randomId('log'),
    type: 'STOCK_' + type,
    summary: `${type} ${invEv.delta > 0 ? '+' : ''}${invEv.delta} ${product.unit} of "${product.name}"`,
    entityId: product.id,
    deviceId: settings.deviceId,
    deviceName: settings.deviceName,
    employeeName: settings.employeeName,
    syncStatus: 'local',
    createdAt: now,
  };

  await db.transaction(
    'rw',
    [db.settings, db.inventoryEvents, db.activityLogs, db.syncEvents, db.syncQueue, db.peerCheckpoints],
    async () => {
      await db.inventoryEvents.put(invEv);
      await db.activityLogs.put(log);
      await db.syncEvents.put(event);
      await db.syncQueue.put({
        eventId: event.id,
        lamport: event.lamport,
        createdAt: now,
        retries: 0,
        lastAttemptAt: null,
      });
      await db.settings.update('local', { lamportClock: nextLamport, updatedAt: now });
      await db.peerCheckpoints.put({
        deviceId: settings.deviceId,
        lastLamport: nextLamport,
        updatedAt: now,
      });
    }
  );

  notifyListeners(event);
  return invEv;
}

export async function recordCustomerUpsert(
  input: Omit<Customer, 'id' | 'version' | 'updatedByDeviceId' | 'updatedAt' | 'createdAt'> & {
    id?: string;
  }
): Promise<Customer> {
  const settings = await getSettingsOrThrow();
  const now = new Date().toISOString();
  const existing = input.id ? await db.customers.get(input.id) : undefined;
  const baseVersion = existing?.version;

  const nextLamport = settings.lamportClock + 1;
  const customer: Customer = {
    id: existing?.id ?? randomId('cus'),
    name: input.name.trim(),
    phone: input.phone.trim(),
    address: input.address.trim(),
    notes: input.notes.trim(),
    version: nextLamport,
    updatedByDeviceId: settings.deviceId,
    updatedAt: now,
    createdAt: existing?.createdAt ?? now,
  };

  const { event } = await nextLamportAndEvent(
    settings,
    'CUSTOMER_UPSERT',
    customer.id,
    customer as unknown as Record<string, unknown>,
    baseVersion
  );

  const log: ActivityLog = {
    id: randomId('log'),
    type: existing ? 'CUSTOMER_UPDATE' : 'CUSTOMER_CREATE',
    summary: `${existing ? 'Updated' : 'Added'} customer "${customer.name}"${customer.phone ? ' (' + customer.phone + ')' : ''}`,
    entityId: customer.id,
    deviceId: settings.deviceId,
    deviceName: settings.deviceName,
    employeeName: settings.employeeName,
    syncStatus: 'local',
    createdAt: now,
  };

  await db.transaction(
    'rw',
    [db.settings, db.customers, db.activityLogs, db.syncEvents, db.syncQueue, db.peerCheckpoints],
    async () => {
      await db.customers.put(customer);
      await db.activityLogs.put(log);
      await db.syncEvents.put(event);
      await db.syncQueue.put({
        eventId: event.id,
        lamport: event.lamport,
        createdAt: now,
        retries: 0,
        lastAttemptAt: null,
      });
      await db.settings.update('local', { lamportClock: nextLamport, updatedAt: now });
      await db.peerCheckpoints.put({
        deviceId: settings.deviceId,
        lastLamport: nextLamport,
        updatedAt: now,
      });
    }
  );

  notifyListeners(event);
  return customer;
}

export interface CreateBillInput {
  customer: Customer | null;
  items: Array<{ product: Product; qty: number; unitPrice?: number }>;
  discount: number;
  paymentMode: PaymentMode;
  amountPaidNow: number;
  paymentReference?: string;
  notes?: string;
}

export async function createInvoiceAtomic(input: CreateBillInput): Promise<{
  invoice: Invoice;
  items: InvoiceItem[];
  payment: Payment | null;
}> {
  if (input.items.length === 0) throw new Error('Cart is empty.');

  const settings = await getSettingsOrThrow();
  const now = new Date().toISOString();
  const dateKey = formatDateKey(new Date());
  const nextSeq = settings.lastInvoiceDate === dateKey ? settings.lastInvoiceSeq + 1 : 1;
  const invoiceNumber = formatInvoiceNumber(settings.deviceCode, dateKey, nextSeq);
  const invoiceId = randomId('inv');

  const invoiceItems: InvoiceItem[] = input.items.map(({ product, qty, unitPrice }) => {
    const price = roundMoney(unitPrice ?? product.price);
    const cleanQty = roundMoney(Math.max(0.01, qty));
    return {
      id: randomId('itm'),
      invoiceId,
      productId: product.id,
      productName: product.name,
      unit: product.unit,
      qty: cleanQty,
      unitPrice: price,
      lineTotal: roundMoney(cleanQty * price),
    };
  });

  const subtotal = roundMoney(invoiceItems.reduce((sum, i) => sum + i.lineTotal, 0));
  const discount = roundMoney(Math.min(subtotal, Math.max(0, input.discount)));
  const grandTotal = roundMoney(Math.max(0, subtotal - discount));

  const nextLamport = settings.lamportClock + 1;
  const invoice: Invoice = {
    id: invoiceId,
    invoiceNumber,
    customerId: input.customer?.id ?? null,
    customerName: input.customer?.name ?? 'Walk-in Customer',
    customerPhone: input.customer?.phone ?? '',
    subtotal,
    discount,
    grandTotal,
    notes: (input.notes ?? '').trim(),
    deviceId: settings.deviceId,
    deviceName: settings.deviceName,
    employeeName: settings.employeeName,
    lamport: nextLamport,
    createdAt: now,
    syncStatus: 'local',
  };

  const stockEvents: InventoryEvent[] = invoiceItems.map((it) => ({
    id: randomId('stk'),
    productId: it.productId,
    productName: it.productName,
    type: 'SALE',
    delta: -it.qty,
    reason: `Bill ${invoiceNumber}`,
    refInvoiceId: invoiceId,
    deviceId: settings.deviceId,
    employeeName: settings.employeeName,
    lamport: nextLamport,
    createdAt: now,
  }));

  const paid =
    input.paymentMode === 'CREDIT'
      ? roundMoney(Math.min(grandTotal, Math.max(0, input.amountPaidNow)))
      : roundMoney(Math.min(grandTotal, Math.max(0, input.amountPaidNow)));

  const payment: Payment | null =
    paid > 0
      ? {
          id: randomId('pay'),
          invoiceId,
          invoiceNumber,
          customerId: invoice.customerId,
          customerName: invoice.customerName,
          amount: paid,
          mode: input.paymentMode === 'CREDIT' ? 'CASH' : input.paymentMode,
          reference: (input.paymentReference ?? '').trim(),
          deviceId: settings.deviceId,
          deviceName: settings.deviceName,
          employeeName: settings.employeeName,
          lamport: nextLamport,
          createdAt: now,
          syncStatus: 'local',
        }
      : null;

  const { event } = await nextLamportAndEvent(settings, 'INVOICE_CREATE', invoice.id, {
    invoice,
    items: invoiceItems,
    stockEvents,
    payment,
  });

  const balanceDue = roundMoney(grandTotal - paid);
  const log: ActivityLog = {
    id: randomId('log'),
    type: 'INVOICE_CREATE',
    summary: `Bill ${invoiceNumber} for ${invoice.customerName} — ₹${grandTotal}${balanceDue > 0 ? ` (Due ₹${balanceDue})` : ' (Paid)'}`,
    entityId: invoice.id,
    amount: grandTotal,
    deviceId: settings.deviceId,
    deviceName: settings.deviceName,
    employeeName: settings.employeeName,
    syncStatus: 'local',
    createdAt: now,
  };

  await db.transaction(
    'rw',
    [
      db.settings,
      db.invoices,
      db.invoiceItems,
      db.inventoryEvents,
      db.payments,
      db.activityLogs,
      db.syncEvents,
      db.syncQueue,
      db.peerCheckpoints,
    ],
    async () => {
      await db.invoices.put(invoice);
      await db.invoiceItems.bulkPut(invoiceItems);
      await db.inventoryEvents.bulkPut(stockEvents);
      if (payment) await db.payments.put(payment);
      await db.activityLogs.put(log);
      await db.syncEvents.put(event);
      await db.syncQueue.put({
        eventId: event.id,
        lamport: event.lamport,
        createdAt: now,
        retries: 0,
        lastAttemptAt: null,
      });
      await db.settings.update('local', {
        lamportClock: nextLamport,
        lastInvoiceDate: dateKey,
        lastInvoiceSeq: nextSeq,
        updatedAt: now,
      });
      await db.peerCheckpoints.put({
        deviceId: settings.deviceId,
        lastLamport: nextLamport,
        updatedAt: now,
      });
    }
  );

  notifyListeners(event);
  return { invoice, items: invoiceItems, payment };
}

export async function recordPaymentAtomic(input: {
  invoice?: Invoice | null;
  customer?: Customer | null;
  amount: number;
  mode: Exclude<PaymentMode, 'CREDIT'>;
  reference?: string;
}): Promise<Payment> {
  const settings = await getSettingsOrThrow();
  const amount = roundMoney(input.amount);
  if (amount <= 0) throw new Error('Payment amount must be greater than zero.');

  const now = new Date().toISOString();
  const nextLamport = settings.lamportClock + 1;
  const payment: Payment = {
    id: randomId('pay'),
    invoiceId: input.invoice?.id ?? null,
    invoiceNumber: input.invoice?.invoiceNumber ?? 'Credit Settlement',
    customerId: input.invoice?.customerId ?? input.customer?.id ?? null,
    customerName: input.invoice?.customerName ?? input.customer?.name ?? 'Walk-in Customer',
    amount,
    mode: input.mode,
    reference: (input.reference ?? '').trim(),
    deviceId: settings.deviceId,
    deviceName: settings.deviceName,
    employeeName: settings.employeeName,
    lamport: nextLamport,
    createdAt: now,
    syncStatus: 'local',
  };

  const { event } = await nextLamportAndEvent(
    settings,
    'PAYMENT_CREATE',
    payment.id,
    payment as unknown as Record<string, unknown>
  );

  const log: ActivityLog = {
    id: randomId('log'),
    type: 'PAYMENT_CREATE',
    summary: `Received ₹${amount} (${payment.mode}) from ${payment.customerName}${input.invoice ? ` for ${input.invoice.invoiceNumber}` : ''}`,
    entityId: payment.id,
    amount,
    deviceId: settings.deviceId,
    deviceName: settings.deviceName,
    employeeName: settings.employeeName,
    syncStatus: 'local',
    createdAt: now,
  };

  await db.transaction(
    'rw',
    [db.settings, db.payments, db.activityLogs, db.syncEvents, db.syncQueue, db.peerCheckpoints],
    async () => {
      await db.payments.put(payment);
      await db.activityLogs.put(log);
      await db.syncEvents.put(event);
      await db.syncQueue.put({
        eventId: event.id,
        lamport: event.lamport,
        createdAt: now,
        retries: 0,
        lastAttemptAt: null,
      });
      await db.settings.update('local', { lamportClock: nextLamport, updatedAt: now });
      await db.peerCheckpoints.put({
        deviceId: settings.deviceId,
        lastLamport: nextLamport,
        updatedAt: now,
      });
    }
  );

  notifyListeners(event);
  return payment;
}

export async function authorizeDeviceAsAdmin(device: {
  id: string;
  name: string;
  deviceCode: string;
  employeeName: string;
  role: DeviceRole;
  publicKeyJwk: JsonWebKey;
  fingerprint: string;
}): Promise<DeviceRecord> {
  const settings = await getSettingsOrThrow();
  if (settings.role !== 'admin') throw new Error('Only the owner/admin device can authorize devices.');
  const now = new Date().toISOString();

  const record: DeviceRecord = {
    id: device.id,
    name: device.name,
    deviceCode: device.deviceCode,
    employeeName: device.employeeName,
    role: device.role,
    status: 'authorized',
    publicKeyJwk: device.publicKeyJwk,
    fingerprint: device.fingerprint,
    authorizedBy: settings.deviceId,
    authorizedAt: now,
    lastSeenAt: now,
    createdAt: now,
  };

  const { event, nextLamport } = await nextLamportAndEvent(
    settings,
    'DEVICE_AUTHORIZE',
    record.id,
    record as unknown as Record<string, unknown>
  );

  await db.transaction(
    'rw',
    [db.settings, db.devices, db.activityLogs, db.syncEvents, db.syncQueue, db.peerCheckpoints],
    async () => {
      await db.devices.put(record);
      await db.activityLogs.put({
        id: randomId('log'),
        type: 'DEVICE_AUTHORIZE',
        summary: `Authorized device "${record.name}" (${record.employeeName})`,
        entityId: record.id,
        deviceId: settings.deviceId,
        deviceName: settings.deviceName,
        employeeName: settings.employeeName,
        syncStatus: 'local',
        createdAt: now,
      });
      await db.syncEvents.put(event);
      await db.syncQueue.put({
        eventId: event.id,
        lamport: event.lamport,
        createdAt: now,
        retries: 0,
        lastAttemptAt: null,
      });
      await db.settings.update('local', { lamportClock: nextLamport, updatedAt: now });
      await db.peerCheckpoints.put({
        deviceId: settings.deviceId,
        lastLamport: nextLamport,
        updatedAt: now,
      });
    }
  );

  notifyListeners(event);
  return record;
}

export async function revokeDeviceAsAdmin(deviceId: string): Promise<void> {
  const settings = await getSettingsOrThrow();
  if (settings.role !== 'admin') throw new Error('Only the owner/admin device can revoke devices.');
  if (deviceId === settings.deviceId) throw new Error('Cannot revoke the current owner device.');

  const existing = await db.devices.get(deviceId);
  if (!existing) throw new Error('Device not found.');
  const now = new Date().toISOString();

  const updated: DeviceRecord = {
    ...existing,
    status: 'revoked',
    revokedAt: now,
  };

  const { event, nextLamport } = await nextLamportAndEvent(
    settings,
    'DEVICE_REVOKE',
    deviceId,
    { deviceId, revokedAt: now, revokedBy: settings.deviceId }
  );

  await db.transaction(
    'rw',
    [db.settings, db.devices, db.activityLogs, db.syncEvents, db.syncQueue, db.peerCheckpoints],
    async () => {
      await db.devices.put(updated);
      await db.activityLogs.put({
        id: randomId('log'),
        type: 'DEVICE_REVOKE',
        summary: `Revoked device "${existing.name}"`,
        entityId: deviceId,
        deviceId: settings.deviceId,
        deviceName: settings.deviceName,
        employeeName: settings.employeeName,
        syncStatus: 'local',
        createdAt: now,
      });
      await db.syncEvents.put(event);
      await db.syncQueue.put({
        eventId: event.id,
        lamport: event.lamport,
        createdAt: now,
        retries: 0,
        lastAttemptAt: null,
      });
      await db.settings.update('local', { lamportClock: nextLamport, updatedAt: now });
      await db.peerCheckpoints.put({
        deviceId: settings.deviceId,
        lastLamport: nextLamport,
        updatedAt: now,
      });
    }
  );

  notifyListeners(event);
}

export async function applyIncomingSyncEvent(
  rawEvent: unknown
): Promise<{ status: 'applied' | 'duplicate' | 'conflict' | 'rejected'; reason?: string }> {
  const parsed = syncEventSchema.safeParse(rawEvent);
  if (!parsed.success) {
    return { status: 'rejected', reason: 'Invalid event schema' };
  }
  const event = parsed.data as SyncEvent;

  const settings = await db.settings.get('local');
  if (!settings) return { status: 'rejected', reason: 'Local store not initialized' };

  if (event.storeId !== settings.storeId) {
    return { status: 'rejected', reason: 'Store ID mismatch' };
  }

  // Idempotent duplicate check
  const already = await db.syncEvents.get(event.id);
  if (already) {
    return { status: 'duplicate' };
  }

  // Verify sender device is authorized and not revoked
  const sender = await db.devices.get(event.deviceId);
  if (!sender || sender.status !== 'authorized') {
    return { status: 'rejected', reason: 'Sender device is not authorized or has been revoked' };
  }

  // Verify ECDSA signature
  const validSig = await verifySyncEventSignature(event, sender.publicKeyJwk);
  if (!validSig) {
    return { status: 'rejected', reason: 'Invalid cryptographic signature' };
  }

  const now = new Date().toISOString();
  const nextLamport = Math.max(settings.lamportClock, event.lamport) + 1;
  let outcome: 'applied' | 'conflict' = 'applied';

  await db.transaction(
    'rw',
    [
      db.settings,
      db.devices,
      db.products,
      db.customers,
      db.invoices,
      db.invoiceItems,
      db.payments,
      db.inventoryEvents,
      db.activityLogs,
      db.syncEvents,
      db.conflicts,
      db.peerCheckpoints,
    ],
    async () => {
      switch (event.type) {
        case 'PRODUCT_UPSERT': {
          const remote = event.payload as unknown as Product;
          const local = await db.products.get(remote.id);
          if (
            local &&
            event.baseVersion !== undefined &&
            local.version !== event.baseVersion &&
            local.updatedByDeviceId !== event.deviceId
          ) {
            // Concurrent modification conflict detected
            const conflict: ConflictRecord = {
              id: randomId('cnf'),
              entityType: 'product',
              entityId: remote.id,
              entityLabel: remote.name,
              localVersion: local as unknown as Record<string, unknown>,
              remoteVersion: remote as unknown as Record<string, unknown>,
              remoteDeviceId: event.deviceId,
              remoteDeviceName: event.deviceName,
              remoteEventId: event.id,
              remoteLamport: event.lamport,
              detectedAt: now,
              resolved: false,
            };
            await db.conflicts.put(conflict);
            outcome = 'conflict';
          } else {
            await db.products.put({ ...remote, version: Math.max(local?.version ?? 0, remote.version) });
          }
          await db.activityLogs.put({
            id: randomId('log'),
            type: 'SYNC_PRODUCT',
            summary: `${event.employeeName} updated product "${remote.name}"${outcome === 'conflict' ? ' (CONFLICT)' : ''}`,
            entityId: remote.id,
            deviceId: event.deviceId,
            deviceName: event.deviceName,
            employeeName: event.employeeName,
            syncStatus: 'synced',
            createdAt: event.timestamp,
          });
          break;
        }
        case 'CUSTOMER_UPSERT': {
          const remote = event.payload as unknown as Customer;
          const local = await db.customers.get(remote.id);
          if (
            local &&
            event.baseVersion !== undefined &&
            local.version !== event.baseVersion &&
            local.updatedByDeviceId !== event.deviceId
          ) {
            const conflict: ConflictRecord = {
              id: randomId('cnf'),
              entityType: 'customer',
              entityId: remote.id,
              entityLabel: remote.name,
              localVersion: local as unknown as Record<string, unknown>,
              remoteVersion: remote as unknown as Record<string, unknown>,
              remoteDeviceId: event.deviceId,
              remoteDeviceName: event.deviceName,
              remoteEventId: event.id,
              remoteLamport: event.lamport,
              detectedAt: now,
              resolved: false,
            };
            await db.conflicts.put(conflict);
            outcome = 'conflict';
          } else {
            await db.customers.put({ ...remote, version: Math.max(local?.version ?? 0, remote.version) });
          }
          await db.activityLogs.put({
            id: randomId('log'),
            type: 'SYNC_CUSTOMER',
            summary: `${event.employeeName} updated customer "${remote.name}"${outcome === 'conflict' ? ' (CONFLICT)' : ''}`,
            entityId: remote.id,
            deviceId: event.deviceId,
            deviceName: event.deviceName,
            employeeName: event.employeeName,
            syncStatus: 'synced',
            createdAt: event.timestamp,
          });
          break;
        }
        case 'INVOICE_CREATE': {
          const p = event.payload as {
            invoice: Invoice;
            items: InvoiceItem[];
            stockEvents: InventoryEvent[];
            payment: Payment | null;
          };
          // Append-only: never overwrite existing invoice
          const existingInv = await db.invoices.get(p.invoice.id);
          if (!existingInv) {
            await db.invoices.put({ ...p.invoice, syncStatus: 'synced' });
            if (Array.isArray(p.items)) await db.invoiceItems.bulkPut(p.items);
            if (Array.isArray(p.stockEvents)) {
              for (const se of p.stockEvents) {
                if (!(await db.inventoryEvents.get(se.id))) {
                  await db.inventoryEvents.put(se);
                }
              }
            }
            if (p.payment && !(await db.payments.get(p.payment.id))) {
              await db.payments.put({ ...p.payment, syncStatus: 'synced' });
            }
            await db.activityLogs.put({
              id: randomId('log'),
              type: 'INVOICE_CREATE',
              summary: `Bill ${p.invoice.invoiceNumber} for ${p.invoice.customerName} — ₹${p.invoice.grandTotal}`,
              entityId: p.invoice.id,
              amount: p.invoice.grandTotal,
              deviceId: event.deviceId,
              deviceName: event.deviceName,
              employeeName: event.employeeName,
              syncStatus: 'synced',
              createdAt: p.invoice.createdAt,
            });
          }
          break;
        }
        case 'PAYMENT_CREATE': {
          const pay = event.payload as unknown as Payment;
          if (!(await db.payments.get(pay.id))) {
            await db.payments.put({ ...pay, syncStatus: 'synced' });
            await db.activityLogs.put({
              id: randomId('log'),
              type: 'PAYMENT_CREATE',
              summary: `Received ₹${pay.amount} (${pay.mode}) from ${pay.customerName}`,
              entityId: pay.id,
              amount: pay.amount,
              deviceId: event.deviceId,
              deviceName: event.deviceName,
              employeeName: event.employeeName,
              syncStatus: 'synced',
              createdAt: pay.createdAt,
            });
          }
          break;
        }
        case 'INVENTORY_EVENT': {
          const se = event.payload as unknown as InventoryEvent;
          if (!(await db.inventoryEvents.get(se.id))) {
            await db.inventoryEvents.put(se);
            await db.activityLogs.put({
              id: randomId('log'),
              type: 'STOCK_' + se.type,
              summary: `${se.type} ${se.delta > 0 ? '+' : ''}${se.delta} of "${se.productName}"`,
              entityId: se.productId,
              deviceId: event.deviceId,
              deviceName: event.deviceName,
              employeeName: event.employeeName,
              syncStatus: 'synced',
              createdAt: se.createdAt,
            });
          }
          break;
        }
        case 'DEVICE_AUTHORIZE': {
          if (sender.role === 'admin') {
            const dev = event.payload as unknown as DeviceRecord;
            await db.devices.put(dev);
          }
          break;
        }
        case 'DEVICE_REVOKE': {
          if (sender.role === 'admin') {
            const { deviceId, revokedAt } = event.payload as { deviceId: string; revokedAt: string };
            const target = await db.devices.get(deviceId);
            if (target) {
              await db.devices.put({ ...target, status: 'revoked', revokedAt });
            }
          }
          break;
        }
        default:
          break;
      }

      await db.syncEvents.put(event);
      const prevCp = await db.peerCheckpoints.get(event.deviceId);
      await db.peerCheckpoints.put({
        deviceId: event.deviceId,
        lastLamport: Math.max(prevCp?.lastLamport ?? 0, event.lamport),
        updatedAt: now,
      });
      await db.settings.update('local', { lamportClock: nextLamport });
    }
  );

  return { status: outcome };
}

export async function getDeltaEvents(
  knownCheckpoints: Record<string, number>
): Promise<SyncEvent[]> {
  const all = await db.syncEvents.orderBy('lamport').toArray();
  return all.filter((ev) => ev.lamport > (knownCheckpoints[ev.deviceId] ?? 0));
}

export async function getCheckpointMap(): Promise<Record<string, number>> {
  const cps = await db.peerCheckpoints.toArray();
  const map: Record<string, number> = {};
  for (const cp of cps) {
    map[cp.deviceId] = cp.lastLamport;
  }
  return map;
}

export async function markEventsSynced(eventIds: string[]): Promise<void> {
  if (eventIds.length === 0) return;
  await db.transaction('rw', [db.syncQueue, db.syncEvents, db.invoices, db.payments, db.activityLogs], async () => {
    for (const id of eventIds) {
      await db.syncQueue.delete(id);
      const ev = await db.syncEvents.get(id);
      if (ev?.type === 'INVOICE_CREATE') {
        await db.invoices.update(ev.entityId, { syncStatus: 'synced' });
      } else if (ev?.type === 'PAYMENT_CREATE') {
        await db.payments.update(ev.entityId, { syncStatus: 'synced' });
      }
    }
  });
}

export async function resolveConflict(
  conflictId: string,
  choice: 'keep_local' | 'keep_remote'
): Promise<void> {
  const conflict = await db.conflicts.get(conflictId);
  if (!conflict || conflict.resolved) return;

  const settings = await getSettingsOrThrow();
  const now = new Date().toISOString();

  if (choice === 'keep_remote') {
    if (conflict.entityType === 'product') {
      const remote = conflict.remoteVersion as unknown as Product;
      await db.products.put({ ...remote, version: Math.max(settings.lamportClock + 1, remote.version), updatedAt: now });
    } else {
      const remote = conflict.remoteVersion as unknown as Customer;
      await db.customers.put({ ...remote, version: Math.max(settings.lamportClock + 1, remote.version), updatedAt: now });
    }
  } else {
    // Re-publish local version as a fresh event so peers converge
    if (conflict.entityType === 'product') {
      const local = conflict.localVersion as unknown as Product;
      await recordProductUpsert(local);
    } else {
      const local = conflict.localVersion as unknown as Customer;
      await recordCustomerUpsert(local);
    }
  }

  await db.conflicts.update(conflictId, {
    resolved: true,
    resolution: choice,
    resolvedAt: now,
  });
}
