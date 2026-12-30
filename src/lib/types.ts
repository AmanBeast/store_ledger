export type DeviceRole = 'admin' | 'cashier';

export type DeviceStatus = 'authorized' | 'pending' | 'revoked';

export type ConnectionState = 'online' | 'offline' | 'synchronizing' | 'failed';

export type PaymentMode = 'CASH' | 'UPI' | 'CARD' | 'CREDIT';

export type InvoiceStatus = 'PAID' | 'PARTIAL' | 'UNPAID';

export type StockEventType =
  | 'OPENING'
  | 'SALE'
  | 'PURCHASE'
  | 'RETURN'
  | 'DAMAGE'
  | 'ADJUSTMENT';

export type SyncEventType =
  | 'PRODUCT_UPSERT'
  | 'CUSTOMER_UPSERT'
  | 'INVOICE_CREATE'
  | 'PAYMENT_CREATE'
  | 'INVENTORY_EVENT'
  | 'DEVICE_AUTHORIZE'
  | 'DEVICE_REVOKE'
  | 'SETTINGS_UPDATE';

export interface StoreSettings {
  id: 'local';
  storeId: string;
  storeName: string;
  storePhone: string;
  storeAddress: string;
  upiId: string;
  deviceId: string;
  deviceName: string;
  deviceCode: string; // Short 2-4 char code used for collision-safe invoice numbers
  employeeName: string;
  role: DeviceRole;
  publicKeyJwk: JsonWebKey;
  privateKeyJwk: JsonWebKey;
  fingerprint: string;
  lamportClock: number;
  lastInvoiceDate: string; // YYYYMMDD
  lastInvoiceSeq: number;
  lastBackupAt: string | null;
  backupReminderDays: number;
  optionalStunServer: string; // Optional STUN URL; empty = pure LAN Wi-Fi
  createdAt: string;
  updatedAt: string;
  initialized: boolean;
}

export interface DeviceRecord {
  id: string;
  name: string;
  deviceCode: string;
  employeeName: string;
  role: DeviceRole;
  status: DeviceStatus;
  publicKeyJwk: JsonWebKey;
  fingerprint: string;
  authorizedBy?: string;
  authorizedAt?: string;
  revokedAt?: string;
  lastSeenAt?: string;
  lastSyncAt?: string;
  createdAt: string;
}

export interface Product {
  id: string;
  name: string;
  sku: string;
  barcode: string;
  category: string;
  unit: string; // pcs, kg, g, L, ml, pkt, box
  price: number; // selling price in INR
  costPrice: number;
  lowStockThreshold: number;
  active: boolean;
  version: number; // logical version (lamport of last accepted edit)
  updatedByDeviceId: string;
  updatedAt: string;
  createdAt: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  address: string;
  notes: string;
  version: number;
  updatedByDeviceId: string;
  updatedAt: string;
  createdAt: string;
}

export interface Invoice {
  id: string; // Unique transaction ID
  invoiceNumber: string; // INV-<code>-<YYYYMMDD>-<seq>
  customerId: string | null; // null = Walk-in
  customerName: string;
  customerPhone: string;
  subtotal: number;
  discount: number;
  grandTotal: number;
  notes: string;
  deviceId: string;
  deviceName: string;
  employeeName: string;
  lamport: number;
  createdAt: string;
  syncStatus: 'local' | 'synced';
}

export interface InvoiceItem {
  id: string;
  invoiceId: string;
  productId: string;
  productName: string;
  unit: string;
  qty: number;
  unitPrice: number;
  lineTotal: number;
}

export interface Payment {
  id: string; // Unique payment ID (append-only)
  invoiceId: string | null; // null = general credit settlement
  invoiceNumber: string;
  customerId: string | null;
  customerName: string;
  amount: number;
  mode: Exclude<PaymentMode, 'CREDIT'>;
  reference: string; // UPI ref / note
  deviceId: string;
  deviceName: string;
  employeeName: string;
  lamport: number;
  createdAt: string;
  syncStatus: 'local' | 'synced';
}

export interface InventoryEvent {
  id: string; // Append-only stock event ID
  productId: string;
  productName: string;
  type: StockEventType;
  delta: number; // positive adds stock, negative removes stock
  reason: string;
  refInvoiceId?: string;
  deviceId: string;
  employeeName: string;
  lamport: number;
  createdAt: string;
}

export interface ActivityLog {
  id: string;
  type: string;
  summary: string;
  entityId?: string;
  amount?: number;
  deviceId: string;
  deviceName: string;
  employeeName: string;
  syncStatus: 'local' | 'synced';
  createdAt: string;
}

export interface SyncEvent<T = Record<string, unknown>> {
  id: string; // evt_<deviceId>_<lamport>_<rand>
  type: SyncEventType;
  entityId: string;
  storeId: string;
  deviceId: string;
  deviceName: string;
  employeeName: string;
  lamport: number;
  baseVersion?: number;
  timestamp: string;
  payload: T;
  signature: string; // Base64 ECDSA P-256 signature over canonical event body
}

export interface SyncQueueItem {
  eventId: string;
  lamport: number;
  createdAt: string;
  retries: number;
  lastAttemptAt: string | null;
}

export interface PeerCheckpoint {
  deviceId: string; // Sender device whose events we have received
  lastLamport: number;
  updatedAt: string;
}

export interface ConflictRecord {
  id: string;
  entityType: 'product' | 'customer';
  entityId: string;
  entityLabel: string;
  localVersion: Record<string, unknown>;
  remoteVersion: Record<string, unknown>;
  remoteDeviceId: string;
  remoteDeviceName: string;
  remoteEventId: string;
  remoteLamport: number;
  detectedAt: string;
  resolved: boolean;
  resolution?: 'keep_local' | 'keep_remote';
  resolvedAt?: string;
}

export interface ProductWithStock extends Product {
  stock: number;
}

export interface CustomerWithBalance extends Customer {
  totalBilled: number;
  totalPaid: number;
  balance: number; // > 0 means customer owes store
  invoiceCount: number;
}

export interface InvoiceWithDetails extends Invoice {
  items: InvoiceItem[];
  paidAmount: number;
  balanceDue: number;
  status: InvoiceStatus;
  paymentModes: string[];
}

export interface PairingOfferPayload {
  kind: 'OFFER';
  storeId: string;
  storeName: string;
  fromDevice: {
    id: string;
    name: string;
    deviceCode: string;
    employeeName: string;
    role: DeviceRole;
    publicKeyJwk: JsonWebKey;
    fingerprint: string;
  };
  sdp: RTCSessionDescriptionInit;
  createdAt: string;
}

export interface PairingAnswerPayload {
  kind: 'ANSWER';
  storeId: string;
  fromDevice: {
    id: string;
    name: string;
    deviceCode: string;
    employeeName: string;
    role: DeviceRole;
    publicKeyJwk: JsonWebKey;
    fingerprint: string;
  };
  sdp: RTCSessionDescriptionInit;
  createdAt: string;
}

export type ActiveTab = 'bill' | 'dashboard' | 'ledger' | 'stock' | 'sync';
