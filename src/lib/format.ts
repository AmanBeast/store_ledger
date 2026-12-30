import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { InvoiceWithDetails } from './types';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatINR(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: safe % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

export function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function formatShortTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

export function formatDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

export function isToday(iso: string): boolean {
  const d = new Date(iso);
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

export function roundMoney(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function buildReceiptText(
  storeName: string,
  storePhone: string,
  invoice: InvoiceWithDetails,
  upiId?: string
): string {
  const lines: string[] = [];
  lines.push(`*${storeName}*`);
  if (storePhone) lines.push(`Ph: ${storePhone}`);
  lines.push(`Bill: ${invoice.invoiceNumber}`);
  lines.push(`Date: ${formatDateTime(invoice.createdAt)}`);
  lines.push(`Customer: ${invoice.customerName}`);
  lines.push('------------------------');
  for (const item of invoice.items) {
    lines.push(
      `${item.productName} (${item.qty} ${item.unit} × ${formatINR(item.unitPrice)}) = ${formatINR(item.lineTotal)}`
    );
  }
  lines.push('------------------------');
  lines.push(`Subtotal: ${formatINR(invoice.subtotal)}`);
  if (invoice.discount > 0) {
    lines.push(`Discount: -${formatINR(invoice.discount)}`);
  }
  lines.push(`*Total: ${formatINR(invoice.grandTotal)}*`);
  lines.push(`Paid: ${formatINR(invoice.paidAmount)}`);
  if (invoice.balanceDue > 0) {
    lines.push(`Balance Due: ${formatINR(invoice.balanceDue)}`);
  }
  lines.push(`Status: ${invoice.status}`);
  if (upiId && invoice.balanceDue > 0) {
    lines.push(`UPI ID: ${upiId}`);
  }
  lines.push('Thank you for shopping with us!');
  return lines.join('\n');
}

export function downloadFile(filename: string, content: string, mime = 'application/json') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
