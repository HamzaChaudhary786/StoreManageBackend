"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.maskApiKey = maskApiKey;
exports.getStoredGeminiKey = getStoredGeminiKey;
exports.saveStoredGeminiKey = saveStoredGeminiKey;
exports.deleteStoredGeminiKey = deleteStoredGeminiKey;
exports.resolveGeminiConfigStatus = resolveGeminiConfigStatus;
exports.resolveMlProviderConfig = resolveMlProviderConfig;
exports.saveMlProviderConfig = saveMlProviderConfig;
const prisma_1 = require("./prisma");
const ensureScannerSchema_1 = require("./ensureScannerSchema");
const GEMINI_SETTING_KEY = 'GEMINI_API_KEY';
const CUSTOM_ML_ENDPOINT_KEY = 'CUSTOM_ML_ENDPOINT';
const SCANNER_PROVIDER_KEY = 'SCANNER_PROVIDER';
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
async function resolveMlProviderConfig() {
    const envEndpoint = (process.env.CUSTOM_ML_ENDPOINT || '').trim();
    const envProvider = (process.env.SCANNER_PROVIDER || '').trim();
    try {
        await (0, ensureScannerSchema_1.ensureScannerSchema)();
        const rows = await prisma_1.prisma.appSetting.findMany({
            where: { key: { in: [CUSTOM_ML_ENDPOINT_KEY, SCANNER_PROVIDER_KEY] } },
            select: { key: true, value: true },
        });
        const map = new Map(rows.map((r) => [r.key, r.value]));
        const endpoint = envEndpoint || (map.get(CUSTOM_ML_ENDPOINT_KEY) || '').trim();
        const dbProvider = (map.get(SCANNER_PROVIDER_KEY) || '').trim();
        const provider = ['gemini', 'custom_ml', 'hybrid'].includes(envProvider)
            ? envProvider
            : ['gemini', 'custom_ml', 'hybrid'].includes(dbProvider)
                ? dbProvider
                : 'gemini';
        return { provider, customMlEndpoint: endpoint };
    }
    catch {
        return {
            provider: ['gemini', 'custom_ml', 'hybrid'].includes(envProvider) ? envProvider : 'gemini',
            customMlEndpoint: envEndpoint,
        };
    }
}
async function saveMlProviderConfig(params) {
    await (0, ensureScannerSchema_1.ensureScannerSchema)();
    if (params.provider && ['gemini', 'custom_ml', 'hybrid'].includes(params.provider)) {
        await prisma_1.prisma.appSetting.upsert({
            where: { key: SCANNER_PROVIDER_KEY },
            update: { value: params.provider },
            create: { key: SCANNER_PROVIDER_KEY, value: params.provider },
        });
    }
    if (typeof params.customMlEndpoint === 'string') {
        const trimmed = params.customMlEndpoint.trim();
        if (trimmed) {
            await prisma_1.prisma.appSetting.upsert({
                where: { key: CUSTOM_ML_ENDPOINT_KEY },
                update: { value: trimmed },
                create: { key: CUSTOM_ML_ENDPOINT_KEY, value: trimmed },
            });
        }
        else {
            await prisma_1.prisma.appSetting.deleteMany({ where: { key: CUSTOM_ML_ENDPOINT_KEY } });
        }
    }
}
//# sourceMappingURL=scannerConfig.js.map