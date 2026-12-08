import request from 'supertest';
import { describe, expect, it } from 'vitest';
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
  gcsBucketName: '',
  storageMode: 'local',
  googleCloudProject: '',
  allowDemoSandboxReset: false,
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

describe('Controlled 10-Case Matching Accuracy Matrix (Cases A–J)', () => {
  const pngA = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02]);
  const pngB = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x03, 0x04]);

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
      campusZoneId: string;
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
      campusZoneId: string;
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
        campusZoneId: params.found.campusZoneId,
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
        campusZoneId: params.lost.campusZoneId,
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
    const { match, persistedMatches, visionMode } = await runPair({
      lost: {
        title: 'Black JanSport Canvas Backpack',
        category: 'Backpacks & Bags',
        description: 'Black canvas JanSport backpack with scratched buckle and front zipper pocket.',
        campusZoneId: 'science-block',
        locationDetail: '2nd floor study desk',
        hoursAgo: 3,
        image: pngA,
      },
      found: {
        title: 'JanSport Black Canvas Backpack',
        category: 'Backpacks & Bags',
        description: 'Found black canvas JanSport backpack with front zipper pocket and scratched buckle.',
        campusZoneId: 'science-block',
        locationDetail: '2nd floor CS desk',
        hoursAgo: 1,
        image: pngB,
      },
    });
    expect(visionMode).toBe('FALLBACK');
    expect(match.overallScore).toBeGreaterThanOrEqual(0.72);
    expect(match.confidenceTier).toBe('HIGH_EVIDENCE');
    expect(persistedMatches).toHaveLength(1);
    expect(match.supportingEvidence.length).toBeGreaterThan(0);
    // Word-boundary check: "scratched" must NOT extract color "red"
    expect(match.conflictingEvidence).toHaveLength(0);
  });

  it('Case B: Correct category, different item', async () => {
    const { match } = await runPair({
      lost: {
        title: 'Black JanSport Canvas Backpack',
        category: 'Backpacks & Bags',
        description: 'Black canvas JanSport backpack with laptop sleeve.',
        campusZoneId: 'science-block',
        hoursAgo: 4,
      },
      found: {
        title: 'Tan Leather Herschel Duffel Bag',
        category: 'Backpacks & Bags',
        description: 'Tan leather Herschel weekender duffel bag with brass clasps.',
        campusZoneId: 'science-block',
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
        description: 'Lost black leather wallet with student ID card.',
        campusZoneId: 'central-library',
        hoursAgo: 3,
      },
      found: {
        title: 'Black Canvas Backpack',
        category: 'Backpacks & Bags',
        description: 'Found black canvas backpack in library.',
        campusZoneId: 'central-library',
        hoursAgo: 1,
      },
    });
    expect(match.overallScore).toBeLessThanOrEqual(0.24);
    expect(match.confidenceTier).toBe('INSUFFICIENT_EVIDENCE');
    expect(persistedMatches).toHaveLength(0);
    expect(match.conflictingEvidence.some((e) => e.includes('Category mismatch'))).toBe(true);
  });

  it('Case D: Same category and brand, different distinctive features', async () => {
    const { match } = await runPair({
      lost: {
        title: 'Black Nike Backpack with Neon Patch',
        category: 'Backpacks & Bags',
        description: 'Black nylon Nike backpack with neon green patch and torn mesh pocket.',
        campusZoneId: 'student-union',
        hoursAgo: 3,
        image: pngA,
      },
      found: {
        title: 'Blue Nike Hard-Shell Backpack',
        category: 'Backpacks & Bags',
        description: 'Blue Nike gym backpack with reflective stripe and water bottle sleeve.',
        campusZoneId: 'student-union',
        hoursAgo: 2,
        image: pngB,
      },
    });
    expect(match.overallScore).toBeLessThan(0.65);
    expect(match.conflictingEvidence.some((e) => e.includes('Color divergence'))).toBe(true);
  });

  it('Case E: Strong visual similarity but implausible location (distant zones)', async () => {
    const { match } = await runPair({
      lost: {
        title: 'Black JanSport Canvas Backpack',
        category: 'Backpacks & Bags',
        description: 'Black canvas JanSport backpack with worn corners and front zipper pocket.',
        campusZoneId: 'main-gate',
        locationDetail: 'Security Gate Entry',
        hoursAgo: 3,
        image: pngA,
      },
      found: {
        title: 'Black JanSport Canvas Backpack',
        category: 'Backpacks & Bags',
        description: 'Black canvas JanSport backpack with worn corners and front zipper pocket.',
        campusZoneId: 'sports-complex',
        locationDetail: 'Gym Locker Room',
        hoursAgo: 1,
        image: pngB,
      },
    });
    expect(match.overallScore).toBeLessThanOrEqual(0.56);
    expect(match.confidenceTier).not.toBe('HIGH_EVIDENCE');
    expect(match.conflictingEvidence.some((e) => e.includes('Distant campus zones'))).toBe(true);
  });

  it('Case F: Strong visual similarity but implausible time (found 10h BEFORE lost)', async () => {
    const { match } = await runPair({
      lost: {
        title: 'Black JanSport Canvas Backpack',
        category: 'Backpacks & Bags',
        description: 'Black canvas JanSport backpack with worn corners and front zipper pocket.',
        campusZoneId: 'science-block',
        locationDetail: 'Lab 2',
        hoursAgo: 2,
        image: pngA,
      },
      found: {
        title: 'Black JanSport Canvas Backpack',
        category: 'Backpacks & Bags',
        description: 'Black canvas JanSport backpack with worn corners and front zipper pocket.',
        campusZoneId: 'science-block',
        locationDetail: 'Lab 2',
        hoursAgo: 12, // Found 10h BEFORE lost!
        image: pngB,
      },
    });
    expect(match.overallScore).toBeLessThanOrEqual(0.38);
    expect(match.confidenceTier).toBe('INSUFFICIENT_EVIDENCE');
    expect(match.conflictingEvidence.some((e) => e.includes('Temporal anomaly'))).toBe(true);
  });

  it('Case G: Missing image evidence never inflates confidence above full-evidence match', async () => {
    const withPhotos = await runPair({
      lost: {
        title: 'Silver Dell Laptop',
        category: 'Electronics',
        description: 'Silver aluminum Dell XPS laptop in sleeve.',
        campusZoneId: 'central-library',
        locationDetail: '3rd Floor',
        hoursAgo: 3,
        image: pngA,
      },
      found: {
        title: 'Silver Dell Laptop',
        category: 'Electronics',
        description: 'Silver aluminum Dell XPS laptop in sleeve.',
        campusZoneId: 'central-library',
        locationDetail: '3rd Floor',
        hoursAgo: 1,
        image: pngB,
      },
    });

    const missingEvidence = await runPair({
      lost: {
        title: 'Laptop',
        category: 'Electronics',
        description: 'Misplaced laptop somewhere on campus.',
        campusZoneId: 'central-library',
        hoursAgo: 3,
      },
      found: {
        title: 'Laptop',
        category: 'Electronics',
        description: 'Found laptop on desk.',
        campusZoneId: 'central-library',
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
        campusZoneId: 'auditorium',
        hoursAgo: 3,
      },
      found: {
        title: 'Silver Casio Digital Watch',
        category: 'Keys & Accessories',
        description: 'Silver metal Casio wristwatch with cracked clasp.',
        campusZoneId: 'sports-complex',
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
        campusZoneId: 'central-library',
        hoursAgo: 3,
      },
      found: {
        title: 'White Plastic Apple AirPods Case',
        category: 'Electronics',
        description: 'White plastic Apple headphones case.',
        campusZoneId: 'central-library',
        hoursAgo: 2,
      },
    });
    expect(match.overallScore).toBeLessThan(0.45);
    expect(match.conflictingEvidence.length).toBeGreaterThanOrEqual(3);
  });

  it('Case J: Two plausible candidates — stronger evidence ranks strictly first & no duplicate matches', async () => {
    const store = new LocalDataStore(':memory:');
    const media = createMediaStorage(testConfig, store);
    const { app } = createApp({
      config: testConfig,
      store,
      mediaStorage: media,
      gemini: makeFallbackGemini(),
    });

    const now = Date.now();

    // Candidate 1 (Stronger): Same zone, matching brand + material + color + photo
    await request(app)
      .post('/api/items')
      .field('type', 'FOUND')
      .field('title', 'Black Canvas JanSport Backpack')
      .field('category', 'Backpacks & Bags')
      .field('description', 'Black canvas JanSport backpack with red sticker and zipper pocket.')
      .field('campusZoneId', 'science-block')
      .field('locationDetail', '2nd Floor CS Lab')
      .field('occurredAt', new Date(now - 1 * 3600_000).toISOString())
      .field('privateNotes', 'Initials MK-99 inside pocket')
      .attach('image', pngA, { filename: 'target.png', contentType: 'image/png' });

    // Candidate 2 (Weaker): Adjacent zone, no brand, no photo, older
    await request(app)
      .post('/api/items')
      .field('type', 'FOUND')
      .field('title', 'Black Backpack')
      .field('category', 'Backpacks & Bags')
      .field('description', 'Plain black backpack found near study room.')
      .field('campusZoneId', 'central-library')
      .field('occurredAt', new Date(now - 24 * 3600_000).toISOString());

    const lostRes = await request(app)
      .post('/api/items')
      .field('type', 'LOST')
      .field('title', 'Black Canvas JanSport Backpack')
      .field('category', 'Backpacks & Bags')
      .field('description', 'Lost black canvas JanSport backpack with red sticker and zipper pocket.')
      .field('campusZoneId', 'science-block')
      .field('locationDetail', '2nd Floor CS Lab')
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

    // Ensure unique (lostItemId, foundItemId) pairs
    const pairKeys = lostRes.body.matches.map(
      (m: { lostItemId: string; foundItemId: string }) => `${m.lostItemId}::${m.foundItemId}`,
    );
    expect(new Set(pairKeys).size).toBe(pairKeys.length);

    // Complete full E2E verification -> PIN -> Recovery and verify zero vault/PIN leaks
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
          { questionId: 'q-3', answer: '2nd Floor CS Lab' },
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
});
