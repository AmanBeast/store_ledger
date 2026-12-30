import Dexie, { type Table } from 'dexie';
import type {
  ActivityLog,
  ConflictRecord,
  Customer,
  CustomerWithBalance,
  DeviceRecord,
  InventoryEvent,
  Invoice,
  InvoiceItem,
  InvoiceStatus,
  InvoiceWithDetails,
  Payment,
  PeerCheckpoint,
  Product,
  ProductWithStock,
  StoreSettings,
  SyncEvent,
  SyncQueueItem,
} from './types';
import { roundMoney } from './format';

export class StoreLedgerDB extends Dexie {
  settings!: Table<StoreSettings, string>;
  devices!: Table<DeviceRecord, string>;
  products!: Table<Product, string>;
  customers!: Table<Customer, string>;
  invoices!: Table<Invoice, string>;
  invoiceItems!: Table<InvoiceItem, string>;
  payments!: Table<Payment, string>;
  inventoryEvents!: Table<InventoryEvent, string>;
  activityLogs!: Table<ActivityLog, string>;
  syncEvents!: Table<SyncEvent, string>;
  syncQueue!: Table<SyncQueueItem, string>;
  conflicts!: Table<ConflictRecord, string>;
  peerCheckpoints!: Table<PeerCheckpoint, string>;

  constructor() {
    super('StoreLedgerDB');
    this.version(1).stores({
      settings: 'id',
      devices: 'id, status, role, fingerprint, name',
      products: 'id, name, sku, barcode, category, active, updatedAt',
      customers: 'id, name, phone, updatedAt',
      invoices: 'id, invoiceNumber, customerId, customerName, deviceId, createdAt, syncStatus',
      invoiceItems: 'id, invoiceId, productId',
      payments: 'id, invoiceId, customerId, mode, deviceId, createdAt, syncStatus',
      inventoryEvents: 'id, productId, type, refInvoiceId, deviceId, createdAt',
      activityLogs: 'id, type, entityId, deviceId, syncStatus, createdAt',
      syncEvents: 'id, type, entityId, deviceId, lamport, timestamp',
      syncQueue: 'eventId, lamport, createdAt',
      conflicts: 'id, entityType, entityId, resolved, detectedAt',
      peerCheckpoints: 'deviceId, lastLamport',
    });
  }
}

export const db = new StoreLedgerDB();

export function computeStockMap(events: InventoryEvent[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const ev of events) {
    map.set(ev.productId, roundMoney((map.get(ev.productId) ?? 0) + ev.delta));
  }
  return map;
}

export function attachStock(products: Product[], events: InventoryEvent[]): ProductWithStock[] {
  const stockMap = computeStockMap(events);
  return products.map((p) => ({
    ...p,
    stock: stockMap.get(p.id) ?? 0,
  }));
}

export function computeCustomerBalances(
  customers: Customer[],
  invoices: Invoice[],
  payments: Payment[]
): CustomerWithBalance[] {
  const billedMap = new Map<string, number>();
  const countMap = new Map<string, number>();
  const paidMap = new Map<string, number>();

  for (const inv of invoices) {
    if (!inv.customerId) continue;
    billedMap.set(inv.customerId, roundMoney((billedMap.get(inv.customerId) ?? 0) + inv.grandTotal));
    countMap.set(inv.customerId, (countMap.get(inv.customerId) ?? 0) + 1);
  }

  for (const pay of payments) {
    if (!pay.customerId) continue;
    paidMap.set(pay.customerId, roundMoney((paidMap.get(pay.customerId) ?? 0) + pay.amount));
  }

  return customers.map((c) => {
    const totalBilled = billedMap.get(c.id) ?? 0;
    const totalPaid = paidMap.get(c.id) ?? 0;
    return {
      ...c,
      totalBilled,
      totalPaid,
      balance: roundMoney(totalBilled - totalPaid),
      invoiceCount: countMap.get(c.id) ?? 0,
    };
  });
}

export function buildInvoiceDetails(
  invoices: Invoice[],
  items: InvoiceItem[],
  payments: Payment[]
): InvoiceWithDetails[] {
  const itemsByInv = new Map<string, InvoiceItem[]>();
  for (const item of items) {
    const list = itemsByInv.get(item.invoiceId);
    if (list) list.push(item);
    else itemsByInv.set(item.invoiceId, [item]);
  }

  const paidByInv = new Map<string, number>();
  const modesByInv = new Map<string, Set<string>>();
  for (const pay of payments) {
    if (!pay.invoiceId) continue;
    paidByInv.set(pay.invoiceId, roundMoney((paidByInv.get(pay.invoiceId) ?? 0) + pay.amount));
    const set = modesByInv.get(pay.invoiceId) ?? new Set<string>();
    set.add(pay.mode);
    modesByInv.set(pay.invoiceId, set);
  }

  return invoices.map((inv) => {
    const paidAmount = paidByInv.get(inv.id) ?? 0;
    const balanceDue = roundMoney(Math.max(0, inv.grandTotal - paidAmount));
    let status: InvoiceStatus = 'UNPAID';
    if (paidAmount >= inv.grandTotal && inv.grandTotal >= 0) {
      status = 'PAID';
    } else if (paidAmount > 0) {
      status = 'PARTIAL';
    }
    const modeSet = modesByInv.get(inv.id);
    const paymentModes = modeSet && modeSet.size > 0 ? Array.from(modeSet) : ['CREDIT'];
    return {
      ...inv,
      items: itemsByInv.get(inv.id) ?? [],
      paidAmount,
      balanceDue,
      status,
      paymentModes,
    };
  });
}
