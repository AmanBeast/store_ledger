'use client';

import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Minus,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { formatINR, roundMoney } from '@/lib/format';
import { createInvoiceAtomic, recordCustomerUpsert } from '@/lib/sync';
import type {
  Customer,
  InvoiceWithDetails,
  PaymentMode,
  ProductWithStock,
  StoreSettings,
} from '@/lib/types';
import { ReceiptModal } from './ReceiptModal';

interface CartLine {
  product: ProductWithStock;
  qty: number;
  unitPrice: number;
}

export function BillingView({
  products,
  customers,
  settings,
}: {
  products: ProductWithStock[];
  customers: Customer[];
  settings: StoreSettings;
}) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [checkoutOpen, setCheckoutOpen] = useState(false);

  // Checkout state
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [customerSearch, setCustomerSearch] = useState('');
  const [discountStr, setDiscountStr] = useState('');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('CASH');
  const [paidNowStr, setPaidNowStr] = useState('');
  const [payRef, setPayRef] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<InvoiceWithDetails | null>(null);

  // Quick add customer inline
  const [addingCustomer, setAddingCustomer] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');

  const categories = useMemo(() => {
    const set = new Set<string>(['All']);
    for (const p of products) {
      if (p.active) set.add(p.category || 'General');
    }
    return Array.from(set);
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) => p.active)
      .filter((p) => category === 'All' || (p.category || 'General') === category)
      .filter(
        (p) =>
          !q ||
          p.name.toLowerCase().includes(q) ||
          p.barcode.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q)
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [products, search, category]);

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return customers.slice(0, 8);
    return customers
      .filter((c) => c.name.toLowerCase().includes(q) || c.phone.includes(q))
      .slice(0, 8);
  }, [customers, customerSearch]);

  const cartMap = useMemo(() => {
    const map = new Map<string, CartLine>();
    for (const line of cart) map.set(line.product.id, line);
    return map;
  }, [cart]);

  const itemCount = useMemo(() => cart.reduce((s, l) => s + l.qty, 0), [cart]);
  const subtotal = useMemo(
    () => roundMoney(cart.reduce((s, l) => s + l.qty * l.unitPrice, 0)),
    [cart]
  );
  const discount = roundMoney(Math.min(subtotal, Math.max(0, Number(discountStr) || 0)));
  const grandTotal = roundMoney(Math.max(0, subtotal - discount));

  const addToCart = (product: ProductWithStock) => {
    setCart((prev) => {
      const idx = prev.findIndex((l) => l.product.id === product.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: roundMoney(next[idx].qty + 1) };
        return next;
      }
      return [...prev, { product, qty: 1, unitPrice: product.price }];
    });
  };

  const updateQty = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((l) => (l.product.id === productId ? { ...l, qty: roundMoney(l.qty + delta) } : l))
        .filter((l) => l.qty > 0)
    );
  };

  const openCheckout = () => {
    setError('');
    setPaidNowStr(paymentMode === 'CREDIT' ? '0' : String(grandTotal));
    setCheckoutOpen(true);
  };

  const handleModeChange = (mode: PaymentMode) => {
    setPaymentMode(mode);
    if (mode === 'CREDIT') {
      setPaidNowStr('0');
    } else {
      setPaidNowStr(String(grandTotal));
    }
  };

  const handleQuickAddCustomer = async () => {
    if (!newCustName.trim()) return;
    const created = await recordCustomerUpsert({
      name: newCustName.trim(),
      phone: newCustPhone.trim(),
      address: '',
      notes: '',
    });
    setSelectedCustomerId(created.id);
    setNewCustName('');
    setNewCustPhone('');
    setAddingCustomer(false);
  };

  const handleGenerateBill = async () => {
    setError('');
    if (cart.length === 0) return setError('Cart is empty.');
    const customer = customers.find((c) => c.id === selectedCustomerId) ?? null;
    const amountPaidNow =
      paidNowStr === '' ? (paymentMode === 'CREDIT' ? 0 : grandTotal) : Number(paidNowStr) || 0;

    if (amountPaidNow < grandTotal && !customer) {
      return setError('Please select or add a customer for Credit / Partial payment bills.');
    }

    setSaving(true);
    try {
      const { invoice, items, payment } = await createInvoiceAtomic({
        customer,
        items: cart.map((l) => ({
          product: l.product,
          qty: l.qty,
          unitPrice: l.unitPrice,
        })),
        discount,
        paymentMode,
        amountPaidNow,
        paymentReference: payRef,
        notes,
      });

      const paidAmount = payment?.amount ?? 0;
      const balanceDue = roundMoney(Math.max(0, invoice.grandTotal - paidAmount));
      const detail: InvoiceWithDetails = {
        ...invoice,
        items,
        paidAmount,
        balanceDue,
        status: paidAmount >= invoice.grandTotal ? 'PAID' : paidAmount > 0 ? 'PARTIAL' : 'UNPAID',
        paymentModes: payment ? [payment.mode] : ['CREDIT'],
      };

      setReceipt(detail);
      setCart([]);
      setSelectedCustomerId('');
      setCustomerSearch('');
      setDiscountStr('');
      setPaidNowStr('');
      setPayRef('');
      setNotes('');
      setPaymentMode('CASH');
      setCheckoutOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create bill.');
    } finally {
      setSaving(false);
    }
  };

  const selectedCustomer = customers.find((c) => c.id === selectedCustomerId) ?? null;

  return (
    <div className="space-y-3 pb-28">
      {/* Live offline search bar */}
      <div className="sticky top-[57px] z-20 -mx-4 bg-slate-50/95 px-4 pb-2 pt-1 backdrop-blur">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search products by name, barcode or SKU..."
            className="w-full rounded-2xl border border-slate-200 bg-white py-3 pl-10 pr-9 text-sm shadow-sm focus:border-teal-600 focus:outline-none"
          />
          {search && (
            <button
              onClick={() => setSearch('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-slate-400 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Category chips */}
        <div className="no-scrollbar mt-2.5 flex gap-2 overflow-x-auto pb-0.5">
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => setCategory(cat)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                category === cat
                  ? 'bg-teal-700 text-white shadow-sm'
                  : 'border border-slate-200 bg-white text-slate-600'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Product grid */}
      {filteredProducts.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <p className="text-sm font-medium text-slate-700">No products found</p>
          <p className="mt-1 text-xs text-slate-500">
            Add products from the <strong>Stock</strong> tab to start billing.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {filteredProducts.map((product) => {
            const inCart = cartMap.get(product.id);
            const lowStock = product.stock <= product.lowStockThreshold;
            return (
              <div
                key={product.id}
                className={`flex flex-col justify-between rounded-2xl border bg-white p-3 shadow-sm transition ${
                  inCart ? 'border-teal-600 ring-1 ring-teal-600/20' : 'border-slate-200'
                }`}
              >
                <div onClick={() => addToCart(product)} className="cursor-pointer">
                  <div className="mb-1 flex items-start justify-between gap-1">
                    <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                      {product.category}
                    </span>
                    <span
                      className={`text-[10px] font-semibold ${
                        product.stock <= 0
                          ? 'text-rose-600'
                          : lowStock
                            ? 'text-amber-600'
                            : 'text-slate-500'
                      }`}
                    >
                      {product.stock} {product.unit}
                    </span>
                  </div>
                  <h4 className="line-clamp-2 min-h-[2.4em] text-xs font-semibold leading-snug text-slate-900">
                    {product.name}
                  </h4>
                  <div className="mt-1.5 flex items-baseline gap-1">
                    <span className="text-base font-extrabold text-teal-800 tabular-nums">
                      {formatINR(product.price)}
                    </span>
                    <span className="text-[11px] text-slate-400">/{product.unit}</span>
                  </div>
                </div>

                <div className="mt-2.5">
                  {inCart ? (
                    <div className="flex items-center justify-between rounded-xl bg-teal-700 px-1 py-1 text-white">
                      <button
                        onClick={() => updateQty(product.id, -1)}
                        className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/15 active:scale-95"
                        aria-label="Decrease quantity"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="text-xs font-bold tabular-nums">{inCart.qty}</span>
                      <button
                        onClick={() => updateQty(product.id, 1)}
                        className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/15 active:scale-95"
                        aria-label="Increase quantity"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => addToCart(product)}
                      className="flex w-full items-center justify-center gap-1 rounded-xl border border-teal-200 bg-teal-50 py-2 text-xs font-bold text-teal-800 active:scale-[0.98]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Sticky cart bar above bottom nav */}
      {cart.length > 0 && (
        <div className="fixed bottom-[72px] left-0 right-0 z-30 px-4">
          <div className="mx-auto max-w-2xl">
            <button
              onClick={openCheckout}
              className="flex w-full items-center justify-between rounded-2xl bg-teal-700 px-4 py-3.5 text-white shadow-lg shadow-teal-900/25 active:scale-[0.99]"
            >
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/15">
                  <ShoppingCart className="h-4 w-4" />
                </div>
                <div className="text-left">
                  <div className="text-xs font-medium text-teal-100">
                    {itemCount} {itemCount === 1 ? 'item' : 'items'} in bill
                  </div>
                  <div className="text-base font-extrabold leading-tight tabular-nums">
                    {formatINR(grandTotal)}
                  </div>
                </div>
              </div>
              <span className="rounded-xl bg-white px-3.5 py-2 text-xs font-bold text-teal-800">
                Checkout →
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Checkout Sheet */}
      {checkoutOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 p-0 sm:items-center sm:p-4">
          <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-slate-900">Complete Bill</h3>
              <button
                onClick={() => setCheckoutOpen(false)}
                className="rounded-full p-2 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {error && (
              <div className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                {error}
              </div>
            )}

            {/* Cart items summary */}
            <div className="mb-4 max-h-40 divide-y divide-slate-100 overflow-y-auto rounded-2xl border border-slate-200 bg-slate-50 px-3">
              {cart.map((line) => (
                <div key={line.product.id} className="flex items-center justify-between py-2.5">
                  <div className="min-w-0 flex-1 pr-2">
                    <div className="truncate text-xs font-semibold text-slate-900">
                      {line.product.name}
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      {line.qty} {line.product.unit} × {formatINR(line.unitPrice)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold tabular-nums text-slate-900">
                      {formatINR(roundMoney(line.qty * line.unitPrice))}
                    </span>
                    <button
                      onClick={() => updateQty(line.product.id, -line.qty)}
                      className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      aria-label="Remove item"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Customer selector */}
            <div className="mb-4">
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-700">
                  Customer {paymentMode === 'CREDIT' ? '(required for Credit)' : '(optional)'}
                </label>
                <button
                  onClick={() => setAddingCustomer((v) => !v)}
                  className="flex items-center gap-1 text-xs font-semibold text-teal-700"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  New
                </button>
              </div>

              {addingCustomer ? (
                <div className="mb-2 space-y-2 rounded-xl border border-teal-200 bg-teal-50/50 p-3">
                  <input
                    value={newCustName}
                    onChange={(e) => setNewCustName(e.target.value)}
                    placeholder="Customer name"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                  <div className="flex gap-2">
                    <input
                      value={newCustPhone}
                      onChange={(e) => setNewCustPhone(e.target.value)}
                      placeholder="Phone number"
                      inputMode="tel"
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                    />
                    <button
                      onClick={handleQuickAddCustomer}
                      className="rounded-lg bg-teal-700 px-3 text-xs font-semibold text-white"
                    >
                      Add
                    </button>
                  </div>
                </div>
              ) : null}

              {selectedCustomer ? (
                <div className="flex items-center justify-between rounded-xl border border-teal-200 bg-teal-50 px-3 py-2.5">
                  <div>
                    <div className="text-xs font-bold text-teal-900">{selectedCustomer.name}</div>
                    {selectedCustomer.phone && (
                      <div className="text-[11px] text-teal-700">{selectedCustomer.phone}</div>
                    )}
                  </div>
                  <button
                    onClick={() => setSelectedCustomerId('')}
                    className="text-xs font-semibold text-teal-800 underline"
                  >
                    Change
                  </button>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <input
                    value={customerSearch}
                    onChange={(e) => setCustomerSearch(e.target.value)}
                    placeholder="Search customer name or phone (leave blank for Walk-in)"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-teal-600 focus:outline-none"
                  />
                  {filteredCustomers.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {filteredCustomers.map((c) => (
                        <button
                          key={c.id}
                          onClick={() => {
                            setSelectedCustomerId(c.id);
                            setCustomerSearch('');
                          }}
                          className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-teal-500"
                        >
                          {c.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Discount & Payment Mode */}
            <div className="mb-3 grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Discount (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  inputMode="decimal"
                  value={discountStr}
                  onChange={(e) => {
                    setDiscountStr(e.target.value);
                    const nextGrand = roundMoney(
                      Math.max(0, subtotal - (Number(e.target.value) || 0))
                    );
                    if (paymentMode !== 'CREDIT') setPaidNowStr(String(nextGrand));
                  }}
                  placeholder="0"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm tabular-nums focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Amount Paid Now (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  inputMode="decimal"
                  value={paidNowStr}
                  onChange={(e) => setPaidNowStr(e.target.value)}
                  placeholder={String(grandTotal)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-semibold tabular-nums focus:border-teal-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="mb-4">
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Payment Mode
              </label>
              <div className="grid grid-cols-4 gap-2">
                {(['CASH', 'UPI', 'CARD', 'CREDIT'] as PaymentMode[]).map((mode) => (
                  <button
                    key={mode}
                    onClick={() => handleModeChange(mode)}
                    className={`rounded-xl py-2.5 text-xs font-bold transition ${
                      paymentMode === mode
                        ? mode === 'CREDIT'
                          ? 'bg-amber-600 text-white shadow-sm'
                          : 'bg-teal-700 text-white shadow-sm'
                        : 'border border-slate-200 bg-slate-50 text-slate-700'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>

            {paymentMode === 'UPI' && (
              <input
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                placeholder="UPI Ref / UTR (optional)"
                className="mb-3 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-teal-600 focus:outline-none"
              />
            )}

            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Bill note (optional)"
              className="mb-4 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-teal-600 focus:outline-none"
            />

            {/* Totals box */}
            <div className="mb-4 space-y-1 rounded-2xl bg-slate-100 p-3.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-600">Subtotal</span>
                <span className="tabular-nums">{formatINR(subtotal)}</span>
              </div>
              {discount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Discount</span>
                  <span className="tabular-nums">-{formatINR(discount)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-extrabold text-slate-900">
                <span>Grand Total</span>
                <span className="tabular-nums">{formatINR(grandTotal)}</span>
              </div>
            </div>

            <button
              onClick={handleGenerateBill}
              disabled={saving}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-teal-700 py-4 text-sm font-extrabold text-white shadow-md active:scale-[0.99] disabled:opacity-50"
            >
              <CheckCircle2 className="h-5 w-5" />
              {saving ? 'Saving Bill Locally...' : `Save Bill · ${formatINR(grandTotal)}`}
            </button>
          </div>
        </div>
      )}

      {receipt && (
        <ReceiptModal invoice={receipt} settings={settings} onClose={() => setReceipt(null)} />
      )}
    </div>
  );
}
