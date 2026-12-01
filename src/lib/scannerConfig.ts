import { prisma } from './prisma';
import { ensureScannerSchema } from './ensureScannerSchema';

const GEMINI_SETTING_KEY = 'GEMINI_API_KEY';

export type GeminiKeySource = 'env' | 'database' | null;

export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) return '••••';
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

/**
 * Reads the persisted Gemini API key from PostgreSQL AppSetting table.
 */
export async function getStoredGeminiKey(): Promise<string> {
  try {
    await ensureScannerSchema();
    const row = await prisma.appSetting.findUnique({
      where: { key: GEMINI_SETTING_KEY },
      select: { value: true },
    });
    return row?.value?.trim() || '';
  } catch {
    return '';
  }
}

/**
 * Persists a Gemini API key in PostgreSQL so neither web nor mobile asks repeatedly.
 */
export async function saveStoredGeminiKey(rawKey: string): Promise<{ maskedKey: string }> {
  const cleaned = rawKey.trim();
  if (cleaned.length < 10 || /\s/.test(cleaned)) {
    const err: any = new Error('Invalid Gemini API key format. Key must have no spaces and be at least 10 characters.');
    err.statusCode = 400;
    throw err;
  }

  await ensureScannerSchema();
  await prisma.appSetting.upsert({
    where: { key: GEMINI_SETTING_KEY },
    update: { value: cleaned },
    create: { key: GEMINI_SETTING_KEY, value: cleaned },
  });

  return { maskedKey: maskApiKey(cleaned) };
}

/**
 * Deletes the database-stored Gemini API key.
 */
export async function deleteStoredGeminiKey(): Promise<void> {
  await ensureScannerSchema();
  await prisma.appSetting.deleteMany({
    where: { key: GEMINI_SETTING_KEY },
  });
}

/**
 * Resolves effective Gemini key status (env overrides database; database works across all clients).
 */
export async function resolveGeminiConfigStatus(): Promise<{
  configured: boolean;
  source: GeminiKeySource;
  maskedKey: string | null;
  key: string;
}> {
  const envKey = process.env.GEMINI_API_KEY?.trim() || '';
  if (envKey) {
    return {
      configured: true,
      source: 'env',
      maskedKey: maskApiKey(envKey),
      key: envKey,
    };
  }

  const dbKey = await getStoredGeminiKey();
  if (dbKey) {
    return {
      configured: true,
      source: 'database',
      maskedKey: maskApiKey(dbKey),
      key: dbKey,
    };
  }

  return {
    configured: false,
    source: null,
    maskedKey: null,
    key: '',
  };
}
