/**
 * Ensures the Udhar scanner columns and CustomerKhataPhoto table exist in PostgreSQL (safe & idempotent).
 * Runs at most once per server/serverless instance once all schema objects are verified.
 */
export declare function ensureScannerSchema(): Promise<boolean>;
//# sourceMappingURL=ensureScannerSchema.d.ts.map