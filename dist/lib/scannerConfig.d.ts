export type GeminiKeySource = 'env' | 'database' | null;
export type ScannerProviderMode = 'gemini' | 'custom_ml' | 'hybrid';
export declare function maskApiKey(key: string): string;
/**
 * Reads the persisted Gemini API key from PostgreSQL AppSetting table.
 */
export declare function getStoredGeminiKey(): Promise<string>;
/**
 * Persists a Gemini API key in PostgreSQL so neither web nor mobile asks repeatedly.
 */
export declare function saveStoredGeminiKey(rawKey: string): Promise<{
    maskedKey: string;
}>;
/**
 * Deletes the database-stored Gemini API key.
 */
export declare function deleteStoredGeminiKey(): Promise<void>;
/**
 * Resolves effective Gemini key status (env overrides database; database works across all clients).
 */
export declare function resolveGeminiConfigStatus(): Promise<{
    configured: boolean;
    source: GeminiKeySource;
    maskedKey: string | null;
    key: string;
}>;
export declare function resolveMlProviderConfig(): Promise<{
    provider: ScannerProviderMode;
    customMlEndpoint: string;
}>;
export declare function saveMlProviderConfig(params: {
    provider?: ScannerProviderMode;
    customMlEndpoint?: string;
}): Promise<void>;
//# sourceMappingURL=scannerConfig.d.ts.map