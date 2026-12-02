"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getInventoryValue = exports.createNotification = exports.markAllAsRead = exports.markAsRead = exports.getUnreadNotificationCount = exports.getNotifications = exports.exportSalesReport = exports.getSalesReportData = exports.getDashboardStats = void 0;
const prisma_1 = require("../lib/prisma");
const ensureScannerSchema_1 = require("../lib/ensureScannerSchema");
const catchAsync_1 = require("../utils/catchAsync");
const exceljs_1 = __importDefault(require("exceljs"));
const calcSaleProfit = (items) => items.reduce((sum, i) => {
    if (!i.product || i.isPriceMissing)
        return sum;
    const cost = i.product.piecesPerUnit > 1 ? i.product.buyPrice / i.product.piecesPerUnit : i.product.buyPrice;
    return sum + (i.priceAtTime - cost) * i.quantity;
}, 0);
exports.getDashboardStats = (0, catchAsync_1.catchAsync)(async (req, res) => {
    await (0, ensureScannerSchema_1.ensureScannerSchema)();
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const sevenDaysStart = new Date(todayStart);
    sevenDaysStart.setDate(sevenDaysStart.getDate() - 6);
    const [totalCustomers, activeDebtorsCount, totalUdhar, products, weekCashOrders, weekUdharSales, recentUdharTx, recentCashOrders] = await Promise.all([
        prisma_1.prisma.customer.count(),
        prisma_1.prisma.customer.count({ where: { currentBalance: { gt: 0 } } }),
        prisma_1.prisma.customer.aggregate({ _sum: { currentBalance: true } }),
        prisma_1.prisma.product.findMany({
            select: { buyPrice: true, stock: true, piecesPerUnit: true, minStockLevel: true }
        }),
        prisma_1.prisma.order.findMany({
            where: { createdAt: { gte: sevenDaysStart } },
            select: {
                totalAmount: true,
                discount: true,
                createdAt: true,
                items: { include: { product: { select: { buyPrice: true, piecesPerUnit: true } } } }
            }
        }),
        prisma_1.prisma.udharTransaction.findMany({
            where: { transactionDate: { gte: sevenDaysStart } },
            select: {
                totalAmount: true,
                discount: true,
                transactionDate: true,
                items: {
                    select: {
                        priceAtTime: true,
                        quantity: true,
                        isPriceMissing: true,
                        product: { select: { buyPrice: true, piecesPerUnit: true } }
                    }
                }
            }
        }),
        prisma_1.prisma.udharTransaction.findMany({
            include: { customer: { select: { name: true } } },
            orderBy: [{ transactionDate: 'desc' }, { createdAt: 'desc' }],
            take: 5
        }),
        prisma_1.prisma.order.findMany({ orderBy: { createdAt: 'desc' }, take: 5 })
    ]);
    let totalProducts = products.length;
    let outOfStock = 0;
    let lowStockCount = 0;
    let totalStockValue = 0;
    for (const p of products) {
        if (p.stock === 0)
            outOfStock++;
        else if (p.stock <= (p.minStockLevel || 5))
            lowStockCount++;
        const costPerUnit = p.piecesPerUnit > 1 ? p.buyPrice / p.piecesPerUnit : p.buyPrice;
        totalStockValue += costPerUnit * p.stock;
    }
    const todayTime = todayStart.getTime();
    const todayCashOrders = weekCashOrders.filter((o) => new Date(o.createdAt).getTime() >= todayTime);
    const todayUdharSales = weekUdharSales.filter((t) => new Date(t.transactionDate).getTime() >= todayTime);
    const todayCashRevenue = todayCashOrders.reduce((s, o) => s + o.totalAmount, 0);
    const todayUdharRevenue = todayUdharSales.reduce((s, t) => s + t.totalAmount, 0);
    const todayRevenue = todayCashRevenue + todayUdharRevenue;
    const calcProfit = (orders) => orders.reduce((sum, o) => {
        const itemProfit = o.items.reduce((s, i) => {
            if (!i.product || i.isPriceMissing)
                return s;
            const cost = i.product.piecesPerUnit > 1 ? i.product.buyPrice / i.product.piecesPerUnit : i.product.buyPrice;
            return s + (i.priceAtTime - cost) * i.quantity;
        }, 0);
        return sum + (itemProfit - (Number(o.discount) || 0));
    }, 0);
    const todayProfit = calcProfit(todayCashOrders) + calcProfit(todayUdharSales);
    // Build 7-day trend series for Dashboard & Analytics charts
    const trendMap = new Map();
    for (let i = 0; i < 7; i++) {
        const d = new Date(sevenDaysStart);
        d.setDate(sevenDaysStart.getDate() + i);
        const key = d.toISOString().slice(0, 10);
        const label = d.toLocaleDateString('en-PK', { weekday: 'short' });
        trendMap.set(key, { date: key, label, cash: 0, udhar: 0, total: 0 });
    }
    for (const o of weekCashOrders) {
        const key = new Date(o.createdAt).toISOString().slice(0, 10);
        const bucket = trendMap.get(key);
        if (bucket) {
            bucket.cash += o.totalAmount;
            bucket.total += o.totalAmount;
        }
    }
    for (const u of weekUdharSales) {
        const key = new Date(u.transactionDate).toISOString().slice(0, 10);
        const bucket = trendMap.get(key);
        if (bucket) {
            bucket.udhar += u.totalAmount;
            bucket.total += u.totalAmount;
        }
    }
    // ✅ Combined recent activity
    const recentActivity = [
        ...recentUdharTx.map((t) => ({ id: t.id, name: t.customer?.name || 'Unknown', amount: t.totalAmount, type: 'UDHAR', createdAt: t.createdAt })),
        ...recentCashOrders.map((o) => ({ id: o.id, name: 'Walk-in Customer', amount: o.totalAmount, type: 'CASH', createdAt: o.createdAt }))
    ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).slice(0, 8);
    res.setHeader('Cache-Control', 'private, max-age=10, stale-while-revalidate=30');
    res.json({
        totalProducts,
        outOfStock,
        lowStock: lowStockCount,
        totalCustomers,
        activeDebtorsCount,
        totalUdhar: totalUdhar._sum.currentBalance || 0,
        totalStockValue,
        todayRevenue,
        todayCashRevenue,
        todayUdharRevenue,
        todayProfit,
        dailyTrend: Array.from(trendMap.values()),
        recentActivity
    });
});
exports.getSalesReportData = (0, catchAsync_1.catchAsync)(async (req, res) => {
    await (0, ensureScannerSchema_1.ensureScannerSchema)();
    const { startDate, endDate } = req.query;
    // Use provided boundaries strictly, or fallback to server "today"
    const start = startDate ? new Date(startDate) : new Date();
    const end = endDate ? new Date(endDate) : new Date();
    // Only apply default hours if NOT provided as a full ISO string/custom date
    if (!startDate)
        start.setHours(0, 0, 0, 0);
    if (!endDate)
        end.setHours(23, 59, 59, 999);
    const [cashSales, udharSales] = await Promise.all([
        prisma_1.prisma.order.findMany({
            where: { createdAt: { gte: start, lte: end } },
            include: { items: { include: { product: true } } },
            orderBy: { createdAt: 'desc' }
        }),
        prisma_1.prisma.udharTransaction.findMany({
            where: { transactionDate: { gte: start, lte: end } },
            include: { customer: true, items: { include: { product: true } } },
            orderBy: [{ transactionDate: 'desc' }, { createdAt: 'desc' }]
        })
    ]);
    const allSales = [
        ...cashSales.map((s) => ({
            id: s.id,
            date: s.createdAt,
            type: 'CASH',
            customer: 'Walk-in',
            total: s.totalAmount,
            profit: calcSaleProfit(s.items),
            items: s.items.map((i) => `${i.product.name} (${i.quantity} ${i.product.unit})`).join(', '),
            itemDetails: s.items.map((i) => ({
                name: i.product.name,
                quantity: i.quantity,
                unit: i.product.unit,
                price: i.priceAtTime,
                total: i.priceAtTime * i.quantity
            }))
        })),
        ...udharSales.map((s) => ({
            id: s.id,
            date: s.transactionDate || s.createdAt,
            type: 'UDHAR',
            customer: s.customer.name,
            total: s.totalAmount,
            profit: calcSaleProfit(s.items),
            items: s.items.map((i) => `${i.product?.name || i.itemName || 'Item'} (${i.quantity} ${i.product?.unit || i.unit || 'pcs'})`).join(', '),
            itemDetails: s.items.map((i) => ({
                name: i.product?.name || i.itemName || 'Item',
                quantity: i.quantity,
                unit: i.product?.unit || i.unit || 'pcs',
                price: i.priceAtTime,
                total: i.isPriceMissing ? 0 : (i.totalPrice ?? i.priceAtTime * i.quantity)
            }))
        }))
    ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    res.json(allSales);
});
exports.exportSalesReport = (0, catchAsync_1.catchAsync)(async (req, res) => {
    await (0, ensureScannerSchema_1.ensureScannerSchema)();
    const { period, startDate, endDate, format = 'xlsx' } = req.query;
    let start = new Date();
    let end = new Date();
    start.setHours(0, 0, 0, 0);
    end.setHours(23, 59, 59, 999);
    if (startDate) {
        start = new Date(startDate);
    }
    else if (period === 'week') {
        start.setDate(start.getDate() - 7);
    }
    else if (period === 'month') {
        start.setMonth(start.getMonth() - 1);
    }
    if (endDate) {
        end = new Date(endDate);
    }
    const [cashSales, udharSales] = await Promise.all([
        prisma_1.prisma.order.findMany({
            where: { createdAt: { gte: start, lte: end } },
            include: { items: { include: { product: true } } }
        }),
        prisma_1.prisma.udharTransaction.findMany({
            where: { transactionDate: { gte: start, lte: end } },
            include: { customer: true, items: { include: { product: true } } }
        })
    ]);
    const workbook = new exceljs_1.default.Workbook();
    const sheet = workbook.addWorksheet('Sales Report');
    sheet.columns = [
        { header: 'Date', key: 'date', width: 25 },
        { header: 'Type', key: 'type', width: 10 },
        { header: 'Customer', key: 'customer', width: 25 },
        { header: 'Items', key: 'items', width: 50 },
        { header: 'Total (PKR)', key: 'total', width: 15 },
        { header: 'Profit (PKR)', key: 'profit', width: 15 },
    ];
    // Cash Sales
    cashSales.forEach((order) => {
        const itemDetails = order.items.map((i) => `${i.product.name} (${i.quantity} ${i.product.unit})`).join(' | ');
        sheet.addRow({
            date: order.createdAt.toLocaleString(),
            type: 'CASH',
            customer: 'Walk-in',
            items: itemDetails,
            total: order.totalAmount,
            profit: calcSaleProfit(order.items)
        });
    });
    // Udhar Sales
    udharSales.forEach((tx) => {
        const itemDetails = tx.items.map((i) => `${i.product?.name || i.itemName || 'Item'} (${i.quantity} ${i.product?.unit || i.unit || 'pcs'})`).join(' | ');
        sheet.addRow({
            date: (tx.transactionDate || tx.createdAt).toLocaleString(),
            type: 'UDHAR',
            customer: tx.customer.name,
            items: itemDetails,
            total: tx.totalAmount,
            profit: calcSaleProfit(tx.items)
        });
    });
    // Styling
    sheet.getRow(1).font = { bold: true };
    sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEEEEEE' } };
    const fileName = `Sales_Report_${period || 'custom'}_${new Date().toISOString().split('T')[0]}.${format}`;
    if (format === 'csv') {
        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', `attachment; filename=${fileName}`);
        await workbook.csv.write(res);
    }
    else {
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename=${fileName}`);
        await workbook.xlsx.write(res);
    }
    res.end();
});
exports.getNotifications = (0, catchAsync_1.catchAsync)(async (req, res) => {
    const notifications = await prisma_1.prisma.adminNotification.findMany({
        orderBy: { createdAt: 'desc' },
        take: 50
    });
    res.json(notifications);
});
exports.getUnreadNotificationCount = (0, catchAsync_1.catchAsync)(async (_req, res) => {
    const unreadCount = await prisma_1.prisma.adminNotification.count({
        where: { isRead: false }
    });
    res.json({ unreadCount });
});
exports.markAsRead = (0, catchAsync_1.catchAsync)(async (req, res) => {
    await prisma_1.prisma.adminNotification.update({
        where: { id: req.params.id },
        data: { isRead: true }
    });
    res.json({ success: true });
});
exports.markAllAsRead = (0, catchAsync_1.catchAsync)(async (_req, res) => {
    await prisma_1.prisma.adminNotification.updateMany({
        where: { isRead: false },
        data: { isRead: true }
    });
    res.json({ success: true });
});
// Helper for other controllers
const createNotification = async (title, message, type = 'LOW_STOCK') => {
    return await prisma_1.prisma.adminNotification.create({
        data: { title, message, type }
    });
};
exports.createNotification = createNotification;
exports.getInventoryValue = (0, catchAsync_1.catchAsync)(async (req, res) => {
    const products = await prisma_1.prisma.product.findMany({
        include: { category: true },
        orderBy: { name: 'asc' }
    });
    const detailedValue = products.map((p) => {
        const costPerUnit = p.piecesPerUnit > 1 ? p.buyPrice / p.piecesPerUnit : p.buyPrice;
        const value = costPerUnit * p.stock;
        return {
            id: p.id,
            name: p.name,
            category: p.category?.name || 'General',
            sku: p.sku,
            unit: p.unit,
            costPerUnit,
            stock: p.stock,
            value
        };
    });
    const grandTotal = detailedValue.reduce((sum, item) => sum + item.value, 0);
    res.json({
        products: detailedValue,
        grandTotal
    });
});
//# sourceMappingURL=adminController.js.map