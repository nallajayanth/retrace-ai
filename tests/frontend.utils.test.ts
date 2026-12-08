import { describe, expect, it } from 'vitest';
import { AgentRunDTO, PublicItemDTO } from '../shared/domain.js';
import { EnrichedMatchDTO } from '../src/api/client.js';
import {
  buildAllPipelines,
  buildMatchPipeline,
  filterCampusItems,
  toExactPercentWeights,
} from '../src/utils/investigationUtils.js';

function makePublicItem(overrides: Partial<PublicItemDTO> = {}): PublicItemDTO {
  return {
    id: 'item-1',
    type: 'FOUND',
    status: 'OPEN',
    title: 'Black JanSport Backpack',
    category: 'Backpacks & Bags',
    description: 'Black canvas backpack near science lab',
    campusZoneId: 'science-block',
    locationDetail: '2nd floor',
    occurredAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    reporterAlias: 'Arjun',
    mediaUrl: null,
    hasImage: false,
    isDemoSeed: false,
    visualFingerprint: {
      category: 'Backpacks & Bags',
      primaryColors: ['black'],
      secondaryColors: [],
      brandOrText: 'JanSport',
      materialOrTexture: 'canvas',
      distinctiveFeatures: ['zipper pocket'],
      conditionNotes: null,
      keywords: ['black', 'jansport', 'backpack'],
    },
    ...overrides,
  };
}

function makeMatch(overrides: Partial<EnrichedMatchDTO> = {}): EnrichedMatchDTO {
  const lost = makePublicItem({ id: 'lost-1', type: 'LOST', status: 'MATCHED' });
  const found = makePublicItem({ id: 'found-1', type: 'FOUND', status: 'MATCHED' });
  return {
    id: 'match-1',
    lostItemId: lost.id,
    foundItemId: found.id,
    overallScore: 0.84,
    evidenceCompleteness: 0.75,
    confidenceTier: 'HIGH_EVIDENCE',
    modalityBreakdown: {
      visualEmbedding: 0.78,
      attributeMatch: 0.72,
      locationProximity: 1,
      temporalPlausibility: 1,
      weightsUsed: {
        visualEmbedding: 0.25,
        attributeMatch: 0.32,
        locationProximity: 0.25,
        temporalPlausibility: 0.18,
      },
    },
    supportingEvidence: ['Same campus zone: Science Block.'],
    conflictingEvidence: [],
    missingSignals: [],
    status: 'CANDIDATE',
    createdAt: new Date().toISOString(),
    lostItem: lost,
    foundItem: found,
    claim: null,
    ...overrides,
  };
}

describe('Frontend Investigation Utilities', () => {
  it('rounds arbitrary modality weights so displayed percentages sum to exactly 100', () => {
    const pct = toExactPercentWeights({
      visualEmbedding: 0.254,
      attributeMatch: 0.324,
      locationProximity: 0.254,
      temporalPlausibility: 0.168,
    });
    expect(
      pct.visualEmbedding +
        pct.attributeMatch +
        pct.locationProximity +
        pct.temporalPlausibility,
    ).toBe(100);
  });

  it('filters Campus Board items across status tabs, keyword query, category, and zone', () => {
    const items: PublicItemDTO[] = [
      makePublicItem({ id: '1', type: 'FOUND', status: 'OPEN', title: 'Black JanSport Backpack', campusZoneId: 'science-block' }),
      makePublicItem({ id: '2', type: 'LOST', status: 'OPEN', title: 'Silver Dell Laptop', category: 'Electronics', campusZoneId: 'central-library' }),
      makePublicItem({ id: '3', type: 'FOUND', status: 'RECOVERED', title: 'Blue Hydro Flask', category: 'Personal Gear', campusZoneId: 'sports-complex' }),
    ];

    expect(filterCampusItems(items, { statusTab: 'ALL', query: '', category: 'ALL', zoneId: 'ALL' })).toHaveLength(3);
    expect(filterCampusItems(items, { statusTab: 'FOUND', query: '', category: 'ALL', zoneId: 'ALL' })).toHaveLength(1);
    expect(filterCampusItems(items, { statusTab: 'RECOVERED', query: '', category: 'ALL', zoneId: 'ALL' })).toHaveLength(1);
    expect(filterCampusItems(items, { statusTab: 'ALL', query: 'dell', category: 'Electronics', zoneId: 'central-library' })).toHaveLength(1);
    expect(filterCampusItems(items, { statusTab: 'ALL', query: 'nonexistent', category: 'ALL', zoneId: 'ALL' })).toHaveLength(0);
  });

  it('keeps Verification and Recovery stages PENDING before claim initiation and reflects real states', () => {
    const baseRuns: AgentRunDTO[] = [
      {
        id: 'r1',
        correlationId: 'wf-1',
        itemId: 'lost-1',
        matchId: null,
        agentName: 'VisionAgent',
        decision: 'FINGERPRINT_EXTRACTED',
        mode: 'FALLBACK',
        modelUsed: 'deterministic-fingerprint-fallback',
        latencyMs: 2,
        summary: 'Extracted deterministic traits.',
        details: {},
        createdAt: new Date().toISOString(),
      },
      {
        id: 'r2',
        correlationId: 'wf-1',
        itemId: 'lost-1',
        matchId: null,
        agentName: 'ContextAgent',
        decision: 'CONTEXT_EVALUATED',
        mode: 'DETERMINISTIC',
        modelUsed: 'campus-zone-graph-v1',
        latencyMs: 1,
        summary: 'Evaluated proximity.',
        details: {},
        createdAt: new Date().toISOString(),
      },
    ];

    const unclaimed = buildMatchPipeline(makeMatch(), baseRuns);
    expect(unclaimed.stages[0].status).toBe('COMPLETED');
    expect(unclaimed.stages[3].agentName).toBe('VerificationAgent');
    expect(unclaimed.stages[3].status).toBe('PENDING');
    expect(unclaimed.stages[4].agentName).toBe('RecoveryCoordinator');
    expect(unclaimed.stages[4].status).toBe('PENDING');

    const verifiedPendingHandover = buildMatchPipeline(
      makeMatch({
        status: 'VERIFIED',
        claim: {
          id: 'c1',
          matchId: 'match-1',
          claimantAlias: 'Maya',
          attemptCount: 1,
          maxAttempts: 2,
          questions: [],
          responses: [],
          perQuestionScores: [],
          verdict: 'AUTO_VERIFIED',
          verdictScore: 0.95,
          verdictRationale: 'Verified',
          handoverPin: 'ABC123',
          handoverDesk: 'Science Block Desk',
          updatedAt: new Date().toISOString(),
        },
      }),
      baseRuns,
    );
    expect(verifiedPendingHandover.stages[3].status).toBe('COMPLETED');
    expect(verifiedPendingHandover.stages[4].status).toBe('IN_PROGRESS');

    const all = buildAllPipelines([], [makePublicItem({ id: 'unmatched-1' })], []);
    expect(all).toHaveLength(1);
    expect(all[0].stages[3].status).toBe('PENDING');
  });
});
