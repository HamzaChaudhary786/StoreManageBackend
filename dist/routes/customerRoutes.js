"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const multer_1 = __importDefault(require("multer"));
const customerController_1 = require("../controllers/customerController");
const scannerController_1 = require("../controllers/scannerController");
const authMiddleware_1 = require("../middlewares/authMiddleware");
const idempotency_1 = require("../middlewares/idempotency");
const router = (0, express_1.Router)();
const scannerUpload = (0, multer_1.default)({
    storage: multer_1.default.memoryStorage(),
    limits: { fileSize: 8 * 1024 * 1024, files: 5 },
    fileFilter: (_req, file, cb) => {
        if (file.mimetype && file.mimetype.startsWith('image/')) {
            cb(null, true);
        }
        else {
            cb(new Error('Only image files are allowed for scanning'));
        }
    }
});
router.use(authMiddleware_1.protect, authMiddleware_1.authorizeAdmin);
// Udhar Book AI Scanner routes (must appear BEFORE /:id)
router.get('/scanner/status', scannerController_1.getScannerStatus);
router.post('/scanner/config', scannerController_1.saveScannerConfig);
router.delete('/scanner/config', scannerController_1.deleteScannerConfig);
router.get('/scanner/dataset', scannerController_1.exportScannerDataset);
router.post('/scanner/analyze', scannerUpload.array('images', 5), scannerController_1.analyzeUdharBook);
router.post('/scanner/commit', idempotency_1.idempotencyGuard, scannerController_1.commitScannedEntries);
// Transaction & Payment routes (must appear BEFORE /:id)
router.post('/transaction', idempotency_1.idempotencyGuard, customerController_1.addUdharTransaction);
router.patch('/transaction/:transactionId', customerController_1.updateUdharTransactionMeta);
router.delete('/transaction/:transactionId', customerController_1.revertTransaction);
router.patch('/transaction-item/:itemId/price', customerController_1.updateUdharItemPrice);
router.get('/khata-photos/:photoId/image', customerController_1.getCustomerKhataPhotoImage);
router.delete('/khata-photos/:photoId', customerController_1.deleteCustomerKhataPhoto);
router.post('/pay', idempotency_1.idempotencyGuard, customerController_1.payUdhar);
router.post('/pay-transaction/:id', idempotency_1.idempotencyGuard, customerController_1.paySpecificTransaction);
router.route('/')
    .get(customerController_1.getCustomers)
    .post(customerController_1.createCustomer);
router.route('/:id/khata-photos')
    .get(customerController_1.getCustomerKhataPhotos)
    .post(customerController_1.uploadCustomerKhataPhotos);
router.route('/:id')
    .get(customerController_1.getCustomerById)
    .patch(customerController_1.updateCustomer)
    .delete(customerController_1.deleteCustomer);
exports.default = router;
//# sourceMappingURL=customerRoutes.js.map