import { db } from './db';
import {
  applyIncomingSyncEvent,
  getCheckpointMap,
  getDeltaEvents,
  markEventsSynced,
  onLocalSyncEvent,
} from './sync';
import type {
  ConnectionState,
  DeviceRecord,
  PairingAnswerPayload,
  PairingOfferPayload,
  StoreSettings,
  SyncEvent,
} from './types';

export interface PeerInfo {
  deviceId: string;
  name: string;
  state: ConnectionState;
  lastError?: string;
  lastSyncAt?: string;
}

type WireMessage =
  | { type: 'SYNC_HELLO'; deviceId: string; checkpoints: Record<string, number> }
  | { type: 'SYNC_EVENTS'; events: SyncEvent[] }
  | { type: 'SYNC_ACK'; eventIds: string[] }
  | { type: 'PING'; ts: number }
  | { type: 'PONG'; ts: number }
  | { type: 'CHUNK'; msgId: string; index: number; total: number; data: string };

const CHUNK_SIZE = 12000;

async function waitForIceGathering(pc: RTCPeerConnection, timeoutMs = 4500): Promise<void> {
  if (pc.iceGatheringState === 'complete') return;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      pc.removeEventListener('icegatheringstatechange', handler);
      resolve();
    }, timeoutMs);
    const handler = () => {
      if (pc.iceGatheringState === 'complete') {
        clearTimeout(timer);
        pc.removeEventListener('icegatheringstatechange', handler);
        resolve();
      }
    };
    pc.addEventListener('icegatheringstatechange', handler);
  });
}

function buildIceConfig(optionalStunServer?: string): RTCConfiguration {
  const trimmed = (optionalStunServer ?? '').trim();
  if (!trimmed) {
    // Pure LAN Wi-Fi mode: zero external STUN/signaling servers required
    return { iceServers: [] };
  }
  return { iceServers: [{ urls: trimmed }] };
}

class PeerManager {
  private peers = new Map<
    string,
    {
      pc: RTCPeerConnection;
      dc: RTCDataChannel | null;
      info: PeerInfo;
      incomingChunks: Map<string, { total: number; parts: string[] }>;
    }
  >();
  private listeners = new Set<(peers: PeerInfo[]) => void>();
  private unsubscribeLocal: (() => void) | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      this.unsubscribeLocal = onLocalSyncEvent((ev) => {
        void this.broadcastEvent(ev);
      });
    }
  }

  subscribe(listener: (peers: PeerInfo[]) => void): () => void {
    this.listeners.add(listener);
    listener(this.getPeers());
    return () => this.listeners.delete(listener);
  }

  private emit() {
    const snapshot = this.getPeers();
    for (const l of this.listeners) {
      try {
        l(snapshot);
      } catch {
        // ignore
      }
    }
  }

  getPeers(): PeerInfo[] {
    return Array.from(this.peers.values()).map((p) => ({ ...p.info }));
  }

  getPeerState(deviceId: string): ConnectionState {
    return this.peers.get(deviceId)?.info.state ?? 'offline';
  }

  private sendJson(peerKey: string, msg: WireMessage) {
    const entry = this.peers.get(peerKey);
    if (!entry?.dc || entry.dc.readyState !== 'open') return;
    const raw = JSON.stringify(msg);
    if (raw.length <= CHUNK_SIZE) {
      entry.dc.send(raw);
      return;
    }
    const msgId = Math.random().toString(36).slice(2, 10);
    const total = Math.ceil(raw.length / CHUNK_SIZE);
    for (let i = 0; i < total; i++) {
      const chunk: WireMessage = {
        type: 'CHUNK',
        msgId,
        index: i,
        total,
        data: raw.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE),
      };
      entry.dc.send(JSON.stringify(chunk));
    }
  }

  private attachDataChannel(peerKey: string, dc: RTCDataChannel) {
    const entry = this.peers.get(peerKey);
    if (!entry) return;
    entry.dc = dc;

    dc.onopen = async () => {
      entry.info.state = 'synchronizing';
      this.emit();
      const settings = await db.settings.get('local');
      if (settings) {
        const checkpoints = await getCheckpointMap();
        this.sendJson(peerKey, {
          type: 'SYNC_HELLO',
          deviceId: settings.deviceId,
          checkpoints,
        });
      }
    };

    dc.onclose = () => {
      entry.info.state = 'offline';
      this.emit();
    };

    dc.onerror = () => {
      entry.info.state = 'failed';
      entry.info.lastError = 'DataChannel error';
      this.emit();
    };

    dc.onmessage = async (ev) => {
      try {
        const parsed = JSON.parse(String(ev.data)) as WireMessage;
        if (parsed.type === 'CHUNK') {
          let buf = entry.incomingChunks.get(parsed.msgId);
          if (!buf) {
            buf = { total: parsed.total, parts: new Array(parsed.total).fill('') };
            entry.incomingChunks.set(parsed.msgId, buf);
          }
          buf.parts[parsed.index] = parsed.data;
          if (buf.parts.every((p) => p.length > 0)) {
            entry.incomingChunks.delete(parsed.msgId);
            const full = JSON.parse(buf.parts.join('')) as WireMessage;
            await this.handleMessage(peerKey, full);
          }
          return;
        }
        await this.handleMessage(peerKey, parsed);
      } catch {
        // ignore malformed frame
      }
    };
  }

  private async handleMessage(peerKey: string, msg: WireMessage) {
    const entry = this.peers.get(peerKey);
    if (!entry) return;

    switch (msg.type) {
      case 'SYNC_HELLO': {
        entry.info.state = 'synchronizing';
        this.emit();
        const delta = await getDeltaEvents(msg.checkpoints);
        if (delta.length > 0) {
          this.sendJson(peerKey, { type: 'SYNC_EVENTS', events: delta });
        }
        const myCheckpoints = await getCheckpointMap();
        const mySettings = await db.settings.get('local');
        if (mySettings) {
          // Send our checkpoint back only once when needed, wait small check
          const lastSyncedAt = new Date().toISOString();
          entry.info.lastSyncAt = lastSyncedAt;
          entry.info.state = 'online';
          await db.devices.update(peerKey, { lastSeenAt: lastSyncedAt, lastSyncAt: lastSyncedAt });
          this.emit();
        }
        void myCheckpoints;
        break;
      }
      case 'SYNC_EVENTS': {
        entry.info.state = 'synchronizing';
        this.emit();
        const ackIds: string[] = [];
        for (const ev of msg.events) {
          const res = await applyIncomingSyncEvent(ev);
          if (res.status === 'applied' || res.status === 'duplicate' || res.status === 'conflict') {
            ackIds.push(ev.id);
          }
        }
        if (ackIds.length > 0) {
          this.sendJson(peerKey, { type: 'SYNC_ACK', eventIds: ackIds });
        }
        const now = new Date().toISOString();
        entry.info.lastSyncAt = now;
        entry.info.state = 'online';
        await db.devices.update(peerKey, { lastSeenAt: now, lastSyncAt: now });
        this.emit();
        break;
      }
      case 'SYNC_ACK': {
        await markEventsSynced(msg.eventIds);
        const now = new Date().toISOString();
        entry.info.lastSyncAt = now;
        entry.info.state = 'online';
        await db.devices.update(peerKey, { lastSeenAt: now, lastSyncAt: now });
        this.emit();
        break;
      }
      case 'PING': {
        this.sendJson(peerKey, { type: 'PONG', ts: msg.ts });
        break;
      }
      case 'PONG': {
        const now = new Date().toISOString();
        await db.devices.update(peerKey, { lastSeenAt: now });
        break;
      }
      default:
        break;
    }
  }

  async broadcastEvent(event: SyncEvent) {
    for (const [key, entry] of this.peers.entries()) {
      if (entry.dc?.readyState === 'open') {
        this.sendJson(key, { type: 'SYNC_EVENTS', events: [event] });
      }
    }
  }

  async syncAllNow() {
    const settings = await db.settings.get('local');
    if (!settings) return;
    const checkpoints = await getCheckpointMap();
    for (const [key, entry] of this.peers.entries()) {
      if (entry.dc?.readyState === 'open') {
        entry.info.state = 'synchronizing';
        this.emit();
        this.sendJson(key, {
          type: 'SYNC_HELLO',
          deviceId: settings.deviceId,
          checkpoints,
        });
      }
    }
  }

  /** Host creates a WebRTC Offer to pair with a peer device */
  async createPairingOffer(settings: StoreSettings): Promise<{
    pendingKey: string;
    offer: PairingOfferPayload;
  }> {
    const pendingKey = 'pending_host_' + Date.now();
    const pc = new RTCPeerConnection(buildIceConfig(settings.optionalStunServer));
    const dc = pc.createDataChannel('storeledger-sync', { ordered: true });

    const entry = {
      pc,
      dc,
      info: { deviceId: pendingKey, name: 'Pending Peer', state: 'offline' as ConnectionState },
      incomingChunks: new Map<string, { total: number; parts: string[] }>(),
    };
    this.peers.set(pendingKey, entry);

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        entry.info.state = 'online';
      } else if (pc.connectionState === 'failed') {
        entry.info.state = 'failed';
      } else if (pc.connectionState === 'disconnected' || pc.connectionState === 'closed') {
        entry.info.state = 'offline';
      }
      this.emit();
    };

    this.attachDataChannel(pendingKey, dc);

    const offerDesc = await pc.createOffer();
    await pc.setLocalDescription(offerDesc);
    await waitForIceGathering(pc);

    const offer: PairingOfferPayload = {
      kind: 'OFFER',
      storeId: settings.storeId,
      storeName: settings.storeName,
      fromDevice: {
        id: settings.deviceId,
        name: settings.deviceName,
        deviceCode: settings.deviceCode,
        employeeName: settings.employeeName,
        role: settings.role,
        publicKeyJwk: settings.publicKeyJwk,
        fingerprint: settings.fingerprint,
      },
      sdp: pc.localDescription!,
      createdAt: new Date().toISOString(),
    };

    return { pendingKey, offer };
  }

  /** Host completes pairing after scanning/pasting peer's Answer */
  async acceptPairingAnswer(
    pendingKey: string,
    answer: PairingAnswerPayload,
    trustedDevice: DeviceRecord
  ): Promise<void> {
    const entry = this.peers.get(pendingKey);
    if (!entry) throw new Error('Pairing session expired. Please generate a new Offer.');

    this.peers.delete(pendingKey);
    entry.info.deviceId = trustedDevice.id;
    entry.info.name = trustedDevice.name;
    this.peers.set(trustedDevice.id, entry);
    if (entry.dc) {
      this.attachDataChannel(trustedDevice.id, entry.dc);
    }

    await entry.pc.setRemoteDescription(new RTCSessionDescription(answer.sdp));
    this.emit();
  }

  /** Joiner accepts Host's Offer and generates an Answer */
  async acceptOfferAndCreateAnswer(
    settings: StoreSettings,
    offer: PairingOfferPayload
  ): Promise<{ answer: PairingAnswerPayload; hostDevice: PairingOfferPayload['fromDevice'] }> {
    const pc = new RTCPeerConnection(buildIceConfig(settings.optionalStunServer));
    const peerKey = offer.fromDevice.id;

    const entry = {
      pc,
      dc: null as RTCDataChannel | null,
      info: { deviceId: peerKey, name: offer.fromDevice.name, state: 'offline' as ConnectionState },
      incomingChunks: new Map<string, { total: number; parts: string[] }>(),
    };
    this.peers.set(peerKey, entry);

    pc.ondatachannel = (ev) => {
      this.attachDataChannel(peerKey, ev.channel);
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        entry.info.state = 'online';
      } else if (pc.connectionState === 'failed') {
        entry.info.state = 'failed';
      } else if (pc.connectionState === 'disconnected' || pc.connectionState === 'closed') {
        entry.info.state = 'offline';
      }
      this.emit();
    };

    await pc.setRemoteDescription(new RTCSessionDescription(offer.sdp));
    const answerDesc = await pc.createAnswer();
    await pc.setLocalDescription(answerDesc);
    await waitForIceGathering(pc);

    const answer: PairingAnswerPayload = {
      kind: 'ANSWER',
      storeId: offer.storeId,
      fromDevice: {
        id: settings.deviceId,
        name: settings.deviceName,
        deviceCode: settings.deviceCode,
        employeeName: settings.employeeName,
        role: settings.role,
        publicKeyJwk: settings.publicKeyJwk,
        fingerprint: settings.fingerprint,
      },
      sdp: pc.localDescription!,
      createdAt: new Date().toISOString(),
    };

    this.emit();
    return { answer, hostDevice: offer.fromDevice };
  }

  disconnectPeer(deviceId: string) {
    const entry = this.peers.get(deviceId);
    if (!entry) return;
    try {
      entry.dc?.close();
      entry.pc.close();
    } catch {
      // ignore
    }
    this.peers.delete(deviceId);
    this.emit();
  }

  dispose() {
    for (const key of Array.from(this.peers.keys())) {
      this.disconnectPeer(key);
    }
    this.unsubscribeLocal?.();
  }
}

export const peerManager = new PeerManager();
