'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Camera, X } from 'lucide-react';

export function QrScannerModal({
  title = 'Scan QR Code',
  onScan,
  onClose,
}: {
  title?: string;
  onScan: (value: string) => void;
  onClose: () => void;
}) {
  const elementId = 'qr-reader-' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const [error, setError] = useState('');
  const [manual, setManual] = useState('');
  const stoppedRef = useRef(false);

  useEffect(() => {
    let html5Qr: { stop: () => Promise<void>; clear: () => void } | null = null;

    async function start() {
      try {
        const mod = await import('html5-qrcode');
        const scanner = new mod.Html5Qrcode(elementId);
        html5Qr = scanner;
        await scanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 220, height: 220 } },
          (decodedText: string) => {
            if (stoppedRef.current) return;
            stoppedRef.current = true;
            scanner.stop().catch(() => undefined);
            onScan(decodedText);
          },
          () => undefined
        );
      } catch (err) {
        setError(
          err instanceof Error
            ? `Camera unavailable (${err.message}). Paste the pairing code below.`
            : 'Camera unavailable. Paste the pairing code below.'
        );
      }
    }

    start();

    return () => {
      stoppedRef.current = true;
      if (html5Qr) {
        html5Qr
          .stop()
          .then(() => html5Qr?.clear())
          .catch(() => undefined);
      }
    };
  }, [elementId, onScan]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 p-0 sm:items-center sm:p-4">
      <div className="w-full max-w-md rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Camera className="h-5 w-5 text-teal-700" />
            <h3 className="text-base font-semibold text-slate-900">{title}</h3>
          </div>
          <button
            onClick={onClose}
            className="rounded-full p-2 text-slate-500 hover:bg-slate-100"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div
          id={elementId}
          className="mb-3 min-h-[200px] overflow-hidden rounded-2xl border border-slate-200 bg-slate-950"
        />

        {error && (
          <p className="mb-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">{error}</p>
        )}

        <div className="space-y-2">
          <label className="block text-xs font-medium text-slate-600">Or paste code manually</label>
          <textarea
            value={manual}
            onChange={(e) => setManual(e.target.value)}
            rows={3}
            placeholder="Paste pairing code here..."
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono focus:border-teal-600 focus:outline-none"
          />
          <button
            onClick={() => {
              if (manual.trim()) onScan(manual.trim());
            }}
            disabled={!manual.trim()}
            className="w-full rounded-xl bg-teal-700 py-3 text-sm font-semibold text-white disabled:opacity-40"
          >
            Use Pasted Code
          </button>
        </div>
      </div>
    </div>
  );
}
