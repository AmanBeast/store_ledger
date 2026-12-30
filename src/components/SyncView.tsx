'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  HardDriveUpload,
  Info,
  QrCode,
  RefreshCw,
  Shield,
  ShieldAlert,
  Smartphone,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { createEncryptedBackup, decryptBackupFile, restoreBackupPayload } from '@/lib/backup';
import { decodePairingPayload, encodePairingPayload } from '@/lib/crypto';
import { db } from '@/lib/db';
import { formatDateTime } from '@/lib/format';
import {
  authorizeDeviceAsAdmin,
  resolveConflict,
  revokeDeviceAsAdmin,
} from '@/lib/sync';
import { peerManager, type PeerInfo } from '@/lib/webrtc';
import type {
  ConflictRecord,
  DeviceRecord,
  PairingAnswerPayload,
  PairingOfferPayload,
  StoreSettings,
} from '@/lib/types';
import { QrCodeView } from './QrCodeView';
import { QrScannerModal } from './QrScannerModal';

export function SyncView({
  settings,
  devices,
  peers,
  conflicts,
  unsyncedCount,
}: {
  settings: StoreSettings;
  devices: DeviceRecord[];
  peers: PeerInfo[];
  conflicts: ConflictRecord[];
  unsyncedCount: number;
}) {
  const [section, setSection] = useState<'devices' | 'pair' | 'conflicts' | 'backup'>('devices');
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');

  // Pairing state
  const [pairRole, setPairRole] = useState<'host' | 'join'>(
    settings.role === 'admin' ? 'host' : 'join'
  );
  const [pendingKey, setPendingKey] = useState('');
  const [offerCode, setOfferCode] = useState('');
  const [answerCode, setAnswerCode] = useState('');
  const [answerInput, setAnswerInput] = useState('');
  const [offerInput, setOfferInput] = useState('');
  const [scannerTarget, setScannerTarget] = useState<'offer' | 'answer' | null>(null);
  const [copiedKey, setCopiedKey] = useState('');
  const [busyPair, setBusyPair] = useState(false);

  // Backup state
  const [backupPass, setBackupPass] = useState('');
  const [restorePass, setRestorePass] = useState('');
  const [restoreFileText, setRestoreFileText] = useState('');
  const [busyBackup, setBusyBackup] = useState(false);

  // Settings quick edits
  const [stunInput, setStunInput] = useState(settings.optionalStunServer || '');
  const [upiInput, setUpiInput] = useState(settings.upiId || '');

  const showToast = (msg: string) => {
    setToast(msg);
    setError('');
    setTimeout(() => setToast(''), 3500);
  };

  const copyText = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(label);
      setTimeout(() => setCopiedKey(''), 2000);
    } catch {
      // ignore
    }
  };

  const getPeerState = (deviceId: string) =>
    peers.find((p) => p.deviceId === deviceId)?.state ?? 'offline';

  // Host Step 1: Create WebRTC Offer
  const handleCreateOffer = async () => {
    setError('');
    setBusyPair(true);
    try {
      const { pendingKey: key, offer } = await peerManager.createPairingOffer(settings);
      setPendingKey(key);
      setOfferCode(encodePairingPayload(offer));
      showToast('Pairing Offer ready! Scan or copy on the other device.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create WebRTC Offer.');
    } finally {
      setBusyPair(false);
    }
  };

  // Host Step 2: Accept Answer & Authorize Device
  const handleAcceptAnswer = async (rawCode: string) => {
    setError('');
    setBusyPair(true);
    try {
      const answer = decodePairingPayload<PairingAnswerPayload>(rawCode);
      if (answer.kind !== 'ANSWER') throw new Error('Expected an ANSWER pairing code.');
      if (answer.storeId !== settings.storeId) throw new Error('Store ID mismatch.');

      const trustedDevice: DeviceRecord =
        settings.role === 'admin'
          ? await authorizeDeviceAsAdmin(answer.fromDevice)
          : {
              ...answer.fromDevice,
              status: 'authorized',
              createdAt: new Date().toISOString(),
            };

      await db.devices.put(trustedDevice);
      await peerManager.acceptPairingAnswer(pendingKey, answer, trustedDevice);
      setPendingKey('');
      setOfferCode('');
      setAnswerInput('');
      showToast(`Paired & connected with ${trustedDevice.name}!`);
      setSection('devices');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to accept pairing answer.');
    } finally {
      setBusyPair(false);
    }
  };

  // Joiner Step 1: Accept Host Offer & Generate Answer
  const handleAcceptOffer = async (rawCode: string) => {
    setError('');
    setBusyPair(true);
    try {
      const offer = decodePairingPayload<PairingOfferPayload>(rawCode);
      if (offer.kind !== 'OFFER') throw new Error('Expected an OFFER pairing code.');

      // Adopt host storeId so cashier syncs with the owner's store
      await db.settings.update('local', {
        storeId: offer.storeId,
        storeName: offer.storeName,
      });
      await db.devices.put({
        id: offer.fromDevice.id,
        name: offer.fromDevice.name,
        deviceCode: offer.fromDevice.deviceCode,
        employeeName: offer.fromDevice.employeeName,
        role: offer.fromDevice.role,
        status: 'authorized',
        publicKeyJwk: offer.fromDevice.publicKeyJwk,
        fingerprint: offer.fromDevice.fingerprint,
        lastSeenAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
      });

      const updatedSettings = (await db.settings.get('local')) ?? settings;
      const { answer } = await peerManager.acceptOfferAndCreateAnswer(updatedSettings, offer);
      setAnswerCode(encodePairingPayload(answer));
      setOfferInput('');
      showToast('Answer created! Now scan/paste this back on the Host device.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to process pairing offer.');
    } finally {
      setBusyPair(false);
    }
  };

  const handleBackup = async () => {
    setError('');
    setBusyBackup(true);
    try {
      await createEncryptedBackup(backupPass);
      setBackupPass('');
      showToast('Encrypted backup downloaded successfully!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backup failed.');
    } finally {
      setBusyBackup(false);
    }
  };

  const handleRestore = async () => {
    setError('');
    setBusyBackup(true);
    try {
      const payload = await decryptBackupFile(restoreFileText, restorePass);
      await restoreBackupPayload(payload);
      setRestorePass('');
      setRestoreFileText('');
      showToast('Backup restored! Reloading...');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Restore failed.');
    } finally {
      setBusyBackup(false);
    }
  };

  const handleSaveAdvanced = async () => {
    await db.settings.update('local', {
      optionalStunServer: stunInput.trim(),
      upiId: upiInput.trim(),
      updatedAt: new Date().toISOString(),
    });
    showToast('Settings saved locally.');
  };

  const openConflicts = conflicts.filter((c) => !c.resolved);

  return (
    <div className="space-y-3 pb-6">
      <div className="grid grid-cols-4 gap-1 rounded-2xl bg-slate-200/70 p-1 text-[11px] font-bold">
        {[
          { id: 'devices', label: 'Devices' },
          { id: 'pair', label: 'Pair QR' },
          {
            id: 'conflicts',
            label: openConflicts.length > 0 ? `Conflicts (${openConflicts.length})` : 'Conflicts',
          },
          { id: 'backup', label: 'Backup' },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setSection(tab.id as typeof section)}
            className={`rounded-xl py-2.5 transition ${
              section === tab.id ? 'bg-white text-teal-800 shadow-sm' : 'text-slate-600'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {toast && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
          {toast}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
          {error}
        </div>
      )}

      {section === 'devices' && (
        <div className="space-y-3">
          {/* This device identity card */}
          <div className="rounded-2xl border border-teal-200 bg-teal-50/70 p-4">
            <div className="flex items-start justify-between">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase text-teal-800">
                  <Shield className="h-4 w-4" />
                  This Device ({settings.role})
                </div>
                <div className="mt-1 text-base font-extrabold text-slate-900">
                  {settings.deviceName}
                </div>
                <div className="text-xs text-slate-600">
                  {settings.employeeName} · Code:{' '}
                  <code className="font-mono font-bold">{settings.deviceCode}</code>
                </div>
                <div className="mt-1 font-mono text-[11px] text-teal-800">
                  Key Fingerprint: {settings.fingerprint}
                </div>
              </div>
              <button
                onClick={() => peerManager.syncAllNow()}
                className="flex items-center gap-1 rounded-xl bg-teal-700 px-3 py-2 text-xs font-bold text-white"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Sync Now
              </button>
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-teal-200/70 pt-2.5 text-[11px] text-teal-900">
              <span>Pending unsynced events: {unsyncedCount}</span>
              <span className="font-mono">Clock: #{settings.lamportClock}</span>
            </div>
          </div>

          {/* Authorized devices list */}
          <div className="space-y-2">
            {devices.map((dev) => {
              const isSelf = dev.id === settings.deviceId;
              const connState = isSelf ? 'online' : getPeerState(dev.id);
              return (
                <div
                  key={dev.id}
                  className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <div className="mt-0.5 flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
                        <Smartphone className="h-4 w-4" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-slate-900">
                            {dev.name} {isSelf ? '(You)' : ''}
                          </span>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-600">
                            {dev.role}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500">
                          {dev.employeeName} · FP: <code className="font-mono">{dev.fingerprint}</code>
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-400">
                          {dev.lastSyncAt
                            ? `Last sync: ${formatDateTime(dev.lastSyncAt)}`
                            : 'Never synced yet'}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      {dev.status === 'revoked' ? (
                        <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                          Revoked
                        </span>
                      ) : (
                        <span
                          className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            connState === 'online'
                              ? 'bg-emerald-50 text-emerald-700'
                              : connState === 'synchronizing'
                                ? 'bg-blue-50 text-blue-700'
                                : connState === 'failed'
                                  ? 'bg-rose-50 text-rose-700'
                                  : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {connState === 'online' ? (
                            <Wifi className="h-3 w-3" />
                          ) : (
                            <WifiOff className="h-3 w-3" />
                          )}
                          {connState}
                        </span>
                      )}
                      {settings.role === 'admin' && !isSelf && dev.status !== 'revoked' && (
                        <button
                          onClick={async () => {
                            await revokeDeviceAsAdmin(dev.id);
                            peerManager.disconnectPeer(dev.id);
                            showToast(`Revoked ${dev.name}`);
                          }}
                          className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-rose-600"
                        >
                          <Trash2 className="h-3 w-3" />
                          Revoke
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Limitations note per instructions.md */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600">
            <div className="mb-1 flex items-center gap-1.5 font-bold text-slate-800">
              <Info className="h-4 w-4 text-teal-700" />
              LAN P2P Browser Notes
            </div>
            <p className="leading-relaxed">
              Without a hosted signaling server, WebRTC connects directly over the shop&apos;s Wi-Fi
              using the one-time QR Offer/Answer exchange in <strong>Pair QR</strong>. If a browser
              tab is closed or Android puts it to sleep, simply re-pair via QR to resume syncing—all
              missed offline events transfer automatically with zero duplicates.
            </p>
          </div>
        </div>
      )}

      {section === 'pair' && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-slate-100 p-1 text-xs font-bold">
            <button
              onClick={() => setPairRole('host')}
              className={`rounded-xl py-2.5 ${
                pairRole === 'host' ? 'bg-white text-teal-800 shadow-sm' : 'text-slate-600'
              }`}
            >
              1. Host (Owner Phone)
            </button>
            <button
              onClick={() => setPairRole('join')}
              className={`rounded-xl py-2.5 ${
                pairRole === 'join' ? 'bg-white text-teal-800 shadow-sm' : 'text-slate-600'
              }`}
            >
              2. Join (Cashier Phone)
            </button>
          </div>

          {pairRole === 'host' ? (
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <h4 className="text-sm font-bold text-slate-900">Pair a New Cashier Device</h4>
              <p className="text-xs text-slate-500">
                Both phones must be connected to the same shop Wi-Fi network.
              </p>

              <button
                onClick={handleCreateOffer}
                disabled={busyPair}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 py-3 text-xs font-bold text-white disabled:opacity-50"
              >
                <QrCode className="h-4 w-4" />
                {busyPair ? 'Gathering LAN ICE candidates...' : 'Generate Pairing Offer QR'}
              </button>

              {offerCode && (
                <div className="space-y-3 border-t border-slate-100 pt-3">
                  <p className="text-center text-xs font-semibold text-slate-700">
                    Step A: Scan this Offer on the Cashier Phone (or copy code)
                  </p>
                  <QrCodeView value={offerCode} size={220} />
                  <button
                    onClick={() => copyText('offer', offerCode)}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-300 py-2.5 text-xs font-semibold text-slate-700"
                  >
                    {copiedKey === 'offer' ? (
                      <Check className="h-4 w-4 text-emerald-600" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                    {copiedKey === 'offer' ? 'Copied Offer Code!' : 'Copy Offer Code'}
                  </button>

                  <div className="space-y-2 border-t border-slate-100 pt-3">
                    <p className="text-xs font-semibold text-slate-700">
                      Step B: Scan or paste the Answer code returned by the Cashier Phone
                    </p>
                    <button
                      onClick={() => setScannerTarget('answer')}
                      className="w-full rounded-xl bg-slate-900 py-2.5 text-xs font-bold text-white"
                    >
                      Scan Answer QR Code
                    </button>
                    <textarea
                      value={answerInput}
                      onChange={(e) => setAnswerInput(e.target.value)}
                      rows={3}
                      placeholder="Or paste Answer code here..."
                      className="w-full rounded-xl border border-slate-300 p-2.5 font-mono text-[11px]"
                    />
                    <button
                      onClick={() => handleAcceptAnswer(answerInput)}
                      disabled={!answerInput.trim() || busyPair}
                      className="w-full rounded-xl bg-teal-700 py-3 text-xs font-bold text-white disabled:opacity-40"
                    >
                      Approve Device & Connect
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <h4 className="text-sm font-bold text-slate-900">Join Owner&apos;s Store</h4>
              <p className="text-xs text-slate-500">
                Step A: Scan the Offer QR code from the Owner Phone (or paste code).
              </p>
              <button
                onClick={() => setScannerTarget('offer')}
                className="w-full rounded-xl bg-slate-900 py-3 text-xs font-bold text-white"
              >
                Scan Owner Offer QR
              </button>
              <textarea
                value={offerInput}
                onChange={(e) => setOfferInput(e.target.value)}
                rows={3}
                placeholder="Or paste Offer code here..."
                className="w-full rounded-xl border border-slate-300 p-2.5 font-mono text-[11px]"
              />
              <button
                onClick={() => handleAcceptOffer(offerInput)}
                disabled={!offerInput.trim() || busyPair}
                className="w-full rounded-xl bg-teal-700 py-3 text-xs font-bold text-white disabled:opacity-40"
              >
                {busyPair ? 'Creating Answer...' : 'Generate Answer Code'}
              </button>

              {answerCode && (
                <div className="space-y-2 border-t border-slate-100 pt-3">
                  <p className="text-center text-xs font-semibold text-slate-700">
                    Step B: Show this Answer QR to the Owner Phone (or copy code)
                  </p>
                  <QrCodeView value={answerCode} size={220} />
                  <button
                    onClick={() => copyText('answer', answerCode)}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-300 py-2.5 text-xs font-semibold text-slate-700"
                  >
                    {copiedKey === 'answer' ? (
                      <Check className="h-4 w-4 text-emerald-600" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                    {copiedKey === 'answer' ? 'Copied Answer Code!' : 'Copy Answer Code'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {section === 'conflicts' && (
        <div className="space-y-3">
          {openConflicts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-500">
              <ShieldAlert className="mx-auto mb-2 h-6 w-6 text-emerald-600" />
              No unresolved conflicts. Financial records (bills, payments, stock events) are
              append-only and never silently overwritten.
            </div>
          ) : (
            openConflicts.map((c) => (
              <div
                key={c.id}
                className="rounded-2xl border border-amber-200 bg-white p-4 shadow-sm"
              >
                <div className="mb-2 flex items-center gap-2 text-xs font-bold text-amber-800">
                  <AlertTriangle className="h-4 w-4" />
                  Concurrent edit on {c.entityType}: {c.entityLabel}
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                    <div className="mb-1 font-bold text-slate-700">Local Version</div>
                    <pre className="max-h-28 overflow-auto font-mono text-[10px] text-slate-600">
                      {JSON.stringify(c.localVersion, null, 2)}
                    </pre>
                  </div>
                  <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-2.5">
                    <div className="mb-1 font-bold text-teal-800">
                      From {c.remoteDeviceName}
                    </div>
                    <pre className="max-h-28 overflow-auto font-mono text-[10px] text-teal-900">
                      {JSON.stringify(c.remoteVersion, null, 2)}
                    </pre>
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button
                    onClick={async () => {
                      await resolveConflict(c.id, 'keep_local');
                      showToast('Kept local version and queued sync.');
                    }}
                    className="rounded-xl border border-slate-300 py-2 text-xs font-bold text-slate-700"
                  >
                    Keep Local
                  </button>
                  <button
                    onClick={async () => {
                      await resolveConflict(c.id, 'keep_remote');
                      showToast('Accepted remote version.');
                    }}
                    className="rounded-xl bg-teal-700 py-2 text-xs font-bold text-white"
                  >
                    Keep Remote
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {section === 'backup' && (
        <div className="space-y-3">
          {/* Export encrypted backup */}
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center gap-2">
              <Download className="h-5 w-5 text-teal-700" />
              <h4 className="text-sm font-bold text-slate-900">Export Encrypted Backup</h4>
            </div>
            <p className="text-xs text-slate-500">
              {settings.lastBackupAt
                ? `Last successful backup: ${formatDateTime(settings.lastBackupAt)}`
                : 'No backup created yet. Create one daily to protect store records.'}
            </p>
            <input
              type="password"
              value={backupPass}
              onChange={(e) => setBackupPass(e.target.value)}
              placeholder="Choose encryption passphrase (min 4 chars)"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
            />
            <button
              onClick={handleBackup}
              disabled={busyBackup || backupPass.length < 4}
              className="w-full rounded-xl bg-teal-700 py-3 text-xs font-bold text-white disabled:opacity-40"
            >
              {busyBackup ? 'Encrypting...' : 'Download Encrypted Backup (.json)'}
            </button>
          </div>

          {/* Restore backup */}
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center gap-2">
              <HardDriveUpload className="h-5 w-5 text-amber-600" />
              <h4 className="text-sm font-bold text-slate-900">Restore from Backup</h4>
            </div>
            <input
              type="file"
              accept=".json"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) setRestoreFileText(await f.text());
              }}
              className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-amber-50 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-amber-800"
            />
            <input
              type="password"
              value={restorePass}
              onChange={(e) => setRestorePass(e.target.value)}
              placeholder="Backup passphrase"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
            />
            <button
              onClick={handleRestore}
              disabled={busyBackup || !restoreFileText || !restorePass}
              className="w-full rounded-xl bg-amber-600 py-3 text-xs font-bold text-white disabled:opacity-40"
            >
              Decrypt & Restore Database
            </button>
          </div>

          {/* Store UPI & Optional STUN settings */}
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <h4 className="text-sm font-bold text-slate-900">Store & Network Settings</h4>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Store UPI ID (shown as QR on credit/unpaid bills)
              </label>
              <input
                value={upiInput}
                onChange={(e) => setUpiInput(e.target.value)}
                placeholder="yourstore@upi"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Optional STUN Server (leave empty for pure LAN Wi-Fi)
              </label>
              <input
                value={stunInput}
                onChange={(e) => setStunInput(e.target.value)}
                placeholder="e.g. stun:stun.l.google.com:19302"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs font-mono"
              />
            </div>
            <button
              onClick={handleSaveAdvanced}
              className="w-full rounded-xl border border-teal-700 py-2.5 text-xs font-bold text-teal-800"
            >
              Save Settings
            </button>
          </div>
        </div>
      )}

      {scannerTarget && (
        <QrScannerModal
          title={scannerTarget === 'offer' ? 'Scan Owner Offer QR' : 'Scan Cashier Answer QR'}
          onScan={(val) => {
            setScannerTarget(null);
            if (scannerTarget === 'offer') {
              void handleAcceptOffer(val);
            } else {
              void handleAcceptAnswer(val);
            }
          }}
          onClose={() => setScannerTarget(null)}
        />
      )}
    </div>
  );
}
