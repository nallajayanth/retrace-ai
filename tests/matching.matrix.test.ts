import sharp from 'sharp';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { GeoLocation } from '../shared/domain.js';
import { evaluateContext } from '../server/agents/contextAgent.js';
import { scoreCandidateMatch } from '../server/agents/matchingAgent.js';
import { WorkflowOrchestrator } from '../server/agents/workflowOrchestrator.js';
import { createApp } from '../server/app.js';
import { AppConfig } from '../server/config/env.js';
import { LocalDataStore } from '../server/repositories/dataStore.js';
import { GeminiAdapter } from '../server/services/geminiService.js';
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

const BLR_MG: GeoLocation = {
  latitude: 12.9756,
  longitude: 77.6066,
  formattedAddress: 'MG Road Metro Station, Bengaluru, Karnataka, India',
  city: 'Bengaluru',
  country: 'India',
  placeId: 'osm:blr-mg',
};

const BLR_IND: GeoLocation = {
  latitude: 12.9784,
  longitude: 77.6408,
  formattedAddress: 'Indiranagar Metro Station, Bengaluru, Karnataka, India',
  city: 'Bengaluru',
  country: 'India',
  placeId: 'osm:blr-ind',
};

const MUM_BOM: GeoLocation = {
  latitude: 19.0896,
  longitude: 72.8656,
  formattedAddress: 'CSMIA Terminal 2, Mumbai, Maharashtra, India',
  city: 'Mumbai',
  country: 'India',
  placeId: 'osm:bom-t2',
};

function makeFallbackGemini(): GeminiAdapter {
  return {
    isConfigured: () => false,
    getVerifiedModels: async () => ({
      configured: false,
      textModel: null,
      embeddingModel: null,
      availableCount: 0,
      error: 'Gemini API key is not configured',
    }),
    analyzeItem: async () => null,
    embedItem: async () => null,
    generateVerificationQuestions: async () => null,
    gradeClaimAnswers: async () => null,
  };
}

describe('Controlled 10-Case Global Matching Accuracy Matrix (Cases A–J)', () => {
  async function makeSamplePng(r: number, g: number, b: number) {
    return sharp({
      create: { width: 16, height: 16, channels: 3, background: { r, g, b } },
    })
      .png()
      .toBuffer();
  }

  async function runPair(params: {
    lost: {
      title: string;
      category:
        | 'Backpacks & Bags'
        | 'Electronics'
        | 'ID Cards & Wallets'
        | 'Keys & Accessories'
        | 'Books & Notes'
        | 'Personal Gear';
      description: string;
      location: GeoLocation;
      locationDetail?: string;
      hoursAgo: number;
      image?: Buffer;
    };
    found: {
      title: string;
      category:
        | 'Backpacks & Bags'
        | 'Electronics'
        | 'ID Cards & Wallets'
        | 'Keys & Accessories'
        | 'Books & Notes'
        | 'Personal Gear';
      description: string;
      location: GeoLocation;
      locationDetail?: string;
      hoursAgo: number;
      image?: Buffer;
    };
  }) {
    const store = new LocalDataStore(':memory:');
    const media = createMediaStorage(testConfig, store);
    const gemini = makeFallbackGemini();
    const orchestrator = new WorkflowOrchestrator(store, media, gemini);

    const now = Date.now();
    const foundRes = await orchestrator.submitItemReport({
      input: {
        type: 'FOUND',
        title: params.found.title,
        category: params.found.category,
        description: params.found.description,
        location: params.found.location,
        locationDetail: params.found.locationDetail ?? '',
        occurredAt: new Date(now - params.found.hoursAgo * 3600_000).toISOString(),
        reporterAlias: 'Finder',
        privateNotes: '',
        isDemoSession: false,
      },
      imageBuffer: params.found.image,
      imageMimeType: params.found.image ? 'image/png' : undefined,
    });

    const lostRes = await orchestrator.submitItemReport({
      input: {
        type: 'LOST',
        title: params.lost.title,
        category: params.lost.category,
        description: params.lost.description,
        location: params.lost.location,
        locationDetail: params.lost.locationDetail ?? '',
        occurredAt: new Date(now - params.lost.hoursAgo * 3600_000).toISOString(),
        reporterAlias: 'Owner',
        privateNotes: '',
        isDemoSession: false,
      },
      imageBuffer: params.lost.image,
      imageMimeType: params.lost.image ? 'image/png' : undefined,
    });

    const items = await store.listItems();
    const lostItem = items.find((i) => i.id === lostRes.item.id)!;
    const foundItem = items.find((i) => i.id === foundRes.item.id)!;
    const ctx = evaluateContext(lostItem, foundItem);
    const match = scoreCandidateMatch(lostItem, foundItem, ctx);
    const visionMode = lostRes.runs.find((r) => r.agentName === 'VisionAgent')?.mode;

    return { match, persistedMatches: lostRes.matches, visionMode };
  }

  it('Case A: Correct match (same item, different image & angle)', async () => {
    const [pngA, pngB] = await Promise.all([makeSamplePng(20, 24, 34), makeSamplePng(26, 30, 42)]);
    const { match, persistedMatches, visionMode } = await runPair({
      lost: {
        title: 'Black JanSport Canvas Backpack',
        category: 'Backpacks & Bags',
        description: 'Black canvas JanSport backpack with scratched buckle and front zipper pocket.',
        location: BLR_MG,
        locationDetail: 'Concourse Gate B',
        hoursAgo: 3,
        image: pngA,
      },
      found: {
        title: 'JanSport Black Canvas Backpack',
        category: 'Backpacks & Bags',
        description: 'Found black canvas JanSport backpack with front zipper pocket and scratched buckle.',
        location: BLR_MG,
        locationDetail: 'Platform B station office',
        hoursAgo: 1,
        image: pngB,
      },
    });
    expect(visionMode).toBe('FALLBACK');
    expect(match.overallScore).toBeGreaterThanOrEqual(0.72);
    expect(match.confidenceTier).toBe('HIGH_EVIDENCE');
    expect(persistedMatches).toHaveLength(1);
    expect(match.supportingEvidence.length).toBeGreaterThan(0);
    expect(match.conflictingEvidence).toHaveLength(0);
  });

  it('Case B: Correct category, different item', async () => {
    const { match } = await runPair({
      lost: {
        title: 'Black JanSport Canvas Backpack',
        category: 'Backpacks & Bags',
        description: 'Black canvas JanSport backpack with laptop sleeve.',
        location: BLR_MG,
        hoursAgo: 4,
      },
      found: {
        title: 'Tan Leather Herschel Duffel Bag',
        category: 'Backpacks & Bags',
        description: 'Tan leather Herschel weekender duffel bag with brass clasps.',
        location: BLR_MG,
        hoursAgo: 2,
      },
    });
    expect(match.overallScore).toBeLessThan(0.5);
    expect(match.conflictingEvidence.some((e) => e.includes('Brand mismatch'))).toBe(true);
    expect(match.conflictingEvidence.some((e) => e.includes('Color divergence'))).toBe(true);
    expect(match.conflictingEvidence.some((e) => e.includes('Material mismatch'))).toBe(true);
  });

  it('Case C: Similar colour, different category (capped & excluded from candidates)', async () => {
    const { match, persistedMatches } = await runPair({
      lost: {
        title: 'Black Leather Bifold Wallet',
        category: 'ID Cards & Wallets',
        description: 'Lost black leather wallet with transit pass card.',
        location: BLR_MG,
        hoursAgo: 3,
      },
      found: {
        title: 'Black Canvas Backpack',
        category: 'Backpacks & Bags',
        description: 'Found black canvas backpack in metro train.',
        location: BLR_MG,
        hoursAgo: 1,
      },
    });
    expect(match.overallScore).toBeLessThanOrEqual(0.24);
    expect(match.confidenceTier).toBe('INSUFFICIENT_EVIDENCE');
    expect(persistedMatches).toHaveLength(0);
    expect(match.conflictingEvidence.some((e) => e.includes('Category mismatch'))).toBe(true);
  });

  it('Case D: Same category and brand, different distinctive features', async () => {
    const [pngA, pngB] = await Promise.all([makeSamplePng(20, 24, 34), makeSamplePng(30, 80, 190)]);
    const { match } = await runPair({
      lost: {
        title: 'Black Nike Backpack with Neon Patch',
        category: 'Backpacks & Bags',
        description: 'Black nylon Nike backpack with neon green patch and torn mesh pocket.',
        location: BLR_MG,
        hoursAgo: 3,
        image: pngA,
      },
      found: {
        title: 'Blue Nike Hard-Shell Backpack',
        category: 'Backpacks & Bags',
        description: 'Blue Nike gym backpack with reflective stripe and water bottle sleeve.',
        location: BLR_MG,
        hoursAgo: 2,
        image: pngB,
      },
    });
    expect(match.overallScore).toBeLessThan(0.65);
    expect(match.conflictingEvidence.some((e) => e.includes('Color divergence'))).toBe(true);
  });

  it('Case E: Cross-city transit distance lowers proximity signal without blocking strong visual matches', async () => {
    const [pngA, pngB] = await Promise.all([makeSamplePng(20, 24, 34), makeSamplePng(22, 26, 36)]);
    const { match } = await runPair({
      lost: {
        title: 'Black JanSport Canvas Backpack',
        category: 'Backpacks & Bags',
        description: 'Black canvas JanSport backpack with worn corners and front zipper pocket.',
        location: BLR_MG,
        locationDetail: 'Check-in Terminal Area',
        hoursAgo: 5,
        image: pngA,
      },
      found: {
        title: 'Black JanSport Canvas Backpack',
        category: 'Backpacks & Bags',
        description: 'Black canvas JanSport backpack with worn corners and front zipper pocket.',
        location: MUM_BOM,
        locationDetail: 'Baggage Claim Belt 4',
        hoursAgo: 1,
        image: pngB,
      },
    });
    expect(match.distanceKm).toBeGreaterThan(800);
    expect(match.modalityBreakdown.locationProximity).toBeLessThan(0.25);
    expect(match.overallScore).toBeGreaterThanOrEqual(0.65);
    expect(match.confidenceTier).not.toBe('INSUFFICIENT_EVIDENCE');
    expect(match.conflictingEvidence.some((e) => e.includes('Cross-region distance'))).toBe(true);
  });

  it('Case F: Strong visual similarity but implausible time (found 10h BEFORE lost)', async () => {
    const [pngA, pngB] = await Promise.all([makeSamplePng(20, 24, 34), makeSamplePng(20, 24, 34)]);
    const { match } = await runPair({
      lost: {
        title: 'Black JanSport Canvas Backpack',
        category: 'Backpacks & Bags',
        description: 'Black canvas JanSport backpack with worn corners and front zipper pocket.',
        location: BLR_MG,
        locationDetail: 'Gate B',
        hoursAgo: 2,
        image: pngA,
      },
      found: {
        title: 'Black JanSport Canvas Backpack',
        category: 'Backpacks & Bags',
        description: 'Black canvas JanSport backpack with worn corners and front zipper pocket.',
        location: BLR_MG,
        locationDetail: 'Gate B',
        hoursAgo: 12,
        image: pngB,
      },
    });
    expect(match.overallScore).toBeLessThanOrEqual(0.38);
    expect(match.confidenceTier).toBe('INSUFFICIENT_EVIDENCE');
    expect(match.conflictingEvidence.some((e) => e.includes('Temporal anomaly'))).toBe(true);
  });

  it('Case G: Missing image evidence never inflates confidence above full-evidence match', async () => {
    const [pngA, pngB] = await Promise.all([makeSamplePng(180, 185, 195), makeSamplePng(182, 188, 198)]);
    const withPhotos = await runPair({
      lost: {
        title: 'Silver Dell Laptop',
        category: 'Electronics',
        description: 'Silver aluminum Dell XPS laptop in sleeve.',
        location: BLR_MG,
        locationDetail: 'Cafe table 3',
        hoursAgo: 3,
        image: pngA,
      },
      found: {
        title: 'Silver Dell Laptop',
        category: 'Electronics',
        description: 'Silver aluminum Dell XPS laptop in sleeve.',
        location: BLR_MG,
        locationDetail: 'Cafe table 3',
        hoursAgo: 1,
        image: pngB,
      },
    });

    const missingEvidence = await runPair({
      lost: {
        title: 'Laptop',
        category: 'Electronics',
        description: 'Misplaced laptop somewhere in city.',
        location: BLR_MG,
        hoursAgo: 3,
      },
      found: {
        title: 'Laptop',
        category: 'Electronics',
        description: 'Found laptop on bench.',
        location: BLR_MG,
        hoursAgo: 1,
      },
    });

    expect(missingEvidence.match.evidenceCompleteness).toBeLessThan(
      withPhotos.match.evidenceCompleteness,
    );
    expect(missingEvidence.match.overallScore).toBeLessThan(withPhotos.match.overallScore);
    expect(missingEvidence.match.confidenceTier).toBe('INSUFFICIENT_EVIDENCE');
    expect(missingEvidence.match.missingSignals.length).toBeGreaterThanOrEqual(3);
  });

  it('Case H: Completely unrelated items stay below candidate threshold', async () => {
    const { match, persistedMatches } = await runPair({
      lost: {
        title: 'Red Spiral Calculus Notebook',
        category: 'Books & Notes',
        description: 'Red hardcover calculus notebook with handwritten formulas.',
        location: BLR_MG,
        hoursAgo: 3,
      },
      found: {
        title: 'Silver Casio Digital Watch',
        category: 'Keys & Accessories',
        description: 'Silver metal Casio wristwatch with cracked clasp.',
        location: MUM_BOM,
        hoursAgo: 2,
      },
    });
    expect(match.overallScore).toBeLessThanOrEqual(0.24);
    expect(persistedMatches).toHaveLength(0);
  });

  it('Case I: Conflicting evidence (brand + color + material mismatch) reduces score appropriately', async () => {
    const { match } = await runPair({
      lost: {
        title: 'Black Leather Sony Headphones Case',
        category: 'Electronics',
        description: 'Black leather Sony over-ear headphones case.',
        location: BLR_MG,
        hoursAgo: 3,
      },
      found: {
        title: 'White Plastic Apple AirPods Case',
        category: 'Electronics',
        description: 'White plastic Apple headphones case.',
        location: BLR_MG,
        hoursAgo: 2,
      },
    });
    expect(match.overallScore).toBeLessThan(0.45);
    expect(match.conflictingEvidence.length).toBeGreaterThanOrEqual(3);
  });

  it('Case J: Two plausible candidates — stronger evidence ranks strictly first & no duplicate matches', async () => {
    const [pngA, pngB] = await Promise.all([makeSamplePng(20, 24, 34), makeSamplePng(24, 28, 38)]);
    const store = new LocalDataStore(':memory:');
    const media = createMediaStorage(testConfig, store);
    const { app } = createApp({
      config: testConfig,
      store,
      mediaStorage: media,
      gemini: makeFallbackGemini(),
    });

    const now = Date.now();

    // Candidate 1 (Stronger): Same coordinates, matching brand + material + color + photo
    await request(app)
      .post('/api/items')
      .field('type', 'FOUND')
      .field('title', 'Black Canvas JanSport Backpack')
      .field('category', 'Backpacks & Bags')
      .field('description', 'Black canvas JanSport backpack with red sticker and zipper pocket.')
      .field('location', JSON.stringify(BLR_MG))
      .field('locationDetail', 'Platform Gate B')
      .field('occurredAt', new Date(now - 1 * 3600_000).toISOString())
      .field('privateNotes', 'Initials MK-99 inside pocket')
      .attach('image', pngA, { filename: 'target.png', contentType: 'image/png' });

    // Candidate 2 (Weaker): Several km away, no brand, no photo, plausible post-loss timing
    await request(app)
      .post('/api/items')
      .field('type', 'FOUND')
      .field('title', 'Black Canvas Backpack')
      .field('category', 'Backpacks & Bags')
      .field('description', 'Plain black canvas backpack with zipper pocket found near transit stop.')
      .field('location', JSON.stringify(BLR_IND))
      .field('occurredAt', new Date(now - 2 * 3600_000).toISOString());

    const lostRes = await request(app)
      .post('/api/items')
      .field('type', 'LOST')
      .field('title', 'Black Canvas JanSport Backpack')
      .field('category', 'Backpacks & Bags')
      .field('description', 'Lost black canvas JanSport backpack with red sticker and zipper pocket.')
      .field('location', JSON.stringify(BLR_MG))
      .field('locationDetail', 'Platform Gate B')
      .field('occurredAt', new Date(now - 3 * 3600_000).toISOString())
      .attach('image', pngB, { filename: 'lost.png', contentType: 'image/png' });

    expect(lostRes.status).toBe(201);
    expect(lostRes.body.matches).toHaveLength(2);
    expect(lostRes.body.matches[0].foundItem.title).toBe('Black Canvas JanSport Backpack');
    expect(lostRes.body.matches[0].overallScore).toBeGreaterThan(
      lostRes.body.matches[1].overallScore,
    );
    expect(lostRes.body.matches[0].overallScore).toBeLessThanOrEqual(1);
    expect(lostRes.body.matches[0].overallScore).toBeGreaterThanOrEqual(0);

    const pairKeys = lostRes.body.matches.map(
      (m: { lostItemId: string; foundItemId: string }) => `${m.lostItemId}::${m.foundItemId}`,
    );
    expect(new Set(pairKeys).size).toBe(pairKeys.length);

    const topMatchId = lostRes.body.matches[0].id;
    const start = await request(app).post(`/api/matches/${topMatchId}/claim/start`).send({});
    expect(start.status).toBe(200);
    expect(JSON.stringify(start.body)).not.toContain('MK-99');

    const verify = await request(app)
      .post(`/api/matches/${topMatchId}/claim/submit`)
      .send({
        responses: [
          { questionId: 'q-1', answer: 'Initials MK-99 inside pocket' },
          { questionId: 'q-2', answer: 'Black canvas JanSport' },
          { questionId: 'q-3', answer: 'Platform Gate B' },
        ],
      });
    expect(verify.status).toBe(200);
    expect(verify.body.claim.verdict).toBe('AUTO_VERIFIED');
    const pin = verify.body.claim.handoverPin;
    expect(pin).toMatch(/^[A-Z0-9]{6}$/);

    const finderRes = await request(app).get(`/api/matches/${topMatchId}?role=FINDER`);
    expect(JSON.stringify(finderRes.body)).not.toContain(pin);
    expect(JSON.stringify(finderRes.body)).not.toContain('MK-99');

    const recover = await request(app)
      .post(`/api/claims/${verify.body.claim.id}/confirm-handover`)
      .send({ pin });
    expect(recover.status).toBe(200);
    expect(recover.body.claim.verdict).toBe('RECOVERED');

    const [runsRes, notifsRes, itemsRes] = await Promise.all([
      request(app).get('/api/agent-runs'),
      request(app).get('/api/notifications'),
      request(app).get('/api/items'),
    ]);
    for (const payload of [runsRes.body, notifsRes.body, itemsRes.body]) {
      const json = JSON.stringify(payload);
      expect(json).not.toContain('MK-99');
      expect(json).not.toContain(pin);
    }
  });

  it('Case K: Same-city + same-time unrelated items with zero shared visual traits stay capped and unpersisted', async () => {
    const { match, persistedMatches } = await runPair({
      lost: {
        title: 'Silver Steel Thermos Flask',
        category: 'Other Everyday Items',
        description: 'Brushed silver stainless insulated flask left near entrance.',
        location: BLR_MG,
        hoursAgo: 2,
      },
      found: {
        title: 'Blue Cotton Beach Towel',
        category: 'Other Everyday Items',
        description: 'Striped blue cotton towel folded on bench.',
        location: BLR_MG,
        hoursAgo: 1,
      },
    });
    expect(match.overallScore).toBeLessThanOrEqual(0.28);
    expect(match.confidenceTier).toBe('INSUFFICIENT_EVIDENCE');
    expect(
      match.conflictingEvidence.some((n) =>
        n.includes('Insufficient shared visual or descriptive item traits'),
      ),
    ).toBe(true);
    expect(persistedMatches).toHaveLength(0);
  });
});
