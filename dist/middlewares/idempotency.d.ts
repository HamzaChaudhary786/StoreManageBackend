import { Request, Response, NextFunction } from 'express';
/**
 * Prevents duplicate mutations when a flaky 3G/4G client retries a POST request
 * using the same X-Idempotency-Key header.
 */
export declare const idempotencyGuard: (req: Request, res: Response, next: NextFunction) => Promise<void>;
//# sourceMappingURL=idempotency.d.ts.map