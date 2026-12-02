export interface ScannedImageInput {
    base64: string;
    mimeType: string;
}
export interface AnalyzeOptions {
    targetCustomerId?: string;
    customCustomerName?: string;
    customCustomerPhone?: string;
    defaultDate?: string;
    languageHint?: 'auto' | 'urdu' | 'roman' | 'english';
    apiKey?: string;
}
export interface ProcessedScanItem {
    tempId: string;
    itemName: string;
    itemNameEnglish: string;
    matchedProductId: string | null;
    matchedProductName: string | null;
    matchedProductUnit: string | null;
    matchedProductSalePrice: number | null;
    matchedProductStock: number | null;
    suggestedPrice: number | null;
    quantity: number;
    unit: string;
    totalPrice: number;
    isPriceMissing: boolean;
    isBundledInGroup: boolean;
    takenBy: string;
    confidence: 'high' | 'medium' | 'low';
    rawText: string;
}
export interface ProcessedScanEntry {
    tempId: string;
    included: boolean;
    imageIndex: number;
    entryType: 'UDHAR' | 'PAYMENT';
    date: string;
    rawDateText: string;
    dateInferred: boolean;
    customerName: string;
    customerNameRoman: string;
    customerPhone: string;
    matchedCustomerId: string | null;
    matchedCustomerName: string | null;
    customerMatchReason: string;
    createNewCustomer: boolean;
    takenBy: string;
    paymentAmount: number;
    paymentNote: string;
    bundleTotalPrice: number | null;
    isStruckThrough: boolean;
    possibleDuplicate: boolean;
    duplicateReason: string | null;
    confidence: 'high' | 'medium' | 'low';
    rawLineText: string;
    items: ProcessedScanItem[];
}
export interface ScanSummaryLine {
    label: string;
    amount: number | null;
    rawText: string;
    imageIndex: number;
}
export interface ImageAnalysisStatus {
    imageIndex: number;
    imageHash: string;
    isDuplicateInBatch: boolean;
    isExactDuplicatePhoto: boolean;
    isContentDuplicatePhoto: boolean;
    existingPhotoId: string | null;
    existingCustomerName: string | null;
    existingUploadedAt: string | null;
    duplicateReason: string | null;
}
export interface AnalyzeResult {
    provider: string;
    model: string;
    savedToServer?: boolean;
    detectedLanguages: string[];
    aiSnapshot?: {
        provider: string;
        modelUsed: string;
        detectedLanguages: string[];
        entries: any[];
    };
    pageType: string;
    pageHeaderCustomer: {
        customerName: string;
        customerNameRoman: string;
        matchedCustomerId: string | null;
        phone: string;
    } | null;
    imageAnalyses: ImageAnalysisStatus[];
    summaryLines: ScanSummaryLine[];
    entries: ProcessedScanEntry[];
    stats: {
        totalEntries: number;
        udharEntries: number;
        paymentEntries: number;
        missingPriceItems: number;
        struckThroughEntries: number;
        duplicateWarnings: number;
        duplicatePhotosCount: number;
        newCustomersCount: number;
        totalKnownUdharAmount: number;
        totalPaymentAmount: number;
    };
}
export declare function normalizeDigits(input: string): string;
/**
 * Evaluates whether candidate scanned names genuinely refer to `productName`.
 * Rejects brand/variant substitutions like "Lipton Patti" -> "Danedar Patti 380".
 */
export declare function evaluateProductMatchCompatibility(candidateNames: string[], productName: string): {
    score: number;
    hasBrandConflict: boolean;
};
export declare function analyzeUdharImages(images: ScannedImageInput[], options?: AnalyzeOptions): Promise<AnalyzeResult>;
//# sourceMappingURL=udharScannerService.d.ts.map