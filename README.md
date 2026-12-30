# StoreLedger — Local-First P2P Store Billing (Android PWA)

A **serverless, LAN-first, offline-first billing and credit ledger** designed for Indian general stores with **2–5 authorized devices** (owner's phone, cashier phones, shop tablet/PC).

## Key Features
- **Zero Paid Cloud / Backend**: No Supabase, Firebase, hosted PostgreSQL, or mandatory signaling server.
- **Offline-First Local Database**: Powered by **IndexedDB + Dexie.js**. Billing, product/customer search, credit balances, stock adjustments, and receipts work 100% offline.
- **Non-GST Simple Billing**: Fast mobile POS with `₹` (INR) formatting, Cash / UPI / Card / Credit payment modes, partial payments, per-bill discounts, WhatsApp receipt sharing, print support, and optional UPI payment QR on unpaid bills.
- **Append-Only Financial & Stock Ledgers**: Bills, payments, and inventory movements are never silently overwritten or deleted. Customer outstanding balances and product stock are computed directly from verified ledger events.
- **Collision-Safe Invoice Numbers**: Per-device numbering (`INV-<CODE>-<YYYYMMDD>-<SEQ>`).
- **Cryptographic Device Identity**: Each device generates an **ECDSA P-256** keypair via Web Crypto API. Every sync event is signed and verified; revoked or unauthorized devices are rejected.
- **Encrypted LAN P2P Sync (WebRTC DataChannels)**: QR / manual Offer–Answer pairing over the shop's Wi-Fi with delta sync (only new/missing events), idempotent duplicate detection, Lamport logical clocks, and manual conflict resolution for concurrent product/customer edits.
- **Encrypted Backup & Restore**: Full database export/import encrypted with **AES-GCM-256 (PBKDF2-SHA256, 100k iterations)** plus backup reminders.

## Running Locally & Installing on Android

```bash
npm install
npm run dev
```

1. Open the app URL on your Android phone in **Chrome** (for full camera QR + Web Crypto + Service Worker on LAN, serve via HTTPS or `localhost`/port-forwarding in Chrome DevTools).
2. Tap **Menu (⋮) → Install app / Add to Home screen** to install StoreLedger like a native Android app.
3. On the **Owner Phone**, complete **Owner Setup** (optionally check "Load sample Indian kirana products & customers").
4. On each **Cashier Phone**, complete **Cashier Device** setup, then go to **Sync → Pair QR** and complete the one-time Offer/Answer QR scan on the same Wi-Fi network.

## Static Production Build

```bash
npm run typecheck
npm run build
```

The static export is generated in `out/` and can be hosted anywhere (GitHub Pages, Cloudflare Pages free tier, Netlify free tier, or a simple local LAN static file server).

## Browser P2P Limitations & Recovery
- Browsers cannot run raw mDNS peer discovery without a signaling channel, so initial pairing/reconnection uses the **QR Offer/Answer** exchange (no paid server required).
- If Android suspends the browser tab or Wi-Fi drops, cashier devices keep billing offline safely. Reconnect via **Pair QR** when back on the same Wi-Fi—only unsynced delta events are exchanged, with duplicate protection.
- Web Crypto API and camera QR scanning require a **secure context** (`https://` or `http://localhost`). For testing across phones on LAN Wi-Fi, use a local HTTPS dev proxy/tunnel or Chrome's port forwarding; manual copy-paste pairing codes always work as a fallback.
