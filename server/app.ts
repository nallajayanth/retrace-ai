import fs from 'node:fs';
import path from 'node:path';
import express, { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import multer from 'multer';
import { z } from 'zod';
import { CreateItemInputSchema } from '../shared/domain.js';
import { WorkflowOrchestrator } from './agents/workflowOrchestrator.js';
import { AppConfig } from './config/env.js';
import { DataStore } from './repositories/dataStore.js';
import { ensureDemoSeededIfEmpty, seedCampusDemoScenario } from './services/demoSeed.js';
import {
  GeminiAdapter,
  toPublicClaimDTO,
  toPublicItemDTO,
} from './services/geminiService.js';
import { MediaStorage } from './services/mediaStorage.js';

export interface AppDependencies {
  config: AppConfig;
  store: DataStore;
  mediaStorage: MediaStorage;
  gemini: GeminiAdapter;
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

const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);

export function createApp(deps: AppDependencies) {
  const { config, store, mediaStorage, gemini } = deps;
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
          imgSrc: ["'self'", 'data:', 'blob:'],
          connectSrc: ["'self'"],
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
    limits: { fileSize: 3 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      if (ALLOWED_IMAGE_MIME.has(file.mimetype)) {
        cb(null, true);
      } else {
        cb(new Error('Only JPEG, PNG, or WebP images up to 3 MB are allowed.'));
      }
    },
  });

  app.get('/api/health', async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const [dbOk, geminiModels] = await Promise.all([
        store.checkConnectivity(),
        gemini.getVerifiedModels(),
      ]);

      const demoSandboxMode =
        store.backendName !== 'firestore' || config.allowDemoSandboxReset;

      res.status(dbOk ? 200 : 503).json({
        status: dbOk ? 'ok' : 'degraded',
        service: 'retrace-ai',
        storageBackend: store.backendName,
        mediaBackend: mediaStorage.backendName,
        databaseConnected: dbOk,
        demoSandboxMode,
        gemini: geminiModels,
        timestamp: new Date().toISOString(),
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

  app.post(
    '/api/items',
    upload.single('image'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = CreateItemInputSchema.safeParse(req.body);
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
        const parsed = ClaimStartSchema.safeParse(req.body || {});
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid claim start payload' });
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
        if (err instanceof Error && err.message.includes('closed')) {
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
            error: 'Please answer all verification questions',
            details: parsed.error.flatten().fieldErrors,
          });
          return;
        }
        const claim = await orchestrator.submitClaimAnswers(
          String(req.params.id),
          parsed.data.responses,
        );
        res.json({ claim: toPublicClaimDTO(claim, 'OWNER') });
      } catch (err) {
        if (err instanceof Error && err.message.includes('Maximum verification attempts')) {
          res.status(429).json({ error: err.message });
          return;
        }
        if (
          err instanceof Error &&
          (err.message.includes('not been started') ||
            err.message.includes('awaiting Finder review') ||
            err.message.includes('closed'))
        ) {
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
          res.status(400).json({ error: 'Invalid decision payload' });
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
    claimLimiter,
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
      const canResetFullSandbox =
        store.backendName !== 'firestore' || config.allowDemoSandboxReset;
      if (canResetFullSandbox) {
        await store.clearAll();
      }
      const seeded = await seedCampusDemoScenario(store, orchestrator);
      res.json({
        ok: true,
        resetScope: canResetFullSandbox ? 'full-sandbox' : 'demo-records-only',
        ...seeded,
      });
    } catch (err) {
      next(err);
    }
  });

  // Serve built React SPA when present
  const clientDist = path.resolve(process.cwd(), 'dist-client');
  if (fs.existsSync(clientDist)) {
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
