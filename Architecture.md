IMPORTANT ARCHITECTURE CHANGE: SERVERLESS LOCAL-FIRST P2P BILLING SYSTEM

Redesign the entire General Store Billing and Management System using a Local-First and Peer-to-Peer (P2P) architecture.

The primary objective is to eliminate the need for a paid cloud database subscription, hosted backend, or centralized database server.

The application should work independently on each device and synchronize its data directly with other authorized devices.

1. Core Architecture

Use a decentralized, local-first architecture.

Technology stack:

Frontend: React / Next.js.
Database: IndexedDB.
Database management: Dexie.js.
Peer-to-peer communication: WebRTC DataChannels.
Data synchronization: CRDT-based synchronization or an equivalent reliable event-based synchronization mechanism.
Encryption: Web Crypto API.
Offline support: Service Workers and PWA.
Local application storage: IndexedDB.

Do not make Supabase, Firebase, PostgreSQL hosting, or any paid cloud database a requirement.

All essential billing functionality must work without an internet connection.

2. Local Database

Every authorized device must maintain its own local database.

Store the following information locally:

Products.
Customers.
Invoices.
Invoice items.
Payments.
Credit balances.
Inventory records.
Employee information.
Activity logs.
Application settings.

Use IndexedDB through Dexie.js.

The application must be able to:

Create bills offline.
Search products offline.
Search customers offline.
Record payments offline.
View transaction history offline.
Calculate outstanding balances offline.
Generate invoices offline.

Never depend on a remote database to complete a normal billing operation.

3. Peer-to-Peer Device Synchronization

Implement direct peer-to-peer synchronization using WebRTC.

Support the following devices:

Admin's mobile phone.
Employee mobile phones.
Shop computer.
Shop tablet.

Each device should be able to connect to authorized devices and exchange updates.

Synchronization requirements:

When a new bill is created, generate a unique transaction ID.
Save the bill immediately in the local database.
Add the transaction to a synchronization queue.
Send the transaction to connected peers.
Other devices validate and save the incoming transaction.
Update their dashboards automatically.
Synchronize pending changes when disconnected devices reconnect.

Implement automatic reconnection and retry mechanisms.

Do not send the entire database every time. Synchronize only new or modified records and necessary metadata.

4. Device Pairing and Discovery

Create a simple device-pairing interface.

Admin should be able to authorize new devices.

Support:

QR-code-based device pairing.
Manual pairing codes.
Device approval by admin.
Device removal.
Connected-device list.
Last synchronization timestamp.
Connection status.

Display devices as:

Online.
Offline.
Synchronizing.
Sync failed.

Use local-network discovery where supported.

For remote peer connections, make signaling an optional component. Support manual exchange of WebRTC connection information through QR codes or another secure pairing method.

Do not make a paid signaling service mandatory.

5. Data Synchronization and Conflict Management

This is a critical requirement.

Implement reliable synchronization that prevents data loss and duplicate transactions.

Use:

Unique transaction IDs.
Device IDs.
Event timestamps.
Logical clocks or version metadata.
Idempotent transaction processing.
Conflict detection.
Synchronization checkpoints.

Financial records must be append-only.

Never silently overwrite a payment or invoice.

If two devices modify the same customer or product simultaneously, detect the conflict and provide a clear resolution process.

For payments and invoices, preserve the complete transaction history.

For inventory, use an event-based stock ledger instead of simply overwriting the current stock quantity.

Do not allow synchronization conflicts to silently create incorrect balances.

Use per-device invoice numbering or another collision-safe invoice numbering system.

6. Real-Time Admin Dashboard

The admin dashboard must receive updates from connected peer devices.

Whenever a cashier:

Creates a bill.
Receives a payment.
Records a credit transaction.
Adds a customer.
Changes a product price.
Updates inventory.

The admin dashboard should reflect the change automatically.

Display:

Employee name.
Device name.
Transaction ID.
Invoice number.
Amount.
Payment status.
Remaining balance.
Transaction date and time.
Synchronization status.

If the admin is offline, show the latest locally synchronized information and indicate that some devices may have pending updates.

7. Live Search

Build a completely local-first live search system.

Search directly from IndexedDB without waiting for a server response.

Support instant searching for:

Products.
Customers.
Phone numbers.
Invoice numbers.
Payments.
Transactions.

Search should work without internet.

Use efficient database indexes and debouncing where appropriate.

8. Security

Since there is no centralized authentication server, implement secure device-based authentication.

Requirements:

Generate a unique identity for each device.
Admin must authorize devices.
Use public/private key-based device identities.
Encrypt peer-to-peer communication.
Verify incoming transactions.
Reject unauthorized devices.
Implement role-based permissions.
Protect local application data.
Provide secure device revocation.

Never trust an incoming transaction merely because it came through an established peer connection.

Maintain a signed transaction history wherever practical.

9. Backup and Recovery

Although the application should not require cloud storage, it must have a reliable backup system.

Implement:

Encrypted database backup.
Export complete business data.
Import existing backup.
Download backup as a file.
Restore database from backup.
Optional encrypted backup transfer to another authorized device.

Allow the admin to create backups manually and configure automatic local backup reminders.

Display the last successful backup date.

Warn the admin if all devices have unsynchronized transactions.

10. No Paid Infrastructure Requirement

The application must not require:

Paid database hosting.
Paid cloud storage.
Paid authentication services.
Paid API subscriptions.
A permanently running central application server.

All core operations must run locally.

Use direct P2P connections wherever possible.

If optional infrastructure is required for remote device discovery or NAT traversal, make it replaceable and clearly document the dependency.

The application must remain fully usable on a local network without any external internet service.

11. Important Business Rules

Never sacrifice financial accuracy for synchronization speed.

Never duplicate a bill during synchronization.
Never duplicate a payment.
Never silently delete financial records.
Never overwrite existing payment history.
Maintain a complete audit trail.
Ensure that every transaction has a unique ID.
Use atomic local database transactions.
Clearly identify unsynchronized transactions.
Show when a dashboard's information may be outdated.

For critical operations, use a transaction ledger as the source of truth and calculate balances from verified records.

12. Final Objective

Build a decentralized General Store Billing System where every authorized phone, tablet, or computer can operate independently, save its own data, and synchronize directly with other devices.

The application should function without a paid database subscription or permanently running backend server.

Prioritize:

Financial accuracy.
Offline functionality.
Secure P2P synchronization.
Simple mobile experience.
Reliable backups.
Easy device management.

Do not deliver only a visual prototype. Implement the actual local database, offline billing, P2P communication, synchronization, security, and conflict management.

Test the application with multiple devices, disconnected networks, simultaneous billing, and interrupted synchronization before considering it production-ready.