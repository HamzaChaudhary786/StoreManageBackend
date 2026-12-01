import { Router } from 'express';
import multer from 'multer';
import {
  getCustomers,
  getCustomerById,
  createCustomer,
  addUdharTransaction,
  payUdhar,
  revertTransaction,
  paySpecificTransaction,
  deleteCustomer,
  updateCustomer,
  updateUdharItemPrice,
  updateUdharTransactionMeta,
  getCustomerKhataPhotos,
  uploadCustomerKhataPhotos,
  deleteCustomerKhataPhoto
} from '../controllers/customerController';
import {
  getScannerStatus,
  saveScannerConfig,
  deleteScannerConfig,
  analyzeUdharBook,
  commitScannedEntries
} from '../controllers/scannerController';
import { protect, authorizeAdmin } from '../middlewares/authMiddleware';

const router = Router();

const scannerUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 5 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype && file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed for scanning'));
    }
  }
});

router.use(protect, authorizeAdmin);

// Udhar Book AI Scanner routes (must appear BEFORE /:id)
router.get('/scanner/status', getScannerStatus);
router.post('/scanner/config', saveScannerConfig);
router.delete('/scanner/config', deleteScannerConfig);
router.post('/scanner/analyze', scannerUpload.array('images', 5), analyzeUdharBook);
router.post('/scanner/commit', commitScannedEntries);

// Transaction & Payment routes (must appear BEFORE /:id)
router.post('/transaction', addUdharTransaction);
router.patch('/transaction/:transactionId', updateUdharTransactionMeta);
router.delete('/transaction/:transactionId', revertTransaction);
router.patch('/transaction-item/:itemId/price', updateUdharItemPrice);
router.delete('/khata-photos/:photoId', deleteCustomerKhataPhoto);
router.post('/pay', payUdhar);
router.post('/pay-transaction/:id', paySpecificTransaction);

router.route('/')
  .get(getCustomers)
  .post(createCustomer);

router.route('/:id/khata-photos')
  .get(getCustomerKhataPhotos)
  .post(uploadCustomerKhataPhotos);

router.route('/:id')
  .get(getCustomerById)
  .patch(updateCustomer)
  .delete(deleteCustomer);

export default router;
