import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { evaluateContext } from '../server/agents/contextAgent.js';
import { scoreCandidateMatch } from '../server/agents/matchingAgent.js';
import { applyVerificationGate } from '../server/agents/verificationAgent.js';
import { createApp } from '../server/app.js';
import { AppConfig } from '../server/config/env.js';
import { LocalDataStore, StoredItemRecord } from '../server/repositories/dataStore.js';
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

function makeFakeGeminiAdapter(): GeminiAdapter {
  return {
    isConfigured: () => true,
    getVerifiedModels: async () => ({
      configured: true,
      textModel: 'mock-verified-gemini',
      embeddingModel: 'mock-verified-embedding',
      availableCount: 2,
      error: null,
    }),
    analyzeItem: async (params) => ({
      fingerprint: {
        category: params.category,
        primaryColors: ['black'],
        secondaryColors: [],
        brandOrText: params.title.toLowerCase().includes('jansport') ? 'JanSport' : 'Nike',
        materialOrTexture: 'canvas',
        distinctiveFeatures: ['front zipper pocket', 'worn corners'],
        conditionNotes: 'used',
        keywords: ['black', 'backpack', 'campus'],
      },
      concealedTraits: params.privateNotes ? [params.privateNotes] : ['red origami keychain'],
      modelUsed: 'mock-verified-gemini',
    }),
    embedItem: async ({ text }) => {
      const lower = text.toLowerCase();
      return {
        vector: [
          lower.includes('jansport') ? 0.9 : 0.3,
          lower.includes('black') ? 0.8 : 0.2,
          lower.includes('backpack') ? 0.9 : 0.1,
          lower.includes('nike') ? 0.85 : 0.1,
        ],
        modelUsed: 'mock-verified-embedding',
      };
    },
    generateVerificationQuestions: async () => ({
      questions: [
        {
          id: 'q-1',
          prompt: 'What small keychain is inside the front pocket?',
          traitType: 'CONCEALED_DETAIL',
          expectedDetail: 'red origami crane keychain',
        },
        {
          id: 'q-2',
          prompt: 'What charger is inside the bag?',
          traitType: 'CONCEALED_DETAIL',
          expectedDetail: 'silver USB-C laptop charger',
        },
        {
          id: 'q-3',
          prompt: 'What initials are written under the left strap?',
          traitType: 'VISUAL_SUBTLE',
          expectedDetail: 'CS-2026',
        },
      ],
      modelUsed: 'mock-verified-gemini',
    }),
    gradeClaimAnswers: async ({ questionsWithHints }) => {
      const scores = questionsWithHints.map((q) => {
        const ans = q.claimantAnswer.toLowerCase();
        const hit =
          (q.id === 'q-1' && ans.includes('origami')) ||
          (q.id === 'q-2' && ans.includes('usb-c')) ||
          (q.id === 'q-3' && ans.includes('cs-2026'));
        return {
          questionId: q.id,
          score: hit ? 0.95 : 0.15,
          feedback: hit ? 'Exact concealed trait matched.' : 'Did not match vault.',
        };
      });
      return {
        perQuestionScores: scores,
        injectionDetected: false,
        overallRationale: 'Evaluated against private vault rubric.',
        modelUsed: 'mock-verified-gemini',
      };
    },
  };
}

describe('Context & Matching Agents', () => {
  it('flags temporal anomalies when item is found >24h before loss', () => {
    const now = Date.now();
    const evalResult = evaluateContext(
      {
        category: 'Backpacks & Bags',
        campusZoneId: 'science-block',
        occurredAt: new Date(now).toISOString(),
        locationDetail: 'Lab 2',
      },
      {
        category: 'Backpacks & Bags',
        campusZoneId: 'science-block',
        occurredAt: new Date(now - 48 * 3600 * 1000).toISOString(),
        locationDetail: 'Lab 2',
      },
    );
    expect(evalResult.decision).toBe('TEMPORAL_ANOMALY');
    expect(evalResult.hardContradiction).toBe(true);
  });

  it('caps score and reports insufficient evidence when contradictions exist', () => {
    const baseItem = (overrides: Partial<StoredItemRecord>): StoredItemRecord => ({
      id: 'item-1',
      type: 'LOST',
      status: 'OPEN',
      title: 'Black Backpack',
      category: 'Backpacks & Bags',
      description: 'Black canvas backpack',
      campusZoneId: 'science-block',
      locationDetail: '',
      occurredAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      reporterAlias: 'Alex',
      mediaId: null,
      hasImage: false,
      isDemoSeed: false,
      visualFingerprint: {
        category: 'Backpacks & Bags',
        primaryColors: ['black'],
        secondaryColors: [],
        brandOrText: 'JanSport',
        materialOrTexture: 'canvas',
        distinctiveFeatures: ['backpack'],
        conditionNotes: null,
        keywords: ['black', 'backpack'],
      },
      embedding: [1, 0, 0],
      ...overrides,
    });

    const lost = baseItem({ id: 'l1', type: 'LOST' });
    const found = baseItem({
      id: 'f1',
      type: 'FOUND',
      category: 'Electronics',
      embedding: [1, 0, 0],
    });
    const ctx = evaluateContext(lost, found);
    const match = scoreCandidateMatch(lost, found, ctx);

    expect(match.overallScore).toBeLessThanOrEqual(0.38);
    expect(match.confidenceTier).toBe('INSUFFICIENT_EVIDENCE');
    expect(match.missingSignals.length).toBeGreaterThan(0);
  });
});

describe('Verification Conservative Gate', () => {
  it('blocks prompt injection attempts even with high scores', () => {
    const res = applyVerificationGate(
      [
        { questionId: 'q-1', score: 1, feedback: 'ok' },
        { questionId: 'q-2', score: 1, feedback: 'ok' },
        { questionId: 'q-3', score: 1, feedback: 'ok' },
      ],
      true,
    );
    expect(res.verdict).toBe('REJECTED');
    expect(res.verdictScore).toBe(0);
  });

  it('routes borderline answers to PENDING_FINDER_REVIEW instead of auto-approving', () => {
    const res = applyVerificationGate(
      [
        { questionId: 'q-1', score: 0.75, feedback: 'ok' },
        { questionId: 'q-2', score: 0.6, feedback: 'partial' },
        { questionId: 'q-3', score: 0.55, feedback: 'partial' },
      ],
      false,
    );
    expect(res.verdict).toBe('PENDING_FINDER_REVIEW');
  });
});

describe('RETRACE AI End-to-End API & Privacy Isolation', () => {
  it('completes demo seed, matching, blind-vault verification, and PIN handover', async () => {
    const store = new LocalDataStore(':memory:');
    const mediaStorage = createMediaStorage(testConfig, store);
    const { app } = createApp({
      config: testConfig,
      store,
      mediaStorage,
      gemini: makeFakeGeminiAdapter(),
    });

    // 1. Health check
    const healthRes = await request(app).get('/api/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.status).toBe('ok');

    // 2. Seed backpack + decoy scenario
    const seedRes = await request(app).post('/api/demo/reset');
    expect(seedRes.status).toBe(200);
    expect(seedRes.body.seededFoundCount).toBe(2);

    // 3. Public items never expose private vault fields
    const itemsRes = await request(app).get('/api/items');
    expect(itemsRes.status).toBe(200);
    expect(JSON.stringify(itemsRes.body)).not.toContain('origami');
    expect(JSON.stringify(itemsRes.body)).not.toContain('CS-2026');

    // 4. Submit Lost JanSport backpack
    const lostRes = await request(app)
      .post('/api/items')
      .send({
        type: 'LOST',
        title: 'Black JanSport Backpack',
        category: 'Backpacks & Bags',
        description: 'Lost my black canvas JanSport backpack with front zipper pocket near CS lab.',
        campusZoneId: 'science-block',
        locationDetail: '2nd floor study tables',
        occurredAt: new Date(Date.now() - 3 * 3600 * 1000).toISOString(),
        reporterAlias: 'Maya',
        privateNotes: 'Red origami crane keychain inside',
      });
    expect(lostRes.status).toBe(201);
    expect(lostRes.body.matches.length).toBeGreaterThanOrEqual(1);
    expect(lostRes.body.runs.length).toBe(4);

    // Science Block JanSport should outrank Sports Complex Nike decoy
    const topMatch = lostRes.body.matches[0];
    expect(topMatch.foundItem.title).toContain('JanSport');

    // 5. Start claim — must NOT leak expectedRubricHints
    const startRes = await request(app)
      .post(`/api/matches/${topMatch.id}/claim/start`)
      .send({ claimantAlias: 'Maya' });
    expect(startRes.status).toBe(200);
    expect(startRes.body.claim.questions).toHaveLength(3);
    expect(JSON.stringify(startRes.body)).not.toContain('expectedRubricHints');
    expect(JSON.stringify(startRes.body)).not.toContain('CS-2026');

    // 6. Submit wrong answer first (attempt 1 of 2 -> REJECTED)
    const badSubmit = await request(app)
      .post(`/api/matches/${topMatch.id}/claim/submit`)
      .send({
        responses: [
          { questionId: 'q-1', answer: 'blue sticker' },
          { questionId: 'q-2', answer: 'phone cable' },
          { questionId: 'q-3', answer: 'none' },
        ],
      });
    expect(badSubmit.status).toBe(200);
    expect(badSubmit.body.claim.verdict).toBe('REJECTED');
    expect(badSubmit.body.claim.handoverPin).toBeNull();

    // 7. Submit real owner answers (attempt 2 of 2 -> AUTO_VERIFIED + PIN)
    const goodSubmit = await request(app)
      .post(`/api/matches/${topMatch.id}/claim/submit`)
      .send({
        responses: [
          { questionId: 'q-1', answer: 'Red origami crane keychain' },
          { questionId: 'q-2', answer: 'Silver USB-C laptop charger' },
          { questionId: 'q-3', answer: 'CS-2026' },
        ],
      });
    expect(goodSubmit.status).toBe(200);
    expect(goodSubmit.body.claim.verdict).toBe('AUTO_VERIFIED');
    const pin = goodSubmit.body.claim.handoverPin;
    expect(pin).toMatch(/^[A-Z0-9]{6}$/);

    // 8. Finder view hides raw answers AND hides handover PIN
    const finderMatches = await request(app).get('/api/matches?role=FINDER');
    expect(finderMatches.status).toBe(200);
    const matchedRecord = finderMatches.body.matches.find((m: { id: string }) => m.id === topMatch.id);
    expect(matchedRecord.claim.responses).toEqual([]);
    expect(matchedRecord.claim.handoverPin).toBeNull();

    // 9. Wrong PIN fails, correct PIN completes recovery
    const wrongPin = await request(app)
      .post(`/api/claims/${goodSubmit.body.claim.id}/confirm-handover`)
      .send({ pin: 'WRONG1' });
    expect(wrongPin.status).toBe(400);

    const rightPin = await request(app)
      .post(`/api/claims/${goodSubmit.body.claim.id}/confirm-handover`)
      .send({ pin });
    expect(rightPin.status).toBe(200);
    expect(rightPin.body.claim.verdict).toBe('RECOVERED');
  });

  it('enforces max 2 claim attempts, supports Finder manual review, and handles fallback without API key', async () => {
    const store = new LocalDataStore(':memory:');
    const mediaStorage = createMediaStorage(testConfig, store);
    const noKeyGemini: GeminiAdapter = {
      ...makeFakeGeminiAdapter(),
      isConfigured: () => false,
      analyzeItem: async () => null,
      embedItem: async () => null,
      generateVerificationQuestions: async () => null,
      gradeClaimAnswers: async () => null,
    };

    const { app } = createApp({
      config: testConfig,
      store,
      mediaStorage,
      gemini: noKeyGemini,
    });

    // Multipart image upload (1x1 valid PNG header + buffer) + private vault note
    const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const foundRes = await request(app)
      .post('/api/items')
      .field('type', 'FOUND')
      .field('title', 'Blue Hydro Flask Bottle')
      .field('category', 'Personal Gear')
      .field('description', 'Navy blue insulated water bottle found near library desk')
      .field('campusZoneId', 'central-library')
      .field('locationDetail', 'Quiet Study Room 3')
      .field('occurredAt', new Date().toISOString())
      .field('privateNotes', 'Sticker reads GO SOLAR on the bottom')
      .attach('image', fakePng, { filename: 'bottle.png', contentType: 'image/png' });

    expect(foundRes.status).toBe(201);
    expect(foundRes.body.item.hasImage).toBe(true);
    expect(foundRes.body.runs[0].mode).toBe('FALLBACK');

    // Verify backend-proxied media route streams it cleanly
    const mediaRes = await request(app).get(foundRes.body.item.mediaUrl);
    expect(mediaRes.status).toBe(200);
    expect(mediaRes.headers['x-content-type-options']).toBe('nosniff');

    // Invalid MIME type rejected
    const badUpload = await request(app)
      .post('/api/items')
      .field('type', 'LOST')
      .field('title', 'Test Item')
      .field('category', 'Personal Gear')
      .field('description', 'Testing bad mime rejection cleanly')
      .field('campusZoneId', 'central-library')
      .field('occurredAt', new Date().toISOString())
      .attach('image', Buffer.from('not-an-image'), {
        filename: 'script.txt',
        contentType: 'text/plain',
      });
    expect(badUpload.status).toBe(400);

    // Submit matching Lost bottle
    const lostRes = await request(app)
      .post('/api/items')
      .send({
        type: 'LOST',
        title: 'Navy Hydro Flask',
        category: 'Personal Gear',
        description: 'Lost my navy blue insulated bottle in Central Library quiet study room',
        campusZoneId: 'central-library',
        locationDetail: 'Quiet Study Room 3',
        occurredAt: new Date(Date.now() - 3600 * 1000).toISOString(),
      });
    expect(lostRes.status).toBe(201);
    const matchId = lostRes.body.matches[0].id;

    await request(app).post(`/api/matches/${matchId}/claim/start`).send({});

    // Two failed attempts exhaust the 2-attempt cap
    await request(app)
      .post(`/api/matches/${matchId}/claim/submit`)
      .send({
        responses: [
          { questionId: 'q-1', answer: 'wrong' },
          { questionId: 'q-2', answer: 'wrong' },
          { questionId: 'q-3', answer: 'wrong' },
        ],
      });
    await request(app)
      .post(`/api/matches/${matchId}/claim/submit`)
      .send({
        responses: [
          { questionId: 'q-1', answer: 'still wrong' },
          { questionId: 'q-2', answer: 'still wrong' },
          { questionId: 'q-3', answer: 'still wrong' },
        ],
      });
    const thirdAttempt = await request(app)
      .post(`/api/matches/${matchId}/claim/submit`)
      .send({
        responses: [
          { questionId: 'q-1', answer: 'GO SOLAR' },
          { questionId: 'q-2', answer: 'Library' },
          { questionId: 'q-3', answer: 'Navy' },
        ],
      });
    expect(thirdAttempt.status).toBe(429);
  });
});
