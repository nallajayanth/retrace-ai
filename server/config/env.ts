import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

const isManagedCloudRuntime = Boolean(
  process.env.K_SERVICE || process.env.CLOUD_RUN_JOB || process.env.VERCEL,
);

// In local dev, allow project .env / server/.env to populate and take precedence over stale
// workstation shell vars from unrelated projects, while in Cloud Run Secret Manager / env wins.
for (const candidate of [
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), 'server', '.env'),
]) {
  if (fs.existsSync(candidate)) {
    dotenv.config({ path: candidate, override: !isManagedCloudRuntime });
  }
}

export type MapProvider = 'osm' | 'google';
export type StorageMode = 'auto' | 'supabase' | 'local';

export interface AppConfig {
  port: number;
  nodeEnv: string;
  geminiApiKey: string;
  geminiTextModelOverride: string;
  geminiEmbeddingModelOverride: string;
  supabaseUrl: string;
  supabaseServiceKey: string;
  databaseUrl: string;
  supabasePublicBucket: string;
  supabasePrivateBucket: string;
  storageMode: StorageMode;
  mapProvider: MapProvider;
  allowDemoSandboxReset: boolean;
}

function normalizeUrl(raw: string | undefined): string {
  const trimmed = raw?.trim() ?? '';
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
    return '';
  }
  return trimmed.replace(/\/+$/, '');
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const port = Number.parseInt(env.PORT ?? '8080', 10) || 8080;
  const nodeEnv = env.NODE_ENV ?? 'development';
  const rawStorageMode = (env.STORAGE_MODE ?? 'auto').toLowerCase();
  const storageMode: StorageMode =
    rawStorageMode === 'supabase' || rawStorageMode === 'local' ? rawStorageMode : 'auto';
  const mapProvider: MapProvider = env.MAP_PROVIDER?.toLowerCase() === 'google' ? 'google' : 'osm';

  const databaseUrl = env.DATABASE_URL?.trim() ?? '';
  let supabaseUrl = normalizeUrl(env.SUPABASE_URL);

  // If SUPABASE_URL is missing or mis-pasted (e.g. a publishable key) while DATABASE_URL
  // uses the Supabase pooler username `postgres.<project_ref>`, derive the canonical HTTPS URL.
  if (!supabaseUrl && databaseUrl) {
    try {
      const parsed = new URL(databaseUrl);
      const match = parsed.username.match(/^postgres\.([a-z0-9]{15,30})$/i);
      if (match) {
        supabaseUrl = `https://${match[1]}.supabase.co`;
      }
    } catch {
      // Ignore malformed URL here; validation is surfaced in health checks.
    }
  }

  const preferSecretKey =
    !isManagedCloudRuntime && Boolean(env.SUPABASE_SECRET_KEY?.trim());

  return {
    port,
    nodeEnv,
    geminiApiKey: env.GEMINI_API_KEY?.trim() ?? '',
    geminiTextModelOverride: env.GEMINI_TEXT_MODEL?.trim() ?? '',
    geminiEmbeddingModelOverride: env.GEMINI_EMBEDDING_MODEL?.trim() ?? '',
    supabaseUrl,
    supabaseServiceKey: preferSecretKey
      ? env.SUPABASE_SECRET_KEY!.trim()
      : env.SUPABASE_SERVICE_ROLE_KEY?.trim() || env.SUPABASE_SECRET_KEY?.trim() || '',
    databaseUrl,
    supabasePublicBucket: env.SUPABASE_PUBLIC_BUCKET?.trim() || 'retrace-public-items',
    supabasePrivateBucket: env.SUPABASE_PRIVATE_BUCKET?.trim() || 'retrace-private-originals',
    storageMode,
    mapProvider,
    allowDemoSandboxReset: env.ALLOW_DEMO_SANDBOX_RESET === 'true',
  };
}
