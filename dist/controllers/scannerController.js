"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.commitScannedEntries = exports.analyzeUdharBook = exports.getScannerStatus = void 0;
const crypto_1 = __importDefault(require("crypto"));
const prisma_1 = require("../lib/prisma");
const ensureScannerSchema_1 = require("../lib/ensureScannerSchema");
const catchAsync_1 = require("../utils/catchAsync");
const udharScannerService_1 = require("../services/udharScannerService");
exports.getScannerStatus = (0, catchAsync_1.catchAsync)(async (_req, res) => {
    const configured = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
    res.json({
        configured,
        provider: 'gemini',
        model: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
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
    const { entries, deductStock = false } = req.body;
    if (!Array.isArray(entries) || entries.length === 0) {
        res.status(400);
        throw new Error('No entries provided to save.');
    }
    const activeEntries = entries.filter((e) => e && e.included !== false);
    if (activeEntries.length === 0) {
        res.status(400);
        throw new Error('Please select at least one entry to save.');
    }
    const summary = await prisma_1.prisma.$transaction(async (tx) => {
        // Cache newly created customers within this batch by normalized name so duplicate rows share one account
        const batchCustomerMap = new Map();
        const createdCustomerIds = [];
        const touchedCustomerIds = new Set();
        let createdTransactions = 0;
        let createdPayments = 0;
        let missingPriceItemsCount = 0;
        const resolveCustomerId = async (entry) => {
            if (entry.matchedCustomerId) {
                const existing = await tx.customer.findUnique({ where: { id: String(entry.matchedCustomerId) } });
                if (existing)
                    return existing.id;
            }
            const rawName = String(entry.customerName || entry.customerNameRoman || 'Unknown Customer').trim();
            const nameKey = rawName.toLowerCase();
            if (batchCustomerMap.has(nameKey)) {
                return batchCustomerMap.get(nameKey);
            }
            // Check if phone already exists in DB
            const rawPhone = String(entry.customerPhone || '').trim();
            if (rawPhone) {
                const byPhone = await tx.customer.findUnique({ where: { phone: rawPhone } });
                if (byPhone) {
                    batchCustomerMap.set(nameKey, byPhone.id);
                    return byPhone.id;
                }
            }
            // Check exact case-insensitive name match before creating
            const byName = await tx.customer.findFirst({
                where: { name: { equals: rawName, mode: 'insensitive' } },
            });
            if (byName) {
                batchCustomerMap.set(nameKey, byName.id);
                return byName.id;
            }
            // Create new customer (with safe unique placeholder phone if omitted on manual book)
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
        for (const entry of activeEntries) {
            const customerId = await resolveCustomerId(entry);
            touchedCustomerIds.add(customerId);
            const txDate = parseTransactionDate(entry.date);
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
            // UDHAR entry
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
            // Validate & deduct stock only if user explicitly enabled deductStock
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
        };
    }, { timeout: 30000, maxWait: 10000 });
    res.status(201).json({
        message: 'Scanned Udhar entries added to Khata successfully',
        ...summary,
    });
});
//# sourceMappingURL=scannerController.js.map