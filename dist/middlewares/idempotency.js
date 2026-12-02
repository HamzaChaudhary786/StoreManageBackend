"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.idempotencyGuard = void 0;
const prisma_1 = require("../lib/prisma");
const ensureScannerSchema_1 = require("../lib/ensureScannerSchema");
/**
 * Prevents duplicate mutations when a flaky 3G/4G client retries a POST request
 * using the same X-Idempotency-Key header.
 */
const idempotencyGuard = async (req, res, next) => {
    const rawKey = req.headers['x-idempotency-key'];
    const key = typeof rawKey === 'string' ? rawKey.trim() : '';
    if (!key || key.length > 128) {
        next();
        return;
    }
    try {
        await (0, ensureScannerSchema_1.ensureScannerSchema)();
        const existing = await prisma_1.prisma.idempotencyRecord.findUnique({ where: { key } });
        if (existing && existing.method === req.method && existing.path === req.baseUrl + req.path) {
            res.setHeader('X-Idempotency-Replayed', 'true');
            try {
                res.status(existing.statusCode).json(JSON.parse(existing.responseBody));
            }
            catch {
                res.status(existing.statusCode).send(existing.responseBody);
            }
            return;
        }
    }
    catch {
        // Non-fatal: fail open so checkout still proceeds
    }
    const origJson = res.json.bind(res);
    res.json = ((body) => {
        const status = res.statusCode || 200;
        if (status < 500) {
            const payload = (() => {
                try {
                    return JSON.stringify(body);
                }
                catch {
                    return '{}';
                }
            })();
            if (payload.length <= 256 * 1024) {
                prisma_1.prisma.idempotencyRecord
                    .upsert({
                    where: { key },
                    update: {},
                    create: {
                        key,
                        method: req.method,
                        path: req.baseUrl + req.path,
                        statusCode: status,
                        responseBody: payload,
                    },
                })
                    .catch(() => { });
            }
        }
        return origJson(body);
    });
    next();
};
exports.idempotencyGuard = idempotencyGuard;
//# sourceMappingURL=idempotency.js.map