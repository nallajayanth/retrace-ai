import fs from 'node:fs';
import path from 'node:path';
import express, { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import multer from 'multer';
import { z } from 'zod';
import { CreateItemInputSchema, ITEM_CATEGORIES, ItemTypeSchema } from '../shared/domain.js';
import { WorkflowOrchestrator } from './agents/workflowOrchestrator.js';
import { AppConfig } from './config/env.js';
import { DataStore } from './repositories/dataStore.js';
import { ensureDemoSeededIfEmpty, seedGlobalDemoScenario } from './services/demoSeed.js';
import {
  GeminiAdapter,
  toPublicClaimDTO,
  toPublicItemDTO,
} from './services/geminiService.js';
import { createGeocodingService, GeocodingService } from './services/geocodingService.js';
import {
  ALLOWED_UPLOAD_MIME_TYPES,
  MAX_IMAGE_BYTES,
  MediaStorage,
} from './services/mediaStorage.js';

export interface AppDependencies {
  config: AppConfig;
  store: DataStore;
  mediaStorage: MediaStorage;
  gemini: GeminiAdapter;
  geocoding?: GeocodingService;
}

const ClaimStartSchema = z.object({
  claimantAlias: z.string().trim().min(2).max(40).optional().default('Claimant'),
});

const ClaimSubmitSchema = z.object({
  responses: z
    .array(
      z.object({
        questionId: z.string().min(1),
        answer: z.string().trim().min(1, 'Answer cannot be empty').max(400),
      }),
    )
    .min(1)
    .max(5),
});

const FinderDecisionSchema = z.object({
  approve: z.boolean(),
});

const HandoverConfirmSchema = z.object({
  pin: z.string().trim().min(4).max(12),
});

const NearbyQuerySchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  radiusKm: z.coerce.number().min(0.1).max(20000).optional().default(50),
  type: ItemTypeSchema.optional(),
  category: z.enum(ITEM_CATEGORIES).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional().default(60),
});

const SignedOriginalSchema = z.object({
  claimId: z.string().min(4),
  pin: z.string().trim().min(4).max(12),
});

function normalizeItemPayload(body: Record<string, unknown>) {
  if (!body || typeof body !== 'object') return body;
  if (body.location === undefined && (body.latitude !== undefined || body.longitude !== undefined)) {
    return {
      ...body,
      location: {
        latitude: body.latitude,
        longitude: body.longitude,
        formattedAddress: body.formattedAddress ?? '',
        city: body.city ?? '',
        country: body.country ?? '',
        placeId: body.placeId ?? null,
      },
    };
  }
  return body;
}

export function createApp(deps: AppDependencies) {
  const { config, store, mediaStorage, gemini } = deps;
  const geocoding = deps.geocoding ?? createGeocodingService(config);
  const orchestrator = new WorkflowOrchestrator(store, mediaStorage, gemini);

  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: [
            "'self'",
            'data:',
            'blob:',
            'https://tile.openstreetmap.org',
            'https://*.tile.openstreetmap.org',
            'https://server.arcgisonline.com',
            'https://*.supabase.co',
          ],
          connectSrc: ["'self'", 'https://*.supabase.co'],
        },
      },
    }),
  );

  app.use(express.json({ limit: '1mb' }));

  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
  });

  const claimLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many verification attempts. Please wait before trying again.' },
  });

  app.use('/api', apiLimiter);

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_IMAGE_BYTES },
    fileFilter: (_req, file, cb) => {
      if (ALLOWED_UPLOAD_MIME_TYPES.has(file.mimetype)) {
        cb(null, true);
      } else {
        cb(new Error('Only JPEG, PNG, or WebP images up to 5 MB are allowed.'));
      }
    },
  });

  app.get('/api/health', async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const [dbOk, storageOk, geminiModels] = await Promise.all([
        store.checkConnectivity(),
        mediaStorage.checkConnectivity(),
        gemini.getVerifiedModels(),
      ]);

      const demoSandboxMode =
        config.nodeEnv !== 'production' || config.allowDemoSandboxReset;

      const healthy = dbOk && storageOk;
      res.status(healthy ? 200 : 503).json({
        status: healthy ? 'ok' : 'degraded',
        service: 'retrace-ai',
        storageBackend: store.backendName,
        mediaBackend: mediaStorage.backendName,
        databaseConnected: dbOk,
        storageConnected: storageOk,
        mapProvider: config.mapProvider,
        demoSandboxMode,
        gemini: geminiModels,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/geocode', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const q = String(req.query.q ?? '').trim();
      if (q.length < 2) {
        res.json({ suggestions: [] });
        return;
      }
      const limit = Math.min(8, Math.max(1, Number(req.query.limit ?? 6) || 6));
      const suggestions = await geocoding.search(q, limit);
      res.json({ suggestions, provider: geocoding.providerName });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/geocode/reverse', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const lat = Number(req.query.lat);
      const lng = Number(req.query.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        res.status(400).json({ error: 'Valid lat and lng query parameters are required' });
        return;
      }
      const suggestion = await geocoding.reverse(lat, lng);
      res.json({
        suggestion: suggestion ?? {
          placeId: `coords:${lat.toFixed(5)},${lng.toFixed(5)}`,
          formattedAddress: `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
          city: '',
          country: '',
          latitude: Number(lat.toFixed(6)),
          longitude: Number(lng.toFixed(6)),
        },
        provider: geocoding.providerName,
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/items', async (req: Request, res: Response, next: NextFunction) => {
    try {
      await ensureDemoSeededIfEmpty(store, orchestrator);
      const typeFilter = req.query.type;
      const items = await store.listItems();
      const filtered =
        typeFilter === 'LOST' || typeFilter === 'FOUND'
          ? items.filter((i) => i.type === typeFilter)
          : items;
      res.json({ items: filtered.map(toPublicItemDTO) });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/items/nearby', async (req: Request, res: Response, next: NextFunction) => {
    try {
      await ensureDemoSeededIfEmpty(store, orchestrator);
      const parsed = NearbyQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid nearby search parameters',
          details: parsed.error.flatten().fieldErrors,
        });
        return;
      }
      const results = await store.searchNearbyItems({
        latitude: parsed.data.lat,
        longitude: parsed.data.lng,
        radiusKm: parsed.data.radiusKm,
        type: parsed.data.type,
        category: parsed.data.category,
        limit: parsed.data.limit,
      });
      res.json({
        items: results.map((r) => ({
          ...toPublicItemDTO(r.item),
          distanceKm: r.distanceKm,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/items',
    upload.single('image'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const normalized = normalizeItemPayload(req.body as Record<string, unknown>);
        const parsed = CreateItemInputSchema.safeParse(normalized);
        if (!parsed.success) {
          res.status(400).json({
            error: 'Invalid item report payload',
            details: parsed.error.flatten().fieldErrors,
          });
          return;
        }

        const result = await orchestrator.submitItemReport({
          input: parsed.data,
          imageBuffer: req.file?.buffer,
          imageMimeType: req.file?.mimetype,
        });

        res.status(201).json(result);
      } catch (err) {
        if (err instanceof Error && err.message.includes('Invalid or corrupted image')) {
          res.status(400).json({ error: err.message });
          return;
        }
        next(err);
      }
    },
  );

  app.get('/api/media/:id', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = String(req.params.id);
      if (!/^[a-zA-Z0-9_-]{4,64}$/.test(id)) {
        res.status(400).json({ error: 'Invalid media ID' });
        return;
      }
      const asset = await mediaStorage.get(id);
      if (!asset) {
        res.status(404).json({ error: 'Media not found' });
        return;
      }
      res.setHeader('Content-Type', asset.mimeType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      if (asset.mimeType === 'image/svg+xml') {
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      }
      res.send(asset.buffer);
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/media/:id/signed-original',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const id = String(req.params.id);
        if (!/^[a-zA-Z0-9_-]{4,64}$/.test(id)) {
          res.status(400).json({ error: 'Invalid media ID' });
          return;
        }
        const parsed = SignedOriginalSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Valid claimId and handover PIN required' });
          return;
        }
        const claim = await store.getClaim(parsed.data.claimId);
        if (!claim) {
          res.status(404).json({ error: 'Claim not found' });
          return;
        }
        if (
          (claim.verdict !== 'AUTO_VERIFIED' && claim.verdict !== 'RECOVERED') ||
          !claim.handoverPin ||
          claim.handoverPin !== parsed.data.pin.trim().toUpperCase()
        ) {
          res.status(403).json({ error: 'Unauthorized to access private original media' });
          return;
        }
        const match = await store.getMatch(claim.matchId);
        if (!match) {
          res.status(404).json({ error: 'Match not found' });
          return;
        }
        const [lostItem, foundItem] = await Promise.all([
          store.getItem(match.lostItemId),
          store.getItem(match.foundItemId),
        ]);
        if (lostItem?.mediaId !== id && foundItem?.mediaId !== id) {
          res.status(403).json({ error: 'Media does not belong to the verified claim' });
          return;
        }

        const signedUrl = await mediaStorage.getPrivateSignedUrl(id, 60);
        if (!signedUrl) {
          res.status(404).json({ error: 'Private original media not found' });
          return;
        }
        res.json({ signedUrl, expiresInSeconds: 60 });
      } catch (err) {
        next(err);
      }
    },
  );

  app.get('/api/matches', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const role = req.query.role === 'FINDER' ? 'FINDER' : 'OWNER';
      const [matches, items, claims] = await Promise.all([
        store.listMatches(),
        store.listItems(),
        store.listClaims(),
      ]);

      const itemMap = new Map(items.map((i) => [i.id, toPublicItemDTO(i)]));
      const claimByMatch = new Map(
        claims.map((c) => [c.matchId, toPublicClaimDTO(c, role)]),
      );

      const enriched = matches.map((m) => ({
        ...m,
        lostItem: itemMap.get(m.lostItemId),
        foundItem: itemMap.get(m.foundItemId),
        claim: claimByMatch.get(m.id) || null,
      }));

      res.json({ matches: enriched });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/matches/:id', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const role = req.query.role === 'FINDER' ? 'FINDER' : 'OWNER';
      const match = await store.getMatch(String(req.params.id));
      if (!match) {
        res.status(404).json({ error: 'Match not found' });
        return;
      }
      const [lostItem, foundItem, claim] = await Promise.all([
        store.getItem(match.lostItemId),
        store.getItem(match.foundItemId),
        store.getClaimByMatchId(match.id),
      ]);
      res.json({
        match: {
          ...match,
          lostItem: lostItem ? toPublicItemDTO(lostItem) : undefined,
          foundItem: foundItem ? toPublicItemDTO(foundItem) : undefined,
          claim: claim ? toPublicClaimDTO(claim, role) : null,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/matches/:id/claim/start',
    claimLimiter,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = ClaimStartSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid claimant alias' });
          return;
        }
        const claim = await orchestrator.startClaim(
          String(req.params.id),
          parsed.data.claimantAlias,
        );
        res.json({ claim: toPublicClaimDTO(claim, 'OWNER') });
      } catch (err) {
        if (err instanceof Error && err.message.includes('not found')) {
          res.status(404).json({ error: err.message });
          return;
        }
        if (err instanceof Error && err.message.includes('Maximum verification attempts')) {
          res.status(429).json({ error: err.message });
          return;
        }
        if (err instanceof Error && err.message.includes('can no longer be claimed')) {
          res.status(409).json({ error: err.message });
          return;
        }
        next(err);
      }
    },
  );

  app.post(
    '/api/matches/:id/claim/submit',
    claimLimiter,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = ClaimSubmitSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({
            error: 'Provide non-empty answers to the verification questions',
            details: parsed.error.flatten(),
          });
          return;
        }
        const claim = await orchestrator.submitClaimAnswers(
          String(req.params.id),
          parsed.data.responses,
        );
        res.json({ claim: toPublicClaimDTO(claim, 'OWNER') });
      } catch (err) {
        if (err instanceof Error && err.message.includes('not found')) {
          res.status(404).json({ error: err.message });
          return;
        }
        if (err instanceof Error && err.message.includes('Maximum verification attempts')) {
          res.status(429).json({ error: err.message });
          return;
        }
        if (
          err instanceof Error &&
          (err.message.includes('awaiting Finder review') ||
            err.message.includes('can no longer be claimed'))
        ) {
          res.status(409).json({ error: err.message });
          return;
        }
        if (err instanceof Error && err.message.includes('has not been started')) {
          res.status(400).json({ error: err.message });
          return;
        }
        next(err);
      }
    },
  );

  app.post(
    '/api/claims/:id/finder-decision',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = FinderDecisionSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid finder decision payload' });
          return;
        }
        const claim = await orchestrator.finderReviewDecision(
          String(req.params.id),
          parsed.data.approve,
        );
        res.json({ claim: toPublicClaimDTO(claim, 'FINDER') });
      } catch (err) {
        if (err instanceof Error && err.message.includes('not found')) {
          res.status(404).json({ error: err.message });
          return;
        }
        if (err instanceof Error && err.message.includes('not awaiting finder review')) {
          res.status(409).json({ error: err.message });
          return;
        }
        next(err);
      }
    },
  );

  app.post(
    '/api/claims/:id/confirm-handover',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = HandoverConfirmSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Enter the 6-character Handover PIN' });
          return;
        }
        const claim = await orchestrator.confirmHandover(
          String(req.params.id),
          parsed.data.pin,
        );
        res.json({ claim: toPublicClaimDTO(claim, 'FINDER') });
      } catch (err) {
        if (err instanceof Error && err.message.includes('not found')) {
          res.status(404).json({ error: err.message });
          return;
        }
        if (
          err instanceof Error &&
          (err.message.includes('Invalid handover PIN') ||
            err.message.includes('must be verified'))
        ) {
          res.status(400).json({ error: err.message });
          return;
        }
        if (err instanceof Error && err.message.includes('already been confirmed')) {
          res.status(409).json({ error: err.message });
          return;
        }
        next(err);
      }
    },
  );

  app.get('/api/agent-runs', async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const runs = await store.listAgentRuns(60);
      res.json({ runs });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/notifications', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const role = req.query.role;
      const list = await store.listNotifications(40);
      const filtered =
        role === 'OWNER' || role === 'FINDER'
          ? list.filter((n) => n.recipientRole === role)
          : list;
      res.json({ notifications: filtered });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/notifications/:id/read', async (req: Request, res: Response, next: NextFunction) => {
    try {
      await store.markNotificationRead(String(req.params.id));
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/demo/reset', async (_req: Request, res: Response, next: NextFunction) => {
    try {
      if (config.nodeEnv === 'production' && !config.allowDemoSandboxReset) {
        res.status(403).json({
          error: 'Demo reset is disabled in production unless ALLOW_DEMO_SANDBOX_RESET=true',
        });
        return;
      }
      const canResetFullSandbox =
        store.backendName !== 'supabase' && config.nodeEnv !== 'production';
      if (canResetFullSandbox) {
        await store.clearAll();
      }
      const seeded = await seedGlobalDemoScenario(store, orchestrator);
      res.json({
        ok: true,
        resetScope: canResetFullSandbox ? 'full-sandbox' : 'demo-records-only',
        ...seeded,
      });
    } catch (err) {
      next(err);
    }
  });

  // Serve built React SPA when running standalone Node / Cloud Run container.
  // On Vercel, static assets and SPA fallback are served by Vercel Edge CDN from dist-client.
  const clientDist = path.resolve(process.cwd(), 'dist-client');
  if (!process.env.VERCEL && fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('*', (req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    const isMulter = err.name === 'MulterError' || err.message.includes('Only JPEG');
    const status = isMulter ? 400 : 500;
    const message =
      config.nodeEnv === 'production' && status === 500
        ? 'Internal server error'
        : err.message || 'Internal server error';
    res.status(status).json({ error: message });
  });

  return { app, orchestrator };
}
