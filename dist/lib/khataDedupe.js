"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.cleanBase64Data = cleanBase64Data;
exports.computeImageHash = computeImageHash;
exports.normalizeTextForDedupe = normalizeTextForDedupe;
exports.extractItemKeys = extractItemKeys;
exports.computeItemOverlap = computeItemOverlap;
exports.buildEntryFingerprint = buildEntryFingerprint;
exports.buildContentSignature = buildContentSignature;
const crypto_1 = __importDefault(require("crypto"));
function cleanBase64Data(base64) {
    return String(base64 || '').replace(/^data:[^;]+;base64,/, '').trim();
}
function computeImageHash(base64) {
    const clean = cleanBase64Data(base64);
    const buf = Buffer.from(clean, 'base64');
    return crypto_1.default.createHash('sha256').update(buf).digest('hex');
}
function normalizeTextForDedupe(input) {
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
function extractItemKeys(items) {
    return items
        .map((it) => {
        const nameKey = normalizeTextForDedupe(it.productName || it.itemName || it.rawText || '');
        const qty = Number(it.quantity) > 0 ? Number(it.quantity).toFixed(2) : '1.00';
        return `${nameKey}:${qty}`;
    })
        .filter((k) => !k.startsWith(':'))
        .sort();
}
function computeItemOverlap(keysA, keysB) {
    if (keysA.length === 0 || keysB.length === 0)
        return 0;
    const setB = new Set(keysB);
    let hits = 0;
    for (const k of keysA) {
        if (setB.has(k))
            hits++;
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
function buildEntryFingerprint(entry) {
    const dateStr = String(entry.date || '').slice(0, 10);
    const takenKey = normalizeTextForDedupe(entry.takenBy || '');
    if (entry.entryType === 'PAYMENT') {
        return `PAY|${dateStr}|${Number(entry.paymentAmount || 0).toFixed(2)}|${takenKey}`;
    }
    const items = entry.items || [];
    const itemKeys = extractItemKeys(items).join(',');
    const total = entry.bundleTotalPrice !== null && entry.bundleTotalPrice !== undefined
        ? Number(entry.bundleTotalPrice)
        : items.reduce((s, i) => s + (i.isPriceMissing ? 0 : Number(i.totalPrice || 0)), 0);
    return `UDHAR|${dateStr}|${takenKey}|${itemKeys}|${total.toFixed(2)}`;
}
function buildContentSignature(entries) {
    const lines = entries.map(buildEntryFingerprint).sort();
    return crypto_1.default.createHash('sha256').update(lines.join('\n')).digest('hex');
}
//# sourceMappingURL=khataDedupe.js.map