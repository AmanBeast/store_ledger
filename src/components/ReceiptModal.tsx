'use client';

import { useState } from 'react';
import { Check, Copy, Printer, Share2, X } from 'lucide-react';
import { buildReceiptText, formatDateTime, formatINR } from '@/lib/format';
import type { InvoiceWithDetails, StoreSettings } from '@/lib/types';
import { QrCodeView } from './QrCodeView';

export function ReceiptModal({
  invoice,
  settings,
  onClose,
}: {
  invoice: InvoiceWithDetails;
  settings: StoreSettings;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const receiptText = buildReceiptText(
    settings.storeName,
    settings.storePhone,
    invoice,
    settings.upiId
  );

  const upiUri =
    settings.upiId && invoice.balanceDue > 0
      ? `upi://pay?pa=${encodeURIComponent(settings.upiId)}&pn=${encodeURIComponent(
          settings.storeName
        )}&am=${invoice.balanceDue.toFixed(2)}&cu=INR&tn=${encodeURIComponent(
          invoice.invoiceNumber
        )}`
      : '';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(receiptText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleWhatsApp = () => {
    const phone = invoice.customerPhone.replace(/\D/g, '');
    const waPhone = phone.length === 10 ? `91${phone}` : phone;
    const url = waPhone
      ? `https://wa.me/${waPhone}?text=${encodeURIComponent(receiptText)}`
      : `https://wa.me/?text=${encodeURIComponent(receiptText)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 p-0 sm:items-center sm:p-4">
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-base font-bold text-slate-900">Bill Receipt</h3>
          <button
            onClick={onClose}
            className="rounded-full p-2 text-slate-500 hover:bg-slate-100"
            aria-label="Close receipt"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div
          id="printable-receipt"
          className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-4 text-sm text-slate-800"
        >
          <div className="border-b border-dashed border-slate-300 pb-3 text-center">
            <h4 className="text-lg font-extrabold text-slate-900">{settings.storeName}</h4>
            {settings.storeAddress && (
              <p className="text-xs text-slate-600">{settings.storeAddress}</p>
            )}
            {settings.storePhone && (
              <p className="text-xs text-slate-600">Ph: {settings.storePhone}</p>
            )}
          </div>

          <div className="space-y-1 border-b border-dashed border-slate-300 py-3 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">Bill No</span>
              <span className="font-mono font-semibold text-slate-900">{invoice.invoiceNumber}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Date</span>
              <span>{formatDateTime(invoice.createdAt)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Customer</span>
              <span className="font-medium">{invoice.customerName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Cashier / Device</span>
              <span>
                {invoice.employeeName} · {invoice.deviceName}
              </span>
            </div>
          </div>

          <table className="my-3 w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-left text-slate-500">
                <th className="pb-1.5 font-medium">Item</th>
                <th className="pb-1.5 text-center font-medium">Qty</th>
                <th className="pb-1.5 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70">
              {invoice.items.map((item) => (
                <tr key={item.id}>
                  <td className="py-1.5 pr-2">
                    <div className="font-medium text-slate-900">{item.productName}</div>
                    <div className="text-[11px] text-slate-500">
                      {formatINR(item.unitPrice)} / {item.unit}
                    </div>
                  </td>
                  <td className="py-1.5 text-center tabular-nums">
                    {item.qty} {item.unit}
                  </td>
                  <td className="py-1.5 text-right font-semibold tabular-nums">
                    {formatINR(item.lineTotal)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="space-y-1 border-t border-dashed border-slate-300 pt-3 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">Subtotal</span>
              <span className="tabular-nums">{formatINR(invoice.subtotal)}</span>
            </div>
            {invoice.discount > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Discount</span>
                <span className="tabular-nums">-{formatINR(invoice.discount)}</span>
              </div>
            )}
            <div className="flex justify-between pt-1 text-base font-extrabold text-slate-900">
              <span>Grand Total</span>
              <span className="tabular-nums">{formatINR(invoice.grandTotal)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Paid ({invoice.paymentModes.join(', ')})</span>
              <span className="font-semibold text-teal-700 tabular-nums">
                {formatINR(invoice.paidAmount)}
              </span>
            </div>
            {invoice.balanceDue > 0 && (
              <div className="flex justify-between text-rose-700">
                <span className="font-semibold">Balance Due</span>
                <span className="font-bold tabular-nums">{formatINR(invoice.balanceDue)}</span>
              </div>
            )}
          </div>

          {upiUri && (
            <div className="mt-4 border-t border-dashed border-slate-300 pt-3 text-center">
              <p className="mb-2 text-xs font-semibold text-slate-700">
                Scan to pay {formatINR(invoice.balanceDue)} via UPI
              </p>
              <QrCodeView value={upiUri} size={156} />
              <p className="mt-1 text-[11px] font-mono text-slate-500">{settings.upiId}</p>
            </div>
          )}

          <p className="mt-3 text-center text-[11px] text-slate-500">
            Non-GST Simple Bill · Thank you!
          </p>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2">
          <button
            onClick={handleWhatsApp}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-3 text-xs font-semibold text-white active:scale-[0.98]"
          >
            <Share2 className="h-4 w-4" />
            WhatsApp
          </button>
          <button
            onClick={handleCopy}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white py-3 text-xs font-semibold text-slate-700 active:scale-[0.98]"
          >
            {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
          <button
            onClick={() => window.print()}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-teal-700 py-3 text-xs font-semibold text-white active:scale-[0.98]"
          >
            <Printer className="h-4 w-4" />
            Print
          </button>
        </div>
      </div>
    </div>
  );
}
