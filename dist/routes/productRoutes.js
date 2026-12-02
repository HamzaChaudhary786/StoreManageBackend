"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const productController_1 = require("../controllers/productController");
const authMiddleware_1 = require("../middlewares/authMiddleware");
const multer_1 = __importDefault(require("multer"));
const path_1 = __importDefault(require("path"));
const router = (0, express_1.Router)();
// Configure multer for CSV uploads
const upload = (0, multer_1.default)({
    dest: '/tmp',
    fileFilter: (req, file, cb) => {
        const ext = path_1.default.extname(file.originalname).toLowerCase();
        if (ext !== '.csv') {
            return cb(new Error('Only CSV files are allowed'));
        }
        cb(null, true);
    },
    limits: { fileSize: 5 * 1024 * 1024 } // 5MB limit
});
router.use(authMiddleware_1.protect, authMiddleware_1.authorizeAdmin);
router.get('/stock-logs', productController_1.getStockLogs);
router.route('/')
    .get(productController_1.getProducts)
    .post(productController_1.createProduct);
router.route('/:id')
    .get(productController_1.getProductById)
    .put(productController_1.updateProduct)
    .delete(productController_1.deleteProduct);
router.patch('/:id/category', productController_1.switchCategory);
router.route('/:id/stock')
    .patch(productController_1.updateStock);
router.post('/bulk-import', productController_1.bulkImportProducts);
router.post('/bulk-csv-upload', upload.single('file'), productController_1.bulkCSVUpload);
exports.default = router;
//# sourceMappingURL=productRoutes.js.map