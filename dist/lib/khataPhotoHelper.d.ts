export interface KhataPhotoInput {
    base64: string;
    mimeType?: string;
    pageLabel?: string;
    rawTranscript?: string | null;
    contentSignature?: string | null;
}
export interface SavedKhataPhotoResult {
    photoId: string;
    reused: boolean;
    pageLabel: string;
}
/**
 * Normalizes incoming photo array from `{ images: [...] }` or single-image `{ base64 }` payload.
 */
export declare function normalizeKhataPhotoInputs(body: any): KhataPhotoInput[];
/**
 * Saves or reuses one Khata photo for a customer inside an active Prisma client/transaction.
 * Deduplicates by (customerId, imageHash) and optionally by contentSignature.
 */
export declare function upsertSingleKhataPhoto(db: any, customerId: string, input: KhataPhotoInput): Promise<SavedKhataPhotoResult>;
/**
 * Batch-saves up to 5 Khata photos for a customer (deduplicating within the batch and DB).
 */
export declare function saveBatchKhataPhotos(db: any, customerId: string, inputs: KhataPhotoInput[], defaultLabelPrefix?: string): Promise<{
    savedPhotosCount: number;
    reusedExistingPhotosCount: number;
    photoIds: string[];
}>;
//# sourceMappingURL=khataPhotoHelper.d.ts.map