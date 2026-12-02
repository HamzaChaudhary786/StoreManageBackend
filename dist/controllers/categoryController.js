"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.deleteCategory = exports.updateCategory = exports.createCategory = exports.getCategories = void 0;
const prisma_1 = require("../lib/prisma");
const catchAsync_1 = require("../utils/catchAsync");
const appError_1 = require("../utils/appError");
exports.getCategories = (0, catchAsync_1.catchAsync)(async (req, res) => {
    const categories = await prisma_1.prisma.category.findMany({
        include: {
            _count: {
                select: { products: true }
            }
        },
        orderBy: { name: 'asc' }
    });
    res.setHeader('Cache-Control', 'private, max-age=15, stale-while-revalidate=60');
    res.json(categories);
});
exports.createCategory = (0, catchAsync_1.catchAsync)(async (req, res) => {
    const { name, description } = req.body;
    const category = await prisma_1.prisma.category.create({
        data: { name, description }
    });
    res.status(201).json(category);
});
exports.updateCategory = (0, catchAsync_1.catchAsync)(async (req, res) => {
    const { id } = req.params;
    const { name, description } = req.body;
    const category = await prisma_1.prisma.category.update({
        where: { id: id },
        data: { name, description }
    });
    res.json(category);
});
exports.deleteCategory = (0, catchAsync_1.catchAsync)(async (req, res) => {
    const { id } = req.params;
    // Check if category has products
    const category = await prisma_1.prisma.category.findUnique({
        where: { id: id },
        include: { _count: { select: { products: true } } }
    });
    if (!category) {
        throw new appError_1.AppError('Category not found', 404);
    }
    if (category._count.products > 0) {
        throw new appError_1.AppError('Cannot delete category with existing products. Please move or delete products first.', 400);
    }
    await prisma_1.prisma.category.delete({
        where: { id: id }
    });
    res.status(204).json({ status: 'success' });
});
//# sourceMappingURL=categoryController.js.map