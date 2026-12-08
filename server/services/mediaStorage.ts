import { Storage } from '@google-cloud/storage';
import { AppConfig } from '../config/env.js';
import { DataStore } from '../repositories/dataStore.js';

export interface MediaAsset {
  buffer: Buffer;
  mimeType: string;
}

export interface MediaStorage {
  readonly backendName: 'gcs' | 'datastore';
  save(id: string, buffer: Buffer, mimeType: string): Promise<void>;
  get(id: string): Promise<MediaAsset | null>;
}

class DataStoreMediaStorage implements MediaStorage {
  readonly backendName = 'datastore' as const;

  constructor(private readonly store: DataStore) {}

  async save(id: string, buffer: Buffer, mimeType: string): Promise<void> {
    await this.store.saveMediaRecord({
      id,
      mimeType,
      base64Data: buffer.toString('base64'),
      createdAt: new Date().toISOString(),
    });
  }

  async get(id: string): Promise<MediaAsset | null> {
    const record = await this.store.getMediaRecord(id);
    if (!record) return null;
    return {
      buffer: Buffer.from(record.base64Data, 'base64'),
      mimeType: record.mimeType,
    };
  }
}

class GcsMediaStorage implements MediaStorage {
  readonly backendName = 'gcs' as const;
  private readonly storage = new Storage();

  constructor(
    private readonly bucketName: string,
    private readonly fallback: DataStoreMediaStorage,
  ) {}

  async save(id: string, buffer: Buffer, mimeType: string): Promise<void> {
    try {
      const file = this.storage.bucket(this.bucketName).file(`media/${id}`);
      await file.save(buffer, {
        contentType: mimeType,
        resumable: false,
      });
    } catch {
      await this.fallback.save(id, buffer, mimeType);
    }
  }

  async get(id: string): Promise<MediaAsset | null> {
    try {
      const file = this.storage.bucket(this.bucketName).file(`media/${id}`);
      const [exists] = await file.exists();
      if (exists) {
        const [metadata] = await file.getMetadata();
        const [buffer] = await file.download();
        return {
          buffer,
          mimeType: metadata.contentType || 'image/jpeg',
        };
      }
    } catch {
      // Fall through to datastore lookup
    }
    return this.fallback.get(id);
  }
}

export function createMediaStorage(config: AppConfig, store: DataStore): MediaStorage {
  const fallback = new DataStoreMediaStorage(store);
  if (config.gcsBucketName) {
    return new GcsMediaStorage(config.gcsBucketName, fallback);
  }
  return fallback;
}
