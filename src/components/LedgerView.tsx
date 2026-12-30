'use client';

import { useMemo, useState } from 'react';
import { Banknote, FileText, Phone, Plus, Search, Users, X } from 'lucide-react';
import { formatDateTime, formatINR } from '@/lib/format';
import { recordCustomerUpsert, recordPaymentAtomic } from '@/lib/sync';
import type {
  CustomerWithBalance,
  InvoiceWithDetails,
  PaymentMode,
  StoreSettings,
} from '@/lib/types';
import { ReceiptModal } from './ReceiptModal';

export function LedgerView({
  settings,
  invoices,
  customers,
}: {
  settings: StoreSettings;
  invoices: InvoiceWithDetails[];
  customers: CustomerWithBalance[];
}) {
  const [section, setSection] = useState<'invoices' | 'customers'>('invoices');
  const [query, setQuery] = useState('');
  const [receipt, setReceipt] = useState<InvoiceWithDetails | null>(null);

  // Payment modal
  const [payTarget, setPayTarget] = useState<{
    invoice?: InvoiceWithDetails;
    customer?: CustomerWithBalance;
  } | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState<Exclude<PaymentMode, 'CREDIT'>>('CASH');
  const [payRef, setPayRef] = useState('');
  const [savingPay, setSavingPay] = useState(false);

  // Add/Edit customer modal
  const [custModalOpen, setCustModalOpen] = useState(false);
  const [editingCust, setEditingCust] = useState<CustomerWithBalance | null>(null);
  const [cName, setCName] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cAddress, setCAddress] = useState('');
  const [cNotes, setCNotes] = useState('');

  const filteredInvoices = useMemo(() => {
    const q = query.trim().toLowerCase();
    return invoices.filter(
      (i) =>
        !q ||
        i.invoiceNumber.toLowerCase().includes(q) ||
        i.customerName.toLowerCase().includes(q) ||
        i.customerPhone.includes(q) ||
        i.employeeName.toLowerCase().includes(q)
    );
  }, [invoices, query]);

  const filteredCustomers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return customers
      .filter(
        (c) =>
          !q ||
          c.name.toLowerCase().includes(q) ||
          c.phone.includes(q) ||
          c.address.toLowerCase().includes(q)
      )
      .sort((a, b) => b.balance - a.balance);
  }, [customers, query]);

  const openCustModal = (cust?: CustomerWithBalance) => {
    setEditingCust(cust ?? null);
    setCName(cust?.name ?? '');
    setCPhone(cust?.phone ?? '');
    setCAddress(cust?.address ?? '');
    setCNotes(cust?.notes ?? '');
    setCustModalOpen(true);
  };

  const handleSaveCustomer = async () => {
    if (!cName.trim()) return;
    await recordCustomerUpsert({
      id: editingCust?.id,
      name: cName.trim(),
      phone: cPhone.trim(),
      address: cAddress.trim(),
      notes: cNotes.trim(),
    });
    setCustModalOpen(false);
  };

  const handleRecordPayment = async () => {
    const amt = Number(payAmount) || 0;
    if (!payTarget || amt <= 0) return;
    setSavingPay(true);
    try {
      await recordPaymentAtomic({
        invoice: payTarget.invoice ?? null,
        customer: payTarget.customer ?? null,
        amount: amt,
        mode: payMode,
        reference: payRef,
      });
      setPayTarget(null);
      setPayAmount('');
      setPayRef('');
    } finally {
      setSavingPay(false);
    }
  };

  return (
    <div className="space-y-3 pb-6">
      <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-slate-200/70 p-1 text-xs font-bold">
        <button
          onClick={() => setSection('invoices')}
          className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 transition ${
            section === 'invoices' ? 'bg-white text-teal-800 shadow-sm' : 'text-slate-600'
          }`}
        >
          <FileText className="h-4 w-4" />
          Bills ({invoices.length})
        </button>
        <button
          onClick={() => setSection('customers')}
          className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 transition ${
            section === 'customers' ? 'bg-white text-teal-800 shadow-sm' : 'text-slate-600'
          }`}
        >
          <Users className="h-4 w-4" />
          Customers ({customers.length})
        </button>
      </div>

      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              section === 'invoices'
                ? 'Search bill #, customer or phone...'
                : 'Search customer name or phone...'
            }
            className="w-full rounded-2xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm shadow-sm focus:border-teal-600 focus:outline-none"
          />
        </div>
        {section === 'customers' && (
          <button
            onClick={() => openCustModal()}
            className="flex items-center gap-1 rounded-2xl bg-teal-700 px-3.5 text-xs font-bold text-white shadow-sm"
          >
            <Plus className="h-4 w-4" />
            Add
          </button>
        )}
      </div>

      {section === 'invoices' ? (
        filteredInvoices.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-500">
            No matching bills found.
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredInvoices.map((inv) => (
              <div
                key={inv.id}
                className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-bold text-slate-900">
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
                      {formatDateTime(inv.createdAt)} · {inv.employeeName}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-base font-extrabold text-slate-900 tabular-nums">
                      {formatINR(inv.grandTotal)}
                    </div>
                    {inv.balanceDue > 0 && (
                      <div className="text-xs font-bold text-rose-600 tabular-nums">
                        Due: {formatINR(inv.balanceDue)}
                      </div>
                    )}
                  </div>
                </div>
                <div className="mt-3 flex gap-2 border-t border-slate-100 pt-2.5">
                  <button
                    onClick={() => setReceipt(inv)}
                    className="flex-1 rounded-xl border border-slate-200 bg-slate-50 py-2 text-xs font-semibold text-slate-700"
                  >
                    View Receipt
                  </button>
                  {inv.balanceDue > 0 && (
                    <button
                      onClick={() => {
                        setPayTarget({ invoice: inv });
                        setPayAmount(String(inv.balanceDue));
                      }}
                      className="flex flex-1 items-center justify-center gap-1 rounded-xl bg-teal-700 py-2 text-xs font-bold text-white"
                    >
                      <Banknote className="h-3.5 w-3.5" />
                      Collect Payment
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )
      ) : filteredCustomers.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-500">
          No customers found. Tap <strong>Add</strong> to create one.
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredCustomers.map((c) => (
            <div
              key={c.id}
              className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-bold text-slate-900">{c.name}</div>
                  {c.phone && (
                    <div className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
                      <Phone className="h-3 w-3" />
                      {c.phone}
                    </div>
                  )}
                  <div className="mt-1 text-[11px] text-slate-500">
                    {c.invoiceCount} bills · Billed {formatINR(c.totalBilled)} · Paid{' '}
                    {formatINR(c.totalPaid)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[10px] font-semibold uppercase text-slate-400">
                    {c.balance > 0 ? 'Due' : 'Balance'}
                  </div>
                  <div
                    className={`text-base font-extrabold tabular-nums ${
                      c.balance > 0 ? 'text-rose-700' : 'text-emerald-700'
                    }`}
                  >
                    {formatINR(Math.abs(c.balance))}
                  </div>
                </div>
              </div>
              <div className="mt-3 flex gap-2 border-t border-slate-100 pt-2.5">
                <button
                  onClick={() => openCustModal(c)}
                  className="flex-1 rounded-xl border border-slate-200 bg-slate-50 py-2 text-xs font-semibold text-slate-700"
                >
                  Edit
                </button>
                {c.balance > 0 && (
                  <button
                    onClick={() => {
                      setPayTarget({ customer: c });
                      setPayAmount(String(c.balance));
                    }}
                    className="flex flex-1 items-center justify-center gap-1 rounded-xl bg-teal-700 py-2 text-xs font-bold text-white"
                  >
                    <Banknote className="h-3.5 w-3.5" />
                    Receive Payment
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Payment Modal */}
      {payTarget && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 p-0 sm:items-center sm:p-4">
          <div className="w-full max-w-md rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Record Payment</h3>
              <button
                onClick={() => setPayTarget(null)}
                className="rounded-full p-2 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mb-3 text-xs text-slate-600">
              {payTarget.invoice
                ? `Bill ${payTarget.invoice.invoiceNumber} · ${payTarget.invoice.customerName}`
                : `Credit settlement · ${payTarget.customer?.name}`}
            </p>
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Amount (₹)
                </label>
                <input
                  type="number"
                  min="1"
                  inputMode="decimal"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-base font-bold tabular-nums focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(['CASH', 'UPI', 'CARD'] as const).map((m) => (
                  <button
                    key={m}
                    onClick={() => setPayMode(m)}
                    className={`rounded-xl py-2.5 text-xs font-bold ${
                      payMode === m
                        ? 'bg-teal-700 text-white'
                        : 'border border-slate-200 bg-slate-50 text-slate-700'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
              <input
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                placeholder="UPI ref / note (optional)"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs focus:border-teal-600 focus:outline-none"
              />
              <button
                onClick={handleRecordPayment}
                disabled={savingPay}
                className="w-full rounded-xl bg-teal-700 py-3.5 text-sm font-bold text-white disabled:opacity-50"
              >
                {savingPay ? 'Recording...' : `Record ₹${payAmount || 0} Payment`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Customer Modal */}
      {custModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 p-0 sm:items-center sm:p-4">
          <div className="w-full max-w-md rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingCust ? 'Edit Customer' : 'Add Customer'}
              </h3>
              <button
                onClick={() => setCustModalOpen(false)}
                className="rounded-full p-2 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-3">
              <input
                value={cName}
                onChange={(e) => setCName(e.target.value)}
                placeholder="Full Name *"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              />
              <input
                value={cPhone}
                onChange={(e) => setCPhone(e.target.value)}
                placeholder="Phone Number"
                inputMode="tel"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              />
              <input
                value={cAddress}
                onChange={(e) => setCAddress(e.target.value)}
                placeholder="Address"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              />
              <input
                value={cNotes}
                onChange={(e) => setCNotes(e.target.value)}
                placeholder="Notes"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              />
              <button
                onClick={handleSaveCustomer}
                className="w-full rounded-xl bg-teal-700 py-3.5 text-sm font-bold text-white"
              >
                {editingCust ? 'Save Changes' : 'Add Customer'}
              </button>
            </div>
          </div>
        </div>
      )}

      {receipt && (
        <ReceiptModal invoice={receipt} settings={settings} onClose={() => setReceipt(null)} />
      )}
    </div>
  );
}
