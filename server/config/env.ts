import dotenv from 'dotenv';

dotenv.config();

export interface AppConfig {
  port: number;
  nodeEnv: string;
  geminiApiKey: string;
  geminiTextModelOverride: string;
  geminiEmbeddingModelOverride: string;
  gcsBucketName: string;
  storageMode: 'auto' | 'firestore' | 'local';
  googleCloudProject: string;
  allowDemoSandboxReset: boolean;
}

export function loadConfig(): AppConfig {
  const rawMode = (process.env.STORAGE_MODE || 'auto').toLowerCase();
  const storageMode =
    rawMode === 'firestore' || rawMode === 'local' ? rawMode : 'auto';

  return {
    port: Number(process.env.PORT || 8080),
    nodeEnv: process.env.NODE_ENV || 'development',
    geminiApiKey: (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim(),
    geminiTextModelOverride: (process.env.GEMINI_TEXT_MODEL || '').trim(),
    geminiEmbeddingModelOverride: (process.env.GEMINI_EMBEDDING_MODEL || '').trim(),
    gcsBucketName: (process.env.GCS_BUCKET_NAME || '').trim(),
    storageMode,
    googleCloudProject: (process.env.GOOGLE_CLOUD_PROJECT || '').trim(),
    allowDemoSandboxReset: process.env.ALLOW_DEMO_SANDBOX_RESET === 'true',
  };
}
