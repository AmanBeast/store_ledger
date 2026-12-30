FINAL ARCHITECTURAL REQUIREMENT

Build this application as a LAN-first, local-first decentralized billing system for a single Indian general store with 2–5 authorized devices.

All devices must maintain independent local databases using IndexedDB and Dexie.js.

Use WebRTC DataChannels for encrypted peer-to-peer communication over the shop's Wi-Fi network.

The owner's phone should be the preferred synchronization coordinator, device authorization manager, and primary backup destination.

Cashier devices must continue working independently when the owner's phone or Wi-Fi network is unavailable.

Implement reliable event-based synchronization with unique transaction IDs, duplicate detection, transaction validation, conflict detection, and automatic synchronization when devices reconnect.

All billing, payment, customer, product, inventory, and search operations must work offline.

Financial records must never be silently overwritten or deleted.

Provide encrypted manual backup and restore functionality.

Do not introduce a mandatory hosted database, paid cloud backend, or permanently running central server.

Use QR-based device pairing and avoid mandatory third-party signaling infrastructure. Clearly document the limitations of browser-based P2P connections and provide a secure reconnection mechanism.

The final system must be tested on real Android phones and desktop browsers connected to the same Wi-Fi network.

Prioritize financial correctness and data recovery over synchronization speed.