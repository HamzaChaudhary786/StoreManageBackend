import { Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { ensureScannerSchema } from '../lib/ensureScannerSchema';
import { catchAsync } from '../utils/catchAsync';

/**
 * Historical Order Controller (Refactored for Udhar Transactions)
 * This controller now manages Udhar sales for customers.
 */

export const createSale = catchAsync(async (req: Request, res: Response) => {
  await ensureScannerSchema();
  const { customerId, items, description, isUdhar, discount: rawDiscount = 0 } = req.body; // isUdhar: boolean
  
  if (!items || items.length === 0) {
    res.status(400);
    throw new Error('No items in sale');
  }

  let subtotal = 0;
  const normalizedItems = items.map((item: any) => {
    const qty = Number(item.quantity);
    const price = Number(item.priceAtTime ?? item.unitPrice ?? item.price);
    if (!item.productId || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price < 0) {
      res.status(400);
      throw new Error('Each sale item must include valid productId, quantity (> 0), and priceAtTime (>= 0)');
    }
    subtotal += qty * price;
    return {
      ...item,
      quantity: qty,
      priceAtTime: price,
    };
  });

  const safeDiscount = Math.min(subtotal, Math.max(0, Number(rawDiscount) || 0));
  const totalAmount = Math.max(0, subtotal - safeDiscount);

  const transaction = await prisma.$transaction(async (tx: any) => {
    let sale;

    if (isUdhar) {
      if (!customerId) throw new Error('Customer ID is required for Udhar sale');
      sale = await tx.udharTransaction.create({
        data: {
          customerId,
          totalAmount,
          discount: safeDiscount,
          description: description || 'POS Udhar Sale',
          source: 'POS',
          items: {
            create: normalizedItems.map((i: any) => ({
              productId: i.productId,
              quantity: i.quantity,
              priceAtTime: i.priceAtTime,
              totalPrice: i.quantity * i.priceAtTime
            }))
          }
        }
      });

      // Update Customer Balance
      await tx.customer.update({
        where: { id: customerId },
        data: { currentBalance: { increment: totalAmount } }
      });
    } else {
      // Cash Sale
      sale = await tx.order.create({
        data: {
          totalAmount,
          discount: safeDiscount,
          items: {
            create: normalizedItems.map((i: any) => ({
              productId: i.productId,
              quantity: i.quantity,
              priceAtTime: i.priceAtTime
            }))
          }
        }
      });
    }

    // 3. Batch Validate & Update Product Stocks + Log
    const productIds = normalizedItems.map((i: any) => i.productId);
    const existingProducts = await tx.product.findMany({
      where: { id: { in: productIds } }
    });
    const productMap = new Map<string, any>(existingProducts.map((p: any) => [p.id, p]));

    for (const item of normalizedItems) {
      const product = productMap.get(item.productId);
      if (!product) throw new Error(`Product not found: ${item.productId}`);

      // ✅ Negative stock guard
      if (product.stock < item.quantity) {
        throw new Error(`Insufficient stock for "${product.name}". Available: ${product.stock.toFixed(2)} ${product.unit}, Requested: ${item.quantity}`);
      }

      await tx.product.update({
        where: { id: item.productId },
        data: { stock: { decrement: item.quantity } }
      });

      await tx.stockLog.create({
        data: {
          productId: item.productId,
          change: -item.quantity,
          previous: product.stock,
          current: product.stock - item.quantity,
          reason: isUdhar ? `UDHAR_SALE_${sale.id}` : `CASH_SALE_${sale.id}`
        }
      });

      // Low stock notification
      if (product.stock - item.quantity <= product.minStockLevel) {
        await tx.adminNotification.create({
          data: {
            title: 'Low Stock Alert',
            message: `"${product.name}" is running low. Only ${(product.stock - item.quantity).toFixed(2)} ${product.unit} left.`,
            type: 'LOW_STOCK'
          }
        });
      }
    }

    return sale;
  }, { timeout: 20000, maxWait: 10000 });

  res.status(201).json(transaction);
});

export const getSalesHistory = catchAsync(async (req: Request, res: Response) => {
  await ensureScannerSchema();
  const transactions = await prisma.udharTransaction.findMany({
    include: {
      customer: { select: { name: true, phone: true } },
      items: { include: { product: { select: { name: true } } } }
    },
    orderBy: { createdAt: 'desc' }
  });
  res.json(transactions);
});
export const revertCashSale = catchAsync(async (req: Request, res: Response) => {
  const { id } = req.params;

  const order = await prisma.order.findUnique({
    where: { id: id as string },
    include: { items: true }
  });

  if (!order) {
    res.status(404);
    throw new Error('Order not found');
  }

  await prisma.$transaction(async (tx: any) => {
    // 1. Restore Stock
    for (const item of order.items) {
      await tx.product.update({
        where: { id: item.productId },
        data: { stock: { increment: item.quantity } }
      });

      const product = await tx.product.findUnique({ where: { id: item.productId } });
      await tx.stockLog.create({
        data: {
          productId: item.productId,
          change: item.quantity,
          previous: (product?.stock || 0) - item.quantity,
          current: product?.stock || 0,
          reason: `REVERT_CASH_ORDER_${order.id}`
        }
      });
    }

    // 2. Delete Order Items and Order
    await tx.orderItem.deleteMany({ where: { orderId: id as string } });
    await tx.order.delete({ where: { id: id as string } });
  });

  res.json({ message: 'Cash sale reverted and stock restored' });
});
