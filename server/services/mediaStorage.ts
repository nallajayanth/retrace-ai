import crypto from 'node:crypto';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { ItemType } from '../../shared/domain.js';
import { AppConfig } from '../config/env.js';
import { DataStore } from '../repositories/dataStore.js';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export interface MediaAsset {
  buffer: Buffer;
  mimeType: string;
}

export interface SaveMediaInput {
  id: string;
  buffer: Buffer;
  mimeType: string;
  itemId?: string;
  itemType?: ItemType;
  allowSvg?: boolean;
}

export interface SavedMediaInfo {
  id: string;
  publicUrl: string;
  exifStripped: boolean;
  sanitizedBuffer: Buffer;
}

export interface MediaStorage {
  readonly backendName: 'supabase' | 'local-datastore';
  checkConnectivity(): Promise<boolean>;
  save(input: SaveMediaInput): Promise<SavedMediaInfo>;
  get(id: string): Promise<MediaAsset | null>;
  getPrivateSignedUrl(id: string, expiresInSeconds?: number): Promise<string | null>;
}

function extForMime(mimeType: string): string {
  switch (mimeType) {
    case 'image/jpeg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    case 'image/svg+xml':
      return 'svg';
    default:
      return 'bin';
  }
}

export function verifyImageMagicBytes(buffer: Buffer, mimeType: string, allowSvg = false): boolean {
  if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
    return false;
  }
  if (mimeType === 'image/jpeg') {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    );
  }
  if (mimeType === 'image/webp') {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (allowSvg && mimeType === 'image/svg+xml') {
    return buffer.toString('utf-8', 0, Math.min(200, buffer.length)).includes('<svg');
  }
  return false;
}

/**
 * Strips EXIF/GPS/XMP/IPTC metadata using sharp by rotating via orientation and
 * re-encoding without .withMetadata().
 */
export async function stripImageMetadata(
  buffer: Buffer,
  mimeType: string,
): Promise<{ sanitizedBuffer: Buffer; exifStripped: boolean }> {
  if (mimeType === 'image/svg+xml') {
    return { sanitizedBuffer: buffer, exifStripped: false };
  }

  let pipeline = sharp(buffer, { failOn: 'error' }).rotate();
  if (mimeType === 'image/jpeg') {
    pipeline = pipeline.jpeg({ quality: 86, mozjpeg: true });
  } else if (mimeType === 'image/png') {
    pipeline = pipeline.png({ compressionLevel: 8 });
  } else if (mimeType === 'image/webp') {
    pipeline = pipeline.webp({ quality: 86 });
  }

  const sanitizedBuffer = await pipeline.toBuffer();
  return { sanitizedBuffer, exifStripped: true };
}

export class DataStoreMediaStorage implements MediaStorage {
  readonly backendName = 'local-datastore' as const;

  constructor(private readonly store: DataStore) {}

  async checkConnectivity(): Promise<boolean> {
    return this.store.checkConnectivity();
  }

  async save(input: SaveMediaInput): Promise<SavedMediaInfo> {
    if (!verifyImageMagicBytes(input.buffer, input.mimeType, Boolean(input.allowSvg))) {
      throw new Error('Invalid or corrupted image file');
    }

    const { sanitizedBuffer, exifStripped } = await stripImageMetadata(input.buffer, input.mimeType);
    const publicUrl = `/api/media/${input.id}`;

    await this.store.saveMediaRecord({
      id: input.id,
      itemId: input.itemId ?? null,
      itemType: input.itemType ?? null,
      publicBucket: 'local',
      publicPath: `items/${crypto.randomUUID()}.${extForMime(input.mimeType)}`,
      publicUrl,
      privateBucket: 'local-private',
      privatePath: `originals/${crypto.randomUUID()}.${extForMime(input.mimeType)}`,
      mimeType: input.mimeType,
      byteSize: sanitizedBuffer.length,
      exifStripped,
      base64Data: sanitizedBuffer.toString('base64'),
      privateBase64Data: input.buffer.toString('base64'),
      createdAt: new Date().toISOString(),
    });

    return {
      id: input.id,
      publicUrl,
      exifStripped,
      sanitizedBuffer,
    };
  }

  async get(id: string): Promise<MediaAsset | null> {
    const rec = await this.store.getMediaRecord(id);
    if (!rec || !rec.base64Data) return null;
    return {
      buffer: Buffer.from(rec.base64Data, 'base64'),
      mimeType: rec.mimeType,
    };
  }

  async getPrivateSignedUrl(id: string): Promise<string | null> {
    const rec = await this.store.getMediaRecord(id);
    if (!rec) return null;
    return `/api/media/${id}`;
  }
}

export class SupabaseMediaStorage implements MediaStorage {
  readonly backendName = 'supabase' as const;
  private readonly client: SupabaseClient;
  private readonly publicBucket: string;
  private readonly privateBucket: string;

  constructor(
    supabaseUrl: string,
    serviceKey: string,
    publicBucket: string,
    privateBucket: string,
    private readonly store: DataStore,
  ) {
    this.client = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    this.publicBucket = publicBucket;
    this.privateBucket = privateBucket;
  }

  async checkConnectivity(): Promise<boolean> {
    try {
      const { data, error } = await this.client.storage.listBuckets();
      if (error || !data) return false;
      const names = new Set(data.map((b) => b.name));
      return names.has(this.publicBucket) && names.has(this.privateBucket);
    } catch {
      return false;
    }
  }

  async save(input: SaveMediaInput): Promise<SavedMediaInfo> {
    if (!verifyImageMagicBytes(input.buffer, input.mimeType, Boolean(input.allowSvg))) {
      throw new Error('Invalid or corrupted image file');
    }

    const { sanitizedBuffer, exifStripped } = await stripImageMetadata(input.buffer, input.mimeType);
    const ext = extForMime(input.mimeType);
    const objectUuid = crypto.randomUUID();
    const privatePath = `originals/${objectUuid}.${ext}`;
    const publicPath = `items/${objectUuid}.${ext}`;

    // 1. Store untouched original in private bucket
    const privateUpload = await this.client.storage
      .from(this.privateBucket)
      .upload(privatePath, input.buffer, {
        contentType: input.mimeType,
        upsert: false,
      });
    if (privateUpload.error) {
      throw new Error(`Private bucket upload failed: ${privateUpload.error.message}`);
    }

    // 2. Store EXIF-stripped copy in public bucket
    const publicUpload = await this.client.storage
      .from(this.publicBucket)
      .upload(publicPath, sanitizedBuffer, {
        contentType: input.mimeType,
        upsert: false,
      });
    if (publicUpload.error) {
      throw new Error(`Public bucket upload failed: ${publicUpload.error.message}`);
    }

    const { data: pubData } = this.client.storage.from(this.publicBucket).getPublicUrl(publicPath);
    const publicUrl = pubData.publicUrl;

    await this.store.saveMediaRecord({
      id: input.id,
      itemId: input.itemId ?? null,
      itemType: input.itemType ?? null,
      publicBucket: this.publicBucket,
      publicPath,
      publicUrl,
      privateBucket: this.privateBucket,
      privatePath,
      mimeType: input.mimeType,
      byteSize: sanitizedBuffer.length,
      exifStripped,
      createdAt: new Date().toISOString(),
    });

    return {
      id: input.id,
      publicUrl,
      exifStripped,
      sanitizedBuffer,
    };
  }

  async get(id: string): Promise<MediaAsset | null> {
    const rec = await this.store.getMediaRecord(id);
    if (!rec) return null;
    if (rec.base64Data) {
      return {
        buffer: Buffer.from(rec.base64Data, 'base64'),
        mimeType: rec.mimeType,
      };
    }
    if (!rec.publicPath) return null;

    const { data, error } = await this.client.storage
      .from(rec.publicBucket || this.publicBucket)
      .download(rec.publicPath);
    if (error || !data) return null;

    const arrBuf = await data.arrayBuffer();
    return {
      buffer: Buffer.from(arrBuf),
      mimeType: rec.mimeType,
    };
  }

  async getPrivateSignedUrl(id: string, expiresInSeconds = 60): Promise<string | null> {
    const rec = await this.store.getMediaRecord(id);
    if (!rec || !rec.privatePath) return null;
    const { data, error } = await this.client.storage
      .from(rec.privateBucket || this.privateBucket)
      .createSignedUrl(rec.privatePath, expiresInSeconds);
    if (error || !data) return null;
    return data.signedUrl;
  }
}

export function createMediaStorage(config: AppConfig, store: DataStore): MediaStorage {
  const shouldUseSupabase =
    (config.storageMode === 'supabase' || config.storageMode === 'auto') &&
    Boolean(config.supabaseUrl && config.supabaseServiceKey);

  if (shouldUseSupabase) {
    return new SupabaseMediaStorage(
      config.supabaseUrl,
      config.supabaseServiceKey,
      config.supabasePublicBucket,
      config.supabasePrivateBucket,
      store,
    );
  }

  if (config.nodeEnv === 'production') {
    throw new Error('Supabase Storage configuration is required in production');
  }

  return new DataStoreMediaStorage(store);
}
