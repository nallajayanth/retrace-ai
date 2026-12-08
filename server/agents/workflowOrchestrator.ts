import crypto from 'node:crypto';
import {
  AgentName,
  AgentRunDTO,
  CreateItemInput,
  ExecutionMode,
  MatchDTO,
} from '../../shared/domain.js';
import {
  DataStore,
  StoredClaimRecord,
  StoredItemRecord,
  StoredMatchRecord,
} from '../repositories/dataStore.js';
import { GeminiAdapter, toPublicItemDTO } from '../services/geminiService.js';
import { MediaStorage } from '../services/mediaStorage.js';
import { evaluateContext } from './contextAgent.js';
import { scoreCandidateMatch } from './matchingAgent.js';
import {
  emitMatchNotifications,
  issueHandoverAndNotify,
} from './recoveryCoordinator.js';
import {
  runVerificationGrader,
  runVerificationQuestionGenerator,
} from './verificationAgent.js';
import { runVisionAgent } from './visionAgent.js';

export class WorkflowOrchestrator {
  private readonly locks = new Map<string, Promise<void>>();

  constructor(
    private readonly store: DataStore,
    private readonly mediaStorage: MediaStorage,
    private readonly gemini: GeminiAdapter,
  ) {}

  private async withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(key) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = prev.then(() => next);
    this.locks.set(key, tail);
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (this.locks.get(key) === tail) {
        this.locks.delete(key);
      }
    }
  }

  private async logRun(params: {
    correlationId: string;
    itemId: string | null;
    matchId: string | null;
    agentName: AgentName;
    decision: string;
    mode: ExecutionMode;
    modelUsed: string | null;
    latencyMs: number;
    summary: string;
    details?: Record<string, unknown>;
  }): Promise<AgentRunDTO> {
    const run: AgentRunDTO = {
      id: `run-${crypto.randomUUID().slice(0, 10)}`,
      correlationId: params.correlationId,
      itemId: params.itemId,
      matchId: params.matchId,
      agentName: params.agentName,
      decision: params.decision,
      mode: params.mode,
      modelUsed: params.modelUsed,
      latencyMs: params.latencyMs,
      summary: params.summary,
      details: params.details ?? {},
      createdAt: new Date().toISOString(),
    };
    await this.store.saveAgentRun(run);
    return run;
  }

  async submitItemReport(params: {
    input: CreateItemInput;
    imageBuffer?: Buffer;
    imageMimeType?: string;
    isDemoSeed?: boolean;
  }): Promise<{
    item: ReturnType<typeof toPublicItemDTO>;
    matches: MatchDTO[];
    runs: AgentRunDTO[];
    correlationId: string;
  }> {
    const correlationId = `wf-${crypto.randomUUID().slice(0, 8)}`;
    const itemId = `item-${crypto.randomUUID().slice(0, 8)}`;
    const runs: AgentRunDTO[] = [];

    // Store image server-side if provided (strips EXIF/GPS metadata for public copy)
    let mediaId: string | null = null;
    let mediaUrl: string | null = null;
    let imageBase64: string | undefined;
    const isRasterImage =
      Boolean(params.imageMimeType) &&
      ['image/jpeg', 'image/png', 'image/webp'].includes(params.imageMimeType!);
    if (params.imageBuffer && params.imageMimeType) {
      mediaId = `media-${crypto.randomUUID().slice(0, 8)}`;
      const savedMedia = await this.mediaStorage.save({
        id: mediaId,
        buffer: params.imageBuffer,
        mimeType: params.imageMimeType,
        itemId,
        itemType: params.input.type,
        allowSvg: Boolean(params.isDemoSeed),
      });
      mediaUrl = savedMedia.publicUrl;
      if (isRasterImage) {
        imageBase64 = savedMedia.sanitizedBuffer.toString('base64');
      }
    }

    // 1. Vision Agent
    const vStart = Date.now();
    const visionResult = await runVisionAgent(this.gemini, {
      type: params.input.type,
      title: params.input.title,
      category: params.input.category,
      description: params.input.description,
      privateNotes: params.input.privateNotes,
      imageBase64,
      imageMimeType: isRasterImage ? params.imageMimeType : undefined,
    });
    runs.push(
      await this.logRun({
        correlationId,
        itemId,
        matchId: null,
        agentName: 'VisionAgent',
        decision: 'FINGERPRINT_EXTRACTED',
        mode: visionResult.mode,
        modelUsed: visionResult.modelUsed,
        latencyMs: Date.now() - vStart,
        summary: visionResult.summary,
        details: {
          colors: visionResult.fingerprint.primaryColors,
          concealedCount: visionResult.concealedTraits.length,
          hasImage: Boolean(mediaId),
        },
      }),
    );

    const now = new Date().toISOString();
    const newItem: StoredItemRecord = {
      id: itemId,
      type: params.input.type,
      status: 'OPEN',
      title: params.input.title,
      category: params.input.category,
      description: params.input.description,
      location: params.input.location,
      locationDetail: params.input.locationDetail || '',
      occurredAt: params.input.occurredAt,
      createdAt: now,
      reporterAlias: params.input.reporterAlias || 'Community Member',
      mediaId,
      mediaUrl,
      hasImage: Boolean(mediaId),
      isDemoSeed: Boolean(params.isDemoSeed),
      isDemoSession: Boolean(params.input.isDemoSession),
      visualFingerprint: visionResult.fingerprint,
      embedding: visionResult.embedding,
    };

    await this.store.saveItem(newItem);
    await this.store.saveVault({
      itemId,
      finderPrivateNotes: params.input.privateNotes || '',
      concealedTraits: visionResult.concealedTraits,
      createdAt: now,
    });

    // 2. Context Agent + 3. Matching Agent against opposite-type open items
    const allItems = await this.store.listItems();
    const oppositeType = newItem.type === 'LOST' ? 'FOUND' : 'LOST';
    const candidates = allItems.filter(
      (i) => i.type === oppositeType && i.status !== 'RECOVERED',
    );

    const createdMatches: MatchDTO[] = [];
    const cStart = Date.now();
    const contextEvaluations = candidates.map((candidate) => {
      const lostItem = newItem.type === 'LOST' ? newItem : candidate;
      const foundItem = newItem.type === 'FOUND' ? newItem : candidate;
      return {
        lostItem,
        foundItem,
        evaluation: evaluateContext(lostItem, foundItem),
      };
    });

    runs.push(
      await this.logRun({
        correlationId,
        itemId,
        matchId: null,
        agentName: 'ContextAgent',
        decision: candidates.length > 0 ? 'CONTEXT_EVALUATED' : 'NO_OPPOSITE_REPORTS',
        mode: 'DETERMINISTIC',
        modelUsed: 'geodesic-haversine-v2',
        latencyMs: Date.now() - cStart,
        summary: `Evaluated spatio-temporal plausibility against ${candidates.length} ${oppositeType.toLowerCase()} report(s).`,
        details: {
          evaluatedCount: candidates.length,
          anomalies: contextEvaluations.filter((c) => c.evaluation.hardContradiction).length,
        },
      }),
    );

    const mStart = Date.now();
    const scoredPairs: Array<{
      match: StoredMatchRecord;
      lostItem: StoredItemRecord;
      foundItem: StoredItemRecord;
    }> = [];

    const existingMatches = await this.store.listMatches();
    const existingPairKeys = new Set(
      existingMatches.map((m) => `${m.lostItemId}::${m.foundItemId}`),
    );

    for (const pair of contextEvaluations) {
      const pairKey = `${pair.lostItem.id}::${pair.foundItem.id}`;
      if (existingPairKeys.has(pairKey)) continue;
      const match = scoreCandidateMatch(pair.lostItem, pair.foundItem, pair.evaluation);
      if (match.overallScore >= 0.48 && match.confidenceTier !== 'INSUFFICIENT_EVIDENCE') {
        existingPairKeys.add(pairKey);
        await this.store.saveMatch(match);
        scoredPairs.push({ match, lostItem: pair.lostItem, foundItem: pair.foundItem });
        createdMatches.push({
          ...match,
          lostItem: toPublicItemDTO(pair.lostItem),
          foundItem: toPublicItemDTO(pair.foundItem),
        });
      }
    }

    createdMatches.sort((a, b) => b.overallScore - a.overallScore);
    const topMatch = createdMatches[0] ?? null;

    runs.push(
      await this.logRun({
        correlationId,
        itemId,
        matchId: topMatch?.id ?? null,
        agentName: 'MatchingAgent',
        decision: topMatch ? `TOP_MATCH_${topMatch.confidenceTier}` : 'NO_VIABLE_MATCH',
        mode: 'DETERMINISTIC',
        modelUsed: 'dynamic-modality-scorer-v1',
        latencyMs: Date.now() - mStart,
        summary: topMatch
          ? `Ranked ${createdMatches.length} viable match(es) out of ${contextEvaluations.length} evaluated. Top match: ${Math.round(topMatch.overallScore * 100)}% (${topMatch.confidenceTier}).`
          : `Filtered out all ${contextEvaluations.length} opposite report(s) — none met precision & trait-overlap threshold.`,
        details: {
          candidateCount: createdMatches.length,
          topScore: topMatch?.overallScore ?? null,
        },
      }),
    );

    // 5. Recovery Coordinator notifies if viable candidate >= 0.50
    const rStart = Date.now();
    const viablePairs = scoredPairs.filter((p) => p.match.overallScore >= 0.5);
    for (const vp of viablePairs.slice(0, 2)) {
      await this.store.updateItemStatus(vp.lostItem.id, 'MATCHED');
      await this.store.updateItemStatus(vp.foundItem.id, 'MATCHED');
      await emitMatchNotifications(
        this.store,
        vp.lostItem,
        vp.foundItem,
        vp.match.id,
        vp.match.overallScore,
      );
    }

    runs.push(
      await this.logRun({
        correlationId,
        itemId,
        matchId: topMatch?.id ?? null,
        agentName: 'RecoveryCoordinator',
        decision: viablePairs.length > 0 ? 'NOTIFICATIONS_DISPATCHED' : 'MONITORING_OPEN',
        mode: 'DETERMINISTIC',
        modelUsed: 'recovery-state-machine-v1',
        latencyMs: Date.now() - rStart,
        summary:
          viablePairs.length > 0
            ? `Updated item statuses to MATCHED and dispatched owner/finder notifications for ${viablePairs.length} candidate(s).`
            : 'Report registered as OPEN; awaiting future opposite-side reports.',
      }),
    );

    return {
      item: toPublicItemDTO(newItem),
      matches: createdMatches,
      runs,
      correlationId,
    };
  }

  async startClaim(matchId: string, claimantAlias = 'Claimant'): Promise<StoredClaimRecord> {
    return this.withLock(`match:${matchId}`, async () => {
      const match = await this.store.getMatch(matchId);
      if (!match) {
        throw new Error('Match not found');
      }
      if (match.status === 'RECOVERED' || match.status === 'DISMISSED') {
        throw new Error('Match is closed and can no longer be claimed');
      }

      const existing = await this.store.getClaimByMatchId(matchId);
      if (existing) {
        if (existing.attemptCount >= existing.maxAttempts && existing.verdict === 'REJECTED') {
          throw new Error('Maximum verification attempts (2) reached for this match');
        }
        return existing;
      }

      const lostItem = await this.store.getItem(match.lostItemId);
      const foundItem = await this.store.getItem(match.foundItemId);
      if (!lostItem || !foundItem) {
        throw new Error('Linked items missing');
      }
      const vault = await this.store.getVault(foundItem.id);

      const correlationId = `claim-${crypto.randomUUID().slice(0, 8)}`;
      const qStart = Date.now();
      const pkg = await runVerificationQuestionGenerator(this.gemini, {
        foundItem: toPublicItemDTO(foundItem),
        lostItem: toPublicItemDTO(lostItem),
        vault,
      });

      await this.logRun({
        correlationId,
        itemId: foundItem.id,
        matchId,
        agentName: 'VerificationAgent',
        decision: 'QUESTIONS_GENERATED',
        mode: pkg.mode,
        modelUsed: pkg.modelUsed,
        latencyMs: Date.now() - qStart,
        summary: pkg.summary,
      });

      const now = new Date().toISOString();
      const claim: StoredClaimRecord = {
        id: `claim-${crypto.randomUUID().slice(0, 8)}`,
        matchId,
        claimantAlias,
        attemptCount: 0,
        maxAttempts: 2,
        questions: pkg.questions,
        expectedRubricHints: pkg.expectedRubricHints,
        responses: [],
        perQuestionScores: [],
        verdict: 'PENDING',
        verdictScore: null,
        verdictRationale: null,
        handoverPin: null,
        handoverLocation: null,
        createdAt: now,
        updatedAt: now,
      };

      await this.store.saveClaim(claim);
      await this.store.updateMatchStatus(matchId, 'CLAIM_ACTIVE');
      return claim;
    });
  }

  async submitClaimAnswers(
    matchId: string,
    responses: Array<{ questionId: string; answer: string }>,
  ): Promise<StoredClaimRecord> {
    return this.withLock(`match:${matchId}`, async () => {
      const claim = await this.store.getClaimByMatchId(matchId);
      if (!claim) throw new Error('Claim has not been started');
      if (claim.verdict === 'AUTO_VERIFIED' || claim.verdict === 'RECOVERED') {
        return claim;
      }
      if (claim.verdict === 'PENDING_FINDER_REVIEW') {
        throw new Error('Claim is already awaiting Finder review');
      }
      if (claim.attemptCount >= claim.maxAttempts) {
        throw new Error('Maximum verification attempts (2) reached for this match');
      }

      const match = await this.store.getMatch(matchId);
      if (!match) throw new Error('Match not found');
      if (match.status === 'RECOVERED' || match.status === 'DISMISSED') {
        throw new Error('Match is closed and can no longer be claimed');
      }
      const foundItem = await this.store.getItem(match.foundItemId);
      const lostItem = await this.store.getItem(match.lostItemId);
      if (!foundItem || !lostItem) throw new Error('Linked items missing');
      const vault = await this.store.getVault(foundItem.id);

      const responseMap = new Map(responses.map((r) => [r.questionId, r.answer.trim()]));
      const questionsWithHints = claim.questions.map((q) => {
        const hint = claim.expectedRubricHints.find((h) => h.questionId === q.id);
        return {
          id: q.id,
          prompt: q.prompt,
          expectedDetail: hint?.expectedDetail || '',
          claimantAnswer: responseMap.get(q.id) || '',
        };
      });

      const correlationId = `verify-${crypto.randomUUID().slice(0, 8)}`;
      const gStart = Date.now();
      const outcome = await runVerificationGrader(this.gemini, {
        foundItem: toPublicItemDTO(foundItem),
        vault,
        questionsWithHints,
      });

      await this.logRun({
        correlationId,
        itemId: foundItem.id,
        matchId,
        agentName: 'VerificationAgent',
        decision: `VERDICT_${outcome.verdict}`,
        mode: outcome.mode,
        modelUsed: outcome.modelUsed,
        latencyMs: Date.now() - gStart,
        summary: `${outcome.verdictRationale} (Rubric score: ${Math.round(outcome.verdictScore * 100)}%).`,
        details: {
          verdictScore: outcome.verdictScore,
          injectionDetected: outcome.injectionDetected,
        },
      });

      const nextAttemptNumber = claim.attemptCount + 1;
      await this.store.saveVerificationAttempt({
        claimId: claim.id,
        attemptNumber: nextAttemptNumber,
        responses,
        perQuestionScores: outcome.perQuestionScores,
        verdict: outcome.verdict,
        verdictScore: outcome.verdictScore,
        rationale: outcome.verdictRationale,
        injectionDetected: outcome.injectionDetected,
        createdAt: new Date().toISOString(),
      });

      const updatedClaim: StoredClaimRecord = {
        ...claim,
        attemptCount: nextAttemptNumber,
        responses,
        perQuestionScores: outcome.perQuestionScores,
        verdict: outcome.verdict,
        verdictScore: outcome.verdictScore,
        verdictRationale: outcome.verdictRationale,
        updatedAt: new Date().toISOString(),
      };

      if (outcome.verdict === 'AUTO_VERIFIED') {
        const withPin = await issueHandoverAndNotify(this.store, updatedClaim, foundItem, lostItem);
        await this.logRun({
          correlationId,
          itemId: foundItem.id,
          matchId,
          agentName: 'RecoveryCoordinator',
          decision: 'HANDOVER_PIN_ISSUED',
          mode: 'DETERMINISTIC',
          modelUsed: 'recovery-state-machine-v1',
          latencyMs: 2,
          summary: `Issued handover PIN and suggested meetup location: ${withPin.handoverLocation}.`,
        });
        return withPin;
      }

      await this.store.saveClaim(updatedClaim);
      await this.store.updateMatchStatus(
        matchId,
        outcome.verdict === 'PENDING_FINDER_REVIEW' ? 'PENDING_FINDER_REVIEW' : 'CANDIDATE',
      );
      return updatedClaim;
    });
  }

  async finderReviewDecision(claimId: string, approve: boolean): Promise<StoredClaimRecord> {
    return this.withLock(`claim:${claimId}`, async () => {
      const claim = await this.store.getClaim(claimId);
      if (!claim) throw new Error('Claim not found');
      if (claim.verdict !== 'PENDING_FINDER_REVIEW') {
        throw new Error('Claim is not awaiting finder review');
      }

      const match = await this.store.getMatch(claim.matchId);
      if (!match) throw new Error('Match not found');
      const foundItem = await this.store.getItem(match.foundItemId);
      const lostItem = await this.store.getItem(match.lostItemId);
      if (!foundItem || !lostItem) throw new Error('Items not found');

      const correlationId = `review-${crypto.randomUUID().slice(0, 8)}`;

      if (approve) {
        const updated = await issueHandoverAndNotify(this.store, claim, foundItem, lostItem);
        await this.logRun({
          correlationId,
          itemId: foundItem.id,
          matchId: match.id,
          agentName: 'RecoveryCoordinator',
          decision: 'FINDER_APPROVED_HANDOVER_READY',
          mode: 'DETERMINISTIC',
          modelUsed: 'recovery-state-machine-v1',
          latencyMs: 2,
          summary: `Finder approved review; handover PIN issued for ${updated.handoverLocation}.`,
        });
        return updated;
      }

      const rejected: StoredClaimRecord = {
        ...claim,
        verdict: 'REJECTED',
        verdictRationale: 'Rejected during Finder verification review.',
        updatedAt: new Date().toISOString(),
      };
      await this.store.saveClaim(rejected);
      await this.store.updateMatchStatus(match.id, 'DISMISSED');
      await this.logRun({
        correlationId,
        itemId: foundItem.id,
        matchId: match.id,
        agentName: 'RecoveryCoordinator',
        decision: 'FINDER_REJECTED_CLAIM',
        mode: 'DETERMINISTIC',
        modelUsed: 'recovery-state-machine-v1',
        latencyMs: 2,
        summary: 'Finder rejected claim after reviewing rubric pass/fail summary.',
      });
      return rejected;
    });
  }

  async confirmHandover(claimId: string, pinInput: string): Promise<StoredClaimRecord> {
    return this.withLock(`claim:${claimId}`, async () => {
      const claim = await this.store.getClaim(claimId);
      if (!claim) throw new Error('Claim not found');
      if (claim.verdict === 'RECOVERED') {
        throw new Error('Item handover has already been confirmed');
      }
      if (claim.verdict !== 'AUTO_VERIFIED') {
        throw new Error('Claim must be verified before confirming handover');
      }
      if (!claim.handoverPin || claim.handoverPin !== pinInput.trim().toUpperCase()) {
        throw new Error('Invalid handover PIN');
      }

      const match = await this.store.getMatch(claim.matchId);
      if (!match) throw new Error('Match not found');

      const recovered: StoredClaimRecord = {
        ...claim,
        verdict: 'RECOVERED',
        updatedAt: new Date().toISOString(),
      };
      await this.store.saveClaim(recovered);
      await this.store.updateMatchStatus(match.id, 'RECOVERED');
      await this.store.updateItemStatus(match.lostItemId, 'RECOVERED');
      await this.store.updateItemStatus(match.foundItemId, 'RECOVERED');

      await this.logRun({
        correlationId: `recover-${crypto.randomUUID().slice(0, 8)}`,
        itemId: match.foundItemId,
        matchId: match.id,
        agentName: 'RecoveryCoordinator',
        decision: 'ITEM_RECOVERED',
        mode: 'DETERMINISTIC',
        modelUsed: 'recovery-state-machine-v1',
        latencyMs: 2,
        summary: 'Handover PIN confirmed by Finder. Both Lost and Found records closed as RECOVERED.',
      });

      await this.store.saveNotification({
        id: `notif-${crypto.randomUUID().slice(0, 8)}`,
        recipientRole: 'OWNER',
        itemId: match.lostItemId,
        matchId: match.id,
        title: 'Recovery Complete!',
        body: 'Your handover PIN was confirmed. Item recovery has been recorded.',
        channel: 'IN_APP',
        read: false,
        createdAt: new Date().toISOString(),
      });

      return recovered;
    });
  }
}
