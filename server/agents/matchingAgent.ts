import crypto from 'node:crypto';
import {
  ConfidenceTier,
  ModalityBreakdown,
} from '../../shared/domain.js';
import { StoredItemRecord, StoredMatchRecord } from '../repositories/dataStore.js';
import { ContextEvaluation } from './contextAgent.js';
import { DESCRIPTIVE_STOP_WORDS } from './visionAgent.js';

export function cosineSimilarity(a: number[] | null, b: number[] | null): number | null {
  if (!a || !b || a.length === 0 || a.length !== b.length) return null;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  if (magA === 0 || magB === 0) return null;
  const raw = dot / (Math.sqrt(magA) * Math.sqrt(magB));
  return Math.max(0, Math.min(1, raw));
}

function jaccardOverlap(a: string[], b: string[]): { score: number; shared: string[] } {
  const normalize = (arr: string[]) =>
    new Set(
      arr
        .map((s) => s.trim().toLowerCase())
        .filter((s) => s.length >= 3 && !DESCRIPTIVE_STOP_WORDS.has(s)),
    );
  const setA = normalize(a);
  const setB = normalize(b);
  if (setA.size === 0 || setB.size === 0) return { score: 0, shared: [] };
  const shared: string[] = [];
  for (const token of setA) {
    if (setB.has(token)) shared.push(token);
  }
  const unionSize = new Set([...setA, ...setB]).size;
  return { score: unionSize === 0 ? 0 : shared.length / unionSize, shared };
}

function tokenizeDescription(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !DESCRIPTIVE_STOP_WORDS.has(w));
}

function normalizePercentWeights(raw: {
  visualEmbedding: number;
  attributeMatch: number;
  locationProximity: number;
  temporalPlausibility: number;
}) {
  const keys = [
    'visualEmbedding',
    'attributeMatch',
    'locationProximity',
    'temporalPlausibility',
  ] as const;
  const total = keys.reduce((acc, k) => acc + raw[k], 0) || 1;
  const exactPcts = keys.map((k) => (raw[k] / total) * 100);
  const floors = exactPcts.map((p) => Math.floor(p));
  let remainder = 100 - floors.reduce((a, b) => a + b, 0);

  const rankedIndices = exactPcts
    .map((p, idx) => ({ idx, frac: p - floors[idx] }))
    .sort((a, b) => b.frac - a.frac);

  for (let i = 0; i < rankedIndices.length && remainder > 0; i += 1) {
    if (raw[keys[rankedIndices[i].idx]] > 0) {
      floors[rankedIndices[i].idx] += 1;
      remainder -= 1;
    }
  }

  return {
    visualEmbedding: Number((floors[0] / 100).toFixed(2)),
    attributeMatch: Number((floors[1] / 100).toFixed(2)),
    locationProximity: Number((floors[2] / 100).toFixed(2)),
    temporalPlausibility: Number((floors[3] / 100).toFixed(2)),
  };
}

export function scoreCandidateMatch(
  lostItem: StoredItemRecord,
  foundItem: StoredItemRecord,
  contextEval: ContextEvaluation,
): StoredMatchRecord {
  const supportingEvidence = [...contextEval.supportingNotes];
  const conflictingEvidence = [...contextEval.conflictingNotes];
  const missingSignals: string[] = [];

  // 1. Visual/Multimodal Embedding similarity (available when both have embeddings)
  const rawEmbeddingSim = cosineSimilarity(lostItem.embedding, foundItem.embedding);
  const bothHaveImages = lostItem.hasImage && foundItem.hasImage;
  if (!lostItem.hasImage) missingSignals.push('Lost report has no uploaded photo.');
  if (!foundItem.hasImage) missingSignals.push('Found report has no uploaded photo.');

  // 2. Attribute & Description Fingerprint overlap
  const colorOverlap = jaccardOverlap(
    lostItem.visualFingerprint.primaryColors,
    foundItem.visualFingerprint.primaryColors,
  );
  const featureOverlap = jaccardOverlap(
    [
      ...lostItem.visualFingerprint.distinctiveFeatures,
      ...lostItem.visualFingerprint.keywords,
      ...tokenizeDescription(`${lostItem.title} ${lostItem.description}`),
    ],
    [
      ...foundItem.visualFingerprint.distinctiveFeatures,
      ...foundItem.visualFingerprint.keywords,
      ...tokenizeDescription(`${foundItem.title} ${foundItem.description}`),
    ],
  );

  let brandScore = 0.5;
  const lostBrand = lostItem.visualFingerprint.brandOrText?.toLowerCase().trim() || '';
  const foundBrand = foundItem.visualFingerprint.brandOrText?.toLowerCase().trim() || '';
  if (lostBrand && foundBrand) {
    if (lostBrand === foundBrand || lostBrand.includes(foundBrand) || foundBrand.includes(lostBrand)) {
      brandScore = 1.0;
      supportingEvidence.push(`Matching brand/text marker: "${foundItem.visualFingerprint.brandOrText}".`);
    } else {
      brandScore = 0.05;
      conflictingEvidence.push(
        `Brand mismatch: lost specifies "${lostItem.visualFingerprint.brandOrText}", found specifies "${foundItem.visualFingerprint.brandOrText}".`,
      );
    }
  } else {
    missingSignals.push('Brand or explicit text label missing on at least one report.');
  }

  if (colorOverlap.shared.length > 0) {
    supportingEvidence.push(`Shared primary color(s): ${colorOverlap.shared.join(', ')}.`);
  } else if (
    lostItem.visualFingerprint.primaryColors.length > 0 &&
    foundItem.visualFingerprint.primaryColors.length > 0
  ) {
    conflictingEvidence.push(
      `Color divergence: lost (${lostItem.visualFingerprint.primaryColors.join('/')}) vs found (${foundItem.visualFingerprint.primaryColors.join('/')}).`,
    );
  }

  if (featureOverlap.shared.length > 0) {
    supportingEvidence.push(
      `Shared descriptive traits: ${featureOverlap.shared.slice(0, 5).join(', ')}.`,
    );
  }

  const attributeMatch = Math.min(
    1,
    colorOverlap.score * 0.35 + featureOverlap.score * 0.45 + brandScore * 0.2,
  );

  // 3. Modality-Aware Dynamic Re-Weighting
  const baseWeights = {
    visualEmbedding: rawEmbeddingSim !== null ? (bothHaveImages ? 0.35 : 0.22) : 0,
    attributeMatch: 0.28,
    locationProximity: 0.22,
    temporalPlausibility: 0.15,
  };
  const weightsUsed = normalizePercentWeights(baseWeights);

  let overallScore =
    (rawEmbeddingSim ?? 0) * weightsUsed.visualEmbedding +
    attributeMatch * weightsUsed.attributeMatch +
    contextEval.locationScore * weightsUsed.locationProximity +
    contextEval.temporalScore * weightsUsed.temporalPlausibility;

  if (rawEmbeddingSim !== null && rawEmbeddingSim >= 0.72) {
    supportingEvidence.push(
      `High multimodal semantic similarity (${Math.round(rawEmbeddingSim * 100)}%).`,
    );
  }

  // Cap score on hard contradictions so misleading high % never shows
  if (contextEval.hardContradiction) {
    overallScore = Math.min(overallScore, 0.38);
  }

  // 4. Evidence Completeness (honest uncertainty reporting)
  let completeness = 0.25; // baseline text + category
  completeness += 0.15; // campus zone + timestamp always validated
  if (bothHaveImages) completeness += 0.3;
  else if (lostItem.hasImage || foundItem.hasImage) completeness += 0.15;
  if (lostBrand || foundBrand) completeness += 0.1;
  if (lostItem.locationDetail && foundItem.locationDetail) completeness += 0.1;
  else if (lostItem.locationDetail || foundItem.locationDetail) completeness += 0.05;
  if (rawEmbeddingSim !== null && bothHaveImages) completeness += 0.1;
  completeness = Math.min(1, Number(completeness.toFixed(2)));

  let confidenceTier: ConfidenceTier = 'INSUFFICIENT_EVIDENCE';
  if (!contextEval.hardContradiction && overallScore >= 0.72 && completeness >= 0.6) {
    confidenceTier = 'HIGH_EVIDENCE';
  } else if (!contextEval.hardContradiction && overallScore >= 0.5 && completeness >= 0.45) {
    confidenceTier = 'MODERATE_EVIDENCE';
  }

  const modalityBreakdown: ModalityBreakdown = {
    visualEmbedding: rawEmbeddingSim !== null ? Number(rawEmbeddingSim.toFixed(3)) : null,
    attributeMatch: Number(attributeMatch.toFixed(3)),
    locationProximity: Number(contextEval.locationScore.toFixed(3)),
    temporalPlausibility: Number(contextEval.temporalScore.toFixed(3)),
    weightsUsed,
  };

  return {
    id: `match-${crypto.randomUUID().slice(0, 8)}`,
    lostItemId: lostItem.id,
    foundItemId: foundItem.id,
    overallScore: Number(overallScore.toFixed(3)),
    evidenceCompleteness: completeness,
    confidenceTier,
    modalityBreakdown,
    supportingEvidence,
    conflictingEvidence,
    missingSignals,
    status: 'CANDIDATE',
    createdAt: new Date().toISOString(),
  };
}
