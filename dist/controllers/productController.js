"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.bulkCSVUpload = exports.switchCategory = exports.bulkImportProducts = exports.deleteProduct = exports.updateStock = exports.updateProduct = exports.createProduct = exports.getProductById = exports.getProducts = void 0;
const prisma_1 = require("../lib/prisma");
const catchAsync_1 = require("../utils/catchAsync");
const csv_parser_1 = __importDefault(require("csv-parser"));
const fs_1 = __importDefault(require("fs"));
exports.getProducts = (0, catchAsync_1.catchAsync)(async (req, res) => {
    const keyword = req.query.keyword;
    const categoryId = req.query.category;
    const stockStatus = req.query.stockStatus;
    const where = {};
    if (keyword) {
        const words = keyword.split(' ').filter(w => w.length > 0);
        where.AND = words.map(word => ({
            OR: [
                { name: { contains: word, mode: 'insensitive' } },
                { sku: { contains: word, mode: 'insensitive' } },
                { description: { contains: word, mode: 'insensitive' } }
            ]
        }));
    }
    if (categoryId)
        where.categoryId = categoryId;
    if (stockStatus === 'out') {
        where.stock = 0;
    }
    const products = await prisma_1.prisma.product.findMany({
        where,
        include: { category: true },
        orderBy: { updatedAt: 'desc' }
    });
    // Filter for low stock in memory since it depends on a per-product minStockLevel column comparison
    let filteredProducts = products;
    if (stockStatus === 'low') {
        filteredProducts = products.filter(p => p.stock > 0 && p.stock <= (p.minStockLevel || 5));
    }
    // Correct profit: accounts for piecesPerUnit in bulk-to-retail items
    const productsWithProfit = filteredProducts.map((p) => {
        const costPerRetailUnit = p.piecesPerUnit > 1 ? p.buyPrice / p.piecesPerUnit : p.buyPrice;
        const profit = p.salePrice - costPerRetailUnit;
        const profitMargin = costPerRetailUnit > 0 ? (profit / costPerRetailUnit) * 100 : 0;
        return { ...p, profit, profitMargin, costPerRetailUnit };
    });
    res.json(productsWithProfit);
});
exports.getProductById = (0, catchAsync_1.catchAsync)(async (req, res) => {
    const product = await prisma_1.prisma.product.findUnique({
        where: { id: req.params.id },
        include: { category: true, stockLogs: { take: 10, orderBy: { createdAt: 'desc' } } }
    });
    if (!product) {
        res.status(404);
        throw new Error('Product not found');
    }
    const costPerRetailUnit = product.piecesPerUnit > 1 ? product.buyPrice / product.piecesPerUnit : product.buyPrice;
    const profit = product.salePrice - costPerRetailUnit;
    const profitMargin = costPerRetailUnit > 0 ? (profit / costPerRetailUnit) * 100 : 0;
    res.json({ ...product, profit, profitMargin, costPerRetailUnit });
});
exports.createProduct = (0, catchAsync_1.catchAsync)(async (req, res) => {
    const { name, description, sku, buyPrice, salePrice, stock, minStockLevel, categoryId, images, unit, piecesPerUnit } = req.body;
    const product = await prisma_1.prisma.product.create({
        data: {
            name, description, sku,
            buyPrice: parseFloat(buyPrice),
            salePrice: parseFloat(salePrice),
            stock: parseFloat(stock) || 0,
            minStockLevel: parseFloat(minStockLevel) || 5,
            categoryId,
            images: images || [],
            unit: unit || 'pcs',
            piecesPerUnit: parseInt(piecesPerUnit) || 1
        }
    });
    if (product.stock > 0) {
        await prisma_1.prisma.stockLog.create({
            data: { productId: product.id, change: product.stock, previous: 0, current: product.stock, reason: 'INITIAL_STOCK' }
        });
    }
    res.status(201).json(product);
});
exports.updateProduct = (0, catchAsync_1.catchAsync)(async (req, res) => {
    const { name, description, sku, buyPrice, salePrice, minStockLevel, categoryId, images, unit, piecesPerUnit, stock } = req.body;
    const productId = req.params.id;
    const existingProduct = await prisma_1.prisma.product.findUnique({ where: { id: productId } });
    if (!existingProduct) {
        res.status(404);
        throw new Error('Product not found');
    }
    let targetStock = existingProduct.stock;
    if (stock !== undefined && stock !== null && stock !== '') {
        const parsed = typeof stock === 'number' ? stock : parseFloat(stock);
        if (Number.isNaN(parsed)) {
            res.status(400);
            throw new Error('Invalid stock value');
        }
        if (parsed < 0) {
            res.status(400);
            throw new Error('Stock cannot be negative');
        }
        targetStock = parsed;
    }
    const updatedProduct = await prisma_1.prisma.product.update({
        where: { id: productId },
        data: {
            name,
            description,
            sku: sku || null,
            buyPrice: parseFloat(buyPrice),
            salePrice: parseFloat(salePrice),
            minStockLevel: minStockLevel !== undefined ? parseFloat(minStockLevel) : existingProduct.minStockLevel,
            categoryId,
            images: images || existingProduct.images,
            unit: unit || 'pcs',
            piecesPerUnit: piecesPerUnit ? parseInt(piecesPerUnit) : existingProduct.piecesPerUnit,
            stock: targetStock,
        }
    });
    const stockChange = targetStock - existingProduct.stock;
    if (stockChange !== 0) {
        await prisma_1.prisma.stockLog.create({
            data: {
                productId,
                change: stockChange,
                previous: existingProduct.stock,
                current: updatedProduct.stock,
                reason: 'PRODUCT_UPDATE'
            }
        });
    }
    // ✅ Trigger low stock alert notification if stock is low or out of stock
    if (updatedProduct.stock <= updatedProduct.minStockLevel) {
        const notifType = updatedProduct.stock === 0 ? 'OUT_OF_STOCK' : 'LOW_STOCK';
        await prisma_1.prisma.adminNotification.create({
            data: {
                title: updatedProduct.stock === 0 ? 'Out of Stock Alert' : 'Low Stock Alert',
                message: `"${updatedProduct.name}" has ${updatedProduct.stock.toFixed(2)} ${updatedProduct.unit} left (Min level: ${updatedProduct.minStockLevel}).`,
                type: notifType
            }
        });
    }
    const costPerRetailUnit = updatedProduct.piecesPerUnit > 1 ? updatedProduct.buyPrice / updatedProduct.piecesPerUnit : updatedProduct.buyPrice;
    const profit = updatedProduct.salePrice - costPerRetailUnit;
    const profitMargin = costPerRetailUnit > 0 ? (profit / costPerRetailUnit) * 100 : 0;
    res.json({ ...updatedProduct, profit, profitMargin, costPerRetailUnit });
});
exports.updateStock = (0, catchAsync_1.catchAsync)(async (req, res) => {
    const { change, reason } = req.body;
    const productId = req.params.id;
    const currentProduct = await prisma_1.prisma.product.findUnique({ where: { id: productId } });
    if (!currentProduct) {
        res.status(404);
        throw new Error('Product not found');
    }
    const changeNum = typeof change === 'number' ? change : parseFloat(change);
    if (Number.isNaN(changeNum)) {
        res.status(400);
        throw new Error('Invalid stock change value');
    }
    // ✅ Guard: prevent negative stock on manual adjustments
    const newStock = currentProduct.stock + changeNum;
    if (newStock < 0) {
        res.status(400);
        throw new Error(`Insufficient stock. Available: ${currentProduct.stock}`);
    }
    const updatedProduct = await prisma_1.prisma.product.update({
        where: { id: productId },
        data: { stock: newStock }
    });
    await prisma_1.prisma.stockLog.create({
        data: {
            productId,
            change: changeNum,
            previous: currentProduct.stock,
            current: updatedProduct.stock,
            reason: reason || 'MANUAL_UPDATE'
        }
    });
    // ✅ Trigger low stock alert notification if stock drops to/below minStockLevel
    if (updatedProduct.stock <= updatedProduct.minStockLevel) {
        const notifType = updatedProduct.stock === 0 ? 'OUT_OF_STOCK' : 'LOW_STOCK';
        await prisma_1.prisma.adminNotification.create({
            data: {
                title: updatedProduct.stock === 0 ? 'Out of Stock Alert' : 'Low Stock Alert',
                message: `"${updatedProduct.name}" has ${updatedProduct.stock.toFixed(2)} ${updatedProduct.unit} left (Min level: ${updatedProduct.minStockLevel}).`,
                type: notifType
            }
        });
    }
    res.json(updatedProduct);
});
exports.deleteProduct = (0, catchAsync_1.catchAsync)(async (req, res) => {
    const productId = req.params.id;
    const existingProduct = await prisma_1.prisma.product.findUnique({ where: { id: productId } });
    if (!existingProduct) {
        res.status(404);
        throw new Error('Product not found');
    }
    await prisma_1.prisma.$transaction(async (tx) => {
        await tx.stockLog.deleteMany({ where: { productId } });
        await tx.udharItem.deleteMany({ where: { productId } });
        await tx.orderItem.deleteMany({ where: { productId } });
        await tx.product.delete({ where: { id: productId } });
    });
    res.json({ message: 'Product removed successfully' });
});
exports.bulkImportProducts = (0, catchAsync_1.catchAsync)(async (req, res) => {
    const { products } = req.body;
    if (!Array.isArray(products)) {
        res.status(400);
        throw new Error('Products must be an array');
    }
    const createdProducts = await prisma_1.prisma.$transaction(products.map((p) => prisma_1.prisma.product.create({
        data: {
            name: p.name, sku: p.sku, description: p.description,
            buyPrice: parseFloat(p.buyPrice), salePrice: parseFloat(p.salePrice),
            stock: parseFloat(p.stock) || 0, categoryId: p.categoryId,
            unit: p.unit || 'pcs', piecesPerUnit: parseInt(p.piecesPerUnit) || 1,
        }
    })));
    res.status(201).json({ message: `${createdProducts.length} products imported`, count: createdProducts.length });
});
exports.switchCategory = (0, catchAsync_1.catchAsync)(async (req, res) => {
    const { categoryId } = req.body;
    const product = await prisma_1.prisma.product.update({
        where: { id: req.params.id },
        data: { categoryId }
    });
    res.json(product);
});
exports.bulkCSVUpload = (0, catchAsync_1.catchAsync)(async (req, res) => {
    if (!req.file) {
        res.status(400);
        throw new Error('Please upload a CSV file');
    }
    const results = [];
    const filePath = req.file.path;
    // Stream and parse CSV
    try {
        await new Promise((resolve, reject) => {
            fs_1.default.createReadStream(filePath)
                .pipe((0, csv_parser_1.default)())
                .on('data', (data) => results.push(data))
                .on('end', resolve)
                .on('error', reject);
        });
    }
    catch (error) {
        if (fs_1.default.existsSync(filePath))
            fs_1.default.unlinkSync(filePath);
        res.status(400);
        throw new Error('Failed to parse CSV file');
    }
    // Clean up uploaded file
    if (fs_1.default.existsSync(filePath))
        fs_1.default.unlinkSync(filePath);
    if (results.length === 0) {
        res.status(400);
        throw new Error('CSV file is empty');
    }
    console.log(`[Bulk Import] Starting processing of ${results.length} rows...`);
    const createdCount = await prisma_1.prisma.$transaction(async (tx) => {
        // Fetch categories inside transaction to ensure we have the latest
        const allCategories = await tx.category.findMany();
        const catMap = new Map(allCategories.map((c) => [c.name.toLowerCase(), c.id]));
        let count = 0;
        for (const row of results) {
            // Basic validation and mapping
            const name = row.Name || row.name || row['Product Name'];
            const sku = row.SKU || row.sku;
            const buyPrice = parseFloat(row.BuyPrice || row.buy_price || row['Buy Price'] || 0);
            const salePrice = parseFloat(row.SalePrice || row.sale_price || row['Sale Price'] || 0);
            const stock = parseFloat(row.Stock || row.stock || 0);
            const categoryName = row.Category || row.category;
            const unit = row.Unit || row.unit || 'pcs';
            const rawPieces = row.PiecesPerUnit || row.pieces_per_unit || row['Pieces Per Unit'];
            const piecesPerUnit = parseInt(rawPieces) || 1;
            if (!name)
                continue;
            let categoryId = categoryName ? catMap.get(categoryName.toLowerCase()) : null;
            // Auto-create category if it doesn't exist
            if (categoryName && !categoryId) {
                const newCat = await tx.category.create({ data: { name: categoryName } });
                categoryId = newCat.id;
                catMap.set(categoryName.toLowerCase(), categoryId);
            }
            const productData = {
                name,
                sku: sku || null,
                description: row.Description || row.description || '',
                buyPrice,
                salePrice,
                stock,
                categoryId: categoryId || '',
                unit,
                piecesPerUnit,
                minStockLevel: parseFloat(row.MinStock || row.min_stock) || 5,
            };
            let product;
            let existingProduct = null;
            if (sku) {
                existingProduct = await tx.product.findUnique({ where: { sku } });
            }
            if (existingProduct) {
                // Update existing product
                product = await tx.product.update({
                    where: { id: existingProduct.id },
                    data: productData
                });
                // Log stock change if any
                const stockChange = stock - existingProduct.stock;
                if (stockChange !== 0) {
                    await tx.stockLog.create({
                        data: {
                            productId: product.id,
                            change: stockChange,
                            previous: existingProduct.stock,
                            current: product.stock,
                            reason: 'BULK_IMPORT_UPDATE'
                        }
                    });
                }
            }
            else {
                // Create new product
                product = await tx.product.create({
                    data: productData
                });
                if (product.stock > 0) {
                    await tx.stockLog.create({
                        data: {
                            productId: product.id,
                            change: product.stock,
                            previous: 0,
                            current: product.stock,
                            reason: 'BULK_IMPORT'
                        }
                    });
                }
            }
            count++;
        }
        return count;
    }, {
        timeout: 60000 // 60 seconds for bulk operations
    });
    console.log(`[Bulk Import] Successfully imported ${createdCount} products.`);
    res.status(201).json({
        message: `Successfully imported ${createdCount} products`,
        count: createdCount
    });
});
//# sourceMappingURL=productController.js.map