"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeDigits = normalizeDigits;
exports.evaluateProductMatchCompatibility = evaluateProductMatchCompatibility;
exports.analyzeUdharImages = analyzeUdharImages;
const axios_1 = __importDefault(require("axios"));
const prisma_1 = require("../lib/prisma");
const scannerConfig_1 = require("../lib/scannerConfig");
const khataDedupe_1 = require("../lib/khataDedupe");
const DEPRECATED_MODELS = new Set([
    'gemini-1.5-flash',
    'gemini-1.5-pro',
    'gemini-2.0-flash',
    'gemini-2.5-flash',
    'gemini-2.5-pro',
]);
const ENV_GEMINI_MODEL = (process.env.GEMINI_MODEL || '').trim();
const DEFAULT_MODELS = [
    ...(ENV_GEMINI_MODEL && !DEPRECATED_MODELS.has(ENV_GEMINI_MODEL) ? [ENV_GEMINI_MODEL] : []),
    'gemini-3.8-flash',
    'gemini-3.7-flash',
    'gemini-flash-latest',
    'gemini-3-flash-preview',
];
// Bilingual dictionary strictly for same-item language equivalents (Urdu / Roman Urdu / English).
// NEVER group different brands (Lipton vs Tapal vs Danedar) or varieties (Masoor vs Chana) together.
const PRODUCT_SYNONYM_GROUPS = [
    ['sugar', 'chini', 'cheeni', 'shakar', 'shakkar', 'چینی', 'شکر', 'چيني'],
    ['flour', 'aata', 'atta', 'ata', 'wheat', 'آٹا', 'اٹا'],
    ['maida', 'میدہ'],
    ['besan', 'بیسن'],
    ['suji', 'sooji', 'semolina', 'سوجی'],
    ['rice', 'chawal', 'چاول'],
    ['oil', 'tail', 'tel', 'تیل', 'آئل'],
    ['ghee', 'banaspati', 'گھی', 'بناسپتی'],
    ['milk', 'doodh', 'dodh', 'dudh', 'دودھ'],
    ['tea', 'chai', 'patti', 'چائے', 'پتی'],
    ['daal', 'dal', 'lentil', 'دال'],
    ['salt', 'namak', 'نمک'],
    ['chili', 'chilli', 'mirch', 'مرچ'],
    ['turmeric', 'haldi', 'ہلدی'],
    ['spice', 'masala', 'مصالحہ'],
    ['zeera', 'cumin', 'زیرہ'],
    ['dhaniya', 'coriander', 'دھنیا'],
    ['soap', 'saban', 'sabun', 'صابن'],
    ['detergent', 'surf', 'سرف'],
    ['egg', 'eggs', 'anda', 'andaay', 'anday', 'ande', 'انڈے', 'انڈا'],
    ['bread', 'roti', 'روٹی'],
    ['rusk', 'papay', 'رس'],
    ['biscuit', 'biscuits', 'باسکٹ', 'بسکٹ'],
    ['butter', 'makhan', 'مکھن'],
    ['yogurt', 'dahi', 'دہی'],
    ['water', 'pani', 'پانی'],
    ['drink', 'bottle', 'بوتل'],
    ['juice', 'جوس'],
    ['chips', 'چپس'],
    ['matchbox', 'machis', 'ماچس'],
    ['tissue', 'ٹشو'],
    ['diaper', 'pampers', 'پیمپر'],
    ['shampoo', 'شیمپو'],
    ['toothpaste', 'ٹوتھ پیسٹ'],
    ['cigarette', 'cig', 'سگریٹ'],
    ['noodles', 'نوڈلز'],
    ['seviyan', 'سویاں'],
    ['ketchup', 'کیچپ'],
    ['honey', 'shehad', 'شہد'],
    ['onion', 'pyaz', 'پیاز'],
    ['potato', 'aloo', 'آلو'],
    ['tomato', 'tamatar', 'ٹماٹر'],
    ['garlic', 'lehsan', 'لہسن'],
    ['ginger', 'adrak', 'ادرک'],
    ['vegetable', 'sabzi', 'سبزی'],
    ['chicken', 'murghi', 'مرغی'],
    ['meat', 'gosht', 'گوشت'],
    ['banana', 'kela', 'کیلا'],
];
const PRODUCT_FILLER_TOKENS = new Set([
    'rs', 'pk', 'pkr', 'pcs', 'pc', 'piece', 'pieces', 'kg', 'g', 'gm', 'gram', 'grams',
    'ltr', 'liter', 'litre', 'liters', 'ml', 'pkt', 'packet', 'packets', 'pack', 'box',
    'bag', 'the', 'and', 'of', 'in', 'ka', 'ki', 'ke', 'wala', 'wali', 'manual', 'item',
]);
const SYNONYM_LOOKUP = new Map();
PRODUCT_SYNONYM_GROUPS.forEach((group, idx) => {
    const key = `@syn${idx}`;
    for (const alias of group) {
        SYNONYM_LOOKUP.set(alias.toLowerCase(), key);
    }
});
const HONORIFIC_WORDS = new Set([
    'sahib', 'sb', 'sab', 'sahab', 'bhai', 'janab', 'ji', 'haji', 'chacha',
    'uncle', 'baji', 'bibi', 'mr', 'mrs', 'ms', 'sh', 'ch', 'mian', 'malik',
    'صاحب', 'بھائی', 'جناب', 'حاجی', 'چاچا', 'میاں',
]);
function normalizeDigits(input) {
    return input
        .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
        .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}
function normalizePhone(phone) {
    const digits = normalizeDigits(phone || '').replace(/\D/g, '');
    if (digits.length >= 10)
        return digits.slice(-10);
    return digits;
}
function transliterateRomanPhonetic(str) {
    return normalizeDigits(str || '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 0 && !HONORIFIC_WORDS.has(w))
        .join(' ')
        .replace(/aa/g, 'a')
        .replace(/ee|ii|ea/g, 'i')
        .replace(/oo|uu|ou/g, 'u')
        .replace(/ph/g, 'f')
        .replace(/kh/g, 'k')
        .replace(/gh/g, 'g')
        .replace(/q/g, 'k')
        .replace(/w/g, 'v')
        .replace(/c(?=[ei])/g, 's')
        .replace(/c/g, 'k')
        .replace(/(.)\1+/g, '$1')
        .replace(/\s+/g, ' ')
        .trim();
}
function levenshtein(a, b) {
    const m = a.length;
    const n = b.length;
    if (m === 0)
        return n;
    if (n === 0)
        return m;
    const dp = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
    for (let i = 0; i <= m; i++)
        dp[i][0] = i;
    for (let j = 0; j <= n; j++)
        dp[0][j] = j;
    for (let i = 1; i <= m; i++) {
        for (let j = 1; j <= n; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
        }
    }
    return dp[m][n];
}
function similarityScore(a, b) {
    if (!a || !b)
        return 0;
    if (a === b)
        return 1;
    const maxLen = Math.max(a.length, b.length);
    if (maxLen === 0)
        return 1;
    return 1 - levenshtein(a, b) / maxLen;
}
function matchCustomer(entry, customers, targetCustomer, aliases = []) {
    if (targetCustomer) {
        return { customer: targetCustomer, reason: 'Locked Customer' };
    }
    // 1. Direct ID match from Gemini
    if (entry.matchedCustomerId) {
        const byId = customers.find((c) => c.id === entry.matchedCustomerId);
        if (byId)
            return { customer: byId, reason: 'AI Matched' };
    }
    // 2. Phone match
    const rawPhone = normalizePhone(entry.customerPhone || '');
    if (rawPhone.length >= 7) {
        const byPhone = customers.find((c) => normalizePhone(c.phone) === rawPhone);
        if (byPhone)
            return { customer: byPhone, reason: 'Phone Match' };
    }
    const candidates = [entry.customerName || '', entry.customerNameRoman || '']
        .map((s) => s.trim())
        .filter(Boolean);
    if (candidates.length === 0) {
        return { customer: null, reason: 'New Customer' };
    }
    // 3. Exact case-insensitive name match
    for (const cand of candidates) {
        const exact = customers.find((c) => c.name.trim().toLowerCase() === cand.toLowerCase());
        if (exact)
            return { customer: exact, reason: 'Exact Name Match' };
    }
    // 3b. Learned Khata Alias match (nicknames & family relation aliases)
    for (const cand of candidates) {
        const candNorm = transliterateRomanPhonetic(cand) || cand.toLowerCase();
        const aliasHit = aliases.find((a) => a.normalizedAlias === candNorm || a.aliasName.trim().toLowerCase() === cand.toLowerCase());
        if (aliasHit) {
            const aliasCust = customers.find((c) => c.id === aliasHit.customerId);
            if (aliasCust) {
                return {
                    customer: aliasCust,
                    reason: aliasHit.relationHint ? `Learned Alias (${aliasHit.relationHint})` : 'Learned Khata Alias',
                };
            }
        }
    }
    // 4. Phonetic / Roman-Urdu normalized match
    let bestCust = null;
    let bestScore = 0;
    for (const cand of candidates) {
        const candPhonetic = transliterateRomanPhonetic(cand);
        if (!candPhonetic)
            continue;
        for (const c of customers) {
            const dbPhonetic = transliterateRomanPhonetic(c.name);
            if (!dbPhonetic)
                continue;
            if (candPhonetic === dbPhonetic) {
                return { customer: c, reason: 'Phonetic Match' };
            }
            const score = similarityScore(candPhonetic, dbPhonetic);
            if (score > bestScore) {
                bestScore = score;
                bestCust = c;
            }
        }
    }
    if (bestCust && bestScore >= 0.78) {
        return { customer: bestCust, reason: `Fuzzy Match (${Math.round(bestScore * 100)}%)` };
    }
    return { customer: null, reason: 'New Customer' };
}
function extractProductConcepts(text) {
    const clean = normalizeDigits(text || '')
        .toLowerCase()
        .replace(/\bcooking oil\b/g, 'oil')
        .replace(/\bکوکنگ آئل\b/g, 'oil')
        .replace(/\bdouble roti\b/g, 'bread')
        .replace(/\bڈبل روٹی\b/g, 'bread')
        .replace(/\bgram flour\b/g, 'besan')
        .replace(/\bwashing powder\b/g, 'detergent')
        .replace(/\bcold drink\b/g, 'drink')
        .replace(/\blal mirch\b/g, 'mirch')
        .replace(/\bسرخ مرچ\b/g, 'mirch')
        .replace(/[^\p{L}\p{N}\s]/gu, ' ');
    const words = clean
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2 && !PRODUCT_FILLER_TOKENS.has(t));
    const seen = new Set();
    const out = [];
    for (const w of words) {
        const canonical = SYNONYM_LOOKUP.get(w) || w;
        if (!seen.has(canonical)) {
            seen.add(canonical);
            out.push(canonical);
        }
    }
    return out;
}
function conceptMatchesPool(concept, pool) {
    if (pool.includes(concept))
        return true;
    if (concept.startsWith('@syn') || /^\d+$/.test(concept) || concept.length < 4)
        return false;
    return pool.some((p) => !p.startsWith('@syn') && !/^\d+$/.test(p) && p.length >= 4 && similarityScore(concept, p) >= 0.86);
}
/**
 * Evaluates whether candidate scanned names genuinely refer to `productName`.
 * Rejects brand/variant substitutions like "Lipton Patti" -> "Danedar Patti 380".
 */
function evaluateProductMatchCompatibility(candidateNames, productName) {
    const prodClean = normalizeDigits(productName || '').toLowerCase().trim();
    const prodConcepts = extractProductConcepts(productName);
    if (!prodClean || prodConcepts.length === 0) {
        return { score: 0, hasBrandConflict: false };
    }
    let bestScore = 0;
    let sawConflict = false;
    for (const raw of candidateNames) {
        const candClean = normalizeDigits(raw || '').toLowerCase().trim();
        if (!candClean)
            continue;
        if (candClean === prodClean) {
            return { score: 1, hasBrandConflict: false };
        }
        const itemConcepts = extractProductConcepts(candClean);
        if (itemConcepts.length === 0)
            continue;
        let matched = 0;
        let unmatchedItem = 0;
        for (const ic of itemConcepts) {
            if (conceptMatchesPool(ic, prodConcepts))
                matched++;
            else
                unmatchedItem++;
        }
        // If item specified any brand/variety/weight token NOT in the DB product (e.g. "lipton" vs "danedar"),
        // NEVER link to a substitute product.
        if (unmatchedItem > 0) {
            if (matched > 0)
                sawConflict = true;
            continue;
        }
        const dice = (2 * matched) / (itemConcepts.length + prodConcepts.length);
        if (dice > bestScore) {
            bestScore = dice;
        }
    }
    return { score: bestScore, hasBrandConflict: bestScore === 0 && sawConflict };
}
function matchProduct(item, products, productAliases = []) {
    const names = [item.itemName || '', item.itemNameEnglish || '']
        .map((n) => n.trim())
        .filter(Boolean);
    if (names.length === 0)
        return null;
    // Exact full-name match first
    for (const n of names) {
        const lower = n.toLowerCase();
        const exact = products.find((p) => p.name.trim().toLowerCase() === lower);
        if (exact)
            return exact;
    }
    // Validate Gemini's suggested product ID — discard if it substituted a different brand/variety (e.g. Lipton -> Danedar)
    if (item.matchedProductId) {
        const byId = products.find((p) => p.id === item.matchedProductId);
        if (byId) {
            const check = evaluateProductMatchCompatibility(names, byId.name);
            if (check.score >= 0.65 && !check.hasBrandConflict) {
                return byId;
            }
        }
    }
    // Learned shop item shorthand alias lookup (ignore any legacy poisoned cross-brand aliases)
    for (const n of names) {
        const lower = n.toLowerCase();
        const norm = normalizeDigits(lower).trim();
        const aliasHit = productAliases.find((a) => a.normalizedAlias === norm || a.aliasName.trim().toLowerCase() === lower);
        if (aliasHit) {
            const matched = products.find((p) => p.id === aliasHit.productId);
            if (matched) {
                const check = evaluateProductMatchCompatibility(names, matched.name);
                if (!check.hasBrandConflict) {
                    return matched;
                }
            }
        }
    }
    // Strict canonical concept match (requires 100% of scanned item words matched & high Dice overlap)
    let bestProd = null;
    let bestScore = 0;
    for (const prod of products) {
        const check = evaluateProductMatchCompatibility(names, prod.name);
        if (check.score > bestScore) {
            bestScore = check.score;
            bestProd = prod;
        }
    }
    return bestScore >= 0.72 ? bestProd : null;
}
function normalizeQuantityAndUnit(qty, rawUnit, matchedProductUnit) {
    const q = Number.isFinite(qty) && qty > 0 ? qty : 1;
    const u = (rawUnit || 'pcs').toLowerCase().trim();
    const prodUnit = (matchedProductUnit || '').toLowerCase();
    if (u === 'g' || u === 'gram' || u === 'grams') {
        if (prodUnit.includes('kg') || !matchedProductUnit) {
            return { quantity: Number((q / 1000).toFixed(4)), unit: 'kg' };
        }
    }
    if (u === 'ml') {
        if (prodUnit.includes('ltr') || prodUnit.includes('liter') || !matchedProductUnit) {
            return { quantity: Number((q / 1000).toFixed(4)), unit: 'ltr' };
        }
    }
    if (['liter', 'litre', 'liters', 'l', 'ltr'].includes(u))
        return { quantity: q, unit: 'ltr' };
    if (['kg', 'kilo', 'kilos', 'kgm'].includes(u))
        return { quantity: q, unit: 'kg' };
    if (['pkt', 'packet', 'packets', 'pack'].includes(u))
        return { quantity: q, unit: 'packet' };
    if (['pc', 'pcs', 'piece', 'pieces', 'nag', 'adad'].includes(u))
        return { quantity: q, unit: 'pcs' };
    if (['dozen', 'darjan', 'doz'].includes(u))
        return { quantity: q, unit: 'dozen' };
    return { quantity: q, unit: u || 'pcs' };
}
function parseIsoDateOrFallback(dateStr, fallbackIso) {
    if (!dateStr)
        return { iso: fallbackIso, inferred: true };
    const normalized = normalizeDigits(dateStr).trim();
    const match = normalized.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) {
        const dt = new Date(`${match[1]}-${match[2]}-${match[3]}T12:00:00.000Z`);
        if (!Number.isNaN(dt.getTime())) {
            return { iso: `${match[1]}-${match[2]}-${match[3]}`, inferred: false };
        }
    }
    const parsed = new Date(normalized);
    if (!Number.isNaN(parsed.getTime())) {
        return { iso: parsed.toISOString().slice(0, 10), inferred: false };
    }
    return { iso: fallbackIso, inferred: true };
}
const SCAN_RESPONSE_SCHEMA = {
    type: 'OBJECT',
    properties: {
        detectedLanguages: {
            type: 'ARRAY',
            items: { type: 'STRING' },
        },
        pageType: {
            type: 'STRING',
            enum: ['SINGLE_CUSTOMER', 'MULTI_CUSTOMER', 'RECEIPT_SLIP', 'MIXED'],
        },
        pageHeaderCustomer: {
            type: 'OBJECT',
            nullable: true,
            properties: {
                customerName: { type: 'STRING' },
                customerNameRoman: { type: 'STRING' },
                matchedCustomerId: { type: 'STRING', nullable: true },
                phone: { type: 'STRING' },
            },
            required: ['customerName', 'customerNameRoman', 'phone'],
        },
        summaryLines: {
            type: 'ARRAY',
            items: {
                type: 'OBJECT',
                properties: {
                    label: { type: 'STRING' },
                    amount: { type: 'NUMBER', nullable: true },
                    rawText: { type: 'STRING' },
                    imageIndex: { type: 'NUMBER' },
                },
                required: ['label', 'rawText', 'imageIndex'],
            },
        },
        entries: {
            type: 'ARRAY',
            items: {
                type: 'OBJECT',
                properties: {
                    imageIndex: { type: 'NUMBER' },
                    entryType: { type: 'STRING', enum: ['UDHAR', 'PAYMENT'] },
                    date: { type: 'STRING', nullable: true },
                    rawDateText: { type: 'STRING' },
                    dateInferred: { type: 'BOOLEAN' },
                    customerName: { type: 'STRING' },
                    customerNameRoman: { type: 'STRING' },
                    matchedCustomerId: { type: 'STRING', nullable: true },
                    customerPhone: { type: 'STRING' },
                    takenBy: { type: 'STRING' },
                    paymentAmount: { type: 'NUMBER' },
                    paymentNote: { type: 'STRING' },
                    bundleTotalPrice: { type: 'NUMBER', nullable: true },
                    isStruckThrough: { type: 'BOOLEAN' },
                    confidence: { type: 'STRING', enum: ['high', 'medium', 'low'] },
                    rawLineText: { type: 'STRING' },
                    items: {
                        type: 'ARRAY',
                        items: {
                            type: 'OBJECT',
                            properties: {
                                itemName: { type: 'STRING' },
                                itemNameEnglish: { type: 'STRING' },
                                matchedProductId: { type: 'STRING', nullable: true },
                                quantity: { type: 'NUMBER' },
                                unit: { type: 'STRING' },
                                totalPrice: { type: 'NUMBER' },
                                isPriceMissing: { type: 'BOOLEAN' },
                                isBundledInGroup: { type: 'BOOLEAN' },
                                takenBy: { type: 'STRING' },
                                confidence: { type: 'STRING', enum: ['high', 'medium', 'low'] },
                                rawText: { type: 'STRING' },
                            },
                            required: [
                                'itemName',
                                'itemNameEnglish',
                                'quantity',
                                'unit',
                                'totalPrice',
                                'isPriceMissing',
                                'isBundledInGroup',
                                'takenBy',
                                'confidence',
                                'rawText',
                            ],
                        },
                    },
                },
                required: [
                    'imageIndex',
                    'entryType',
                    'rawDateText',
                    'dateInferred',
                    'customerName',
                    'customerNameRoman',
                    'customerPhone',
                    'takenBy',
                    'paymentAmount',
                    'paymentNote',
                    'isStruckThrough',
                    'confidence',
                    'rawLineText',
                    'items',
                ],
            },
        },
    },
    required: ['detectedLanguages', 'pageType', 'summaryLines', 'entries'],
};
function buildPrompt(params) {
    const customerListText = params.customers
        .slice(0, 250)
        .map((c) => `${c.id}|${c.name}|${c.phone}`)
        .join('\n');
    const productListText = params.products
        .slice(0, 300)
        .map((p) => `${p.id}|${p.name}|${p.unit}|${p.salePrice}`)
        .join('\n');
    const custAliasText = (params.customerAliases || [])
        .slice(0, 40)
        .map((a) => `${a.aliasName} -> customerId:${a.customerId}${a.relationHint ? ` (${a.relationHint})` : ''}`)
        .join('\n');
    const prodAliasText = (params.productAliases || [])
        .slice(0, 40)
        .map((a) => `${a.aliasName} -> productId:${a.productId}`)
        .join('\n');
    return `You are an expert OCR & ledger digitization engine for a Pakistani / South Asian grocery & general store Udhar (credit khata) book.
You are given ${params.imageCount} image(s) of handwritten Udhar register pages, manual notebook entries, or paper chits (parchi).
The handwriting may be in **Urdu (Nastaliq/Naskh)**, **Roman English / Roman Urdu**, **English**, or a **mix of all three** in the same line.
Language focus hint from user: ${params.languageHint}.
Today's reference date: ${params.todayIso}. User's fallback default date (use ONLY if no date is written on the page or above): ${params.defaultDateIso}.
${params.targetCustomer
        ? `IMPORTANT TARGET CUSTOMER LOCK: The user explicitly locked ALL uploaded pages to existing customer "${params.targetCustomer.name}" (id: ${params.targetCustomer.id}, phone: ${params.targetCustomer.phone}). Assign EVERY extracted row to customerName="${params.targetCustomer.name}" and matchedCustomerId="${params.targetCustomer.id}" — never create or guess separate customer names across pages (names like "Beta Ali" or "Driver" belong in takenBy, NOT customerName).`
        : params.customCustomerName
            ? `IMPORTANT SINGLE NEW KHATA HOLDER: The user explicitly locked ALL uploaded pages to a single customer named "${params.customCustomerName}". Assign EVERY extracted row across ALL pages to customerName="${params.customCustomerName}" (even if subsequent pages do not repeat the name at the top). Put family/messenger names into takenBy.`
            : 'No single target customer pre-locked: detect the customer account name from the page header and/or each individual row. If page 1 shows a header customer name and later pages continue the same ledger without a new header, carry the customer name forward.'}

CRITICAL EXTRACTION RULES — DO NOT MISS ANY ENTRY OR SCENARIO:
1. READ EVERYTHING CAREFULLY:
   - Scan every column, margin, and line from top to bottom. Never skip a row, even if handwriting is messy or a price is blank! If a word is smudged/uncertain, make your best reading and set confidence="low" instead of omitting the row.
   - Convert Urdu/Arabic numerals (۰۱۲۳۴۵۶۷۸۹ and ٠١٢٣٤٥٦٧٨٩) to standard numbers.

2. DATE FIRST (SAB SE PEHLA DATE):
   - Output date in YYYY-MM-DD format.
   - Pakistani dates are usually DD/MM/YY or DD-MM-YYYY or "12 Nov" or "۱۲ نومبر". If year is omitted, infer from today (${params.todayIso}). Resolve relative dates like "Aaj / Today / آج" -> ${params.todayIso}, "Kal / Yesterday / کل".
   - If a date is written once at the top of a section and subsequent rows leave the date column blank or use ditto marks (", //, ایضاً), propagate that date down to those rows and set dateInferred=true.
   - If NO date exists anywhere on the page for an entry, set date=null and dateInferred=true.

3. CUSTOMER ACCOUNT vs WHO TOOK IT ("KISS NE LIYA" / takenBy):
   - Distinguish the KHATA HOLDER (customerName) from the PERSON WHO PICKED IT UP (takenBy)!
   - Example: "Javeed (beta Ali)" or "جاوید - بیٹا علی" or "Javeed ke bete ne liya" or "Ali s/o Javeed" or "Ali wald Javeed" (when Javeed has the khata) -> customerName="Javeed", takenBy="Beta (Ali)" or "Beta" or "Ali (Son)".
   - Look for relations/messengers in all 3 languages: beta/بیٹا/son, beti/بیٹی/daughter, bhai/بھائی/brother, biwi/ghar wali/بیوی/wife, walid/abbu/ابو, driver/ڈرائیور, mulazim/worker/chotu/ملازم, "ke hath / via / through / نے لیا / لے گیا".
   - If the customer themselves took it (or "khud/خود/self" or no other person mentioned), leave takenBy="" (empty string).
   - If a page has a header customer name (e.g. "Khata: Javeed" at top), apply that customer to all rows beneath unless a row explicitly names another customer.

4. ITEMS, QUANTITIES, UNITS & PRICES ("LAST PRICE" & "MISSING PRICE"):
   - Parse local Urdu/Roman fractions accurately:
     * آدھا کلو / aadha kilo / half kg / ½ -> quantity=0.5, unit="kg"
     * پاؤ / pao / ¼ kg -> quantity=0.25, unit="kg"
     * پونا کلو / pauna -> quantity=0.75, unit="kg"
     * سوا کلو / sawa -> quantity=1.25, unit="kg"
     * ڈیڑھ کلو / dedh -> quantity=1.5, unit="kg"
     * ڈھائی کلو / dhai / adhai -> quantity=2.5, unit="kg"
     * 500g / 500 گرام -> quantity=500, unit="g" (or 0.5 kg)
     * درجن / darjan -> unit="dozen"
   - If quantity is omitted (e.g. "Sabzi 200", "Doodh", "Chai patti"), set quantity=1.
   - LAST PRICE: Always extract the FINAL / LAST price written for the item! If a price was scribbled/crossed out and rewritten (e.g. "200" crossed out -> "250"), use 250. If "Rate x Qty = Total" is shown (e.g. "2kg @ 160 = 320"), totalPrice MUST be 320 (the final line total, NOT 160). Never confuse quantity or date with price!
   - MISSING PRICE (CRITICAL!): If NO price is written next to an item (blank space, dash "-", question mark "?", "baad mein", or just the item name), DO NOT GUESS OR INVENT A PRICE! Set totalPrice=0 and isPriceMissing=true! Every missing-price item MUST still be included so the UI highlights it!
   - GROUP / BUNDLE TOTAL: If multiple items are listed together with ONE combined total at the end (and no individual prices per item), set bundleTotalPrice to that total, set each item's isBundledInGroup=true, isPriceMissing=false, totalPrice=0. If SOME items have prices and ONE item has blank price with no combined total covering it, mark only that blank item isPriceMissing=true.
   - Keep itemName clear and accurate as written in the book (if written in Urdu, include clear name e.g. "آٹا (Aata)" or clean Roman/Urdu; put English equivalent in itemNameEnglish e.g. "Flour" for product matching).
   - STRICT PRODUCT MATCHING (CRITICAL!): ONLY set matchedProductId when the item in EXISTING PRODUCTS is the EXACT SAME product AND brand/variant (for example "Chini" -> "Sugar", "Atta 10kg" -> "Flour 10kg"). If the written item or brand is NOT in EXISTING PRODUCTS (for instance customer bought "Lipton Patti" or "Pepsi" and catalog only has "Danedar Patti 380" or "Sprite"), you MUST set matchedProductId: null! NEVER substitute a different brand, flavor, or variant — keep itemName exact!

5. PAYMENT / JAMA vs UDHAR vs SUMMARY / TOTAL vs CROSSED-OUT:
   - PAYMENT (entryType="PAYMENT"): Lines indicating money received/paid back ("Jama / جمع / Wasool / وصول / Paid / Received / Cash diya / نقد جمع"). Put amount in paymentAmount and empty items=[].
   - SUMMARY LINES (put in summaryLines[], NOT in entries[]): Lines showing "Previous Balance / Sabqa / Pichla Baqaya / سابقہ بقایا / B/F" or "Grand Total / کل میزان / ٹوٹل / Total". Do NOT add summary totals as new Udhar entries (that would double-count!).
   - CROSSED-OUT / CANCELLED ROWS: If an entire row is struck through with a line or marked "Cancel / Wapsi / غلط / واپس", still include it in entries[] with isStruckThrough=true so nothing is silently lost and the user can verify.

EXISTING CUSTOMERS IN DATABASE (id|name|phone):
${customerListText || '(none)'}

EXISTING PRODUCTS IN DATABASE (id|name|unit|salePrice):
${productListText || '(none)'}

${custAliasText ? `LEARNED SHOP CUSTOMER & FAMILY ALIASES:\n${custAliasText}\n` : ''}
${prodAliasText ? `LEARNED SHOP ITEM SHORTHAND:\n${prodAliasText}\n` : ''}
Return strictly valid JSON matching the requested schema. Include accurate imageIndex (0-based) for every entry.`;
}
async function analyzeUdharImages(images, options = {}) {
    if (!images || images.length === 0) {
        const err = new Error('Please provide at least one image to scan.');
        err.statusCode = 400;
        throw err;
    }
    const providedKey = (options.apiKey || '').trim();
    const [configStatus, mlConfig] = await Promise.all([
        providedKey ? Promise.resolve(null) : (0, scannerConfig_1.resolveGeminiConfigStatus)(),
        (0, scannerConfig_1.resolveMlProviderConfig)(),
    ]);
    const apiKey = providedKey || configStatus?.key || '';
    const hasCustomMl = mlConfig.provider !== 'gemini' && Boolean(mlConfig.customMlEndpoint);
    if (!apiKey && !hasCustomMl) {
        const err = new Error('Gemini API Key is not configured yet. Save it once in Scanner settings (or set GEMINI_API_KEY on backend) and it will stay saved across Web & Mobile.');
        err.statusCode = 400;
        err.code = 'GEMINI_API_KEY_MISSING';
        throw err;
    }
    const todayIso = new Date().toISOString().slice(0, 10);
    const defaultDateParsed = parseIsoDateOrFallback(options.defaultDate, todayIso);
    const [customers, products, customerAliases, productAliases] = await Promise.all([
        prisma_1.prisma.customer.findMany({
            select: { id: true, name: true, phone: true, address: true },
            orderBy: { name: 'asc' },
        }),
        prisma_1.prisma.product.findMany({
            select: { id: true, name: true, sku: true, salePrice: true, unit: true, stock: true },
            orderBy: { name: 'asc' },
        }),
        prisma_1.prisma.customerAlias.findMany({
            select: { customerId: true, aliasName: true, normalizedAlias: true, relationHint: true },
            orderBy: { usageCount: 'desc' },
            take: 100,
        }).catch(() => []),
        prisma_1.prisma.productAlias.findMany({
            select: { productId: true, aliasName: true, normalizedAlias: true },
            orderBy: { usageCount: 'desc' },
            take: 100,
        }).catch(() => []),
    ]);
    const customCustomerName = (options.customCustomerName || '').trim();
    const customCustomerPhone = (options.customCustomerPhone || '').trim();
    const matchedCustomCustomer = !options.targetCustomerId && customCustomerName
        ? customers.find((c) => c.name.trim().toLowerCase() === customCustomerName.toLowerCase()) ||
            (customCustomerPhone.length >= 7
                ? customers.find((c) => normalizePhone(c.phone) === normalizePhone(customCustomerPhone))
                : undefined) ||
            null
        : null;
    const targetCustomer = options.targetCustomerId
        ? customers.find((c) => c.id === options.targetCustomerId) || null
        : matchedCustomCustomer;
    // Compute SHA-256 hashes & deduplicate identical photos inside the same batch
    const imageHashes = images.map((img) => (0, khataDedupe_1.computeImageHash)(img.base64));
    const seenHashesInBatch = new Map();
    let existingPhotosByHash = [];
    try {
        existingPhotosByHash = await prisma_1.prisma.customerKhataPhoto.findMany({
            where: { imageHash: { in: Array.from(new Set(imageHashes)) } },
            select: {
                id: true,
                customerId: true,
                imageHash: true,
                contentSignature: true,
                createdAt: true,
                customer: { select: { name: true } },
                _count: { select: { transactions: true } },
            },
        });
    }
    catch {
        existingPhotosByHash = [];
    }
    const imageAnalyses = images.map((_img, idx) => {
        const hash = imageHashes[idx];
        const firstIdx = seenHashesInBatch.get(hash);
        if (firstIdx !== undefined) {
            return {
                imageIndex: idx,
                imageHash: hash,
                isDuplicateInBatch: true,
                isExactDuplicatePhoto: true,
                isContentDuplicatePhoto: false,
                existingPhotoId: null,
                existingCustomerName: null,
                existingUploadedAt: null,
                duplicateReason: `Same photo as Page ${firstIdx + 1} in this upload — skipped automatically`,
            };
        }
        seenHashesInBatch.set(hash, idx);
        // If locked onto a target customer, check immediately whether this exact photo already exists with saved entries
        if (targetCustomer) {
            const exactForTarget = existingPhotosByHash.find((p) => p.imageHash === hash && p.customerId === targetCustomer.id && (p._count?.transactions || 0) > 0);
            if (exactForTarget) {
                return {
                    imageIndex: idx,
                    imageHash: hash,
                    isDuplicateInBatch: false,
                    isExactDuplicatePhoto: true,
                    isContentDuplicatePhoto: false,
                    existingPhotoId: exactForTarget.id,
                    existingCustomerName: targetCustomer.name,
                    existingUploadedAt: exactForTarget.createdAt.toISOString(),
                    duplicateReason: `This exact photo was already uploaded to ${targetCustomer.name}'s Khata on ${exactForTarget.createdAt.toISOString().slice(0, 10)}.`,
                };
            }
        }
        return {
            imageIndex: idx,
            imageHash: hash,
            isDuplicateInBatch: false,
            isExactDuplicatePhoto: false,
            isContentDuplicatePhoto: false,
            existingPhotoId: null,
            existingCustomerName: null,
            existingUploadedAt: null,
            duplicateReason: null,
        };
    });
    const imagesToScanIndices = imageAnalyses
        .filter((a) => !a.isDuplicateInBatch && !(targetCustomer && a.isExactDuplicatePhoto))
        .map((a) => a.imageIndex);
    if (imagesToScanIndices.length === 0) {
        return {
            provider: 'gemini',
            model: DEFAULT_MODELS[0] || 'gemini-3.8-flash',
            detectedLanguages: [],
            pageType: targetCustomer ? 'SINGLE_CUSTOMER' : 'MIXED',
            pageHeaderCustomer: targetCustomer
                ? {
                    customerName: targetCustomer.name,
                    customerNameRoman: targetCustomer.name,
                    matchedCustomerId: targetCustomer.id,
                    phone: targetCustomer.phone,
                }
                : null,
            imageAnalyses,
            summaryLines: [],
            entries: [],
            stats: {
                totalEntries: 0,
                udharEntries: 0,
                paymentEntries: 0,
                missingPriceItems: 0,
                struckThroughEntries: 0,
                duplicateWarnings: imageAnalyses.filter((a) => a.isExactDuplicatePhoto).length,
                duplicatePhotosCount: imageAnalyses.filter((a) => a.isExactDuplicatePhoto || a.isDuplicateInBatch).length,
                newCustomersCount: 0,
                totalKnownUdharAmount: 0,
                totalPaymentAmount: 0,
            },
        };
    }
    const prompt = buildPrompt({
        todayIso,
        defaultDateIso: defaultDateParsed.iso,
        imageCount: imagesToScanIndices.length,
        languageHint: options.languageHint || 'auto',
        targetCustomer,
        ...(customCustomerName ? { customCustomerName } : {}),
        customers,
        products,
        customerAliases,
        productAliases,
    });
    const parts = [{ text: prompt }];
    for (const originalIdx of imagesToScanIndices) {
        const img = images[originalIdx];
        const cleanBase64 = (0, khataDedupe_1.cleanBase64Data)(img.base64);
        parts.push({ text: `--- IMAGE (use imageIndex = ${originalIdx}) ---` });
        parts.push({
            inline_data: {
                mime_type: img.mimeType || 'image/jpeg',
                data: cleanBase64,
            },
        });
    }
    const requestBody = {
        contents: [{ parts }],
        generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 32768,
            responseMimeType: 'application/json',
            responseSchema: SCAN_RESPONSE_SCHEMA,
        },
    };
    let usedProvider = 'gemini';
    let parsed = null;
    let usedModel = DEFAULT_MODELS[0];
    let lastError = null;
    // 1. Try custom fine-tuned Khata ML model first when configured ('custom_ml' or 'hybrid')
    if (hasCustomMl && mlConfig.customMlEndpoint) {
        try {
            const mlPayload = {
                images: imagesToScanIndices.map((idx) => ({
                    imageIndex: idx,
                    mimeType: images[idx].mimeType || 'image/jpeg',
                    base64: (0, khataDedupe_1.cleanBase64Data)(images[idx].base64),
                })),
                prompt,
                schema: SCAN_RESPONSE_SCHEMA,
                defaultDate: defaultDateParsed.iso,
                languageHint: options.languageHint || 'auto',
            };
            const mlRes = await axios_1.default.post(`${mlConfig.customMlEndpoint.replace(/\/+$/, '')}/analyze`, mlPayload, {
                timeout: 22000,
            });
            const rawContent = mlRes.data?.choices?.[0]?.message?.content;
            const candidate = typeof rawContent === 'string'
                ? JSON.parse(rawContent.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim())
                : mlRes.data;
            if (candidate && Array.isArray(candidate.entries)) {
                const allLowConfidence = candidate.entries.length > 0 && candidate.entries.every((e) => e.confidence === 'low');
                if (!(mlConfig.provider === 'hybrid' && apiKey && (candidate.entries.length === 0 || allLowConfidence))) {
                    parsed = candidate;
                    usedProvider = 'custom_ml';
                    usedModel = String(mlRes.data?.model || 'khata-qwen2.5-vl');
                }
            }
        }
        catch (mlErr) {
            if (mlConfig.provider === 'custom_ml' && !apiKey) {
                throw new Error(`Custom ML scanner endpoint failed: ${mlErr?.message || 'unreachable'}`);
            }
            // Fall back smoothly to Gemini in 'hybrid' or when Gemini key is available
        }
    }
    // 2. Call Gemini Vision chain if Custom ML did not finalize output
    if (!parsed && apiKey) {
        let rawResponse = null;
        const uniqueModels = Array.from(new Set(DEFAULT_MODELS));
        for (const model of uniqueModels) {
            try {
                const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
                const res = await axios_1.default.post(url, requestBody, {
                    headers: {
                        'Content-Type': 'application/json',
                        'X-goog-api-key': apiKey,
                    },
                    timeout: 25000,
                });
                rawResponse = res.data;
                usedModel = model;
                break;
            }
            catch (err) {
                lastError = err;
                const status = err?.response?.status;
                const msg = String(err?.response?.data?.error?.message || err.message || '');
                const lower = msg.toLowerCase();
                if (status === 400 && (lower.includes('api key') || lower.includes('api_key_invalid'))) {
                    const keyErr = new Error('Invalid Gemini API key. Please check your GEMINI_API_KEY.');
                    keyErr.statusCode = 400;
                    throw keyErr;
                }
                if (status === 403 || status === 401) {
                    const authErr = new Error(`Gemini API authentication failed: ${msg}`);
                    authErr.statusCode = status;
                    throw authErr;
                }
                // Fall back to the next working model on deprecation, 404, temporary 503 high demand, 429 rate limit, or timeout
                if (status === 404 ||
                    status === 503 ||
                    status === 500 ||
                    status === 429 ||
                    err?.code === 'ECONNABORTED' ||
                    lower.includes('not found') ||
                    lower.includes('no longer available') ||
                    lower.includes('high demand')) {
                    continue;
                }
                const apiErr = new Error(`Gemini Vision scan failed: ${msg}`);
                apiErr.statusCode = status || 502;
                throw apiErr;
            }
        }
        if (!rawResponse) {
            const finalStatus = lastError?.response?.status;
            const finalMsg = lastError?.response?.data?.error?.message || lastError?.message || 'Unknown error';
            const failErr = new Error(`Gemini Vision failed across models: ${finalMsg}`);
            failErr.statusCode = finalStatus === 429 ? 429 : finalStatus === 503 ? 503 : 502;
            throw failErr;
        }
        const candidateText = rawResponse?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!candidateText) {
            const finishReason = rawResponse?.candidates?.[0]?.finishReason;
            throw new Error(`No OCR output returned by Gemini (reason: ${finishReason || 'empty response'}).`);
        }
        try {
            const cleaned = candidateText.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
            parsed = JSON.parse(cleaned);
        }
        catch {
            throw new Error('Failed to parse structured JSON from Gemini OCR response.');
        }
    }
    // If the user passed a working key in the request and backend has no env key, persist it once in DB
    let savedToServer = false;
    if (providedKey && !process.env.GEMINI_API_KEY?.trim()) {
        try {
            await (0, scannerConfig_1.saveStoredGeminiKey)(providedKey);
            savedToServer = true;
        }
        catch {
            // non-fatal
        }
    }
    const rawEntries = Array.isArray(parsed?.entries) ? parsed.entries : [];
    // Resolve header customer if available
    let pageHeaderCustomer = null;
    if (parsed?.pageHeaderCustomer?.customerName) {
        const headerMatch = matchCustomer(parsed.pageHeaderCustomer, customers, targetCustomer, customerAliases);
        pageHeaderCustomer = {
            customerName: parsed.pageHeaderCustomer.customerName,
            customerNameRoman: parsed.pageHeaderCustomer.customerNameRoman || parsed.pageHeaderCustomer.customerName,
            matchedCustomerId: headerMatch.customer?.id || null,
            phone: parsed.pageHeaderCustomer.phone || headerMatch.customer?.phone || '',
        };
    }
    // Fetch recent transactions, payments, and saved Khata photos for intelligent deduplication
    const [recentTransactions, recentPayments, existingSavedPhotos] = await Promise.all([
        prisma_1.prisma.udharTransaction.findMany({
            select: {
                id: true,
                customerId: true,
                totalAmount: true,
                transactionDate: true,
                takenBy: true,
                scanRawText: true,
                items: {
                    select: {
                        itemName: true,
                        quantity: true,
                        totalPrice: true,
                        isPriceMissing: true,
                        rawText: true,
                        product: { select: { name: true } },
                    },
                },
            },
            orderBy: { transactionDate: 'desc' },
            take: 600,
        }),
        prisma_1.prisma.paymentLog.findMany({
            select: { id: true, customerId: true, amount: true, createdAt: true },
            orderBy: { createdAt: 'desc' },
            take: 300,
        }),
        prisma_1.prisma.customerKhataPhoto.findMany({
            select: {
                id: true,
                customerId: true,
                imageHash: true,
                contentSignature: true,
                createdAt: true,
                customer: { select: { name: true } },
                _count: { select: { transactions: true } },
            },
            orderBy: { createdAt: 'desc' },
            take: 300,
        }).catch(() => []),
    ]);
    const seenBatchFingerprints = new Set();
    const entries = rawEntries.map((entry, idx) => {
        const { iso: resolvedDate, inferred: dateWasInferred } = parseIsoDateOrFallback(entry.date, defaultDateParsed.iso);
        const rawExtractedCustName = String(entry.customerName || '').trim();
        const isUnknownExtracted = !rawExtractedCustName || ['unknown customer', 'unknown', 'n/a', 'na', 'none'].includes(rawExtractedCustName.toLowerCase());
        const normalizedEntryForMatch = !targetCustomer && !customCustomerName && isUnknownExtracted && pageHeaderCustomer
            ? {
                ...entry,
                customerName: pageHeaderCustomer.customerName,
                customerNameRoman: pageHeaderCustomer.customerNameRoman,
                matchedCustomerId: entry.matchedCustomerId || pageHeaderCustomer.matchedCustomerId,
                customerPhone: entry.customerPhone || pageHeaderCustomer.phone,
            }
            : !targetCustomer && customCustomerName
                ? {
                    ...entry,
                    customerName: customCustomerName,
                    customerNameRoman: customCustomerName,
                    customerPhone: customCustomerPhone || entry.customerPhone || '',
                    matchedCustomerId: null,
                }
                : entry;
        const custMatch = matchCustomer(normalizedEntryForMatch, customers, targetCustomer, customerAliases);
        const isStruck = Boolean(entry.isStruckThrough);
        const entryType = entry.entryType === 'PAYMENT' ? 'PAYMENT' : 'UDHAR';
        const rawItems = Array.isArray(entry.items) ? entry.items : [];
        const bundleTotal = typeof entry.bundleTotalPrice === 'number' && entry.bundleTotalPrice > 0
            ? entry.bundleTotalPrice
            : null;
        const processedItems = rawItems.map((it, itemIdx) => {
            const matchedProd = matchProduct(it, products, productAliases);
            const { quantity, unit } = normalizeQuantityAndUnit(Number(it.quantity), String(it.unit || 'pcs'), matchedProd?.unit || null);
            const rawPrice = typeof it.totalPrice === 'number' && Number.isFinite(it.totalPrice) ? it.totalPrice : 0;
            const isBundled = Boolean(it.isBundledInGroup) && bundleTotal !== null;
            const priceMissing = !isBundled && (Boolean(it.isPriceMissing) || rawPrice <= 0);
            const totalPrice = priceMissing || isBundled ? 0 : rawPrice;
            const suggestedPrice = matchedProd && matchedProd.salePrice > 0
                ? Number((quantity * matchedProd.salePrice).toFixed(2))
                : null;
            return {
                tempId: `scan-${idx}-item-${itemIdx}`,
                itemName: (it.itemName || it.itemNameEnglish || 'Manual Item').trim(),
                itemNameEnglish: (it.itemNameEnglish || it.itemName || '').trim(),
                matchedProductId: matchedProd?.id || null,
                matchedProductName: matchedProd?.name || null,
                matchedProductUnit: matchedProd?.unit || null,
                matchedProductSalePrice: matchedProd?.salePrice ?? null,
                matchedProductStock: matchedProd?.stock ?? null,
                suggestedPrice,
                quantity,
                unit,
                totalPrice,
                isPriceMissing: priceMissing,
                isBundledInGroup: isBundled,
                takenBy: (it.takenBy || '').trim(),
                confidence: it.confidence === 'low' || it.confidence === 'medium' ? it.confidence : 'high',
                rawText: (it.rawText || it.itemName || '').trim(),
            };
        });
        // If UDHAR entry had empty items array (e.g. cash udhar or single line summary), synthesize an item so nothing is lost
        if (entryType === 'UDHAR' && processedItems.length === 0) {
            const cashAmt = typeof entry.paymentAmount === 'number' && entry.paymentAmount > 0 ? entry.paymentAmount : bundleTotal || 0;
            processedItems.push({
                tempId: `scan-${idx}-item-0`,
                itemName: (entry.rawLineText || 'Udhar Item').trim(),
                itemNameEnglish: 'Manual Entry',
                matchedProductId: null,
                matchedProductName: null,
                matchedProductUnit: null,
                matchedProductSalePrice: null,
                matchedProductStock: null,
                suggestedPrice: null,
                quantity: 1,
                unit: 'pcs',
                totalPrice: cashAmt,
                isPriceMissing: cashAmt <= 0,
                isBundledInGroup: false,
                takenBy: '',
                confidence: entry.confidence === 'low' || entry.confidence === 'medium' ? entry.confidence : 'high',
                rawText: (entry.rawLineText || '').trim(),
            });
        }
        const entryKnownTotal = bundleTotal !== null
            ? bundleTotal
            : processedItems.reduce((s, i) => s + (i.isPriceMissing ? 0 : i.totalPrice), 0);
        const imgIdx = typeof entry.imageIndex === 'number' ? entry.imageIndex : 0;
        const imgHash = imageHashes[imgIdx] || '';
        // Intelligent Duplicate Detection (DB exact photo, DB payment/transaction/item content, & in-batch repeat)
        let possibleDuplicate = false;
        let duplicateReason = null;
        const batchKey = `${custMatch.customer?.id || (0, khataDedupe_1.normalizeTextForDedupe)(entry.customerName || '')}|${(0, khataDedupe_1.buildEntryFingerprint)({
            entryType,
            date: resolvedDate,
            takenBy: entry.takenBy,
            paymentAmount: Number(entry.paymentAmount) || 0,
            bundleTotalPrice: bundleTotal,
            items: processedItems,
        })}`;
        if (seenBatchFingerprints.has(batchKey)) {
            possibleDuplicate = true;
            duplicateReason = 'Repeated entry inside this scan batch';
        }
        else {
            seenBatchFingerprints.add(batchKey);
        }
        if (!possibleDuplicate && custMatch.customer) {
            const custId = custMatch.customer.id;
            const exactPhotoForCust = existingSavedPhotos.find((p) => p.customerId === custId && p.imageHash === imgHash && (p._count?.transactions || 0) > 0);
            if (exactPhotoForCust) {
                possibleDuplicate = true;
                duplicateReason = `Exact same photo already saved to ${custMatch.customer.name}'s Khata`;
            }
            else if (entryType === 'PAYMENT') {
                const payAmt = Number(entry.paymentAmount) || 0;
                const dupPay = recentPayments.find((p) => p.customerId === custId &&
                    p.createdAt.toISOString().slice(0, 10) === resolvedDate &&
                    Math.abs(p.amount - payAmt) < 0.01);
                if (dupPay) {
                    possibleDuplicate = true;
                    duplicateReason = `Similar payment of Rs. ${payAmt} on ${resolvedDate} already exists`;
                }
            }
            else {
                const entryItemKeys = (0, khataDedupe_1.extractItemKeys)(processedItems.map((i) => ({
                    itemName: i.itemName,
                    productName: i.matchedProductName,
                    quantity: i.quantity,
                    rawText: i.rawText,
                })));
                const entryTakenKey = (0, khataDedupe_1.normalizeTextForDedupe)(entry.takenBy || '');
                const dupTx = recentTransactions.find((t) => {
                    if (t.customerId !== custId)
                        return false;
                    const txDate = t.transactionDate.toISOString().slice(0, 10);
                    if (txDate !== resolvedDate)
                        return false;
                    const dbItemKeys = (0, khataDedupe_1.extractItemKeys)((t.items || []).map((it) => ({
                        itemName: it.itemName,
                        productName: it.product?.name || null,
                        quantity: it.quantity,
                        rawText: it.rawText,
                    })));
                    const overlap = (0, khataDedupe_1.computeItemOverlap)(entryItemKeys, dbItemKeys);
                    // Match if same date & high item overlap (catches missing-price items AND re-photographed pages!)
                    const txTakenKey = (0, khataDedupe_1.normalizeTextForDedupe)(t.takenBy || '');
                    const sameRecipient = !entryTakenKey || !txTakenKey || entryTakenKey === txTakenKey;
                    if (overlap >= 0.75 && sameRecipient)
                        return true;
                    // Match if same date + same non-zero amount + overlapping/raw text
                    if (entryKnownTotal > 0 && Math.abs(t.totalAmount - entryKnownTotal) < 0.01 && (overlap >= 0.4 || !entryItemKeys.length)) {
                        return true;
                    }
                    return false;
                });
                if (dupTx) {
                    possibleDuplicate = true;
                    duplicateReason =
                        entryKnownTotal > 0
                            ? `Already in Khata (${resolvedDate}, Rs. ${entryKnownTotal})`
                            : `Already in Khata (${resolvedDate}, matching items)`;
                }
            }
        }
        return {
            tempId: `scan-${idx}`,
            included: !isStruck && !possibleDuplicate,
            imageIndex: imgIdx,
            entryType,
            date: resolvedDate,
            rawDateText: (entry.rawDateText || '').trim(),
            dateInferred: Boolean(entry.dateInferred) || dateWasInferred,
            customerName: (targetCustomer?.name ||
                customCustomerName ||
                normalizedEntryForMatch.customerName ||
                'Unknown Customer').trim(),
            customerNameRoman: (targetCustomer?.name ||
                customCustomerName ||
                normalizedEntryForMatch.customerNameRoman ||
                normalizedEntryForMatch.customerName ||
                '').trim(),
            customerPhone: (custMatch.customer?.phone ||
                customCustomerPhone ||
                normalizedEntryForMatch.customerPhone ||
                '').trim(),
            matchedCustomerId: custMatch.customer?.id || null,
            matchedCustomerName: custMatch.customer?.name || null,
            customerMatchReason: customCustomerName && !custMatch.customer ? 'Locked New Customer' : custMatch.reason,
            createNewCustomer: !custMatch.customer,
            takenBy: (entry.takenBy || '').trim(),
            paymentAmount: entryType === 'PAYMENT' ? Number(entry.paymentAmount) || 0 : 0,
            paymentNote: (entry.paymentNote || 'Scanned payment from Udhar book').trim(),
            bundleTotalPrice: bundleTotal,
            isStruckThrough: isStruck,
            possibleDuplicate,
            duplicateReason,
            confidence: entry.confidence === 'low' || entry.confidence === 'medium' ? entry.confidence : 'high',
            rawLineText: (entry.rawLineText || '').trim(),
            items: processedItems,
        };
    });
    // Update per-image duplicate status after analyzing extracted entries & contentSignature
    for (const analysis of imageAnalyses) {
        if (analysis.isDuplicateInBatch || analysis.isExactDuplicatePhoto)
            continue;
        const imgEntries = entries.filter((e) => e.imageIndex === analysis.imageIndex && !e.isStruckThrough);
        if (imgEntries.length === 0)
            continue;
        // Check by matched customer groups on this image
        const byCust = new Map();
        for (const e of imgEntries) {
            if (!e.matchedCustomerId)
                continue;
            const arr = byCust.get(e.matchedCustomerId) || [];
            arr.push(e);
            byCust.set(e.matchedCustomerId, arr);
        }
        for (const [custId, custEntries] of byCust.entries()) {
            const sig = (0, khataDedupe_1.buildContentSignature)(custEntries);
            const exactPhoto = existingSavedPhotos.find((p) => p.customerId === custId && p.imageHash === analysis.imageHash && (p._count?.transactions || 0) > 0);
            if (exactPhoto) {
                analysis.isExactDuplicatePhoto = true;
                analysis.existingPhotoId = exactPhoto.id;
                analysis.existingCustomerName = exactPhoto.customer?.name || null;
                analysis.existingUploadedAt = exactPhoto.createdAt.toISOString();
                analysis.duplicateReason = `Exact same photo already saved to ${exactPhoto.customer?.name || 'customer'}'s Khata`;
                break;
            }
            const contentPhoto = existingSavedPhotos.find((p) => p.customerId === custId && p.contentSignature === sig && (p._count?.transactions || 0) > 0);
            const dupRatio = custEntries.filter((e) => e.possibleDuplicate).length / custEntries.length;
            if (contentPhoto || dupRatio >= 0.8) {
                analysis.isContentDuplicatePhoto = true;
                if (contentPhoto) {
                    analysis.existingPhotoId = contentPhoto.id;
                    analysis.existingCustomerName = contentPhoto.customer?.name || null;
                    analysis.existingUploadedAt = contentPhoto.createdAt.toISOString();
                }
                analysis.duplicateReason =
                    dupRatio >= 1
                        ? `All ${custEntries.length} entries from this photo already exist in Khata — photo & duplicates skipped`
                        : `${custEntries.filter((e) => e.possibleDuplicate).length} of ${custEntries.length} entries already exist in Khata (re-photographed page detected)`;
            }
        }
    }
    const summaryLines = Array.isArray(parsed?.summaryLines)
        ? parsed.summaryLines.map((s) => ({
            label: String(s.label || 'Summary'),
            amount: typeof s.amount === 'number' ? s.amount : null,
            rawText: String(s.rawText || ''),
            imageIndex: typeof s.imageIndex === 'number' ? s.imageIndex : 0,
        }))
        : [];
    const newCustomerNames = new Set(entries.filter((e) => !e.matchedCustomerId).map((e) => e.customerName.toLowerCase()));
    const missingPriceItems = entries.reduce((sum, e) => sum + e.items.filter((i) => i.isPriceMissing).length, 0);
    const totalKnownUdharAmount = entries
        .filter((e) => e.entryType === 'UDHAR' && !e.isStruckThrough)
        .reduce((sum, e) => sum +
        (e.bundleTotalPrice !== null
            ? e.bundleTotalPrice
            : e.items.reduce((s, i) => s + (i.isPriceMissing ? 0 : i.totalPrice), 0)), 0);
    const totalPaymentAmount = entries
        .filter((e) => e.entryType === 'PAYMENT' && !e.isStruckThrough)
        .reduce((sum, e) => sum + (e.paymentAmount || 0), 0);
    const detectedLanguages = Array.isArray(parsed?.detectedLanguages) ? parsed.detectedLanguages : [];
    return {
        provider: usedProvider,
        model: usedModel,
        ...(savedToServer ? { savedToServer: true } : {}),
        detectedLanguages,
        aiSnapshot: {
            provider: usedProvider,
            modelUsed: usedModel,
            detectedLanguages,
            entries: rawEntries,
        },
        pageType: parsed?.pageType || 'MIXED',
        pageHeaderCustomer,
        imageAnalyses,
        summaryLines,
        entries,
        stats: {
            totalEntries: entries.length,
            udharEntries: entries.filter((e) => e.entryType === 'UDHAR').length,
            paymentEntries: entries.filter((e) => e.entryType === 'PAYMENT').length,
            missingPriceItems,
            struckThroughEntries: entries.filter((e) => e.isStruckThrough).length,
            duplicateWarnings: entries.filter((e) => e.possibleDuplicate).length,
            duplicatePhotosCount: imageAnalyses.filter((a) => a.isExactDuplicatePhoto || a.isContentDuplicatePhoto || a.isDuplicateInBatch).length,
            newCustomersCount: newCustomerNames.size,
            totalKnownUdharAmount,
            totalPaymentAmount,
        },
    };
}
//# sourceMappingURL=udharScannerService.js.map