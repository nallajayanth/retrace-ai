import { z } from 'zod';

export const ITEM_CATEGORIES = [
  'Backpacks & Bags',
  'Electronics',
  'ID Cards & Wallets',
  'Keys & Accessories',
  'Books & Notes',
  'Personal Gear',
] as const;

export type ItemCategory = (typeof ITEM_CATEGORIES)[number];

export const GeoLocationSchema = z.object({
  latitude: z.coerce.number().min(-90, 'Latitude must be >= -90').max(90, 'Latitude must be <= 90'),
  longitude: z.coerce
    .number()
    .min(-180, 'Longitude must be >= -180')
    .max(180, 'Longitude must be <= 180'),
  formattedAddress: z
    .string()
    .trim()
    .min(2, 'Provide a location or address')
    .max(240, 'Location address is too long'),
  city: z.string().trim().max(100).optional().default(''),
  country: z.string().trim().max(100).optional().default(''),
  placeId: z
    .string()
    .trim()
    .max(160)
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
});

export type GeoLocation = z.infer<typeof GeoLocationSchema>;

export interface GeocodeSuggestion {
  placeId: string;
  formattedAddress: string;
  city: string;
  country: string;
  latitude: number;
  longitude: number;
}

/**
 * Computes great-circle distance in kilometers between two WGS84 coordinates.
 */
export function calculateHaversineKm(
  a: Pick<GeoLocation, 'latitude' | 'longitude'>,
  b: Pick<GeoLocation, 'latitude' | 'longitude'>,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const earthRadiusKm = 6371;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat +
    Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
  return Number((earthRadiusKm * c).toFixed(2));
}

export function formatShortLocation(loc: GeoLocation): string {
  const parts = [loc.city, loc.country].filter((p) => p && p.trim().length > 0);
  if (parts.length > 0) {
    return parts.join(', ');
  }
  return loc.formattedAddress;
}

/**
 * Rounds coordinates slightly for privacy-preserving public map pins (~110m precision).
 */
export function jitterPublicCoordinate(value: number, seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  const offsetDeg = ((Math.abs(hash) % 9) - 4) * 0.0002;
  return Number((value + offsetDeg).toFixed(4));
}

export const ItemTypeSchema = z.enum(['LOST', 'FOUND']);
export type ItemType = z.infer<typeof ItemTypeSchema>;

export const ItemStatusSchema = z.enum(['OPEN', 'MATCHED', 'CLAIM_ACTIVE', 'RECOVERED']);
export type ItemStatus = z.infer<typeof ItemStatusSchema>;

export const VisualFingerprintSchema = z.object({
  category: z.string(),
  primaryColors: z.array(z.string()).default([]),
  secondaryColors: z.array(z.string()).default([]),
  brandOrText: z.string().nullable().default(null),
  materialOrTexture: z.string().nullable().default(null),
  distinctiveFeatures: z.array(z.string()).default([]),
  conditionNotes: z.string().nullable().default(null),
  keywords: z.array(z.string()).default([]),
});
export type VisualFingerprint = z.infer<typeof VisualFingerprintSchema>;

function parseLocationInput(raw: unknown): unknown {
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  }
  return raw;
}

export const CreateItemInputSchema = z.object({
  type: ItemTypeSchema,
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(100),
  category: z.enum(ITEM_CATEGORIES),
  description: z.string().trim().min(8, 'Please describe the item in at least 8 characters').max(1000),
  location: z.preprocess(parseLocationInput, GeoLocationSchema),
  locationDetail: z.string().trim().max(160).optional().default(''),
  occurredAt: z
    .string()
    .refine((val) => !Number.isNaN(Date.parse(val)), {
      message: 'Provide a valid ISO date/time',
    })
    .refine((val) => Date.parse(val) <= Date.now() + 24 * 60 * 60 * 1000, {
      message: 'Date/time cannot be more than 24 hours in the future',
    }),
  reporterAlias: z.string().trim().min(2).max(40).optional().default('Community Member'),
  privateNotes: z.string().trim().max(600).optional().default(''),
  isDemoSession: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .transform((v) => v === true || v === 'true')
    .optional()
    .default(false),
});
export type CreateItemInput = z.infer<typeof CreateItemInputSchema>;

export interface PublicItemDTO {
  id: string;
  type: ItemType;
  status: ItemStatus;
  title: string;
  category: ItemCategory;
  description: string;
  location: GeoLocation;
  locationDetail: string;
  occurredAt: string;
  createdAt: string;
  reporterAlias: string;
  mediaUrl: string | null;
  hasImage: boolean;
  isDemoSeed: boolean;
  visualFingerprint: VisualFingerprint;
  distanceKm?: number;
}

export type ConfidenceTier =
  | 'HIGH_EVIDENCE'
  | 'MODERATE_EVIDENCE'
  | 'INSUFFICIENT_EVIDENCE';

export type MatchStatus =
  | 'CANDIDATE'
  | 'DISMISSED'
  | 'CLAIM_ACTIVE'
  | 'PENDING_FINDER_REVIEW'
  | 'VERIFIED'
  | 'RECOVERED';

export interface ModalityBreakdown {
  visualEmbedding: number | null;
  attributeMatch: number;
  locationProximity: number;
  temporalPlausibility: number;
  weightsUsed: {
    visualEmbedding: number;
    attributeMatch: number;
    locationProximity: number;
    temporalPlausibility: number;
  };
}

export interface MatchDTO {
  id: string;
  lostItemId: string;
  foundItemId: string;
  overallScore: number;
  evidenceCompleteness: number;
  confidenceTier: ConfidenceTier;
  modalityBreakdown: ModalityBreakdown;
  supportingEvidence: string[];
  conflictingEvidence: string[];
  missingSignals: string[];
  distanceKm?: number | null;
  status: MatchStatus;
  createdAt: string;
  lostItem?: PublicItemDTO;
  foundItem?: PublicItemDTO;
}

export type ClaimVerdict =
  | 'PENDING'
  | 'AUTO_VERIFIED'
  | 'PENDING_FINDER_REVIEW'
  | 'REJECTED'
  | 'RECOVERED';

export interface VerificationQuestionPublic {
  id: string;
  prompt: string;
  traitType: 'CONCEALED_DETAIL' | 'CONTEXTUAL' | 'VISUAL_SUBTLE';
}

export interface ClaimPublicDTO {
  id: string;
  matchId: string;
  claimantAlias: string;
  attemptCount: number;
  maxAttempts: number;
  questions: VerificationQuestionPublic[];
  responses: Array<{ questionId: string; answer: string }>;
  perQuestionScores: Array<{
    questionId: string;
    score: number;
    status: 'PASS' | 'PARTIAL' | 'FAIL';
    feedback: string;
  }>;
  verdict: ClaimVerdict;
  verdictScore: number | null;
  verdictRationale: string | null;
  handoverPin: string | null;
  handoverLocation: string | null;
  updatedAt: string;
}

export type AgentName =
  | 'VisionAgent'
  | 'ContextAgent'
  | 'MatchingAgent'
  | 'VerificationAgent'
  | 'RecoveryCoordinator';

export type ExecutionMode = 'AI' | 'DETERMINISTIC' | 'FALLBACK';

export interface AgentRunDTO {
  id: string;
  correlationId: string;
  itemId: string | null;
  matchId: string | null;
  agentName: AgentName;
  decision: string;
  mode: ExecutionMode;
  modelUsed: string | null;
  latencyMs: number;
  summary: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface NotificationDTO {
  id: string;
  recipientRole: 'OWNER' | 'FINDER';
  itemId: string;
  matchId: string | null;
  title: string;
  body: string;
  channel: 'IN_APP' | 'SIMULATED_EMAIL';
  read: boolean;
  createdAt: string;
}
