import { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { ensureScannerSchema } from '../lib/ensureScannerSchema';

/**
 * Prevents duplicate mutations when a flaky 3G/4G client retries a POST request
 * using the same X-Idempotency-Key header.
 */
export const idempotencyGuard = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const rawKey = req.headers['x-idempotency-key'];
  const key = typeof rawKey === 'string' ? rawKey.trim() : '';
  if (!key || key.length > 128) {
    next();
    return;
  }

  try {
    await ensureScannerSchema();
    const existing = await prisma.idempotencyRecord.findUnique({ where: { key } });
    if (existing && existing.method === req.method && existing.path === req.baseUrl + req.path) {
      res.setHeader('X-Idempotency-Replayed', 'true');
      try {
        res.status(existing.statusCode).json(JSON.parse(existing.responseBody));
      } catch {
        res.status(existing.statusCode).send(existing.responseBody);
      }
      return;
    }
  } catch {
    // Non-fatal: fail open so checkout still proceeds
  }

  const origJson = res.json.bind(res);
  res.json = ((body: any) => {
    const status = res.statusCode || 200;
    if (status < 500) {
      const payload = (() => {
        try {
          return JSON.stringify(body);
        } catch {
          return '{}';
        }
      })();
      if (payload.length <= 256 * 1024) {
        prisma.idempotencyRecord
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
          .catch(() => {});
      }
    }
    return origJson(body);
  }) as any;

  next();
};
