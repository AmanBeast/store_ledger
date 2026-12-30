'use client';

import { useState } from 'react';
import { ShieldCheck, Smartphone, Store, Upload } from 'lucide-react';
import { generateDeviceKeyPair } from '@/lib/crypto';
import { generateDeviceCode, randomId } from '@/lib/clock';
import { db } from '@/lib/db';
import { seedIndianGeneralStoreDemoData } from '@/lib/seed';
import { decryptBackupFile, restoreBackupPayload } from '@/lib/backup';
import type { DeviceRecord, DeviceRole, StoreSettings } from '@/lib/types';

export function Onboarding({ onComplete }: { onComplete: () => void }) {
  const [mode, setMode] = useState<'create' | 'join' | 'restore'>('create');
  const [storeName, setStoreName] = useState('Shree Ganesh General Store');
  const [storePhone, setStorePhone] = useState('');
  const [storeAddress, setStoreAddress] = useState('');
  const [upiId, setUpiId] = useState('');
  const [deviceName, setDeviceName] = useState('Owner Phone');
  const [employeeName, setEmployeeName] = useState('Owner');
  const [loadDemo, setLoadDemo] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Restore fields
  const [backupFile, setBackupFile] = useState<string>('');
  const [passphrase, setPassphrase] = useState('');

  const handleSetup = async (role: DeviceRole) => {
    setError('');
    if (!storeName.trim()) return setError('Please enter the store name.');
    if (!deviceName.trim() || !employeeName.trim()) {
      return setError('Please enter device name and employee name.');
    }
    setBusy(true);
    try {
      const { publicKeyJwk, privateKeyJwk, fingerprint } = await generateDeviceKeyPair();
      const now = new Date().toISOString();
      const deviceId = randomId('dev');
      const deviceCode = generateDeviceCode(deviceName);
      const storeId = randomId('str');

      const settings: StoreSettings = {
        id: 'local',
        storeId,
        storeName: storeName.trim(),
        storePhone: storePhone.trim(),
        storeAddress: storeAddress.trim(),
        upiId: upiId.trim(),
        deviceId,
        deviceName: deviceName.trim(),
        deviceCode,
        employeeName: employeeName.trim(),
        role,
        publicKeyJwk,
        privateKeyJwk,
        fingerprint,
        lamportClock: 0,
        lastInvoiceDate: '',
        lastInvoiceSeq: 0,
        lastBackupAt: null,
        backupReminderDays: 1,
        optionalStunServer: '',
        createdAt: now,
        updatedAt: now,
        initialized: true,
      };

      const selfDevice: DeviceRecord = {
        id: deviceId,
        name: deviceName.trim(),
        deviceCode,
        employeeName: employeeName.trim(),
        role,
        status: 'authorized',
        publicKeyJwk,
        fingerprint,
        authorizedBy: deviceId,
        authorizedAt: now,
        lastSeenAt: now,
        createdAt: now,
      };

      await db.transaction('rw', [db.settings, db.devices], async () => {
        await db.settings.put(settings);
        await db.devices.put(selfDevice);
      });

      if (role === 'admin' && loadDemo) {
        await seedIndianGeneralStoreDemoData();
      }

      onComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to initialize device.');
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = async () => {
    setError('');
    if (!backupFile) return setError('Select a .storeledger.json backup file first.');
    if (!passphrase) return setError('Enter the backup passphrase.');
    setBusy(true);
    try {
      const payload = await decryptBackupFile(backupFile, passphrase);
      await restoreBackupPayload(payload);
      onComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to decrypt or restore backup.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-teal-700 via-teal-700 to-slate-100 px-4 py-8">
      <div className="mx-auto max-w-md">
        <div className="mb-6 text-center text-white">
          <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-2xl bg-white/15 backdrop-blur">
            <Store className="h-9 w-9 text-white" />
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight">StoreLedger</h1>
          <p className="mt-1 text-sm text-teal-100">
            Offline-First · LAN P2P Billing · Zero Cloud Cost
          </p>
        </div>

        <div className="rounded-3xl bg-white p-5 shadow-xl">
          <div className="mb-5 grid grid-cols-3 gap-1.5 rounded-2xl bg-slate-100 p-1 text-xs font-semibold">
            <button
              onClick={() => {
                setMode('create');
                setDeviceName('Owner Phone');
                setEmployeeName('Owner');
              }}
              className={`rounded-xl py-2.5 transition ${
                mode === 'create' ? 'bg-white text-teal-800 shadow-sm' : 'text-slate-600'
              }`}
            >
              Owner Setup
            </button>
            <button
              onClick={() => {
                setMode('join');
                setDeviceName('Cashier Phone');
                setEmployeeName('Cashier');
              }}
              className={`rounded-xl py-2.5 transition ${
                mode === 'join' ? 'bg-white text-teal-800 shadow-sm' : 'text-slate-600'
              }`}
            >
              Cashier Device
            </button>
            <button
              onClick={() => setMode('restore')}
              className={`rounded-xl py-2.5 transition ${
                mode === 'restore' ? 'bg-white text-teal-800 shadow-sm' : 'text-slate-600'
              }`}
            >
              Restore
            </button>
          </div>

          {error && (
            <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}

          {mode === 'restore' ? (
            <div className="space-y-4">
              <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-4 text-center">
                <Upload className="mx-auto mb-2 h-6 w-6 text-slate-500" />
                <p className="mb-2 text-xs text-slate-600">
                  Choose an encrypted <code>.storeledger.json</code> backup file
                </p>
                <input
                  type="file"
                  accept=".json"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (file) setBackupFile(await file.text());
                  }}
                  className="mx-auto block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-teal-50 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-teal-700"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Backup Passphrase
                </label>
                <input
                  type="password"
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  placeholder="Enter encryption passphrase"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>
              <button
                onClick={handleRestore}
                disabled={busy}
                className="w-full rounded-xl bg-teal-700 py-3.5 text-sm font-bold text-white shadow-sm disabled:opacity-50"
              >
                {busy ? 'Decrypting & Restoring...' : 'Restore Store Backup'}
              </button>
            </div>
          ) : (
            <div className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Store Name *
                </label>
                <input
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  placeholder="e.g. Sharma Kirana Store"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Device Name *
                  </label>
                  <input
                    value={deviceName}
                    onChange={(e) => setDeviceName(e.target.value)}
                    placeholder="Owner Phone"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Your Name *
                  </label>
                  <input
                    value={employeeName}
                    onChange={(e) => setEmployeeName(e.target.value)}
                    placeholder="Rajesh"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>

              {mode === 'create' ? (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Store Phone
                      </label>
                      <input
                        value={storePhone}
                        onChange={(e) => setStorePhone(e.target.value)}
                        placeholder="98XXXXXXXX"
                        className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        UPI ID (optional)
                      </label>
                      <input
                        value={upiId}
                        onChange={(e) => setUpiId(e.target.value)}
                        placeholder="store@upi"
                        className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Address (optional)
                    </label>
                    <input
                      value={storeAddress}
                      onChange={(e) => setStoreAddress(e.target.value)}
                      placeholder="Main Market, Near Temple"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-teal-600 focus:outline-none"
                    />
                  </div>

                  <label className="flex cursor-pointer items-center gap-2.5 rounded-xl bg-teal-50 px-3 py-2.5 text-xs text-teal-900">
                    <input
                      type="checkbox"
                      checked={loadDemo}
                      onChange={(e) => setLoadDemo(e.target.checked)}
                      className="h-4 w-4 accent-teal-700"
                    />
                    <span>Load sample Indian kirana products & customers to test immediately</span>
                  </label>
                </>
              ) : (
                <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
                  <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-800">
                    <Smartphone className="h-4 w-4 text-teal-700" />
                    Pairing Cashier Device
                  </div>
                  <p>
                    After initializing this device, go to the <strong>Sync</strong> tab and scan the
                    Owner Phone&apos;s pairing QR code on the same Wi-Fi network. It will
                    automatically link your store ID and sync products & customers.
                  </p>
                </div>
              )}

              <button
                onClick={() => handleSetup(mode === 'create' ? 'admin' : 'cashier')}
                disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 py-3.5 text-sm font-bold text-white shadow-sm active:scale-[0.99] disabled:opacity-50"
              >
                <ShieldCheck className="h-4 w-4" />
                {busy
                  ? 'Generating Device Keys...'
                  : mode === 'create'
                    ? 'Create Store & Generate Keys'
                    : 'Initialize Cashier Device'}
              </button>

              <p className="text-center text-[11px] text-slate-500">
                ECDSA P-256 device identity is generated locally via Web Crypto API. No account or
                cloud server needed.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
