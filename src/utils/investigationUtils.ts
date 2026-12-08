import {
  AgentName,
  AgentRunDTO,
  ExecutionMode,
  formatShortLocation,
  PublicItemDTO,
} from '../../shared/domain';
import { EnrichedMatchDTO } from '../api/client';

export interface ModalityWeightPercents {
  visualEmbedding: number;
  attributeMatch: number;
  locationProximity: number;
  temporalPlausibility: number;
}

export function toExactPercentWeights(weights: {
  visualEmbedding: number;
  attributeMatch: number;
  locationProximity: number;
  temporalPlausibility: number;
}): ModalityWeightPercents {
  const keys = [
    'visualEmbedding',
    'attributeMatch',
    'locationProximity',
    'temporalPlausibility',
  ] as const;
  const total = keys.reduce((acc, k) => acc + weights[k], 0) || 1;
  const exact = keys.map((k) => (weights[k] / total) * 100);
  const floors = exact.map((v) => Math.floor(v));
  let rem = 100 - floors.reduce((a, b) => a + b, 0);
  const order = exact
    .map((v, idx) => ({ idx, frac: v - floors[idx] }))
    .sort((a, b) => b.frac - a.frac);
  for (let i = 0; i < order.length && rem > 0; i += 1) {
    if (weights[keys[order[i].idx]] > 0) {
      floors[order[i].idx] += 1;
      rem -= 1;
    }
  }
  return {
    visualEmbedding: floors[0],
    attributeMatch: floors[1],
    locationProximity: floors[2],
    temporalPlausibility: floors[3],
  };
}

export type PipelineStageStatus =
  | 'COMPLETED'
  | 'IN_PROGRESS'
  | 'AWAITING_REVIEW'
  | 'ATTENTION'
  | 'PENDING';

export interface PipelineStage {
  agentName: AgentName;
  label: string;
  status: PipelineStageStatus;
  mode: ExecutionMode | null;
  modelUsed: string | null;
  latencyMs: number | null;
  decision: string;
  summary: string;
  timestamp: string | null;
}

export interface CasePipeline {
  caseId: string;
  title: string;
  subtitle: string;
  kind: 'MATCH_CASE' | 'REPORT_INTAKE';
  statusLabel: string;
  stages: PipelineStage[];
  relatedRuns: AgentRunDTO[];
}

function latestRunFor(
  runs: AgentRunDTO[],
  agentName: AgentName,
  predicate: (r: AgentRunDTO) => boolean,
): AgentRunDTO | null {
  const matching = runs
    .filter((r) => r.agentName === agentName && predicate(r))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return matching[0] ?? null;
}

export function buildMatchPipeline(
  match: EnrichedMatchDTO,
  allRuns: AgentRunDTO[],
): CasePipeline {
  const lostId = match.lostItemId;
  const foundId = match.foundItemId;
  const isCaseItem = (r: AgentRunDTO) =>
    r.matchId === match.id || r.itemId === lostId || r.itemId === foundId;

  const visionRun =
    latestRunFor(allRuns, 'VisionAgent', (r) => r.itemId === lostId) ??
    latestRunFor(allRuns, 'VisionAgent', (r) => r.itemId === foundId);

  const contextRun =
    latestRunFor(allRuns, 'ContextAgent', (r) => r.itemId === lostId) ??
    latestRunFor(allRuns, 'ContextAgent', (r) => r.itemId === foundId);

  const matchingRun =
    latestRunFor(allRuns, 'MatchingAgent', (r) => r.matchId === match.id) ??
    latestRunFor(allRuns, 'MatchingAgent', (r) => r.itemId === lostId);

  const verifyRun = latestRunFor(
    allRuns,
    'VerificationAgent',
    (r) => r.matchId === match.id,
  );

  const recoveryMatchRun = latestRunFor(
    allRuns,
    'RecoveryCoordinator',
    (r) => r.matchId === match.id,
  );
  const recoveryIntakeRun = latestRunFor(
    allRuns,
    'RecoveryCoordinator',
    (r) => r.itemId === lostId || r.itemId === foundId,
  );

  // Determine honest Verification stage status
  let verifyStatus: PipelineStageStatus = 'PENDING';
  let verifyDecision = 'AWAITING_CLAIM';
  let verifySummary = 'Verification has not started yet. Awaits claimant challenge.';

  if (match.claim || verifyRun) {
    const v = match.claim?.verdict;
    if (v === 'AUTO_VERIFIED' || v === 'RECOVERED') {
      verifyStatus = 'COMPLETED';
      verifyDecision = `VERDICT_${v}`;
      verifySummary =
        verifyRun?.summary || 'Ownership answers passed the conservative verification gate.';
    } else if (v === 'PENDING_FINDER_REVIEW') {
      verifyStatus = 'AWAITING_REVIEW';
      verifyDecision = 'VERDICT_PENDING_FINDER_REVIEW';
      verifySummary =
        verifyRun?.summary || 'Partial rubric match routed to Finder review.';
    } else if (v === 'REJECTED') {
      verifyStatus = 'ATTENTION';
      verifyDecision = 'VERDICT_REJECTED';
      verifySummary =
        verifyRun?.summary || 'Claim answers did not satisfy the private verification vault.';
    } else {
      verifyStatus = 'IN_PROGRESS';
      verifyDecision = verifyRun?.decision || 'QUESTIONS_GENERATED';
      verifySummary =
        verifyRun?.summary || '3 blind-vault questions issued; awaiting claimant answers.';
    }
  }

  // Determine honest Recovery Coordinator stage status (never marks future stages completed!)
  let recoveryStatus: PipelineStageStatus = 'PENDING';
  let recoveryDecision = 'AWAITING_VERIFICATION';
  let recoverySummary = 'Handover coordination stays pending until ownership is verified.';
  let recoverySourceRun: AgentRunDTO | null = null;

  if (match.status === 'RECOVERED' || match.claim?.verdict === 'RECOVERED') {
    recoveryStatus = 'COMPLETED';
    recoveryDecision = 'ITEM_RECOVERED';
    recoverySourceRun = recoveryMatchRun;
    recoverySummary =
      recoveryMatchRun?.summary ||
      'Handover PIN confirmed by Finder. Recovery completed and closed.';
  } else if (match.claim?.verdict === 'AUTO_VERIFIED') {
    recoveryStatus = 'IN_PROGRESS';
    recoveryDecision = 'HANDOVER_PIN_ISSUED';
    recoverySourceRun = recoveryMatchRun;
    recoverySummary =
      recoveryMatchRun?.summary ||
      'Handover PIN issued to authorized owner. Awaiting Finder confirmation.';
  } else if (match.claim?.verdict === 'PENDING_FINDER_REVIEW') {
    recoveryStatus = 'AWAITING_REVIEW';
    recoveryDecision = 'AWAITING_FINDER_DECISION';
    recoverySummary = 'Awaiting Finder approval or rejection from rubric status summary.';
  } else if (match.status === 'DISMISSED') {
    recoveryStatus = 'ATTENTION';
    recoveryDecision = 'CLAIM_DISMISSED';
    recoverySourceRun = recoveryMatchRun;
    recoverySummary = recoveryMatchRun?.summary || 'Match claim dismissed by Finder.';
  } else if (recoveryIntakeRun && recoveryIntakeRun.decision === 'NOTIFICATIONS_DISPATCHED') {
    recoveryStatus = 'IN_PROGRESS';
    recoveryDecision = 'NOTIFICATIONS_DISPATCHED';
    recoverySourceRun = recoveryIntakeRun;
    recoverySummary =
      recoveryIntakeRun.summary || 'Match notifications sent; awaiting ownership claim.';
  }

  const stages: PipelineStage[] = [
    {
      agentName: 'VisionAgent',
      label: '1. Vision',
      status: visionRun ? 'COMPLETED' : 'PENDING',
      mode: visionRun?.mode ?? null,
      modelUsed: visionRun?.modelUsed ?? null,
      latencyMs: visionRun?.latencyMs ?? null,
      decision: visionRun?.decision ?? 'PENDING',
      summary: visionRun?.summary ?? 'No vision fingerprint logged.',
      timestamp: visionRun?.createdAt ?? null,
    },
    {
      agentName: 'ContextAgent',
      label: '2. Context',
      status: contextRun ? 'COMPLETED' : 'PENDING',
      mode: contextRun?.mode ?? null,
      modelUsed: contextRun?.modelUsed ?? null,
      latencyMs: contextRun?.latencyMs ?? null,
      decision: contextRun?.decision ?? 'PENDING',
      summary: contextRun?.summary ?? 'No context evaluation logged.',
      timestamp: contextRun?.createdAt ?? null,
    },
    {
      agentName: 'MatchingAgent',
      label: '3. Matching',
      status: matchingRun ? 'COMPLETED' : 'COMPLETED',
      mode: matchingRun?.mode ?? 'DETERMINISTIC',
      modelUsed: matchingRun?.modelUsed ?? 'dynamic-modality-scorer-v1',
      latencyMs: matchingRun?.latencyMs ?? null,
      decision: `MATCH_${match.confidenceTier}`,
      summary: `${Math.round(match.overallScore * 100)}% signal · ${Math.round(match.evidenceCompleteness * 100)}% completeness (${match.confidenceTier}).`,
      timestamp: matchingRun?.createdAt ?? match.createdAt,
    },
    {
      agentName: 'VerificationAgent',
      label: '4. Verification',
      status: verifyStatus,
      mode: verifyRun?.mode ?? null,
      modelUsed: verifyRun?.modelUsed ?? null,
      latencyMs: verifyRun?.latencyMs ?? null,
      decision: verifyDecision,
      summary: verifySummary,
      timestamp: verifyRun?.createdAt ?? null,
    },
    {
      agentName: 'RecoveryCoordinator',
      label: '5. Recovery',
      status: recoveryStatus,
      mode: recoverySourceRun?.mode ?? null,
      modelUsed: recoverySourceRun?.modelUsed ?? null,
      latencyMs: recoverySourceRun?.latencyMs ?? null,
      decision: recoveryDecision,
      summary: recoverySummary,
      timestamp: recoverySourceRun?.createdAt ?? null,
    },
  ];

  const relatedRuns = allRuns
    .filter(isCaseItem)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return {
    caseId: match.id,
    title: `${match.lostItem?.title || 'Lost Item'} ↔ ${match.foundItem?.title || 'Found Item'}`,
    subtitle: `${Math.round(match.overallScore * 100)}% Match Signal · ${match.status}`,
    kind: 'MATCH_CASE',
    statusLabel: match.status,
    stages,
    relatedRuns,
  };
}

export function buildAllPipelines(
  matches: EnrichedMatchDTO[],
  items: PublicItemDTO[],
  allRuns: AgentRunDTO[],
): CasePipeline[] {
  const pipelines: CasePipeline[] = matches.map((m) =>
    buildMatchPipeline(m, allRuns),
  );

  const matchedItemIds = new Set<string>();
  for (const m of matches) {
    matchedItemIds.add(m.lostItemId);
    matchedItemIds.add(m.foundItemId);
  }

  for (const item of items) {
    if (matchedItemIds.has(item.id)) continue;
    const itemRuns = allRuns.filter((r) => r.itemId === item.id);
    const vRun = latestRunFor(itemRuns, 'VisionAgent', () => true);
    const cRun = latestRunFor(itemRuns, 'ContextAgent', () => true);
    const mRun = latestRunFor(itemRuns, 'MatchingAgent', () => true);
    const rRun = latestRunFor(itemRuns, 'RecoveryCoordinator', () => true);

    pipelines.push({
      caseId: item.id,
      title: item.title,
      subtitle: `${item.type} · ${item.isDemoSeed ? 'Demo Seeded · ' : ''}${item.status}`,
      kind: 'REPORT_INTAKE',
      statusLabel: item.status,
      relatedRuns: itemRuns.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      stages: [
        {
          agentName: 'VisionAgent',
          label: '1. Vision',
          status: vRun ? 'COMPLETED' : 'PENDING',
          mode: vRun?.mode ?? null,
          modelUsed: vRun?.modelUsed ?? null,
          latencyMs: vRun?.latencyMs ?? null,
          decision: vRun?.decision ?? 'PENDING',
          summary: vRun?.summary ?? 'Awaiting analysis.',
          timestamp: vRun?.createdAt ?? null,
        },
        {
          agentName: 'ContextAgent',
          label: '2. Context',
          status: cRun ? 'COMPLETED' : 'PENDING',
          mode: cRun?.mode ?? null,
          modelUsed: cRun?.modelUsed ?? null,
          latencyMs: cRun?.latencyMs ?? null,
          decision: cRun?.decision ?? 'PENDING',
          summary: cRun?.summary ?? 'Awaiting opposite-type reports.',
          timestamp: cRun?.createdAt ?? null,
        },
        {
          agentName: 'MatchingAgent',
          label: '3. Matching',
          status: mRun ? 'COMPLETED' : 'PENDING',
          mode: mRun?.mode ?? null,
          modelUsed: mRun?.modelUsed ?? null,
          latencyMs: mRun?.latencyMs ?? null,
          decision: mRun?.decision ?? 'PENDING',
          summary: mRun?.summary ?? 'No active candidate pair yet.',
          timestamp: mRun?.createdAt ?? null,
        },
        {
          agentName: 'VerificationAgent',
          label: '4. Verification',
          status: 'PENDING',
          mode: null,
          modelUsed: null,
          latencyMs: null,
          decision: 'AWAITING_MATCH',
          summary: 'Verification remains pending until a candidate match is claimed.',
          timestamp: null,
        },
        {
          agentName: 'RecoveryCoordinator',
          label: '5. Recovery',
          status: rRun ? 'IN_PROGRESS' : 'PENDING',
          mode: rRun?.mode ?? null,
          modelUsed: rRun?.modelUsed ?? null,
          latencyMs: rRun?.latencyMs ?? null,
          decision: rRun?.decision ?? 'MONITORING_OPEN',
          summary: rRun?.summary ?? 'Monitoring global recovery board for matching reports.',
          timestamp: rRun?.createdAt ?? null,
        },
      ],
    });
  }

  return pipelines;
}

export interface BoardFilters {
  statusTab: 'ALL' | 'LOST' | 'FOUND' | 'RECOVERED';
  query: string;
  category: string;
  cityQuery: string;
}

export function filterBoardItems(
  items: PublicItemDTO[],
  filters: BoardFilters,
): PublicItemDTO[] {
  const q = filters.query.trim().toLowerCase();
  const cityQ = filters.cityQuery.trim().toLowerCase();
  return items.filter((item) => {
    if (filters.statusTab === 'LOST' && (item.type !== 'LOST' || item.status === 'RECOVERED')) {
      return false;
    }
    if (filters.statusTab === 'FOUND' && (item.type !== 'FOUND' || item.status === 'RECOVERED')) {
      return false;
    }
    if (filters.statusTab === 'RECOVERED' && item.status !== 'RECOVERED') {
      return false;
    }
    if (filters.category !== 'ALL' && item.category !== filters.category) {
      return false;
    }
    if (cityQ && cityQ !== 'all') {
      const locHay = [
        item.location.city,
        item.location.country,
        item.location.formattedAddress,
        formatShortLocation(item.location),
      ]
        .join(' ')
        .toLowerCase();
      if (!locHay.includes(cityQ)) return false;
    }
    if (q) {
      const hay = [
        item.title,
        item.description,
        item.locationDetail,
        item.location.formattedAddress,
        item.location.city,
        item.location.country,
        item.category,
        item.visualFingerprint.brandOrText || '',
        ...item.visualFingerprint.primaryColors,
        ...item.visualFingerprint.keywords,
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}
