'use client';

import { useMemo, useState } from 'react';
import { AlertCircle, ArrowUpDown, History, Package, Plus, Search, X } from 'lucide-react';
import { formatDateTime, formatINR } from '@/lib/format';
import { recordInventoryAdjustment, recordProductUpsert } from '@/lib/sync';
import type { InventoryEvent, ProductWithStock, StockEventType } from '@/lib/types';

export function StockView({
  products,
  inventoryEvents,
}: {
  products: ProductWithStock[];
  inventoryEvents: InventoryEvent[];
}) {
  const [section, setSection] = useState<'products' | 'movements'>('products');
  const [query, setQuery] = useState('');

  // Product modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ProductWithStock | null>(null);
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [category, setCategory] = useState('Staples');
  const [unit, setUnit] = useState('pkt');
  const [price, setPrice] = useState('');
  const [costPrice, setCostPrice] = useState('');
  const [lowStock, setLowStock] = useState('10');
  const [openingStock, setOpeningStock] = useState('');

  // Adjust stock modal
  const [adjustProduct, setAdjustProduct] = useState<ProductWithStock | null>(null);
  const [adjType, setAdjType] = useState<StockEventType>('PURCHASE');
  const [adjQty, setAdjQty] = useState('');
  const [adjReason, setAdjReason] = useState('');

  const filteredProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products
      .filter(
        (p) =>
          !q ||
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.barcode.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q)
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [products, query]);

  const lowStockCount = useMemo(
    () => products.filter((p) => p.active && p.stock <= p.lowStockThreshold).length,
    [products]
  );

  const openModal = (p?: ProductWithStock) => {
    setEditing(p ?? null);
    setName(p?.name ?? '');
    setSku(p?.sku ?? '');
    setBarcode(p?.barcode ?? '');
    setCategory(p?.category ?? 'Staples');
    setUnit(p?.unit ?? 'pkt');
    setPrice(p ? String(p.price) : '');
    setCostPrice(p ? String(p.costPrice) : '');
    setLowStock(p ? String(p.lowStockThreshold) : '10');
    setOpeningStock('');
    setModalOpen(true);
  };

  const handleSaveProduct = async () => {
    if (!name.trim() || !(Number(price) >= 0)) return;
    await recordProductUpsert({
      id: editing?.id,
      name: name.trim(),
      sku: sku.trim(),
      barcode: barcode.trim(),
      category: category.trim() || 'General',
      unit: unit.trim() || 'pcs',
      price: Number(price) || 0,
      costPrice: Number(costPrice) || 0,
      lowStockThreshold: Number(lowStock) || 0,
      active: editing?.active ?? true,
      openingStock: !editing ? Number(openingStock) || 0 : undefined,
    });
    setModalOpen(false);
  };

  const handleAdjustStock = async () => {
    if (!adjustProduct) return;
    const qty = Number(adjQty);
    if (!qty || qty === 0) return;
    await recordInventoryAdjustment(adjustProduct.id, adjType, qty, adjReason);
    setAdjustProduct(null);
    setAdjQty('');
    setAdjReason('');
  };

  return (
    <div className="space-y-3 pb-6">
      <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-slate-200/70 p-1 text-xs font-bold">
        <button
          onClick={() => setSection('products')}
          className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 transition ${
            section === 'products' ? 'bg-white text-teal-800 shadow-sm' : 'text-slate-600'
          }`}
        >
          <Package className="h-4 w-4" />
          Products ({products.length})
        </button>
        <button
          onClick={() => setSection('movements')}
          className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 transition ${
            section === 'movements' ? 'bg-white text-teal-800 shadow-sm' : 'text-slate-600'
          }`}
        >
          <History className="h-4 w-4" />
          Stock Ledger ({inventoryEvents.length})
        </button>
      </div>

      {section === 'products' ? (
        <>
          {lowStockCount > 0 && (
            <div className="flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900">
              <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
              <span>
                <strong>{lowStockCount}</strong> item{lowStockCount > 1 ? 's are' : ' is'} running
                low on stock.
              </span>
            </div>
          )}

          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search products, SKU, barcode..."
                className="w-full rounded-2xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm shadow-sm focus:border-teal-600 focus:outline-none"
              />
            </div>
            <button
              onClick={() => openModal()}
              className="flex items-center gap-1 rounded-2xl bg-teal-700 px-3.5 text-xs font-bold text-white shadow-sm"
            >
              <Plus className="h-4 w-4" />
              Add
            </button>
          </div>

          <div className="space-y-2.5">
            {filteredProducts.map((p) => {
              const isLow = p.stock <= p.lowStockThreshold;
              return (
                <div
                  key={p.id}
                  className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900">{p.name}</div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {p.category} · {formatINR(p.price)}/{p.unit}
                        {p.sku ? ` · ${p.sku}` : ''}
                      </div>
                    </div>
                    <div className="text-right">
                      <div
                        className={`text-sm font-extrabold tabular-nums ${
                          p.stock <= 0
                            ? 'text-rose-600'
                            : isLow
                              ? 'text-amber-600'
                              : 'text-teal-800'
                        }`}
                      >
                        {p.stock} {p.unit}
                      </div>
                      {isLow && (
                        <div className="text-[10px] font-bold uppercase text-amber-600">
                          Low stock
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="mt-3 flex gap-2 border-t border-slate-100 pt-2.5">
                    <button
                      onClick={() => openModal(p)}
                      className="flex-1 rounded-xl border border-slate-200 bg-slate-50 py-2 text-xs font-semibold text-slate-700"
                    >
                      Edit Product
                    </button>
                    <button
                      onClick={() => {
                        setAdjustProduct(p);
                        setAdjType('PURCHASE');
                        setAdjQty('');
                        setAdjReason('');
                      }}
                      className="flex flex-1 items-center justify-center gap-1 rounded-xl bg-teal-50 py-2 text-xs font-bold text-teal-800"
                    >
                      <ArrowUpDown className="h-3.5 w-3.5" />
                      Adjust Stock
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white shadow-sm">
          {inventoryEvents.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-500">No stock events yet.</p>
          ) : (
            inventoryEvents.slice(0, 60).map((ev) => (
              <div key={ev.id} className="flex items-center justify-between px-4 py-3 text-xs">
                <div className="min-w-0 pr-2">
                  <div className="truncate font-semibold text-slate-900">{ev.productName}</div>
                  <div className="text-[11px] text-slate-500">
                    {ev.type} · {ev.reason} · {ev.employeeName}
                  </div>
                  <div className="text-[10px] text-slate-400">{formatDateTime(ev.createdAt)}</div>
                </div>
                <span
                  className={`shrink-0 rounded-lg px-2 py-1 font-mono font-bold tabular-nums ${
                    ev.delta >= 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                  }`}
                >
                  {ev.delta >= 0 ? '+' : ''}
                  {ev.delta}
                </span>
              </div>
            ))
          )}
        </div>
      )}

      {/* Product Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 p-0 sm:items-center sm:p-4">
          <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editing ? 'Edit Product' : 'Add Product'}
              </h3>
              <button
                onClick={() => setModalOpen(false)}
                className="rounded-full p-2 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-3">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Product Name *"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="Category"
                  className="rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
                <input
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  placeholder="Unit (pkt/kg/pcs)"
                  className="rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="number"
                  inputMode="decimal"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="Selling Price (₹) *"
                  className="rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold"
                />
                <input
                  type="number"
                  inputMode="decimal"
                  value={costPrice}
                  onChange={(e) => setCostPrice(e.target.value)}
                  placeholder="Cost Price (₹)"
                  className="rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  placeholder="SKU (optional)"
                  className="rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
                <input
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  placeholder="Barcode (optional)"
                  className="rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="number"
                  value={lowStock}
                  onChange={(e) => setLowStock(e.target.value)}
                  placeholder="Low stock alert"
                  className="rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
                {!editing && (
                  <input
                    type="number"
                    value={openingStock}
                    onChange={(e) => setOpeningStock(e.target.value)}
                    placeholder="Opening stock"
                    className="rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                  />
                )}
              </div>
              <button
                onClick={handleSaveProduct}
                className="w-full rounded-xl bg-teal-700 py-3.5 text-sm font-bold text-white"
              >
                {editing ? 'Save Product' : 'Add Product'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Stock Adjustment Modal */}
      {adjustProduct && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 p-0 sm:items-center sm:p-4">
          <div className="w-full max-w-md rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Adjust Stock</h3>
              <button
                onClick={() => setAdjustProduct(null)}
                className="rounded-full p-2 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mb-3 text-xs text-slate-600">
              {adjustProduct.name} · Current:{' '}
              <strong>
                {adjustProduct.stock} {adjustProduct.unit}
              </strong>
            </p>
            <div className="space-y-3">
              <div className="grid grid-cols-4 gap-1.5">
                {(['PURCHASE', 'RETURN', 'DAMAGE', 'ADJUSTMENT'] as StockEventType[]).map((t) => (
                  <button
                    key={t}
                    onClick={() => setAdjType(t)}
                    className={`rounded-xl py-2 text-[10px] font-bold ${
                      adjType === t
                        ? 'bg-teal-700 text-white'
                        : 'border border-slate-200 bg-slate-50 text-slate-700'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
              <input
                type="number"
                inputMode="decimal"
                value={adjQty}
                onChange={(e) => setAdjQty(e.target.value)}
                placeholder={
                  adjType === 'ADJUSTMENT' ? 'Delta (e.g. -2 or +5)' : `Quantity (${adjustProduct.unit})`
                }
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold"
              />
              <input
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                placeholder="Reason (e.g. Supplier delivery)"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              />
              <button
                onClick={handleAdjustStock}
                className="w-full rounded-xl bg-teal-700 py-3.5 text-sm font-bold text-white"
              >
                Save Stock Event
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
