"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.maskApiKey = maskApiKey;
exports.getStoredGeminiKey = getStoredGeminiKey;
exports.saveStoredGeminiKey = saveStoredGeminiKey;
exports.deleteStoredGeminiKey = deleteStoredGeminiKey;
exports.resolveGeminiConfigStatus = resolveGeminiConfigStatus;
const prisma_1 = require("./prisma");
const ensureScannerSchema_1 = require("./ensureScannerSchema");
const GEMINI_SETTING_KEY = 'GEMINI_API_KEY';
function maskApiKey(key) {
    const trimmed = key.trim();
    if (!trimmed)
        return '';
    if (trimmed.length <= 8)
        return '••••';
    return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}
/**
 * Reads the persisted Gemini API key from PostgreSQL AppSetting table.
 */
async function getStoredGeminiKey() {
    try {
        await (0, ensureScannerSchema_1.ensureScannerSchema)();
        const row = await prisma_1.prisma.appSetting.findUnique({
            where: { key: GEMINI_SETTING_KEY },
            select: { value: true },
        });
        return row?.value?.trim() || '';
    }
    catch {
        return '';
    }
}
/**
 * Persists a Gemini API key in PostgreSQL so neither web nor mobile asks repeatedly.
 */
async function saveStoredGeminiKey(rawKey) {
    const cleaned = rawKey.trim();
    if (cleaned.length < 10 || /\s/.test(cleaned)) {
        const err = new Error('Invalid Gemini API key format. Key must have no spaces and be at least 10 characters.');
        err.statusCode = 400;
        throw err;
    }
    await (0, ensureScannerSchema_1.ensureScannerSchema)();
    await prisma_1.prisma.appSetting.upsert({
        where: { key: GEMINI_SETTING_KEY },
        update: { value: cleaned },
        create: { key: GEMINI_SETTING_KEY, value: cleaned },
    });
    return { maskedKey: maskApiKey(cleaned) };
}
/**
 * Deletes the database-stored Gemini API key.
 */
async function deleteStoredGeminiKey() {
    await (0, ensureScannerSchema_1.ensureScannerSchema)();
    await prisma_1.prisma.appSetting.deleteMany({
        where: { key: GEMINI_SETTING_KEY },
    });
}
/**
 * Resolves effective Gemini key status (env overrides database; database works across all clients).
 */
async function resolveGeminiConfigStatus() {
    const envKey = process.env.GEMINI_API_KEY?.trim() || '';
    if (envKey) {
        return {
            configured: true,
            source: 'env',
            maskedKey: maskApiKey(envKey),
            key: envKey,
        };
    }
    const dbKey = await getStoredGeminiKey();
    if (dbKey) {
        return {
            configured: true,
            source: 'database',
            maskedKey: maskApiKey(dbKey),
            key: dbKey,
        };
    }
    return {
        configured: false,
        source: null,
        maskedKey: null,
        key: '',
    };
}
//# sourceMappingURL=scannerConfig.js.map