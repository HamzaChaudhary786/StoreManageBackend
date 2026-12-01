/**
 * Ensures the Udhar scanner columns exist in PostgreSQL (safe & idempotent).
 * Runs at most once per server/serverless instance once all columns are verified.
 */
export declare function ensureScannerSchema(): Promise<boolean>;
//# sourceMappingURL=ensureScannerSchema.d.ts.map