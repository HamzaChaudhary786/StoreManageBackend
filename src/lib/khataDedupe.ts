import crypto from 'crypto';

export function cleanBase64Data(base64: string): string {
  return String(base64 || '').replace(/^data:[^;]+;base64,/, '').trim();
}

export function computeImageHash(base64: string): string {
  const clean = cleanBase64Data(base64);
  const buf = Buffer.from(clean, 'base64');
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function normalizeTextForDedupe(input: string): string {
  return String(input || '')
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .toLowerCase()
    .replace(/aa/g, 'a')
    .replace(/ee|ii|ea/g, 'i')
    .replace(/oo|uu|ou/g, 'u')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .sort()
    .join(' ');
}

export function extractItemKeys(items: Array<{ itemName?: string | null; productName?: string | null; quantity?: number; rawText?: string | null }>): string[] {
  return items
    .map((it) => {
      const nameKey = normalizeTextForDedupe(it.productName || it.itemName || it.rawText || '');
      const qty = Number(it.quantity) > 0 ? Number(it.quantity).toFixed(2) : '1.00';
      return `${nameKey}:${qty}`;
    })
    .filter((k) => !k.startsWith(':'))
    .sort();
}

export function computeItemOverlap(keysA: string[], keysB: string[]): number {
  if (keysA.length === 0 || keysB.length === 0) return 0;
  const setB = new Set(keysB);
  let hits = 0;
  for (const k of keysA) {
    if (setB.has(k)) hits++;
    else {
      // Also match by item name alone in case unit conversion changed qty formatting
      const nameOnly = k.split(':')[0];
      if (nameOnly && Array.from(setB).some((b) => b.split(':')[0] === nameOnly)) {
        hits += 0.85;
      }
    }
  }
  return hits / Math.max(keysA.length, keysB.length);
}

export function buildEntryFingerprint(entry: {
  entryType: string;
  date: string;
  takenBy?: string | null;
  paymentAmount?: number;
  bundleTotalPrice?: number | null;
  items?: Array<{ itemName?: string | null; productName?: string | null; quantity?: number; totalPrice?: number; isPriceMissing?: boolean; rawText?: string | null }>;
}): string {
  const dateStr = String(entry.date || '').slice(0, 10);
  const takenKey = normalizeTextForDedupe(entry.takenBy || '');
  if (entry.entryType === 'PAYMENT') {
    return `PAY|${dateStr}|${Number(entry.paymentAmount || 0).toFixed(2)}|${takenKey}`;
  }

  const items = entry.items || [];
  const itemKeys = extractItemKeys(items).join(',');
  const total =
    entry.bundleTotalPrice !== null && entry.bundleTotalPrice !== undefined
      ? Number(entry.bundleTotalPrice)
      : items.reduce((s, i) => s + (i.isPriceMissing ? 0 : Number(i.totalPrice || 0)), 0);

  return `UDHAR|${dateStr}|${takenKey}|${itemKeys}|${total.toFixed(2)}`;
}

export function buildContentSignature(
  entries: Array<{
    entryType: string;
    date: string;
    takenBy?: string | null;
    paymentAmount?: number;
    bundleTotalPrice?: number | null;
    items?: Array<{ itemName?: string | null; productName?: string | null; quantity?: number; totalPrice?: number; isPriceMissing?: boolean; rawText?: string | null }>;
  }>
): string {
  const lines = entries.map(buildEntryFingerprint).sort();
  return crypto.createHash('sha256').update(lines.join('\n')).digest('hex');
}
