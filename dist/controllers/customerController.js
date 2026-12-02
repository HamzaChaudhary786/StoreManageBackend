"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.updateCustomer = exports.deleteCustomerKhataPhoto = exports.uploadCustomerKhataPhotos = exports.getCustomerKhataPhotoImage = exports.getCustomerKhataPhotos = exports.deleteCustomer = exports.updateUdharTransactionMeta = exports.updateUdharItemPrice = exports.revertTransaction = exports.paySpecificTransaction = exports.payUdhar = exports.addUdharTransaction = exports.createCustomer = exports.getCustomerById = exports.getCustomers = void 0;
const prisma_1 = require("../lib/prisma");
const ensureScannerSchema_1 = require("../lib/ensureScannerSchema");
const khataPhotoHelper_1 = require("../lib/khataPhotoHelper");
const catchAsync_1 = require("../utils/catchAsync");
exports.getCustomers = (0, catchAsync_1.catchAsync)(async (req, res) => {
    const keyword = req.query.keyword;
    const where = {};
    if (keyword) {
        where.OR = [
            { name: { contains: keyword, mode: 'insensitive' } },
            { phone: { contains: keyword, mode: 'insensitive' } }
        ];
    }
    const schemaOk = await (0, ensureScannerSchema_1.ensureScannerSchema)();
    if (schemaOk) {
        try {
            const customers = await prisma_1.prisma.customer.findMany({
                where,
                orderBy: { name: 'asc' },
                include: {
                    udharTransactions: {
                        where: { hasMissingPrice: true },
                        select: {
                            items: {
                                where: { isPriceMissing: true },
                                select: { id: true }
                            }
                        }
                    }
                }
            });
            const enriched = customers.map((c) => {
                const missingPriceCount = (c.udharTransactions || []).reduce((sum, tx) => sum + (tx.items?.length || 0), 0);
                const { udharTransactions: _omit, ...rest } = c;
                return { ...rest, missingPriceCount };
            });
            return res.json(enriched);
        }
        catch (err) {
            console.warn('[getCustomers] Falling back to basic query:', err?.message || err);
        }
    }
    const fallbackCustomers = await prisma_1.prisma.customer.findMany({ where, orderBy: { name: 'asc' } });
    res.json(fallbackCustomers.map((c) => ({ ...c, missingPriceCount: 0 })));
});
exports.getCustomerById = (0, catchAsync_1.catchAsync)(async (req, res) => {
    const schemaOk = await (0, ensureScannerSchema_1.ensureScannerSchema)();
    let customer = null;
    if (schemaOk) {
        try {
            customer = await prisma_1.prisma.customer.findUnique({
                where: { id: req.params.id },
                include: {
                    udharTransactions: {
                        include: {
                            items: { include: { product: true } },
                            photo: { select: { id: true, pageLabel: true, createdAt: true } }
                        },
                        orderBy: [{ transactionDate: 'desc' }, { createdAt: 'desc' }]
                    },
                    paymentLogs: { orderBy: { createdAt: 'desc' } },
                    khataPhotos: {
                        select: {
                            id: true,
                            pageLabel: true,
                            createdAt: true,
                            _count: { select: { transactions: true } }
                        },
                        orderBy: { createdAt: 'desc' }
                    }
                }
            });
        }
        catch (err) {
            console.warn('[getCustomerById] Falling back to legacy query:', err?.message || err);
        }
    }
    if (!customer) {
        customer = await prisma_1.prisma.customer.findUnique({
            where: { id: req.params.id },
            include: {
                udharTransactions: {
                    select: {
                        id: true,
                        customerId: true,
                        totalAmount: true,
                        description: true,
                        isPaid: true,
                        createdAt: true,
                        updatedAt: true,
                        items: {
                            select: {
                                id: true,
                                udharTransactionId: true,
                                productId: true,
                                quantity: true,
                                priceAtTime: true,
                                product: true
                            }
                        }
                    },
                    orderBy: { createdAt: 'desc' }
                },
                paymentLogs: { orderBy: { createdAt: 'desc' } }
            }
        });
    }
    if (!customer) {
        res.status(404);
        throw new Error('Customer not found');
    }
    res.json(customer);
});
exports.createCustomer = (0, catchAsync_1.catchAsync)(async (req, res) => {
    const { name, phone, address } = req.body;
    const existing = await prisma_1.prisma.customer.findUnique({ where: { phone } });
    if (existing) {
        res.status(400);
        throw new Error('Customer with this phone number already exists');
    }
    const customer = await prisma_1.prisma.customer.create({ data: { name, phone, address } });
    res.status(201).json(customer);
});
exports.addUdharTransaction = (0, catchAsync_1.catchAsync)(async (req, res) => {
    await (0, ensureScannerSchema_1.ensureScannerSchema)();
    const { customerId, items, description, paidAmount = 0, transactionDate, takenBy, discount: rawDiscount = 0 } = req.body;
    if (!customerId || !Array.isArray(items) || items.length === 0) {
        res.status(400);
        throw new Error('Customer and at least one item are required');
    }
    let subtotal = 0;
    for (const item of items) {
        if (!item.isPriceMissing) {
            subtotal += (Number(item.quantity) || 0) * (Number(item.priceAtTime) || 0);
        }
    }
    const safeDiscount = Math.min(subtotal, Math.max(0, Number(rawDiscount) || 0));
    const totalAmount = Math.max(0, subtotal - safeDiscount);
    const remainingAmount = totalAmount - (Number(paidAmount) || 0);
    const parsedTxDate = transactionDate ? new Date(transactionDate) : new Date();
    const hasMissingPrice = items.some((i) => Boolean(i.isPriceMissing));
    const transaction = await prisma_1.prisma.$transaction(async (tx) => {
        // 1. Create Transaction
        const t = await tx.udharTransaction.create({
            data: {
                customerId,
                totalAmount,
                discount: safeDiscount,
                description,
                transactionDate: Number.isNaN(parsedTxDate.getTime()) ? new Date() : parsedTxDate,
                takenBy: takenBy ? String(takenBy).trim() : null,
                source: 'MANUAL',
                hasMissingPrice,
                stockDeducted: true,
                items: {
                    create: items.map((i) => ({
                        productId: i.productId || null,
                        itemName: i.itemName || null,
                        unit: i.unit || null,
                        takenBy: i.takenBy ? String(i.takenBy).trim() : null,
                        quantity: i.quantity,
                        priceAtTime: i.isPriceMissing ? 0 : i.priceAtTime,
                        totalPrice: i.isPriceMissing ? null : i.quantity * i.priceAtTime,
                        isPriceMissing: Boolean(i.isPriceMissing)
                    }))
                }
            }
        });
        // 2. Update Customer Balance (only by the remaining amount)
        await tx.customer.update({
            where: { id: customerId },
            data: { currentBalance: { increment: remainingAmount } }
        });
        // 3. Log initial payment if any
        if (paidAmount > 0) {
            await tx.paymentLog.create({
                data: {
                    customerId,
                    amount: paidAmount,
                    note: `Initial payment for purchase: ${description || 'Udhar Sale'}`
                }
            });
        }
        // 4. Batch Validate Stock & Deduct (only for items linked to catalog products)
        const productIds = items.filter((i) => i.productId).map((i) => i.productId);
        const existingProducts = productIds.length > 0
            ? await tx.product.findMany({ where: { id: { in: productIds } } })
            : [];
        const productMap = new Map(existingProducts.map((p) => [p.id, p]));
        for (const item of items) {
            if (!item.productId)
                continue;
            const product = productMap.get(item.productId);
            if (!product)
                throw new Error(`Product not found: ${item.productId}`);
            if (product.stock < item.quantity) {
                throw new Error(`Insufficient stock for "${product.name}". Available: ${product.stock.toFixed(2)} ${product.unit}`);
            }
            const newStock = product.stock - item.quantity;
            await tx.product.update({ where: { id: item.productId }, data: { stock: { decrement: item.quantity } } });
            // Check for low stock and notify
            if (newStock <= (product.minStockLevel || 5)) {
                // Check if a notification was already sent recently (to avoid spam)
                const recentNotify = await tx.adminNotification.findFirst({
                    where: {
                        type: 'LOW_STOCK',
                        message: { contains: product.name },
                        createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } // 24 hours
                    }
                });
                if (!recentNotify) {
                    await tx.adminNotification.create({
                        data: {
                            title: 'Low Stock Alert ⚠️',
                            message: `${product.name} is running low (${newStock.toFixed(2)} ${product.unit} left)`,
                            type: 'LOW_STOCK'
                        }
                    });
                }
            }
            await tx.stockLog.create({
                data: {
                    productId: item.productId,
                    change: -item.quantity,
                    previous: product.stock,
                    current: newStock,
                    reason: `UDHAR_SALE_${t.id}`
                }
            });
        }
        return t;
    }, { timeout: 20000, maxWait: 10000 });
    res.status(201).json(transaction);
});
exports.payUdhar = (0, catchAsync_1.catchAsync)(async (req, res) => {
    const { customerId, amount, note } = req.body;
    const parsedAmount = parseFloat(amount);
    if (!customerId || Number.isNaN(parsedAmount) || parsedAmount <= 0) {
        res.status(400);
        throw new Error('Customer ID and valid payment amount greater than 0 are required');
    }
    await prisma_1.prisma.$transaction(async (tx) => {
        // Decrement balance
        await tx.customer.update({ where: { id: customerId }, data: { currentBalance: { decrement: parsedAmount } } });
        // ✅ Log the payment with amount, date, and optional note
        await tx.paymentLog.create({
            data: { customerId, amount: parsedAmount, note: note || '' }
        });
    });
    res.json({ message: 'Payment recorded successfully' });
});
exports.paySpecificTransaction = (0, catchAsync_1.catchAsync)(async (req, res) => {
    await (0, ensureScannerSchema_1.ensureScannerSchema)();
    const { id } = req.params;
    const transaction = await prisma_1.prisma.udharTransaction.findUnique({
        where: { id: id },
        include: { items: { include: { product: true } } }
    });
    if (!transaction) {
        res.status(404);
        throw new Error('Transaction not found');
    }
    if (transaction.isPaid) {
        res.status(400);
        throw new Error('Transaction is already marked as paid');
    }
    if (transaction.hasMissingPrice) {
        res.status(400);
        throw new Error('Please fill in all missing item prices on this entry before marking it as paid');
    }
    await prisma_1.prisma.$transaction(async (tx) => {
        // 1. Mark transaction as paid
        await tx.udharTransaction.update({
            where: { id: id },
            data: { isPaid: true }
        });
        // 2. Decrement customer balance
        await tx.customer.update({
            where: { id: transaction.customerId },
            data: { currentBalance: { decrement: transaction.totalAmount } }
        });
        // 3. Log payment
        const itemSummary = transaction.items.map((i) => i.product?.name || i.itemName || 'Item').join(', ');
        await tx.paymentLog.create({
            data: {
                customerId: transaction.customerId,
                amount: transaction.totalAmount,
                note: `Paid for transaction: ${itemSummary || transaction.description || 'Udhar Purchase'}`
            }
        });
    });
    res.json({ message: 'Transaction marked as paid successfully' });
});
exports.revertTransaction = (0, catchAsync_1.catchAsync)(async (req, res) => {
    await (0, ensureScannerSchema_1.ensureScannerSchema)();
    const { transactionId } = req.params;
    const transaction = await prisma_1.prisma.udharTransaction.findUnique({
        where: { id: transactionId },
        include: { items: true }
    });
    if (!transaction) {
        res.status(404);
        throw new Error('Transaction not found');
    }
    await prisma_1.prisma.$transaction(async (tx) => {
        // 1. Restore Stock (only if stock was actually deducted and item is linked to a product)
        if (transaction.stockDeducted) {
            for (const item of transaction.items) {
                if (!item.productId)
                    continue;
                const existingProd = await tx.product.findUnique({ where: { id: item.productId } });
                if (!existingProd)
                    continue;
                await tx.product.update({ where: { id: item.productId }, data: { stock: { increment: item.quantity } } });
                await tx.stockLog.create({
                    data: {
                        productId: item.productId,
                        change: item.quantity,
                        previous: existingProd.stock,
                        current: existingProd.stock + item.quantity,
                        reason: `REVERT_${transaction.id}`
                    }
                });
            }
        }
        // 2. Revert Customer Balance (only if not already marked paid)
        if (!transaction.isPaid && transaction.totalAmount > 0) {
            await tx.customer.update({ where: { id: transaction.customerId }, data: { currentBalance: { decrement: transaction.totalAmount } } });
        }
        // 3. Delete Transaction
        await tx.udharItem.deleteMany({ where: { udharTransactionId: transactionId } });
        await tx.udharTransaction.delete({ where: { id: transactionId } });
    });
    res.json({ message: 'Transaction reverted and stock restored' });
});
exports.updateUdharItemPrice = (0, catchAsync_1.catchAsync)(async (req, res) => {
    await (0, ensureScannerSchema_1.ensureScannerSchema)();
    const { itemId } = req.params;
    const { totalPrice, quantity, itemName, takenBy } = req.body;
    const parsedPrice = Number(totalPrice);
    if (Number.isNaN(parsedPrice) || parsedPrice <= 0) {
        res.status(400);
        throw new Error('Please enter a valid price greater than 0');
    }
    const item = await prisma_1.prisma.udharItem.findUnique({
        where: { id: itemId },
        include: {
            udharTransaction: {
                include: { items: true }
            }
        }
    });
    if (!item || !item.udharTransaction) {
        res.status(404);
        throw new Error('Udhar item not found');
    }
    const txRecord = item.udharTransaction;
    const newQty = quantity !== undefined && Number(quantity) > 0 ? Number(quantity) : item.quantity;
    const newPriceAtTime = newQty > 0 ? parsedPrice / newQty : parsedPrice;
    const result = await prisma_1.prisma.$transaction(async (tx) => {
        const updatedItem = await tx.udharItem.update({
            where: { id: itemId },
            data: {
                totalPrice: parsedPrice,
                priceAtTime: newPriceAtTime,
                quantity: newQty,
                isPriceMissing: false,
                ...(itemName !== undefined ? { itemName: String(itemName).trim() } : {}),
                ...(takenBy !== undefined ? { takenBy: takenBy ? String(takenBy).trim() : null } : {})
            }
        });
        const hasBundledSiblings = txRecord.items.some((s) => s.id !== itemId && s.totalPrice === null && !s.isPriceMissing);
        let newTxTotal = 0;
        if (hasBundledSiblings) {
            const oldContribution = item.isPriceMissing ? 0 : (item.totalPrice ?? item.quantity * item.priceAtTime);
            newTxTotal = Math.max(0, txRecord.totalAmount - oldContribution + parsedPrice);
        }
        else {
            newTxTotal = txRecord.items.reduce((sum, s) => {
                if (s.id === itemId)
                    return sum + parsedPrice;
                if (s.isPriceMissing)
                    return sum;
                return sum + (s.totalPrice ?? s.quantity * s.priceAtTime);
            }, 0);
        }
        const anyRemainingMissing = txRecord.items.some((s) => s.id !== itemId && s.isPriceMissing);
        const balanceDelta = newTxTotal - txRecord.totalAmount;
        const updatedTx = await tx.udharTransaction.update({
            where: { id: txRecord.id },
            data: {
                totalAmount: newTxTotal,
                hasMissingPrice: anyRemainingMissing
            }
        });
        if (!txRecord.isPaid && Math.abs(balanceDelta) > 0.001) {
            await tx.customer.update({
                where: { id: txRecord.customerId },
                data: { currentBalance: { increment: balanceDelta } }
            });
        }
        return { item: updatedItem, transaction: updatedTx, balanceDelta };
    });
    res.json(result);
});
exports.updateUdharTransactionMeta = (0, catchAsync_1.catchAsync)(async (req, res) => {
    await (0, ensureScannerSchema_1.ensureScannerSchema)();
    const { transactionId } = req.params;
    const { transactionDate, takenBy, description } = req.body;
    const existing = await prisma_1.prisma.udharTransaction.findUnique({ where: { id: transactionId } });
    if (!existing) {
        res.status(404);
        throw new Error('Transaction not found');
    }
    const data = {};
    if (transactionDate !== undefined) {
        const dt = new Date(transactionDate);
        if (Number.isNaN(dt.getTime())) {
            res.status(400);
            throw new Error('Invalid transaction date');
        }
        data.transactionDate = dt;
    }
    if (takenBy !== undefined) {
        data.takenBy = takenBy ? String(takenBy).trim() : null;
    }
    if (description !== undefined) {
        data.description = description ? String(description).trim() : null;
    }
    const updated = await prisma_1.prisma.udharTransaction.update({
        where: { id: transactionId },
        data
    });
    res.json(updated);
});
exports.deleteCustomer = (0, catchAsync_1.catchAsync)(async (req, res) => {
    const { id } = req.params;
    const customer = await prisma_1.prisma.customer.findUnique({
        where: { id: id },
        include: { _count: { select: { udharTransactions: true } } }
    });
    if (!customer) {
        res.status(404);
        throw new Error('Customer not found');
    }
    // Optional: Prevent deletion if they have unpaid transactions?
    // User didn't specify, but usually it's safer.
    // For now, I'll allow it but delete everything related.
    await prisma_1.prisma.$transaction(async (tx) => {
        // Delete related data
        await tx.udharItem.deleteMany({ where: { udharTransaction: { customerId: id } } });
        await tx.udharTransaction.deleteMany({ where: { customerId: id } });
        await tx.paymentLog.deleteMany({ where: { customerId: id } });
        await tx.customerKhataPhoto.deleteMany({ where: { customerId: id } }).catch(() => { });
        await tx.customer.delete({ where: { id: id } });
    });
    res.status(204).json({ status: 'success' });
});
exports.getCustomerKhataPhotos = (0, catchAsync_1.catchAsync)(async (req, res) => {
    await (0, ensureScannerSchema_1.ensureScannerSchema)();
    const customerId = req.params.id;
    const light = req.query.light === '1' || req.query.light === 'true';
    const photos = await prisma_1.prisma.customerKhataPhoto.findMany({
        where: { customerId },
        select: {
            id: true,
            customerId: true,
            ...(light ? {} : { imageData: true }),
            mimeType: true,
            imageHash: true,
            pageLabel: true,
            rawTranscript: true,
            createdAt: true,
            _count: { select: { transactions: true } }
        },
        orderBy: { createdAt: 'desc' }
    });
    res.setHeader('Cache-Control', 'private, max-age=15, stale-while-revalidate=60');
    res.json(photos.map((p) => ({
        ...p,
        imageUrl: `/customers/khata-photos/${p.id}/image`,
    })));
});
exports.getCustomerKhataPhotoImage = (0, catchAsync_1.catchAsync)(async (req, res) => {
    await (0, ensureScannerSchema_1.ensureScannerSchema)();
    const photoId = req.params.photoId;
    const meta = await prisma_1.prisma.customerKhataPhoto.findUnique({
        where: { id: photoId },
        select: { id: true, imageHash: true, mimeType: true, imageData: true }
    });
    if (!meta) {
        res.status(404);
        throw new Error('Khata photo not found');
    }
    const etag = `"${meta.imageHash}"`;
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    if (req.headers['if-none-match'] === etag) {
        res.status(304).end();
        return;
    }
    const base64Clean = String(meta.imageData || '').replace(/^data:[^;]+;base64,/, '').trim();
    const buf = Buffer.from(base64Clean, 'base64');
    res.setHeader('Content-Type', meta.mimeType || 'image/jpeg');
    res.setHeader('Content-Length', buf.byteLength);
    res.status(200).send(buf);
});
exports.uploadCustomerKhataPhotos = (0, catchAsync_1.catchAsync)(async (req, res) => {
    await (0, ensureScannerSchema_1.ensureScannerSchema)();
    const customerId = req.params.id;
    const customer = await prisma_1.prisma.customer.findUnique({ where: { id: customerId } });
    if (!customer) {
        res.status(404);
        throw new Error('Customer not found');
    }
    const photosInput = (0, khataPhotoHelper_1.normalizeKhataPhotoInputs)(req.body);
    if (photosInput.length === 0) {
        res.status(400);
        throw new Error('Please provide at least one photo to save.');
    }
    if (photosInput.length > 5) {
        res.status(400);
        throw new Error('Maximum 5 photos can be uploaded at once.');
    }
    const labelPrefix = typeof req.body?.pageLabel === 'string' && req.body.pageLabel.trim()
        ? req.body.pageLabel.trim()
        : 'Khata Page';
    const result = await prisma_1.prisma.$transaction(async (tx) => {
        return (0, khataPhotoHelper_1.saveBatchKhataPhotos)(tx, customerId, photosInput, labelPrefix);
    });
    const savedPhotos = await prisma_1.prisma.customerKhataPhoto.findMany({
        where: { id: { in: result.photoIds } },
        select: {
            id: true,
            customerId: true,
            imageData: true,
            mimeType: true,
            pageLabel: true,
            rawTranscript: true,
            createdAt: true,
            _count: { select: { transactions: true } },
        },
        orderBy: { createdAt: 'desc' },
    });
    res.status(201).json({
        message: result.savedPhotosCount > 0
            ? `Saved ${result.savedPhotosCount} Khata photo(s) to ${customer.name}'s Khata.`
            : 'Photo already saved in Khata (duplicate skipped).',
        savedPhotosCount: result.savedPhotosCount,
        reusedExistingPhotosCount: result.reusedExistingPhotosCount,
        photos: savedPhotos,
    });
});
exports.deleteCustomerKhataPhoto = (0, catchAsync_1.catchAsync)(async (req, res) => {
    await (0, ensureScannerSchema_1.ensureScannerSchema)();
    const photoId = req.params.photoId;
    const existing = await prisma_1.prisma.customerKhataPhoto.findUnique({ where: { id: photoId } });
    if (!existing) {
        res.status(404);
        throw new Error('Khata photo not found');
    }
    await prisma_1.prisma.customerKhataPhoto.delete({ where: { id: photoId } });
    res.json({ message: 'Khata photo deleted' });
});
exports.updateCustomer = (0, catchAsync_1.catchAsync)(async (req, res) => {
    const { id } = req.params;
    const { name, phone, address } = req.body;
    const customer = await prisma_1.prisma.customer.findUnique({ where: { id: id } });
    if (!customer) {
        res.status(404);
        throw new Error('Customer not found');
    }
    // If phone is being changed, check if new phone already exists
    if (phone && phone !== customer.phone) {
        const existing = await prisma_1.prisma.customer.findUnique({ where: { phone } });
        if (existing) {
            res.status(400);
            throw new Error('Another customer already has this phone number');
        }
    }
    const updated = await prisma_1.prisma.customer.update({
        where: { id: id },
        data: { name, phone, address }
    });
    res.json(updated);
});
//# sourceMappingURL=customerController.js.map