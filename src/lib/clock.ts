export function randomId(prefix = 'id', len = 8): string {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex.slice(0, len * 2)}`;
}

export function generateDeviceCode(name: string): string {
  const clean = name.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 2) || 'DV';
  const rand = new Uint8Array(1);
  crypto.getRandomValues(rand);
  const num = (rand[0] % 90) + 10;
  return `${clean}${num}`;
}

export function makeEventId(deviceId: string, lamport: number): string {
  const shortDev = deviceId.replace(/[^a-zA-Z0-9]/g, '').slice(-6);
  const rand = new Uint8Array(3);
  crypto.getRandomValues(rand);
  const suffix = Array.from(rand, (b) => b.toString(16).padStart(2, '0')).join('');
  return `evt_${shortDev}_${lamport}_${suffix}`;
}

export function formatInvoiceNumber(deviceCode: string, dateKey: string, seq: number): string {
  return `INV-${deviceCode}-${dateKey}-${String(seq).padStart(4, '0')}`;
}
