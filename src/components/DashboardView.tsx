'use client';

import { useMemo } from 'react';
import {
  AlertTriangle,
  Banknote,
  Clock,
  CreditCard,
  HardDriveDownload,
  Smartphone,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { formatDateTime, formatINR, isToday, roundMoney } from '@/lib/format';
import type {
  ActiveTab,
  ActivityLog,
  CustomerWithBalance,
  InvoiceWithDetails,
  Payment,
  StoreSettings,
} from '@/lib/types';

export function DashboardView({
  settings,
  invoices,
  payments,
  customers,
  activityLogs,
  unsyncedCount,
  conflictCount,
  onlinePeerCount,
  onNavigate,
}: {
  settings: StoreSettings;
  invoices: InvoiceWithDetails[];
  payments: Payment[];
  customers: CustomerWithBalance[];
  activityLogs: ActivityLog[];
  unsyncedCount: number;
  conflictCount: number;
  onlinePeerCount: number;
  onNavigate: (tab: ActiveTab) => void;
}) {
  const stats = useMemo(() => {
    const todayInvoices = invoices.filter((i) => isToday(i.createdAt));
    const todaySales = roundMoney(todayInvoices.reduce((s, i) => s + i.grandTotal, 0));

    const todayPayments = payments.filter((p) => isToday(p.createdAt));
    const cashIn = roundMoney(
      todayPayments.filter((p) => p.mode === 'CASH').reduce((s, p) => s + p.amount, 0)
    );
    const upiIn = roundMoney(
      todayPayments.filter((p) => p.mode === 'UPI').reduce((s, p) => s + p.amount, 0)
    );
    const cardIn = roundMoney(
      todayPayments.filter((p) => p.mode === 'CARD').reduce((s, p) => s + p.amount, 0)
    );

    const totalReceivables = roundMoney(
      customers.reduce((s, c) => s + Math.max(0, c.balance), 0)
    );

    const todayCreditAdded = roundMoney(todayInvoices.reduce((s, i) => s + i.balanceDue, 0));

    return {
      todayBillCount: todayInvoices.length,
      todaySales,
      cashIn,
      upiIn,
      cardIn,
      todayCreditAdded,
      totalReceivables,
    };
  }, [invoices, payments, customers]);

  const backupOverdue = useMemo(() => {
    if (!settings.lastBackupAt) return true;
    const days = (Date.now() - new Date(settings.lastBackupAt).getTime()) / (1000 * 60 * 60 * 24);
    return days >= settings.backupReminderDays;
  }, [settings.lastBackupAt, settings.backupReminderDays]);

  return (
    <div className="space-y-4 pb-6">
      {/* Status / Warning Banners */}
      {conflictCount > 0 && (
        <button
          onClick={() => onNavigate('sync')}
          className="flex w-full items-center justify-between rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-left text-xs text-rose-800"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
            <span>
              <strong>{conflictCount}</strong> sync conflict{conflictCount > 1 ? 's' : ''} need
              manual resolution.
            </span>
          </div>
          <span className="font-bold underline">Resolve</span>
        </button>
      )}

      {onlinePeerCount === 0 && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <Clock className="h-4 w-4 shrink-0 text-amber-600" />
          <span>
            Showing locally saved data. Connect peer devices in <strong>Sync</strong> to receive
            updates from other cashiers.
          </span>
        </div>
      )}

      {backupOverdue && (
        <button
          onClick={() => onNavigate('sync')}
          className="flex w-full items-center justify-between rounded-2xl border border-teal-200 bg-teal-50 px-4 py-3 text-left text-xs text-teal-900"
        >
          <div className="flex items-center gap-2">
            <HardDriveDownload className="h-4 w-4 shrink-0 text-teal-700" />
            <span>
              {settings.lastBackupAt
                ? `Last backup: ${formatDateTime(settings.lastBackupAt)}`
                : 'No encrypted backup created yet.'}
            </span>
          </div>
          <span className="font-bold underline">Backup</span>
        </button>
      )}

      {/* Hero KPI */}
      <div className="rounded-3xl bg-gradient-to-br from-teal-700 to-teal-900 p-5 text-white shadow-md">
        <div className="flex items-center justify-between text-xs text-teal-100">
          <span className="flex items-center gap-1.5 font-medium">
            <TrendingUp className="h-4 w-4" />
            Today&apos;s Sales
          </span>
          <span>
            {stats.todayBillCount} {stats.todayBillCount === 1 ? 'bill' : 'bills'}
          </span>
        </div>
        <div className="mt-1.5 text-3xl font-extrabold tracking-tight tabular-nums">
          {formatINR(stats.todaySales)}
        </div>
        <div className="mt-4 grid grid-cols-3 gap-2 border-t border-white/15 pt-3 text-xs">
          <div>
            <div className="flex items-center gap-1 text-teal-200">
              <Banknote className="h-3.5 w-3.5" />
              Cash
            </div>
            <div className="mt-0.5 font-bold tabular-nums">{formatINR(stats.cashIn)}</div>
          </div>
          <div>
            <div className="flex items-center gap-1 text-teal-200">
              <Smartphone className="h-3.5 w-3.5" />
              UPI
            </div>
            <div className="mt-0.5 font-bold tabular-nums">{formatINR(stats.upiIn)}</div>
          </div>
          <div>
            <div className="flex items-center gap-1 text-teal-200">
              <CreditCard className="h-3.5 w-3.5" />
              Card
            </div>
            <div className="mt-0.5 font-bold tabular-nums">{formatINR(stats.cardIn)}</div>
          </div>
        </div>
      </div>

      {/* Summary tiles */}
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <Wallet className="h-4 w-4 text-amber-600" />
            Pending Credit (Total)
          </div>
          <div className="mt-1.5 text-xl font-extrabold text-amber-700 tabular-nums">
            {formatINR(stats.totalReceivables)}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            Today due: {formatINR(stats.todayCreditAdded)}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs font-medium text-slate-500">Sync Queue</div>
          <div
            className={`mt-1.5 text-xl font-extrabold tabular-nums ${
              unsyncedCount > 0 ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {unsyncedCount}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            {unsyncedCount === 0 ? 'All events ready/synced' : 'Pending peer sync'}
          </div>
        </div>
      </div>

      {/* Recent Bills Table */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <h3 className="text-sm font-bold text-slate-900">Recent Transactions</h3>
          <button
            onClick={() => onNavigate('ledger')}
            className="text-xs font-semibold text-teal-700"
          >
            View all →
          </button>
        </div>

        {invoices.length === 0 ? (
          <p className="px-4 py-6 text-center text-xs text-slate-500">
            No bills created yet. Tap <strong>Bill</strong> to create your first invoice.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {invoices.slice(0, 8).map((inv) => (
              <div key={inv.id} className="px-4 py-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-xs font-bold text-slate-900">
                        {inv.customerName}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          inv.status === 'PAID'
                            ? 'bg-emerald-50 text-emerald-700'
                            : inv.status === 'PARTIAL'
                              ? 'bg-amber-50 text-amber-700'
                              : 'bg-rose-50 text-rose-700'
                        }`}
                      >
                        {inv.status}
                      </span>
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                      {inv.invoiceNumber}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      {inv.employeeName} · {inv.deviceName} · {formatDateTime(inv.createdAt)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-extrabold text-slate-900 tabular-nums">
                      {formatINR(inv.grandTotal)}
                    </div>
                    {inv.balanceDue > 0 && (
                      <div className="text-[11px] font-semibold text-rose-600 tabular-nums">
                        Due {formatINR(inv.balanceDue)}
                      </div>
                    )}
                    <div className="mt-0.5 text-[10px] font-medium text-slate-400">
                      {inv.syncStatus === 'synced' ? 'Synced' : 'Local'}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Live Activity Feed */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 px-4 py-3">
          <h3 className="text-sm font-bold text-slate-900">Audit Activity Log</h3>
        </div>
        {activityLogs.length === 0 ? (
          <p className="px-4 py-5 text-center text-xs text-slate-500">No activity recorded yet.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {activityLogs.slice(0, 12).map((log) => (
              <div key={log.id} className="px-4 py-2.5 text-xs">
                <div className="font-medium text-slate-800">{log.summary}</div>
                <div className="mt-0.5 flex items-center justify-between text-[11px] text-slate-400">
                  <span>
                    {log.employeeName} ({log.deviceName})
                  </span>
                  <span>{formatDateTime(log.createdAt)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
