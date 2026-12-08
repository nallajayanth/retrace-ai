import { describe, expect, it } from 'vitest';
import { AgentRunDTO, GeoLocation, PublicItemDTO } from '../shared/domain.js';
import { EnrichedMatchDTO } from '../src/api/client.js';
import {
  buildAllPipelines,
  buildMatchPipeline,
  filterBoardItems,
  toExactPercentWeights,
} from '../src/utils/investigationUtils.js';

const BLR_LOC: GeoLocation = {
  latitude: 12.9756,
  longitude: 77.6066,
  formattedAddress: 'MG Road Metro Station, Bengaluru, Karnataka, India',
  city: 'Bengaluru',
  country: 'India',
  placeId: 'osm:mg-road',
};

const MUM_LOC: GeoLocation = {
  latitude: 19.0896,
  longitude: 72.8656,
  formattedAddress: 'CSMIA Terminal 2, Mumbai, Maharashtra, India',
  city: 'Mumbai',
  country: 'India',
  placeId: 'osm:bom-t2',
};

function makePublicItem(overrides: Partial<PublicItemDTO> = {}): PublicItemDTO {
  return {
    id: 'item-1',
    type: 'FOUND',
    status: 'OPEN',
    title: 'Black JanSport Backpack',
    category: 'Backpacks & Bags',
    description: 'Black canvas backpack near metro concourse',
    location: BLR_LOC,
    locationDetail: 'Gate B bench',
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
    supportingEvidence: ['Same local area: Bengaluru, India.'],
    conflictingEvidence: [],
    missingSignals: [],
    distanceKm: 0.2,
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

  it('filters Discovery Board items across status tabs, keyword query, category, and city', () => {
    const items: PublicItemDTO[] = [
      makePublicItem({ id: '1', type: 'FOUND', status: 'OPEN', title: 'Black JanSport Backpack', location: BLR_LOC }),
      makePublicItem({ id: '2', type: 'LOST', status: 'OPEN', title: 'Silver Dell Laptop', category: 'Electronics', location: MUM_LOC }),
      makePublicItem({ id: '3', type: 'FOUND', status: 'RECOVERED', title: 'Blue Hydro Flask', category: 'Personal Gear', location: BLR_LOC }),
    ];

    expect(filterBoardItems(items, { statusTab: 'ALL', query: '', category: 'ALL', cityQuery: '' })).toHaveLength(3);
    expect(filterBoardItems(items, { statusTab: 'FOUND', query: '', category: 'ALL', cityQuery: '' })).toHaveLength(1);
    expect(filterBoardItems(items, { statusTab: 'RECOVERED', query: '', category: 'ALL', cityQuery: '' })).toHaveLength(1);
    expect(filterBoardItems(items, { statusTab: 'ALL', query: 'dell', category: 'Electronics', cityQuery: 'Mumbai' })).toHaveLength(1);
    expect(filterBoardItems(items, { statusTab: 'ALL', query: 'nonexistent', category: 'ALL', cityQuery: '' })).toHaveLength(0);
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
        modelUsed: 'geodesic-haversine-v2',
        latencyMs: 1,
        summary: 'Evaluated geospatial proximity.',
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
          handoverLocation: 'MG Road Meetup Hub',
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
