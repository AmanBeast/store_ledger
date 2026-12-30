'use client';

import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  BookOpen,
  LayoutDashboard,
  Package,
  Receipt,
  RefreshCw,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  attachStock,
  buildInvoiceDetails,
  computeCustomerBalances,
  db,
} from '@/lib/db';
import { peerManager, type PeerInfo } from '@/lib/webrtc';
import type { ActiveTab } from '@/lib/types';
import { Onboarding } from '@/components/Onboarding';
import { BillingView } from '@/components/BillingView';
import { DashboardView } from '@/components/DashboardView';
import { LedgerView } from '@/components/LedgerView';
import { StockView } from '@/components/StockView';
import { SyncView } from '@/components/SyncView';

export default function HomePage() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('bill');
  const [peers, setPeers] = useState<PeerInfo[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [dbError, setDbError] = useState<string>('');
  const [dbReady, setDbReady] = useState(false);

  // Only register Service Worker in production builds; in dev, clear stale caches
  useEffect(() => {
    setHydrated(true);
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      if (process.env.NODE_ENV === 'production') {
        navigator.serviceWorker.register('/sw.js').catch(() => undefined);
      } else {
        navigator.serviceWorker
          .getRegistrations()
          .then((regs) => Promise.all(regs.map((r) => r.unregister())))
          .catch(() => undefined);
        if ('caches' in window) {
          caches
            .keys()
            .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
            .catch(() => undefined);
        }
      }
    }

    // Explicitly open DB and surface any IndexedDB error instead of spinning forever
    db.open()
      .then(() => setDbReady(true))
      .catch((err) => {
        setDbError(err instanceof Error ? err.message : 'Failed to open IndexedDB.');
      });

    const unsub = peerManager.subscribe(setPeers);
    return () => unsub();
  }, []);

  const settings = useLiveQuery(
    async () => {
      try {
        return (await db.settings.get('local')) ?? null;
      } catch (err) {
        setDbError(err instanceof Error ? err.message : 'Failed to read local settings.');
        return null;
      }
    },
    []
  );
  const devices = useLiveQuery(() => db.devices.toArray(), []) ?? [];
  const rawProducts = useLiveQuery(() => db.products.toArray(), []) ?? [];
  const rawCustomers = useLiveQuery(() => db.customers.toArray(), []) ?? [];
  const rawInvoices = useLiveQuery(() => db.invoices.orderBy('createdAt').reverse().toArray(), []) ?? [];
  const rawInvoiceItems = useLiveQuery(() => db.invoiceItems.toArray(), []) ?? [];
  const rawPayments = useLiveQuery(() => db.payments.orderBy('createdAt').reverse().toArray(), []) ?? [];
  const inventoryEvents =
    useLiveQuery(() => db.inventoryEvents.orderBy('createdAt').reverse().toArray(), []) ?? [];
  const activityLogs =
    useLiveQuery(() => db.activityLogs.orderBy('createdAt').reverse().toArray(), []) ?? [];
  const syncQueue = useLiveQuery(() => db.syncQueue.toArray(), []) ?? [];
  const conflicts = useLiveQuery(() => db.conflicts.toArray(), []) ?? [];

  const products = useMemo(
    () => attachStock(rawProducts, inventoryEvents),
    [rawProducts, inventoryEvents]
  );

  const customersWithBalance = useMemo(
    () => computeCustomerBalances(rawCustomers, rawInvoices, rawPayments),
    [rawCustomers, rawInvoices, rawPayments]
  );

  const invoicesWithDetails = useMemo(
    () => buildInvoiceDetails(rawInvoices, rawInvoiceItems, rawPayments),
    [rawInvoices, rawInvoiceItems, rawPayments]
  );

  const onlinePeerCount = peers.filter(
    (p) => p.state === 'online' || p.state === 'synchronizing'
  ).length;
  const openConflictCount = conflicts.filter((c) => !c.resolved).length;

  if (dbError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="max-w-sm rounded-2xl border border-rose-200 bg-white p-5 text-center shadow-sm">
          <h2 className="text-sm font-bold text-rose-700">Local Database Error</h2>
          <p className="mt-2 text-xs text-slate-600">{dbError}</p>
          <button
            onClick={() => window.location.reload()}
            className="mt-4 rounded-xl bg-teal-700 px-4 py-2 text-xs font-bold text-white"
          >
            Reload App
          </button>
        </div>
      </div>
    );
  }

  if (!hydrated || !dbReady || settings === undefined) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="text-center">
          <div className="mx-auto mb-3 h-10 w-10 animate-spin rounded-full border-4 border-teal-200 border-t-teal-700" />
          <p className="text-xs font-semibold text-slate-500">Opening local database...</p>
        </div>
      </div>
    );
  }

  if (!settings || !settings.initialized) {
    return <Onboarding onComplete={() => setActiveTab('bill')} />;
  }

  const navItems: Array<{ id: ActiveTab; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'bill', label: 'Bill', icon: <Receipt className="h-5 w-5" /> },
    { id: 'dashboard', label: 'Dash', icon: <LayoutDashboard className="h-5 w-5" /> },
    { id: 'ledger', label: 'Ledger', icon: <BookOpen className="h-5 w-5" /> },
    { id: 'stock', label: 'Stock', icon: <Package className="h-5 w-5" /> },
    {
      id: 'sync',
      label: 'Sync',
      icon: <RefreshCw className="h-5 w-5" />,
      badge: openConflictCount > 0 ? openConflictCount : undefined,
    },
  ];

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Top Android-friendly header */}
      <header className="pt-safe sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-2.5">
          <div className="min-w-0">
            <h1 className="truncate text-sm font-extrabold text-slate-900">
              {settings.storeName}
            </h1>
            <p className="truncate text-[11px] text-slate-500">
              {settings.deviceName} · {settings.employeeName}
            </p>
          </div>
          <button
            onClick={() => setActiveTab('sync')}
            className={`flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold ${
              onlinePeerCount > 0
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            {onlinePeerCount > 0 ? (
              <Wifi className="h-3.5 w-3.5" />
            ) : (
              <WifiOff className="h-3.5 w-3.5" />
            )}
            {onlinePeerCount > 0 ? `${onlinePeerCount} Peer` : 'Offline'}
            {syncQueue.length > 0 && (
              <span className="rounded-full bg-amber-500 px-1.5 text-[10px] text-white">
                {syncQueue.length}
              </span>
            )}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-2xl px-4 pb-20 pt-3">
        {activeTab === 'bill' && (
          <BillingView products={products} customers={rawCustomers} settings={settings} />
        )}
        {activeTab === 'dashboard' && (
          <DashboardView
            settings={settings}
            invoices={invoicesWithDetails}
            payments={rawPayments}
            customers={customersWithBalance}
            activityLogs={activityLogs}
            unsyncedCount={syncQueue.length}
            conflictCount={openConflictCount}
            onlinePeerCount={onlinePeerCount}
            onNavigate={setActiveTab}
          />
        )}
        {activeTab === 'ledger' && (
          <LedgerView
            settings={settings}
            invoices={invoicesWithDetails}
            customers={customersWithBalance}
          />
        )}
        {activeTab === 'stock' && (
          <StockView products={products} inventoryEvents={inventoryEvents} />
        )}
        {activeTab === 'sync' && (
          <SyncView
            settings={settings}
            devices={devices}
            peers={peers}
            conflicts={conflicts}
            unsyncedCount={syncQueue.length}
          />
        )}
      </main>

      {/* Fixed Bottom Navigation */}
      <nav className="pb-safe fixed bottom-0 left-0 right-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto grid max-w-2xl grid-cols-5">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`relative flex flex-col items-center justify-center gap-0.5 py-2.5 text-[10px] font-bold transition ${
                  active ? 'text-teal-700' : 'text-slate-500'
                }`}
              >
                {active && (
                  <span className="absolute top-0 h-0.5 w-8 rounded-full bg-teal-700" />
                )}
                <div className="relative">
                  {item.icon}
                  {item.badge !== undefined && (
                    <span className="absolute -right-2 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[9px] font-bold text-white">
                      {item.badge}
                    </span>
                  )}
                </div>
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
