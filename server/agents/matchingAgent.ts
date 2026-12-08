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

  // 2. Attribute & Description Fingerprint overlap (never reward missing evidence)
  const lostColors = lostItem.visualFingerprint.primaryColors;
  const foundColors = foundItem.visualFingerprint.primaryColors;
  const colorOverlap = jaccardOverlap(lostColors, foundColors);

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

  let brandScore: number | null = null;
  let brandConflict = false;
  const lostBrand = lostItem.visualFingerprint.brandOrText?.toLowerCase().trim() || '';
  const foundBrand = foundItem.visualFingerprint.brandOrText?.toLowerCase().trim() || '';
  if (lostBrand && foundBrand) {
    if (lostBrand === foundBrand || lostBrand.includes(foundBrand) || foundBrand.includes(lostBrand)) {
      brandScore = 1.0;
      supportingEvidence.push(`Matching brand/text marker: "${foundItem.visualFingerprint.brandOrText}".`);
    } else {
      brandScore = 0.0;
      brandConflict = true;
      conflictingEvidence.push(
        `Brand mismatch: lost specifies "${lostItem.visualFingerprint.brandOrText}", found specifies "${foundItem.visualFingerprint.brandOrText}".`,
      );
    }
  } else {
    missingSignals.push('Brand or explicit text label missing on at least one report.');
  }

  let colorConflict = false;
  const hasBothColors = lostColors.length > 0 && foundColors.length > 0;
  if (colorOverlap.shared.length > 0) {
    supportingEvidence.push(`Shared primary color(s): ${colorOverlap.shared.join(', ')}.`);
  } else if (hasBothColors) {
    colorConflict = true;
    conflictingEvidence.push(
      `Color divergence: lost (${lostColors.join('/')}) vs found (${foundColors.join('/')}).`,
    );
  } else {
    missingSignals.push('Primary color missing on at least one report.');
  }

  let materialScore: number | null = null;
  let materialConflict = false;
  const lostMaterial = lostItem.visualFingerprint.materialOrTexture?.toLowerCase().trim() || '';
  const foundMaterial = foundItem.visualFingerprint.materialOrTexture?.toLowerCase().trim() || '';
  if (lostMaterial && foundMaterial) {
    if (lostMaterial === foundMaterial) {
      materialScore = 1.0;
      supportingEvidence.push(`Matching material/texture: ${foundMaterial}.`);
    } else {
      materialScore = 0.0;
      materialConflict = true;
      conflictingEvidence.push(`Material mismatch: lost (${lostMaterial}) vs found (${foundMaterial}).`);
    }
  }

  if (featureOverlap.shared.length > 0) {
    supportingEvidence.push(
      `Shared descriptive traits: ${featureOverlap.shared.slice(0, 5).join(', ')}.`,
    );
  }

  const attrParts: Array<{ score: number; weight: number }> = [
    { score: featureOverlap.score, weight: 0.42 },
  ];
  if (hasBothColors) attrParts.push({ score: colorOverlap.score, weight: 0.25 });
  if (brandScore !== null) attrParts.push({ score: brandScore, weight: 0.23 });
  if (materialScore !== null) attrParts.push({ score: materialScore, weight: 0.1 });

  const attrWeightSum = attrParts.reduce((acc, p) => acc + p.weight, 0) || 1;
  const attributeMatch = Math.max(
    0,
    Math.min(
      1,
      attrParts.reduce((acc, p) => acc + p.score * (p.weight / attrWeightSum), 0),
    ),
  );

  // 3. Modality-Aware Dynamic Re-Weighting (location is a weighted evidence signal, not a hard gate)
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

  // Strong conflict penalties prevent unrelated items or wrong brands from cluttering investigations
  const conflictCount =
    (brandConflict ? 1 : 0) + (colorConflict ? 1 : 0) + (materialConflict ? 1 : 0);
  if (brandConflict) {
    overallScore = Math.max(0, overallScore - 0.22);
    overallScore = Math.min(overallScore, 0.42);
  } else if (conflictCount > 0) {
    overallScore = Math.max(0, overallScore - conflictCount * 0.12);
  }

  // Require real item similarity: proximity + timing alone cannot create false matches
  const hasMeaningfulTraitOrVisualMatch =
    attributeMatch >= 0.12 || (rawEmbeddingSim !== null && rawEmbeddingSim >= 0.6);
  if (!hasMeaningfulTraitOrVisualMatch) {
    overallScore = Math.min(overallScore, 0.28);
    conflictingEvidence.push('Insufficient shared visual or descriptive item traits.');
  }

  if (rawEmbeddingSim !== null && rawEmbeddingSim >= 0.72) {
    supportingEvidence.push(
      `High multimodal semantic similarity (${Math.round(rawEmbeddingSim * 100)}%).`,
    );
  }

  // Guardrails ONLY on true hard contradictions (category mismatch or found-before-lost anomaly)
  if (contextEval.decision === 'CATEGORY_MISMATCH') {
    overallScore = Math.min(overallScore, 0.24);
  } else if (contextEval.decision === 'TEMPORAL_ANOMALY' || contextEval.hardContradiction) {
    overallScore = Math.min(overallScore, 0.38);
  }

  overallScore = Math.max(0, Math.min(1, overallScore));

  // 4. Evidence Completeness (honest uncertainty reporting)
  let completeness = 0.25;
  completeness += 0.15; // geo coordinates + timestamp validated
  if (bothHaveImages) completeness += 0.3;
  else if (lostItem.hasImage || foundItem.hasImage) completeness += 0.15;
  if (lostBrand || foundBrand) completeness += 0.1;
  if (lostItem.locationDetail && foundItem.locationDetail) completeness += 0.1;
  else if (lostItem.locationDetail || foundItem.locationDetail) completeness += 0.05;
  if (rawEmbeddingSim !== null && bothHaveImages) completeness += 0.1;
  completeness = Math.min(1, Number(completeness.toFixed(2)));

  let confidenceTier: ConfidenceTier = 'INSUFFICIENT_EVIDENCE';
  if (
    !contextEval.hardContradiction &&
    !brandConflict &&
    hasMeaningfulTraitOrVisualMatch &&
    overallScore >= 0.72 &&
    completeness >= 0.6
  ) {
    confidenceTier = 'HIGH_EVIDENCE';
  } else if (
    !contextEval.hardContradiction &&
    !brandConflict &&
    hasMeaningfulTraitOrVisualMatch &&
    overallScore >= 0.5 &&
    completeness >= 0.45
  ) {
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
    distanceKm: contextEval.distanceKm,
    status: 'CANDIDATE',
    createdAt: new Date().toISOString(),
  };
}
