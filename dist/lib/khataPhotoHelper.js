"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeKhataPhotoInputs = normalizeKhataPhotoInputs;
exports.upsertSingleKhataPhoto = upsertSingleKhataPhoto;
exports.saveBatchKhataPhotos = saveBatchKhataPhotos;
const khataDedupe_1 = require("./khataDedupe");
/**
 * Normalizes incoming photo array from `{ images: [...] }` or single-image `{ base64 }` payload.
 */
function normalizeKhataPhotoInputs(body) {
    const out = [];
    if (Array.isArray(body?.images)) {
        for (const img of body.images) {
            if (img && typeof img.base64 === 'string' && img.base64.trim().length > 0) {
                out.push({
                    base64: img.base64,
                    mimeType: typeof img.mimeType === 'string' && img.mimeType ? img.mimeType : 'image/jpeg',
                    pageLabel: typeof img.pageLabel === 'string' && img.pageLabel.trim() ? img.pageLabel.trim() : undefined,
                    rawTranscript: typeof img.note === 'string' && img.note.trim() ? img.note.trim() : undefined,
                });
            }
        }
    }
    else if (typeof body?.base64 === 'string' && body.base64.trim().length > 0) {
        out.push({
            base64: body.base64,
            mimeType: typeof body.mimeType === 'string' && body.mimeType ? body.mimeType : 'image/jpeg',
            pageLabel: typeof body.pageLabel === 'string' && body.pageLabel.trim() ? body.pageLabel.trim() : undefined,
            rawTranscript: typeof body.note === 'string' && body.note.trim() ? body.note.trim() : undefined,
        });
    }
    return out;
}
/**
 * Saves or reuses one Khata photo for a customer inside an active Prisma client/transaction.
 * Deduplicates by (customerId, imageHash) and optionally by contentSignature.
 */
async function upsertSingleKhataPhoto(db, customerId, input) {
    const clean = (0, khataDedupe_1.cleanBase64Data)(input.base64);
    const mimeType = input.mimeType || 'image/jpeg';
    const imageHash = (0, khataDedupe_1.computeImageHash)(clean);
    const contentSignature = input.contentSignature ? String(input.contentSignature).trim() : null;
    const orConditions = [{ imageHash }];
    if (contentSignature) {
        orConditions.push({ contentSignature });
    }
    const existingPhoto = await db.customerKhataPhoto.findFirst({
        where: {
            customerId,
            OR: orConditions,
        },
        select: { id: true, pageLabel: true, contentSignature: true, rawTranscript: true },
    });
    if (existingPhoto) {
        // Enrich photo saved earlier via failed-scan/photo-only if scan metadata becomes available later
        const updatePatch = {};
        if (!existingPhoto.contentSignature && contentSignature) {
            updatePatch.contentSignature = contentSignature;
        }
        if (!existingPhoto.rawTranscript && input.rawTranscript) {
            updatePatch.rawTranscript = input.rawTranscript;
        }
        if (Object.keys(updatePatch).length > 0) {
            await db.customerKhataPhoto.update({
                where: { id: existingPhoto.id },
                data: updatePatch,
            });
        }
        return {
            photoId: existingPhoto.id,
            reused: true,
            pageLabel: existingPhoto.pageLabel || input.pageLabel || 'Khata Book Page',
        };
    }
    const pageLabel = input.pageLabel || 'Khata Book Page';
    const created = await db.customerKhataPhoto.create({
        data: {
            customerId,
            imageData: `data:${mimeType};base64,${clean}`,
            mimeType,
            imageHash,
            contentSignature,
            pageLabel,
            rawTranscript: input.rawTranscript || null,
        },
        select: { id: true, pageLabel: true },
    });
    return {
        photoId: created.id,
        reused: false,
        pageLabel: created.pageLabel || pageLabel,
    };
}
/**
 * Batch-saves up to 5 Khata photos for a customer (deduplicating within the batch and DB).
 */
async function saveBatchKhataPhotos(db, customerId, inputs, defaultLabelPrefix = 'Khata Page') {
    let savedPhotosCount = 0;
    let reusedExistingPhotosCount = 0;
    const photoIds = [];
    const seenHashes = new Set();
    for (let idx = 0; idx < inputs.length; idx++) {
        const item = inputs[idx];
        const hash = (0, khataDedupe_1.computeImageHash)(item.base64);
        if (seenHashes.has(hash)) {
            reusedExistingPhotosCount++;
            continue;
        }
        seenHashes.add(hash);
        const res = await upsertSingleKhataPhoto(db, customerId, {
            ...item,
            pageLabel: item.pageLabel || `${defaultLabelPrefix} ${idx + 1}`,
        });
        photoIds.push(res.photoId);
        if (res.reused)
            reusedExistingPhotosCount++;
        else
            savedPhotosCount++;
    }
    return { savedPhotosCount, reusedExistingPhotosCount, photoIds };
}
//# sourceMappingURL=khataPhotoHelper.js.map