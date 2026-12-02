"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.exportScannerDataset = exports.commitScannedEntries = exports.analyzeUdharBook = exports.deleteScannerConfig = exports.saveScannerConfig = exports.getScannerStatus = void 0;
const crypto_1 = __importDefault(require("crypto"));
const prisma_1 = require("../lib/prisma");
const ensureScannerSchema_1 = require("../lib/ensureScannerSchema");
const khataPhotoHelper_1 = require("../lib/khataPhotoHelper");
const scannerConfig_1 = require("../lib/scannerConfig");
const khataDedupe_1 = require("../lib/khataDedupe");
const catchAsync_1 = require("../utils/catchAsync");
const udharScannerService_1 = require("../services/udharScannerService");
exports.getScannerStatus = (0, catchAsync_1.catchAsync)(async (_req, res) => {
    const [status, ml] = await Promise.all([(0, scannerConfig_1.resolveGeminiConfigStatus)(), (0, scannerConfig_1.resolveMlProviderConfig)()]);
    res.json({
        configured: status.configured || (ml.provider === 'custom_ml' && Boolean(ml.customMlEndpoint)),
        source: status.source,
        maskedKey: status.maskedKey,
        provider: 'gemini',
        mlProvider: ml.provider,
        customMlConfigured: Boolean(ml.customMlEndpoint),
        model: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
    });
});
exports.saveScannerConfig = (0, catchAsync_1.catchAsync)(async (req, res) => {
    const apiKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';
    const mlProvider = ['gemini', 'custom_ml', 'hybrid'].includes(req.body?.mlProvider)
        ? req.body.mlProvider
        : undefined;
    const customMlEndpoint = typeof req.body?.customMlEndpoint === 'string' ? req.body.customMlEndpoint : undefined;
    if (!apiKey && !mlProvider && customMlEndpoint === undefined) {
        res.status(400);
        throw new Error('Please enter a valid Gemini API key or ML provider configuration.');
    }
    let maskedKey = null;
    if (apiKey) {
        maskedKey = (await (0, scannerConfig_1.saveStoredGeminiKey)(apiKey)).maskedKey;
    }
    if (mlProvider || customMlEndpoint !== undefined) {
        await (0, scannerConfig_1.saveMlProviderConfig)({
            ...(mlProvider ? { provider: mlProvider } : {}),
            ...(customMlEndpoint !== undefined ? { customMlEndpoint } : {}),
        });
    }
    const [status, ml] = await Promise.all([(0, scannerConfig_1.resolveGeminiConfigStatus)(), (0, scannerConfig_1.resolveMlProviderConfig)()]);
    res.json({
        configured: status.configured || (ml.provider === 'custom_ml' && Boolean(ml.customMlEndpoint)),
        source: status.source,
        maskedKey: maskedKey ?? status.maskedKey,
        provider: 'gemini',
        mlProvider: ml.provider,
        customMlConfigured: Boolean(ml.customMlEndpoint),
        model: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
        message: 'Scanner configuration saved permanently on backend!',
    });
});
exports.deleteScannerConfig = (0, catchAsync_1.catchAsync)(async (_req, res) => {
    await (0, scannerConfig_1.deleteStoredGeminiKey)();
    const status = await (0, scannerConfig_1.resolveGeminiConfigStatus)();
    res.json({
        configured: status.configured,
        source: status.source,
        maskedKey: status.maskedKey,
        provider: 'gemini',
        model: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
        message: 'Saved Gemini API key removed from backend database.',
    });
});
exports.analyzeUdharBook = (0, catchAsync_1.catchAsync)(async (req, res) => {
    await (0, ensureScannerSchema_1.ensureScannerSchema)();
    const images = [];
    // Support multipart file uploads (via multer memoryStorage)
    const files = req.files;
    if (Array.isArray(files) && files.length > 0) {
        for (const file of files) {
            images.push({
                base64: file.buffer.toString('base64'),
                mimeType: file.mimetype || 'image/jpeg',
            });
        }
    }
    // Support JSON base64 images array (ideal for React Native & compressed web uploads)
    if (images.length === 0 && Array.isArray(req.body?.images)) {
        for (const img of req.body.images) {
            if (img && typeof img.base64 === 'string' && img.base64.trim().length > 0) {
                images.push({
                    base64: img.base64,
                    mimeType: typeof img.mimeType === 'string' && img.mimeType ? img.mimeType : 'image/jpeg',
                });
            }
        }
    }
    if (images.length === 0) {
        res.status(400);
        throw new Error('No images provided. Please upload or capture at least one Udhar book photo.');
    }
    if (images.length > 5) {
        res.status(400);
        throw new Error('Maximum 5 images can be scanned at once.');
    }
    const analyzeOpts = {};
    if (typeof req.body?.targetCustomerId === 'string' && req.body.targetCustomerId.trim()) {
        analyzeOpts.targetCustomerId = req.body.targetCustomerId.trim();
    }
    if (typeof req.body?.customCustomerName === 'string' && req.body.customCustomerName.trim()) {
        analyzeOpts.customCustomerName = req.body.customCustomerName.trim();
    }
    if (typeof req.body?.customCustomerPhone === 'string' && req.body.customCustomerPhone.trim()) {
        analyzeOpts.customCustomerPhone = req.body.customCustomerPhone.trim();
    }
    if (typeof req.body?.defaultDate === 'string' && req.body.defaultDate.trim()) {
        analyzeOpts.defaultDate = req.body.defaultDate.trim();
    }
    if (['auto', 'urdu', 'roman', 'english'].includes(req.body?.languageHint)) {
        analyzeOpts.languageHint = req.body.languageHint;
    }
    if (typeof req.body?.apiKey === 'string' && req.body.apiKey.trim()) {
        analyzeOpts.apiKey = req.body.apiKey.trim();
    }
    const result = await (0, udharScannerService_1.analyzeUdharImages)(images, analyzeOpts);
    res.json(result);
});
function parseTransactionDate(dateStr) {
    if (dateStr && /^\d{4}-\d{2}-\d{2}/.test(dateStr.trim())) {
        const dt = new Date(`${dateStr.trim().slice(0, 10)}T12:00:00.000Z`);
        if (!Number.isNaN(dt.getTime()))
            return dt;
    }
    return new Date();
}
exports.commitScannedEntries = (0, catchAsync_1.catchAsync)(async (req, res) => {
    await (0, ensureScannerSchema_1.ensureScannerSchema)();
    const { entries = [], deductStock = false, scannedImages = [], targetCustomerId, pageLabel, pageNote } = req.body;
    const activeEntries = Array.isArray(entries) ? entries.filter((e) => e && e.included !== false) : [];
    // Index uploaded scanned images by imageIndex for saving into CustomerKhataPhoto
    const imageInputMap = new Map();
    if (Array.isArray(scannedImages)) {
        for (const img of scannedImages) {
            if (img && typeof img.base64 === 'string' && img.base64.trim().length > 0) {
                const idx = typeof img.imageIndex === 'number' ? img.imageIndex : 0;
                const clean = (0, khataDedupe_1.cleanBase64Data)(img.base64);
                const mimeType = typeof img.mimeType === 'string' && img.mimeType ? img.mimeType : 'image/jpeg';
                imageInputMap.set(idx, {
                    base64: clean,
                    mimeType,
                    imageHash: (0, khataDedupe_1.computeImageHash)(clean),
                });
            }
        }
    }
    // Fallback photo-only save if scan extracted 0 entries (or user chose to save photo without entries)
    if (activeEntries.length === 0) {
        if (typeof targetCustomerId === 'string' && targetCustomerId.trim() && imageInputMap.size > 0) {
            const custId = targetCustomerId.trim();
            const customer = await prisma_1.prisma.customer.findUnique({ where: { id: custId } });
            if (!customer) {
                res.status(404);
                throw new Error('Selected customer not found');
            }
            const batchInputs = Array.from(imageInputMap.entries()).map(([idx, img]) => ({
                base64: img.base64,
                mimeType: img.mimeType,
                pageLabel: typeof pageLabel === 'string' && pageLabel.trim() ? `${pageLabel.trim()} ${idx + 1}` : `Scanned Page ${idx + 1}`,
                rawTranscript: typeof pageNote === 'string' && pageNote.trim() ? pageNote.trim() : null,
            }));
            const photoResult = await prisma_1.prisma.$transaction(async (tx) => (0, khataPhotoHelper_1.saveBatchKhataPhotos)(tx, custId, batchInputs, 'Scanned Page'));
            res.status(201).json({
                message: photoResult.savedPhotosCount > 0
                    ? `Khata photo(s) saved to ${customer.name}'s Khata`
                    : 'Photo already saved in Khata (duplicate skipped)',
                photoOnlySaved: true,
                createdTransactions: 0,
                createdPayments: 0,
                createdCustomersCount: 0,
                createdCustomerIds: [],
                touchedCustomerIds: [custId],
                missingPriceItemsCount: 0,
                savedPhotosCount: photoResult.savedPhotosCount,
                reusedExistingPhotosCount: photoResult.reusedExistingPhotosCount,
                skippedDuplicateEntriesCount: 0,
            });
            return;
        }
        res.status(400);
        throw new Error(!Array.isArray(entries) || entries.length === 0 ? 'No entries provided to save.' : 'Please select at least one entry to save.');
    }
    const summary = await prisma_1.prisma.$transaction(async (tx) => {
        const batchCustomerMap = new Map();
        const createdCustomerIds = [];
        const touchedCustomerIds = new Set();
        const savedPhotoCache = new Map(); // `${customerId}|${imageIndex}` -> photoId
        let createdTransactions = 0;
        let createdPayments = 0;
        let missingPriceItemsCount = 0;
        let savedPhotosCount = 0;
        let reusedExistingPhotosCount = 0;
        let skippedDuplicateEntriesCount = 0;
        const resolveCustomerId = async (entry) => {
            if (entry.matchedCustomerId) {
                const existing = await tx.customer.findUnique({ where: { id: String(entry.matchedCustomerId) } });
                if (existing)
                    return existing.id;
            }
            const rawName = String(entry.customerName || entry.customerNameRoman || 'Unknown Customer')
                .replace(/\s+/g, ' ')
                .trim();
            const nameKey = (0, khataDedupe_1.normalizeTextForDedupe)(rawName) || rawName.toLowerCase();
            if (batchCustomerMap.has(nameKey)) {
                return batchCustomerMap.get(nameKey);
            }
            const rawPhone = String(entry.customerPhone || '').trim();
            if (rawPhone) {
                const byPhone = await tx.customer.findUnique({ where: { phone: rawPhone } });
                if (byPhone) {
                    batchCustomerMap.set(nameKey, byPhone.id);
                    return byPhone.id;
                }
            }
            const byName = await tx.customer.findFirst({
                where: { name: { equals: rawName, mode: 'insensitive' } },
            });
            if (byName) {
                batchCustomerMap.set(nameKey, byName.id);
                return byName.id;
            }
            const finalPhone = rawPhone || `NO-PHONE-${crypto_1.default.randomBytes(3).toString('hex').toUpperCase()}`;
            const created = await tx.customer.create({
                data: {
                    name: rawName,
                    phone: finalPhone,
                    address: null,
                },
            });
            batchCustomerMap.set(nameKey, created.id);
            createdCustomerIds.push(created.id);
            return created.id;
        };
        // Pre-resolve customer IDs for all active entries so we can compute per-(customerId, imageIndex) photo signatures
        const resolvedEntries = [];
        for (const entry of activeEntries) {
            const customerId = await resolveCustomerId(entry);
            const imageIndex = typeof entry.imageIndex === 'number' ? entry.imageIndex : 0;
            resolvedEntries.push({ entry, customerId, imageIndex });
        }
        // Helper to check if an entry already exists in DB (last-line idempotency defense against double upload/click)
        const isAlreadySavedInDb = async (customerId, entry, txDate) => {
            const dayStart = new Date(txDate);
            dayStart.setUTCHours(0, 0, 0, 0);
            const dayEnd = new Date(txDate);
            dayEnd.setUTCHours(23, 59, 59, 999);
            if (entry.entryType === 'PAYMENT') {
                const amt = Number(entry.paymentAmount) || 0;
                if (amt <= 0)
                    return false;
                const existingPay = await tx.paymentLog.findFirst({
                    where: {
                        customerId,
                        createdAt: { gte: dayStart, lte: dayEnd },
                        amount: { gte: amt - 0.01, lte: amt + 0.01 },
                    },
                });
                return Boolean(existingPay);
            }
            const rawItems = Array.isArray(entry.items) ? entry.items : [];
            const entryKeys = (0, khataDedupe_1.extractItemKeys)(rawItems.map((i) => ({
                itemName: i.itemName,
                productName: i.matchedProductName,
                quantity: Number(i.quantity) || 1,
                rawText: i.rawText,
            })));
            if (entryKeys.length === 0)
                return false;
            const existingTxs = await tx.udharTransaction.findMany({
                where: {
                    customerId,
                    transactionDate: { gte: dayStart, lte: dayEnd },
                },
                include: {
                    items: {
                        select: {
                            itemName: true,
                            quantity: true,
                            rawText: true,
                            product: { select: { name: true } },
                        },
                    },
                },
            });
            const entryTakenKey = (0, khataDedupe_1.normalizeTextForDedupe)(entry.takenBy || '');
            for (const existing of existingTxs) {
                const dbKeys = (0, khataDedupe_1.extractItemKeys)((existing.items || []).map((i) => ({
                    itemName: i.itemName,
                    productName: i.product?.name || null,
                    quantity: i.quantity,
                    rawText: i.rawText,
                })));
                const overlap = (0, khataDedupe_1.computeItemOverlap)(entryKeys, dbKeys);
                const txTakenKey = (0, khataDedupe_1.normalizeTextForDedupe)(existing.takenBy || '');
                if (overlap >= 0.85 && (!entryTakenKey || !txTakenKey || entryTakenKey === txTakenKey)) {
                    return true;
                }
            }
            return false;
        };
        // Group entries by (customerId, imageIndex) to compute contentSignature & save at most ONE photo per customer+image
        const groupEntriesMap = new Map();
        for (const item of resolvedEntries) {
            const key = `${item.customerId}|${item.imageIndex}`;
            const arr = groupEntriesMap.get(key) || [];
            arr.push(item.entry);
            groupEntriesMap.set(key, arr);
        }
        const ensurePhotoForGroup = async (customerId, imageIndex) => {
            const cacheKey = `${customerId}|${imageIndex}`;
            if (savedPhotoCache.has(cacheKey)) {
                return savedPhotoCache.get(cacheKey);
            }
            const imgObj = imageInputMap.get(imageIndex);
            if (!imgObj)
                return null;
            const groupEntries = groupEntriesMap.get(cacheKey) || [];
            const contentSignature = (0, khataDedupe_1.buildContentSignature)(groupEntries);
            const rawTranscript = groupEntries
                .map((e) => e.rawLineText)
                .filter(Boolean)
                .join('\n')
                .slice(0, 4000);
            const photoSaveRes = await (0, khataPhotoHelper_1.upsertSingleKhataPhoto)(tx, customerId, {
                base64: imgObj.base64,
                mimeType: imgObj.mimeType,
                contentSignature,
                pageLabel: `Scanned Page ${imageIndex + 1}`,
                rawTranscript: rawTranscript || null,
            });
            savedPhotoCache.set(cacheKey, photoSaveRes.photoId);
            if (photoSaveRes.reused)
                reusedExistingPhotosCount++;
            else
                savedPhotosCount++;
            return photoSaveRes.photoId;
        };
        for (const { entry, customerId, imageIndex } of resolvedEntries) {
            touchedCustomerIds.add(customerId);
            const txDate = parseTransactionDate(entry.date);
            // If entry wasn't explicitly forced by user and an identical entry already exists in DB, skip duplicate silently
            if (!entry.allowDuplicate && (await isAlreadySavedInDb(customerId, entry, txDate))) {
                skippedDuplicateEntriesCount++;
                continue;
            }
            const photoId = await ensurePhotoForGroup(customerId, imageIndex);
            if (entry.entryType === 'PAYMENT') {
                const amount = Number(entry.paymentAmount) || 0;
                if (amount <= 0)
                    continue;
                await tx.paymentLog.create({
                    data: {
                        customerId,
                        amount,
                        note: String(entry.paymentNote || '[Scanned] Jama / Payment').trim(),
                        createdAt: txDate,
                    },
                });
                await tx.customer.update({
                    where: { id: customerId },
                    data: { currentBalance: { decrement: amount } },
                });
                createdPayments++;
                continue;
            }
            const rawItems = Array.isArray(entry.items) ? entry.items : [];
            if (rawItems.length === 0)
                continue;
            const bundleTotal = typeof entry.bundleTotalPrice === 'number' && entry.bundleTotalPrice > 0
                ? Number(entry.bundleTotalPrice)
                : null;
            const preparedItems = rawItems.map((it) => {
                const quantity = Number(it.quantity) > 0 ? Number(it.quantity) : 1;
                const isBundled = Boolean(it.isBundledInGroup) && bundleTotal !== null;
                const rawTotal = typeof it.totalPrice === 'number' && Number.isFinite(it.totalPrice) ? Number(it.totalPrice) : 0;
                const isPriceMissing = !isBundled && (Boolean(it.isPriceMissing) || rawTotal <= 0);
                const totalPrice = isPriceMissing || isBundled ? null : rawTotal;
                const priceAtTime = totalPrice !== null && quantity > 0 ? totalPrice / quantity : 0;
                if (isPriceMissing)
                    missingPriceItemsCount++;
                return {
                    productId: it.matchedProductId ? String(it.matchedProductId) : null,
                    itemName: String(it.itemName || 'Manual Item').trim(),
                    unit: String(it.unit || 'pcs').trim(),
                    takenBy: it.takenBy ? String(it.takenBy).trim() : null,
                    quantity,
                    priceAtTime,
                    totalPrice,
                    isPriceMissing,
                    rawText: it.rawText ? String(it.rawText).trim() : null,
                };
            });
            const totalAmount = bundleTotal !== null
                ? bundleTotal
                : preparedItems.reduce((sum, item) => sum + (item.totalPrice ?? 0), 0);
            const hasMissingPrice = preparedItems.some((item) => item.isPriceMissing);
            const takenBy = entry.takenBy ? String(entry.takenBy).trim() : null;
            let actuallyDeducted = false;
            const linkedItems = preparedItems.filter((i) => i.productId);
            if (deductStock && linkedItems.length > 0) {
                const productIds = linkedItems.map((i) => i.productId);
                const dbProducts = await tx.product.findMany({ where: { id: { in: productIds } } });
                const prodMap = new Map(dbProducts.map((p) => [p.id, p]));
                for (const item of linkedItems) {
                    const prod = prodMap.get(item.productId);
                    if (!prod)
                        continue;
                    if (prod.stock < item.quantity) {
                        throw new Error(`Insufficient stock for "${prod.name}". Available: ${prod.stock.toFixed(2)} ${prod.unit}, Scanned: ${item.quantity}`);
                    }
                }
                actuallyDeducted = true;
            }
            const createdTx = await tx.udharTransaction.create({
                data: {
                    customerId,
                    totalAmount,
                    description: entry.rawLineText ? `Scanned: ${String(entry.rawLineText).trim()}` : 'Scanned from Udhar Book',
                    transactionDate: txDate,
                    takenBy,
                    source: 'SCANNER',
                    hasMissingPrice,
                    stockDeducted: actuallyDeducted,
                    scanRawText: entry.rawLineText ? String(entry.rawLineText).trim() : null,
                    photoId,
                    items: {
                        create: preparedItems,
                    },
                },
            });
            if (totalAmount > 0) {
                await tx.customer.update({
                    where: { id: customerId },
                    data: { currentBalance: { increment: totalAmount } },
                });
            }
            if (actuallyDeducted) {
                const productIds = linkedItems.map((i) => i.productId);
                const dbProducts = await tx.product.findMany({ where: { id: { in: productIds } } });
                const prodMap = new Map(dbProducts.map((p) => [p.id, p]));
                for (const item of linkedItems) {
                    const prod = prodMap.get(item.productId);
                    if (!prod)
                        continue;
                    const newStock = prod.stock - item.quantity;
                    await tx.product.update({
                        where: { id: prod.id },
                        data: { stock: { decrement: item.quantity } },
                    });
                    prod.stock = newStock;
                    await tx.stockLog.create({
                        data: {
                            productId: prod.id,
                            change: -item.quantity,
                            previous: newStock + item.quantity,
                            current: newStock,
                            reason: `UDHAR_SCAN_${createdTx.id}`,
                        },
                    });
                    if (newStock <= (prod.minStockLevel || 5)) {
                        await tx.adminNotification.create({
                            data: {
                                title: 'Low Stock Alert ⚠️',
                                message: `${prod.name} is running low (${newStock.toFixed(2)} ${prod.unit} left)`,
                                type: 'LOW_STOCK',
                            },
                        });
                    }
                }
            }
            createdTransactions++;
        }
        return {
            createdTransactions,
            createdPayments,
            createdCustomersCount: createdCustomerIds.length,
            createdCustomerIds,
            touchedCustomerIds: Array.from(touchedCustomerIds),
            missingPriceItemsCount,
            savedPhotosCount,
            reusedExistingPhotosCount,
            skippedDuplicateEntriesCount,
            primaryPhotoId: Array.from(savedPhotoCache.values())[0] || null,
            resolvedCustomerPairs: resolvedEntries.map((r) => ({ customerId: r.customerId, entry: r.entry })),
        };
    }, { timeout: 30000, maxWait: 10000 });
    // Non-blocking Active Learning Dataset Flywheel + Shop Alias Learning
    try {
        if (summary.createdTransactions > 0 || summary.createdPayments > 0) {
            const aiSnapshot = req.body?.aiSnapshot;
            const aiEntries = Array.isArray(aiSnapshot?.entries) ? aiSnapshot.entries : [];
            let fieldCount = 0;
            let editedFieldCount = 0;
            for (let i = 0; i < activeEntries.length; i++) {
                const finalE = activeEntries[i];
                const aiE = aiEntries[i];
                fieldCount += 4;
                if (aiE) {
                    if (String(aiE.customerName || '').trim() !== String(finalE.customerName || '').trim())
                        editedFieldCount++;
                    if (String(aiE.date || '') !== String(finalE.date || ''))
                        editedFieldCount++;
                    if (String(aiE.takenBy || '').trim() !== String(finalE.takenBy || '').trim())
                        editedFieldCount++;
                    const aiSum = Array.isArray(aiE.items)
                        ? aiE.items.reduce((s, it) => s + (Number(it.totalPrice) || 0), 0)
                        : Number(aiE.paymentAmount) || 0;
                    const finalSum = Array.isArray(finalE.items)
                        ? finalE.items.reduce((s, it) => s + (Number(it.totalPrice) || 0), 0)
                        : Number(finalE.paymentAmount) || 0;
                    if (Math.abs(aiSum - finalSum) > 0.5)
                        editedFieldCount++;
                }
            }
            const correctionRate = fieldCount > 0 ? Number((editedFieldCount / fieldCount).toFixed(4)) : 0;
            await prisma_1.prisma.udharScanDataset.create({
                data: {
                    photoId: summary.primaryPhotoId,
                    customerId: summary.touchedCustomerIds[0] || null,
                    modelUsed: String(aiSnapshot?.modelUsed || process.env.GEMINI_MODEL || 'gemini-3.8-flash'),
                    provider: String(aiSnapshot?.provider || 'gemini'),
                    detectedLanguages: Array.isArray(aiSnapshot?.detectedLanguages)
                        ? aiSnapshot.detectedLanguages.join(',')
                        : null,
                    aiRawOutputJson: JSON.stringify(aiEntries),
                    humanFinalJson: JSON.stringify(activeEntries),
                    correctionRate,
                    fieldCount,
                    editedFieldCount,
                },
            });
            // Learn shop aliases silently for future customer & product recognition
            const linkedProdIds = new Set();
            for (const pair of summary.resolvedCustomerPairs) {
                for (const it of pair.entry?.items || []) {
                    if (it?.matchedProductId)
                        linkedProdIds.add(String(it.matchedProductId));
                }
            }
            const linkedProds = linkedProdIds.size > 0
                ? await prisma_1.prisma.product.findMany({
                    where: { id: { in: Array.from(linkedProdIds) } },
                    select: { id: true, name: true },
                }).catch(() => [])
                : [];
            const linkedProdMap = new Map(linkedProds.map((p) => [p.id, p.name]));
            for (let pairIdx = 0; pairIdx < summary.resolvedCustomerPairs.length; pairIdx++) {
                const pair = summary.resolvedCustomerPairs[pairIdx];
                if (!pair)
                    continue;
                const { customerId, entry } = pair;
                const aiEntry = aiEntries[pairIdx];
                const custAliasRaw = String(entry.customerName || '').trim();
                const custNorm = (0, khataDedupe_1.normalizeTextForDedupe)(custAliasRaw);
                if (custNorm && entry.matchedCustomerName && custAliasRaw.toLowerCase() !== String(entry.matchedCustomerName).trim().toLowerCase()) {
                    await prisma_1.prisma.customerAlias.upsert({
                        where: { customerId_normalizedAlias: { customerId, normalizedAlias: custNorm } },
                        update: { usageCount: { increment: 1 } },
                        create: { customerId, aliasName: custAliasRaw, normalizedAlias: custNorm, relationHint: 'nickname' },
                    }).catch(() => { });
                }
                const takenRaw = String(entry.takenBy || '').trim();
                const takenNorm = (0, khataDedupe_1.normalizeTextForDedupe)(takenRaw);
                if (takenNorm && takenRaw.length >= 2) {
                    await prisma_1.prisma.customerAlias.upsert({
                        where: { customerId_normalizedAlias: { customerId, normalizedAlias: takenNorm } },
                        update: { usageCount: { increment: 1 } },
                        create: { customerId, aliasName: takenRaw, normalizedAlias: takenNorm, relationHint: 'messenger' },
                    }).catch(() => { });
                }
                if (Array.isArray(entry.items)) {
                    for (let itemIdx = 0; itemIdx < entry.items.length; itemIdx++) {
                        const it = entry.items[itemIdx];
                        const productId = it?.matchedProductId ? String(it.matchedProductId) : '';
                        const prodName = productId ? linkedProdMap.get(productId) || '' : '';
                        const aliasName = String(it?.itemName || '').trim();
                        const normItem = (0, khataDedupe_1.normalizeTextForDedupe)(aliasName);
                        const aiItem = Array.isArray(aiEntry?.items) ? aiEntry.items[itemIdx] : null;
                        const userChangedProduct = Boolean(aiItem && String(aiItem.matchedProductId || '') !== productId);
                        const compat = prodName
                            ? (0, udharScannerService_1.evaluateProductMatchCompatibility)([aliasName, String(it?.itemNameEnglish || '')], prodName)
                            : { score: 0, hasBrandConflict: false };
                        // Only save ProductAlias if item safely matches OR user explicitly picked it without brand conflict
                        if (productId &&
                            prodName &&
                            normItem &&
                            aliasName.length >= 2 &&
                            !compat.hasBrandConflict &&
                            (compat.score >= 0.72 || userChangedProduct)) {
                            await prisma_1.prisma.productAlias.upsert({
                                where: { productId_normalizedAlias: { productId, normalizedAlias: normItem } },
                                update: { usageCount: { increment: 1 } },
                                create: { productId, aliasName, normalizedAlias: normItem },
                            }).catch(() => { });
                        }
                    }
                }
            }
        }
    }
    catch {
        // Never fail commit if ML dataset logging has an edge error
    }
    const { primaryPhotoId: _omitPhoto, resolvedCustomerPairs: _omitPairs, ...publicSummary } = summary;
    res.status(201).json({
        message: 'Scanned Udhar entries added to Khata successfully',
        ...publicSummary,
    });
});
exports.exportScannerDataset = (0, catchAsync_1.catchAsync)(async (req, res) => {
    await (0, ensureScannerSchema_1.ensureScannerSchema)();
    const limit = Math.min(1000, Math.max(1, parseInt(String(req.query.limit || '200'), 10) || 200));
    const format = String(req.query.format || 'json').toLowerCase();
    const includeImages = req.query.includeImages === '1' || req.query.includeImages === 'true';
    const [samples, customerAliasesCount, productAliasesCount] = await Promise.all([
        prisma_1.prisma.udharScanDataset.findMany({
            where: { approvedForTraining: true },
            orderBy: [{ correctionRate: 'desc' }, { createdAt: 'desc' }],
            take: limit,
        }),
        prisma_1.prisma.customerAlias.count().catch(() => 0),
        prisma_1.prisma.productAlias.count().catch(() => 0),
    ]);
    let photoMap = new Map();
    if (includeImages && samples.length > 0) {
        const photoIds = samples.map((s) => s.photoId).filter((id) => Boolean(id));
        if (photoIds.length > 0) {
            const photos = await prisma_1.prisma.customerKhataPhoto.findMany({
                where: { id: { in: photoIds } },
                select: { id: true, imageData: true },
            });
            photoMap = new Map(photos.map((p) => [p.id, p.imageData]));
        }
    }
    if (format === 'jsonl') {
        res.setHeader('Content-Type', 'application/x-ndjson');
        res.setHeader('Content-Disposition', 'attachment; filename=udhar_khata_dataset.jsonl');
        const lines = samples.map((s) => JSON.stringify({
            id: s.id,
            photoId: s.photoId,
            imageUrl: s.photoId ? `/api/customers/khata-photos/${s.photoId}/image` : null,
            ...(includeImages && s.photoId && photoMap.has(s.photoId) ? { imageData: photoMap.get(s.photoId) } : {}),
            modelUsed: s.modelUsed,
            provider: s.provider,
            detectedLanguages: s.detectedLanguages,
            correctionRate: s.correctionRate,
            messages: [
                {
                    role: 'user',
                    content: 'Extract all Pakistani grocery store Udhar Khata entries into strict JSON (date, customerName, takenBy, items, totalPrice, isPriceMissing).',
                },
                {
                    role: 'assistant',
                    content: s.humanFinalJson,
                },
            ],
        }));
        res.send(lines.join('\n'));
        return;
    }
    const avgCorrectionRate = samples.length > 0
        ? Number((samples.reduce((sum, s) => sum + s.correctionRate, 0) / samples.length).toFixed(4))
        : 0;
    res.json({
        totalSamples: samples.length,
        avgCorrectionRate,
        customerAliasesCount,
        productAliasesCount,
        samples,
    });
});
//# sourceMappingURL=scannerController.js.map