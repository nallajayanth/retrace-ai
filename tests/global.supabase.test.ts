import sharp from 'sharp';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { GeoLocation } from '../shared/domain.js';
import { createApp } from '../server/app.js';
import { AppConfig } from '../server/config/env.js';
import { LocalDataStore } from '../server/repositories/dataStore.js';
import { GeminiAdapter } from '../server/services/geminiService.js';
import { GeocodingService } from '../server/services/geocodingService.js';
import { createMediaStorage } from '../server/services/mediaStorage.js';

const testConfig: AppConfig = {
  port: 8080,
  nodeEnv: 'test',
  geminiApiKey: '',
  geminiTextModelOverride: '',
  geminiEmbeddingModelOverride: '',
  supabaseUrl: '',
  supabaseServiceKey: '',
  databaseUrl: '',
  supabasePublicBucket: 'retrace-public-items',
  supabasePrivateBucket: 'retrace-private-originals',
  storageMode: 'local',
  mapProvider: 'osm',
  allowDemoSandboxReset: false,
};

const BLR_CENTER: GeoLocation = {
  latitude: 12.9716,
  longitude: 77.5946,
  formattedAddress: 'Cubbon Park, Bengaluru, India',
  city: 'Bengaluru',
  country: 'India',
  placeId: 'osm:blr-cubbon',
};

const BLR_NEAR_4KM: GeoLocation = {
  latitude: 12.9784,
  longitude: 77.6408,
  formattedAddress: 'Indiranagar, Bengaluru, India',
  city: 'Bengaluru',
  country: 'India',
  placeId: 'osm:blr-indiranagar',
};

const LONDON_HEATHROW: GeoLocation = {
  latitude: 51.47,
  longitude: -0.4543,
  formattedAddress: 'Heathrow Terminal 5, London, United Kingdom',
  city: 'London',
  country: 'United Kingdom',
  placeId: 'osm:lhr-t5',
};

function makeFallbackGemini(): GeminiAdapter {
  return {
    isConfigured: () => false,
    getVerifiedModels: async () => ({
      configured: false,
      textModel: null,
      embeddingModel: null,
      availableCount: 0,
      error: 'Unconfigured in unit test',
    }),
    analyzeItem: async () => null,
    embedItem: async () => null,
    generateVerificationQuestions: async () => null,
    gradeClaimAnswers: async () => null,
  };
}

const mockGeocoding: GeocodingService = {
  providerName: 'osm-nominatim',
  search: async (query) => [
    {
      placeId: `osm:mock:${query}`,
      formattedAddress: `${query}, Central Metro Area`,
      city: query,
      country: 'Global',
      latitude: 12.9716,
      longitude: 77.5946,
    },
  ],
  reverse: async (lat, lng) => ({
    placeId: `osm:rev:${lat},${lng}`,
    formattedAddress: 'Mock Reverse Geocoded Street, Bengaluru, India',
    city: 'Bengaluru',
    country: 'India',
    latitude: lat,
    longitude: lng,
  }),
};

describe('Global Geospatial, EXIF Privacy, Geocoding & Private-Original Security', () => {
  it('strips EXIF/GPS metadata from public uploads while preserving untouched private originals', async () => {
    const store = new LocalDataStore(':memory:');
    const mediaStorage = createMediaStorage(testConfig, store);
    const { app } = createApp({
      config: testConfig,
      store,
      mediaStorage,
      gemini: makeFallbackGemini(),
      geocoding: mockGeocoding,
    });

    // Build a JPEG embedded with simulated camera EXIF & GPS tags
    const jpegWithExif = await sharp({
      create: { width: 32, height: 32, channels: 3, background: { r: 24, g: 32, b: 48 } },
    })
      .withMetadata({
        exif: {
          IFD0: { Make: 'RETRACE-CAM', Model: 'GPS-PHONE' },
          IFD3: { GPSLatitudeRef: 'N', GPSLongitudeRef: 'E' },
        },
      })
      .jpeg()
      .toBuffer();

    const originalMeta = await sharp(jpegWithExif).metadata();
    expect(originalMeta.exif).toBeDefined();

    const res = await request(app)
      .post('/api/items')
      .field('type', 'FOUND')
      .field('title', 'Sony Alpha Camera Lens Cap')
      .field('category', 'Electronics')
      .field('description', 'Black Sony camera lens cover found near departure lounge')
      .field('location', JSON.stringify(BLR_CENTER))
      .field('occurredAt', new Date().toISOString())
      .field('privateNotes', 'Tiny nick beside the 58mm engraving')
      .attach('image', jpegWithExif, { filename: 'cam.jpg', contentType: 'image/jpeg' });

    expect(res.status).toBe(201);
    const publicImgRes = await request(app).get(res.body.item.mediaUrl);
    expect(publicImgRes.status).toBe(200);

    const strippedMeta = await sharp(publicImgRes.body).metadata();
    expect(strippedMeta.format).toBe('jpeg');
    expect(strippedMeta.exif).toBeUndefined();

    // Private untouched EXIF original still exists in media record ONLY server-side
    const storedMedia = await store.getMediaRecord(res.body.item.mediaUrl.split('/').pop()!);
    expect(storedMedia?.exifStripped).toBe(true);
    expect(storedMedia?.privateBase64Data).toBeTruthy();
    const rawPrivateMeta = await sharp(Buffer.from(storedMedia!.privateBase64Data!, 'base64')).metadata();
    expect(rawPrivateMeta.exif).toBeDefined();
  });

  it('supports nearby radius search and global geocoding endpoints cleanly', async () => {
    const store = new LocalDataStore(':memory:');
    const mediaStorage = createMediaStorage(testConfig, store);
    const { app } = createApp({
      config: testConfig,
      store,
      mediaStorage,
      gemini: makeFallbackGemini(),
      geocoding: mockGeocoding,
    });

    await request(app).post('/api/items').send({
      type: 'FOUND',
      title: 'Item A at Cubbon Park',
      category: 'Personal Gear',
      description: 'Found insulated steel bottle beside park bench',
      location: BLR_CENTER,
      occurredAt: new Date().toISOString(),
    });

    await request(app).post('/api/items').send({
      type: 'FOUND',
      title: 'Item B at Indiranagar',
      category: 'Personal Gear',
      description: 'Found travel umbrella near metro turnstile',
      location: BLR_NEAR_4KM,
      occurredAt: new Date().toISOString(),
    });

    await request(app).post('/api/items').send({
      type: 'LOST',
      title: 'Item C at Heathrow T5',
      category: 'Backpacks & Bags',
      description: 'Lost carry-on pouch near security tray',
      location: LONDON_HEATHROW,
      occurredAt: new Date().toISOString(),
    });

    const near10km = await request(app).get('/api/items/nearby?lat=12.9716&lng=77.5946&radiusKm=10');
    expect(near10km.status).toBe(200);
    expect(near10km.body.items).toHaveLength(2);
    expect(near10km.body.items[0].distanceKm).toBeLessThanOrEqual(near10km.body.items[1].distanceKm);
    expect(near10km.body.items.some((i: { title: string }) => i.title.includes('Heathrow'))).toBe(false);

    const searchGeo = await request(app).get('/api/geocode?q=Bengaluru');
    expect(searchGeo.status).toBe(200);
    expect(searchGeo.body.suggestions).toHaveLength(1);
    expect(searchGeo.body.suggestions[0].city).toBe('Bengaluru');

    const revGeo = await request(app).get('/api/geocode/reverse?lat=12.9716&lng=77.5946');
    expect(revGeo.status).toBe(200);
    expect(revGeo.body.suggestion.city).toBe('Bengaluru');
  });

  it('blocks unauthorized access to private original signed URLs and releases only with verified PIN', async () => {
    const store = new LocalDataStore(':memory:');
    const mediaStorage = createMediaStorage(testConfig, store);
    const { app } = createApp({
      config: testConfig,
      store,
      mediaStorage,
      gemini: makeFallbackGemini(),
    });

    const samplePng = await sharp({
      create: { width: 12, height: 12, channels: 3, background: { r: 10, g: 20, b: 30 } },
    })
      .png()
      .toBuffer();

    const foundRes = await request(app)
      .post('/api/items')
      .field('type', 'FOUND')
      .field('title', 'Black Rimless Glasses')
      .field('category', 'Personal Gear')
      .field('description', 'Black titanium eyeglasses found on airport shuttle seat')
      .field('location', JSON.stringify(BLR_CENTER))
      .field('locationDetail', 'Shuttle Bus 2')
      .field('occurredAt', new Date().toISOString())
      .field('privateNotes', 'Engraving RX-990 inside left temple arm')
      .attach('image', samplePng, { filename: 'glasses.png', contentType: 'image/png' });

    const mediaId = foundRes.body.item.mediaUrl.split('/').pop()!;

    const lostRes = await request(app).post('/api/items').send({
      type: 'LOST',
      title: 'Black Titanium Eyeglasses',
      category: 'Personal Gear',
      description: 'Lost my black titanium rimless glasses on shuttle bus',
      location: BLR_CENTER,
      locationDetail: 'Shuttle Bus 2',
      occurredAt: new Date(Date.now() - 3600_000).toISOString(),
    });

    const matchId = lostRes.body.matches[0].id;
    const claimStart = await request(app).post(`/api/matches/${matchId}/claim/start`).send({});
    const claimId = claimStart.body.claim.id;

    // Before verification: 403
    const earlySigned = await request(app)
      .post(`/api/media/${mediaId}/signed-original`)
      .send({ claimId, pin: '000000' });
    expect(earlySigned.status).toBe(403);

    // Verify ownership cleanly
    const verified = await request(app)
      .post(`/api/matches/${matchId}/claim/submit`)
      .send({
        responses: [
          { questionId: 'q-1', answer: 'Engraving RX-990 inside left temple arm' },
          { questionId: 'q-2', answer: 'Black titanium' },
          { questionId: 'q-3', answer: 'Shuttle Bus 2' },
        ],
      });
    expect(verified.body.claim.verdict).toBe('AUTO_VERIFIED');
    const pin = verified.body.claim.handoverPin;

    // Wrong PIN -> 403, Right PIN -> 200 signedUrl
    const wrongPinSigned = await request(app)
      .post(`/api/media/${mediaId}/signed-original`)
      .send({ claimId, pin: 'WRONG1' });
    expect(wrongPinSigned.status).toBe(403);

    const validSigned = await request(app)
      .post(`/api/media/${mediaId}/signed-original`)
      .send({ claimId, pin });
    expect(validSigned.status).toBe(200);
    expect(validSigned.body.signedUrl).toBeTruthy();
  });

  it('exports the Vercel Express serverless app handler without binding a listening port', async () => {
    const prevStorageMode = process.env.STORAGE_MODE;
    process.env.STORAGE_MODE = 'local';
    try {
      const mod = await import('../api/index.js');
      expect(typeof mod.default).toBe('function');
    } finally {
      if (prevStorageMode === undefined) delete process.env.STORAGE_MODE;
      else process.env.STORAGE_MODE = prevStorageMode;
    }
  });
});
