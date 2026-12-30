import { db } from './db';
import {
  decryptWithPassphrase,
  encryptWithPassphrase,
  sha256Hex,
  type EncryptedEnvelope,
} from './crypto';
import { downloadFile } from './format';

export interface BackupPayload {
  app: 'StoreLedger';
  schemaVersion: 1;
  storeId: string;
  storeName: string;
  exportedAt: string;
  counts: {
    products: number;
    customers: number;
    invoices: number;
    payments: number;
    inventoryEvents: number;
    syncEvents: number;
  };
  data: {
    settings: unknown[];
    devices: unknown[];
    products: unknown[];
    customers: unknown[];
    invoices: unknown[];
    invoiceItems: unknown[];
    payments: unknown[];
    inventoryEvents: unknown[];
    activityLogs: unknown[];
    syncEvents: unknown[];
    syncQueue: unknown[];
    conflicts: unknown[];
    peerCheckpoints: unknown[];
  };
}

export interface EncryptedBackupFile {
  format: 'STORELEDGER_ENCRYPTED_BACKUP';
  version: 1;
  storeName: string;
  createdAt: string;
  checksum: string;
  envelope: EncryptedEnvelope;
}

export async function createEncryptedBackup(passphrase: string): Promise<EncryptedBackupFile> {
  if (!passphrase || passphrase.length < 4) {
    throw new Error('Passphrase must be at least 4 characters.');
  }

  const settings = await db.settings.get('local');
  if (!settings) throw new Error('Store is not initialized.');

  const [
    settingsAll,
    devices,
    products,
    customers,
    invoices,
    invoiceItems,
    payments,
    inventoryEvents,
    activityLogs,
    syncEvents,
    syncQueue,
    conflicts,
    peerCheckpoints,
  ] = await Promise.all([
    db.settings.toArray(),
    db.devices.toArray(),
    db.products.toArray(),
    db.customers.toArray(),
    db.invoices.toArray(),
    db.invoiceItems.toArray(),
    db.payments.toArray(),
    db.inventoryEvents.toArray(),
    db.activityLogs.toArray(),
    db.syncEvents.toArray(),
    db.syncQueue.toArray(),
    db.conflicts.toArray(),
    db.peerCheckpoints.toArray(),
  ]);

  const payload: BackupPayload = {
    app: 'StoreLedger',
    schemaVersion: 1,
    storeId: settings.storeId,
    storeName: settings.storeName,
    exportedAt: new Date().toISOString(),
    counts: {
      products: products.length,
      customers: customers.length,
      invoices: invoices.length,
      payments: payments.length,
      inventoryEvents: inventoryEvents.length,
      syncEvents: syncEvents.length,
    },
    data: {
      settings: settingsAll,
      devices,
      products,
      customers,
      invoices,
      invoiceItems,
      payments,
      inventoryEvents,
      activityLogs,
      syncEvents,
      syncQueue,
      conflicts,
      peerCheckpoints,
    },
  };

  const json = JSON.stringify(payload);
  const checksum = await sha256Hex(json);
  const envelope = await encryptWithPassphrase(json, passphrase);

  const file: EncryptedBackupFile = {
    format: 'STORELEDGER_ENCRYPTED_BACKUP',
    version: 1,
    storeName: settings.storeName,
    createdAt: payload.exportedAt,
    checksum,
    envelope,
  };

  await db.settings.update('local', { lastBackupAt: payload.exportedAt });

  const safeName = settings.storeName.replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase() || 'store';
  const dateStamp = payload.exportedAt.slice(0, 10);
  downloadFile(`${safeName}-backup-${dateStamp}.storeledger.json`, JSON.stringify(file, null, 2));

  return file;
}

export async function decryptBackupFile(
  fileContent: string,
  passphrase: string
): Promise<BackupPayload> {
  const parsed = JSON.parse(fileContent) as EncryptedBackupFile;
  if (parsed.format !== 'STORELEDGER_ENCRYPTED_BACKUP' || !parsed.envelope) {
    throw new Error('Invalid StoreLedger backup file.');
  }
  const plaintext = await decryptWithPassphrase(parsed.envelope, passphrase);
  const hash = await sha256Hex(plaintext);
  if (hash !== parsed.checksum) {
    throw new Error('Backup integrity checksum mismatch.');
  }
  const payload = JSON.parse(plaintext) as BackupPayload;
  if (payload.app !== 'StoreLedger' || !payload.data) {
    throw new Error('Corrupted backup contents.');
  }
  return payload;
}

export async function restoreBackupPayload(payload: BackupPayload): Promise<void> {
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
      db.syncQueue,
      db.conflicts,
      db.peerCheckpoints,
    ],
    async () => {
      await Promise.all([
        db.settings.clear(),
        db.devices.clear(),
        db.products.clear(),
        db.customers.clear(),
        db.invoices.clear(),
        db.invoiceItems.clear(),
        db.payments.clear(),
        db.inventoryEvents.clear(),
        db.activityLogs.clear(),
        db.syncEvents.clear(),
        db.syncQueue.clear(),
        db.conflicts.clear(),
        db.peerCheckpoints.clear(),
      ]);

      const d = payload.data;
      if (d.settings.length) await db.settings.bulkPut(d.settings as never[]);
      if (d.devices.length) await db.devices.bulkPut(d.devices as never[]);
      if (d.products.length) await db.products.bulkPut(d.products as never[]);
      if (d.customers.length) await db.customers.bulkPut(d.customers as never[]);
      if (d.invoices.length) await db.invoices.bulkPut(d.invoices as never[]);
      if (d.invoiceItems.length) await db.invoiceItems.bulkPut(d.invoiceItems as never[]);
      if (d.payments.length) await db.payments.bulkPut(d.payments as never[]);
      if (d.inventoryEvents.length) await db.inventoryEvents.bulkPut(d.inventoryEvents as never[]);
      if (d.activityLogs.length) await db.activityLogs.bulkPut(d.activityLogs as never[]);
      if (d.syncEvents.length) await db.syncEvents.bulkPut(d.syncEvents as never[]);
      if (d.syncQueue.length) await db.syncQueue.bulkPut(d.syncQueue as never[]);
      if (d.conflicts.length) await db.conflicts.bulkPut(d.conflicts as never[]);
      if (d.peerCheckpoints.length) await db.peerCheckpoints.bulkPut(d.peerCheckpoints as never[]);
    }
  );
}
