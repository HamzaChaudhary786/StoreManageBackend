"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const orderController_1 = require("../controllers/orderController");
const authMiddleware_1 = require("../middlewares/authMiddleware");
const idempotency_1 = require("../middlewares/idempotency");
const router = (0, express_1.Router)();
router.use(authMiddleware_1.protect, authMiddleware_1.authorizeAdmin);
router.route('/')
    .get(orderController_1.getSalesHistory)
    .post(idempotency_1.idempotencyGuard, orderController_1.createSale);
router.delete('/:id', orderController_1.revertCashSale);
exports.default = router;
//# sourceMappingURL=orderRoutes.js.map