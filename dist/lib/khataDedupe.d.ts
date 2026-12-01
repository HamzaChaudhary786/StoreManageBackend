export declare function cleanBase64Data(base64: string): string;
export declare function computeImageHash(base64: string): string;
export declare function normalizeTextForDedupe(input: string): string;
export declare function extractItemKeys(items: Array<{
    itemName?: string | null;
    productName?: string | null;
    quantity?: number;
    rawText?: string | null;
}>): string[];
export declare function computeItemOverlap(keysA: string[], keysB: string[]): number;
export declare function buildEntryFingerprint(entry: {
    entryType: string;
    date: string;
    takenBy?: string | null;
    paymentAmount?: number;
    bundleTotalPrice?: number | null;
    items?: Array<{
        itemName?: string | null;
        productName?: string | null;
        quantity?: number;
        totalPrice?: number;
        isPriceMissing?: boolean;
        rawText?: string | null;
    }>;
}): string;
export declare function buildContentSignature(entries: Array<{
    entryType: string;
    date: string;
    takenBy?: string | null;
    paymentAmount?: number;
    bundleTotalPrice?: number | null;
    items?: Array<{
        itemName?: string | null;
        productName?: string | null;
        quantity?: number;
        totalPrice?: number;
        isPriceMissing?: boolean;
        rawText?: string | null;
    }>;
}>): string;
//# sourceMappingURL=khataDedupe.d.ts.map