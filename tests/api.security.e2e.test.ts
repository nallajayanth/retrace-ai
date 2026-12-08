import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { GeoLocation } from '../shared/domain.js';
import { WorkflowOrchestrator } from '../server/agents/workflowOrchestrator.js';
import { createApp } from '../server/app.js';
import { AppConfig } from '../server/config/env.js';
import { DataStore, LocalDataStore } from '../server/repositories/dataStore.js';
import { GeminiAdapter } from '../server/services/geminiService.js';
import { createMediaStorage } from '../server/services/mediaStorage.js';

const baseConfig: AppConfig = {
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

function makeFallbackGemini(): GeminiAdapter {
  return {
    isConfigured: () => false,
    getVerifiedModels: async () => ({
      configured: false,
      textModel: null,
      embeddingModel: null,
      availableCount: 0,
      error: 'GEMINI_API_KEY is not configured',
    }),
    analyzeItem: async () => null,
    embedItem: async () => null,
    generateVerificationQuestions: async () => null,
    gradeClaimAnswers: async () => null,
  };
}

describe('API Integration, Security, State-Machine & Full E2E Demo Scenario', () => {
  it('runs the complete backpack + decoy E2E scenario using real deterministic fallback pipeline', async () => {
    const store = new LocalDataStore(':memory:');
    const mediaStorage = createMediaStorage(baseConfig, store);
    const { app } = createApp({
      config: baseConfig,
      store,
      mediaStorage,
      gemini: makeFallbackGemini(),
    });

    const resetRes = await request(app).post('/api/demo/reset');
    expect(resetRes.status).toBe(200);
    expect(resetRes.body.seededFoundCount).toBe(2);

    const itemsRes = await request(app).get('/api/items');
    expect(itemsRes.status).toBe(200);
    expect(itemsRes.body.items).toHaveLength(2);
    const rawItemsJson = JSON.stringify(itemsRes.body);
    expect(rawItemsJson).not.toContain('origami');
    expect(rawItemsJson).not.toContain('CS-2026');
    expect(rawItemsJson).not.toContain('microfiber');

    const seededMediaUrl = itemsRes.body.items[0].mediaUrl;
    const imgRes = await request(app).get(seededMediaUrl);
    expect(imgRes.status).toBe(200);
    expect(imgRes.headers['x-content-type-options']).toBe('nosniff');

    const lostRes = await request(app)
      .post('/api/items')
      .send({
        type: 'LOST',
        title: 'Black JanSport Canvas Backpack',
        category: 'Backpacks & Bags',
        description:
          'Misplaced my black canvas JanSport backpack while waiting near the charging bench on the station concourse. Slightly worn corners and small front pocket.',
        location: BLR_MG,
        locationDetail: 'Platform Concourse Charging Bench, Gate B',
        occurredAt: new Date(Date.now() - 3 * 3600 * 1000).toISOString(),
        reporterAlias: 'Maya (Commuter)',
        privateNotes: 'Silver USB-C charger + red origami crane keychain; CS-2026 under strap',
      });

    expect(lostRes.status).toBe(201);
    expect(lostRes.body.matches.length).toBe(2);
    expect(lostRes.body.matches[0].foundItem.title).toContain('JanSport');
    expect(lostRes.body.matches[1].foundItem.title).toContain('Nike');
    expect(lostRes.body.matches[0].overallScore).toBeGreaterThan(
      lostRes.body.matches[1].overallScore,
    );
    expect(lostRes.body.matches[0].supportingEvidence.length).toBeGreaterThan(0);
    expect(lostRes.body.matches[1].conflictingEvidence.length).toBeGreaterThan(0);

    const targetMatchId = lostRes.body.matches[0].id;
    const singleMatch = await request(app).get(`/api/matches/${targetMatchId}`);
    expect(singleMatch.status).toBe(200);
    expect(singleMatch.body.match.id).toBe(targetMatchId);
    const missingMatch = await request(app).get('/api/matches/match-does-not-exist');
    expect(missingMatch.status).toBe(404);

    const startRes = await request(app)
      .post(`/api/matches/${targetMatchId}/claim/start`)
      .send({ claimantAlias: 'Maya' });
    expect(startRes.status).toBe(200);
    expect(startRes.body.claim.questions).toHaveLength(3);
    expect(JSON.stringify(startRes.body)).not.toContain('expectedRubricHints');
    expect(JSON.stringify(startRes.body)).not.toContain('origami');

    const bypassAttempt = await request(app)
      .post(`/api/claims/${startRes.body.claim.id}/finder-decision`)
      .send({ approve: true });
    expect(bypassAttempt.status).toBe(409);

    const earlyHandover = await request(app)
      .post(`/api/claims/${startRes.body.claim.id}/confirm-handover`)
      .send({ pin: '123456' });
    expect(earlyHandover.status).toBe(400);

    const wrongClaim = await request(app)
      .post(`/api/matches/${targetMatchId}/claim/submit`)
      .send({
        responses: [
          { questionId: 'q-1', answer: 'green umbrella' },
          { questionId: 'q-2', answer: 'none' },
          { questionId: 'q-3', answer: 'cafeteria' },
        ],
      });
    expect(wrongClaim.status).toBe(200);
    expect(wrongClaim.body.claim.verdict).toBe('REJECTED');
    expect(wrongClaim.body.claim.handoverPin).toBeNull();

    const rightClaim = await request(app)
      .post(`/api/matches/${targetMatchId}/claim/submit`)
      .send({
        responses: [
          { questionId: 'q-1', answer: 'Silver USB-C laptop charger and red origami crane keychain' },
          { questionId: 'q-2', answer: 'Initials CS-2026 under left strap' },
          { questionId: 'q-3', answer: 'Platform Concourse Charging Bench Gate B' },
        ],
      });
    expect(rightClaim.status).toBe(200);
    expect(rightClaim.body.claim.verdict).toBe('AUTO_VERIFIED');
    const pin = rightClaim.body.claim.handoverPin;
    expect(pin).toMatch(/^[A-Z0-9]{6}$/);

    // Verify attempts audit trail recorded both submissions
    const attempts = await store.listVerificationAttempts(rightClaim.body.claim.id);
    expect(attempts).toHaveLength(2);
    expect(attempts[0].verdict).toBe('REJECTED');
    expect(attempts[1].verdict).toBe('AUTO_VERIFIED');

    const finderView = await request(app).get(`/api/matches/${targetMatchId}?role=FINDER`);
    expect(finderView.status).toBe(200);
    expect(finderView.body.match.claim.responses).toEqual([]);
    expect(finderView.body.match.claim.handoverPin).toBeNull();

    const badPinRes = await request(app)
      .post(`/api/claims/${rightClaim.body.claim.id}/confirm-handover`)
      .send({ pin: 'BADPIN' });
    expect(badPinRes.status).toBe(400);

    const goodPinRes = await request(app)
      .post(`/api/claims/${rightClaim.body.claim.id}/confirm-handover`)
      .send({ pin });
    expect(goodPinRes.status).toBe(200);
    expect(goodPinRes.body.claim.verdict).toBe('RECOVERED');

    const dupPinRes = await request(app)
      .post(`/api/claims/${rightClaim.body.claim.id}/confirm-handover`)
      .send({ pin });
    expect(dupPinRes.status).toBe(409);

    const [runsRes, notifRes] = await Promise.all([
      request(app).get('/api/agent-runs'),
      request(app).get('/api/notifications'),
    ]);
    expect(runsRes.status).toBe(200);
    expect(runsRes.body.runs.length).toBeGreaterThanOrEqual(7);
    expect(JSON.stringify(runsRes.body)).not.toContain('origami');
    expect(JSON.stringify(runsRes.body)).not.toContain('CS-2026');
    expect(JSON.stringify(runsRes.body)).not.toContain(pin);
    expect(notifRes.status).toBe(200);
    expect(notifRes.body.notifications.length).toBeGreaterThanOrEqual(4);
    expect(JSON.stringify(notifRes.body)).not.toContain(pin);

    const w = lostRes.body.matches[0].modalityBreakdown.weightsUsed;
    const weightPctSum =
      Math.round(w.visualEmbedding * 100) +
      Math.round(w.attributeMatch * 100) +
      Math.round(w.locationProximity * 100) +
      Math.round(w.temporalPlausibility * 100);
    expect(weightPctSum).toBe(100);

    const secondReset = await request(app).post('/api/demo/reset');
    expect(secondReset.status).toBe(200);
    expect(secondReset.body.resetScope).toBe('full-sandbox');
    const [postItems, postMatches, postNotifs, postRuns] = await Promise.all([
      request(app).get('/api/items'),
      request(app).get('/api/matches'),
      request(app).get('/api/notifications'),
      request(app).get('/api/agent-runs'),
    ]);
    expect(postItems.body.items).toHaveLength(2);
    expect(postMatches.body.matches).toHaveLength(0);
    expect(postNotifs.body.notifications).toHaveLength(0);
    expect(postRuns.body.runs).toHaveLength(8);
    expect(
      postRuns.body.runs.some((r: { decision: string }) => r.decision === 'ITEM_RECOVERED'),
    ).toBe(false);
  });

  it('prevents unauthorized recovery on wrong claimant and enforces attempt cap + concurrency safety', async () => {
    const store = new LocalDataStore(':memory:');
    const mediaStorage = createMediaStorage(baseConfig, store);
    const { app } = createApp({
      config: baseConfig,
      store,
      mediaStorage,
      gemini: makeFallbackGemini(),
    });

    await request(app).post('/api/demo/reset');
    const lost = await request(app)
      .post('/api/items')
      .send({
        type: 'LOST',
        title: 'Black JanSport Backpack',
        category: 'Backpacks & Bags',
        description: 'Lost my black canvas backpack near MG Road metro station',
        location: BLR_MG,
        occurredAt: new Date(Date.now() - 3600_000).toISOString(),
      });
    const matchId = lost.body.matches[0].id;
    await request(app).post(`/api/matches/${matchId}/claim/start`).send({});

    const badPayload = {
      responses: [
        { questionId: 'q-1', answer: 'guess' },
        { questionId: 'q-2', answer: 'guess' },
        { questionId: 'q-3', answer: 'guess' },
      ],
    };
    const [r1, r2, r3] = await Promise.all([
      request(app).post(`/api/matches/${matchId}/claim/submit`).send(badPayload),
      request(app).post(`/api/matches/${matchId}/claim/submit`).send(badPayload),
      request(app).post(`/api/matches/${matchId}/claim/submit`).send(badPayload),
    ]);

    const statuses = [r1.status, r2.status, r3.status].sort();
    expect(statuses).toEqual([200, 200, 429]);

    const restartRes = await request(app).post(`/api/matches/${matchId}/claim/start`).send({});
    expect(restartRes.status).toBe(429);
  });

  it('supports borderline PENDING_FINDER_REVIEW flow without exposing raw answers', async () => {
    const store = new LocalDataStore(':memory:');
    const mediaStorage = createMediaStorage(baseConfig, store);
    const borderlineGemini: GeminiAdapter = {
      ...makeFallbackGemini(),
      isConfigured: () => true,
      generateVerificationQuestions: async () => ({
        questions: [
          { id: 'q-1', prompt: 'Q1', traitType: 'CONCEALED_DETAIL', expectedDetail: 'item A' },
          { id: 'q-2', prompt: 'Q2', traitType: 'VISUAL_SUBTLE', expectedDetail: 'item B' },
          { id: 'q-3', prompt: 'Q3', traitType: 'CONTEXTUAL', expectedDetail: 'item C' },
        ],
        modelUsed: 'mock-ai',
      }),
      gradeClaimAnswers: async () => ({
        perQuestionScores: [
          { questionId: 'q-1', score: 0.8, feedback: 'pass' },
          { questionId: 'q-2', score: 0.6, feedback: 'partial' },
          { questionId: 'q-3', score: 0.5, feedback: 'partial' },
        ],
        injectionDetected: false,
        overallRationale: 'Borderline score',
        modelUsed: 'mock-ai',
      }),
    };

    const { app } = createApp({
      config: baseConfig,
      store,
      mediaStorage,
      gemini: borderlineGemini,
    });

    await request(app).post('/api/demo/reset');
    const lost = await request(app)
      .post('/api/items')
      .send({
        type: 'LOST',
        title: 'Black JanSport Backpack',
        category: 'Backpacks & Bags',
        description: 'Lost black canvas backpack at MG Road Metro',
        location: BLR_MG,
        occurredAt: new Date(Date.now() - 3600_000).toISOString(),
      });
    const matchId = lost.body.matches[0].id;
    await request(app).post(`/api/matches/${matchId}/claim/start`).send({});
    const sub = await request(app)
      .post(`/api/matches/${matchId}/claim/submit`)
      .send({
        responses: [
          { questionId: 'q-1', answer: 'secret one' },
          { questionId: 'q-2', answer: 'secret two' },
          { questionId: 'q-3', answer: 'secret three' },
        ],
      });

    expect(sub.status).toBe(200);
    expect(sub.body.claim.verdict).toBe('PENDING_FINDER_REVIEW');

    const approveRes = await request(app)
      .post(`/api/claims/${sub.body.claim.id}/finder-decision`)
      .send({ approve: true });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.claim.verdict).toBe('AUTO_VERIFIED');
    expect(approveRes.body.claim.handoverPin).toBeNull();

    const ownerView = await request(app).get(`/api/matches/${matchId}?role=OWNER`);
    const pin = ownerView.body.match.claim.handoverPin;
    expect(pin).toMatch(/^[A-Z0-9]{6}$/);

    const confirmRes = await request(app)
      .post(`/api/claims/${sub.body.claim.id}/confirm-handover`)
      .send({ pin });
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.claim.verdict).toBe('RECOVERED');
  });

  it('validates inputs, file uploads, media bounds, health 503 degradation, and local persistence across restart', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'retrace-persist-'));
    const storeFile = path.join(tmpDir, 'store.json');

    try {
      const store1 = new LocalDataStore(storeFile);
      const media1 = createMediaStorage(baseConfig, store1);
      const { app: app1 } = createApp({
        config: baseConfig,
        store: store1,
        mediaStorage: media1,
        gemini: makeFallbackGemini(),
      });

      const futureRes = await request(app1)
        .post('/api/items')
        .send({
          type: 'LOST',
          title: 'Future Item',
          category: 'Electronics',
          description: 'Testing future timestamp validation guard',
          location: BLR_MG,
          occurredAt: new Date(Date.now() + 72 * 3600 * 1000).toISOString(),
        });
      expect(futureRes.status).toBe(400);

      const badMediaId = await request(app1).get('/api/media/!!');
      expect(badMediaId.status).toBe(400);
      const missingMedia = await request(app1).get('/api/media/media-missing123');
      expect(missingMedia.status).toBe(404);

      const samplePng = await sharp({
        create: { width: 10, height: 10, channels: 3, background: { r: 200, g: 200, b: 210 } },
      })
        .png()
        .toBuffer();

      const created = await request(app1)
        .post('/api/items')
        .field('type', 'FOUND')
        .field('title', 'Silver Sony Headphones')
        .field('category', 'Electronics')
        .field('description', 'Silver over-ear Sony headphones left on transit bench')
        .field('location', JSON.stringify(BLR_MG))
        .field('occurredAt', new Date().toISOString())
        .attach('image', samplePng, { filename: 'hp.png', contentType: 'image/png' });
      expect(created.status).toBe(201);
      const savedId = created.body.item.id;
      const savedMediaUrl = created.body.item.mediaUrl;

      const store2 = new LocalDataStore(storeFile);
      const media2 = createMediaStorage(baseConfig, store2);
      const { app: app2 } = createApp({
        config: baseConfig,
        store: store2,
        mediaStorage: media2,
        gemini: makeFallbackGemini(),
      });

      const reloadedItems = await request(app2).get('/api/items');
      expect(reloadedItems.body.items.some((i: { id: string }) => i.id === savedId)).toBe(true);
      const reloadedMedia = await request(app2).get(savedMediaUrl);
      expect(reloadedMedia.status).toBe(200);
      const meta = await sharp(reloadedMedia.body).metadata();
      expect(meta.format).toBe('png');
      expect(meta.width).toBe(10);

      const failingStore: DataStore = {
        ...store2,
        backendName: 'supabase',
        checkConnectivity: async () => false,
      };
      const { app: degradedApp } = createApp({
        config: baseConfig,
        store: failingStore,
        mediaStorage: media2,
        gemini: makeFallbackGemini(),
      });
      const degradedHealth = await request(degradedApp).get('/api/health');
      expect(degradedHealth.status).toBe(503);
      expect(degradedHealth.body.status).toBe('degraded');
      expect(degradedHealth.body.databaseConnected).toBe(false);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('mark notification read and ensures WorkflowOrchestrator exports cleanly', async () => {
    const store = new LocalDataStore(':memory:');
    const media = createMediaStorage(baseConfig, store);
    const orchestrator = new WorkflowOrchestrator(store, media, makeFallbackGemini());
    expect(orchestrator).toBeDefined();

    const { app } = createApp({
      config: baseConfig,
      store,
      mediaStorage: media,
      gemini: makeFallbackGemini(),
    });

    await request(app).post('/api/demo/reset');
    await request(app)
      .post('/api/items')
      .send({
        type: 'LOST',
        title: 'Black JanSport Backpack',
        category: 'Backpacks & Bags',
        description: 'Lost black canvas JanSport backpack near MG Road Metro',
        location: BLR_MG,
        occurredAt: new Date(Date.now() - 3600_000).toISOString(),
      });

    const notifs = await request(app).get('/api/notifications?role=OWNER');
    expect(notifs.body.notifications.length).toBeGreaterThanOrEqual(1);
    const id = notifs.body.notifications[0].id;
    const readRes = await request(app).post(`/api/notifications/${id}/read`);
    expect(readRes.status).toBe(200);
  });

  it('disables demo reset in production by default and preserves real records when allowDemoSandboxReset is enabled', async () => {
    const inner = new LocalDataStore(':memory:');
    const prodLikeStore: DataStore = {
      ...inner,
      backendName: 'supabase',
      checkConnectivity: () => inner.checkConnectivity(),
      saveItem: (i) => inner.saveItem(i),
      getItem: (id) => inner.getItem(id),
      listItems: () => inner.listItems(),
      updateItemStatus: (id, s) => inner.updateItemStatus(id, s),
      searchNearbyItems: (p) => inner.searchNearbyItems(p),
      saveVault: (v) => inner.saveVault(v),
      getVault: (id) => inner.getVault(id),
      saveMatch: (m) => inner.saveMatch(m),
      getMatch: (id) => inner.getMatch(id),
      listMatches: () => inner.listMatches(),
      updateMatchStatus: (id, s) => inner.updateMatchStatus(id, s),
      saveClaim: (c) => inner.saveClaim(c),
      getClaim: (id) => inner.getClaim(id),
      getClaimByMatchId: (id) => inner.getClaimByMatchId(id),
      listClaims: () => inner.listClaims(),
      saveVerificationAttempt: (a) => inner.saveVerificationAttempt(a),
      listVerificationAttempts: (id) => inner.listVerificationAttempts(id),
      saveAgentRun: (r) => inner.saveAgentRun(r),
      listAgentRuns: (l) => inner.listAgentRuns(l),
      saveNotification: (n) => inner.saveNotification(n),
      listNotifications: (l) => inner.listNotifications(l),
      markNotificationRead: (id) => inner.markNotificationRead(id),
      saveMediaRecord: (m) => inner.saveMediaRecord(m),
      getMediaRecord: (id) => inner.getMediaRecord(id),
      clearDemoSeedData: () => inner.clearDemoSeedData(),
      clearAll: () => inner.clearAll(),
    };

    const media = createMediaStorage(baseConfig, prodLikeStore);
    const { app: strictProdApp } = createApp({
      config: { ...baseConfig, nodeEnv: 'production', allowDemoSandboxReset: false },
      store: prodLikeStore,
      mediaStorage: media,
      gemini: makeFallbackGemini(),
    });

    const lockedReset = await request(strictProdApp).post('/api/demo/reset');
    expect(lockedReset.status).toBe(403);

    const { app: guardedDemoApp } = createApp({
      config: { ...baseConfig, nodeEnv: 'production', allowDemoSandboxReset: true },
      store: prodLikeStore,
      mediaStorage: media,
      gemini: makeFallbackGemini(),
    });

    const realReport = await request(guardedDemoApp)
      .post('/api/items')
      .send({
        type: 'LOST',
        title: 'Real User Silver Keys',
        category: 'Keys & Accessories',
        description: 'Lost apartment keys with brass fob near MG Road',
        location: BLR_MG,
        occurredAt: new Date(Date.now() - 3600_000).toISOString(),
        isDemoSession: false,
      });
    expect(realReport.status).toBe(201);

    const demoReport = await request(guardedDemoApp)
      .post('/api/items')
      .send({
        type: 'LOST',
        title: 'Guided Demo Backpack',
        category: 'Backpacks & Bags',
        description: 'Demo backpack report',
        location: BLR_MG,
        occurredAt: new Date(Date.now() - 3600_000).toISOString(),
        isDemoSession: true,
      });
    expect(demoReport.status).toBe(201);

    const resetRes = await request(guardedDemoApp).post('/api/demo/reset');
    expect(resetRes.status).toBe(200);
    expect(resetRes.body.resetScope).toBe('demo-records-only');

    const itemsAfter = await request(guardedDemoApp).get('/api/items');
    const titles = itemsAfter.body.items.map((i: { title: string }) => i.title);
    expect(titles).toContain('Real User Silver Keys');
    expect(titles).not.toContain('Guided Demo Backpack');
    expect(itemsAfter.body.items).toHaveLength(3);
  });
});
