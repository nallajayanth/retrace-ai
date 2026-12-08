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

export interface CampusZone {
  id: string;
  name: string;
  shortName: string;
  x: number;
  y: number;
  adjacent: string[];
  handoverDesk: string;
}

export const CAMPUS_ZONES: CampusZone[] = [
  {
    id: 'science-block',
    name: 'Science & Engineering Block',
    shortName: 'Science Block',
    x: 2,
    y: 3,
    adjacent: ['central-library', 'student-union'],
    handoverDesk: 'Science Block Reception Desk (Ground Floor)',
  },
  {
    id: 'central-library',
    name: 'Central Library',
    shortName: 'Library',
    x: 3,
    y: 2,
    adjacent: ['science-block', 'student-union', 'auditorium'],
    handoverDesk: 'Central Library Circulation & Security Counter',
  },
  {
    id: 'student-union',
    name: 'Student Union & Cafeteria',
    shortName: 'Student Union',
    x: 4,
    y: 3,
    adjacent: ['science-block', 'central-library', 'hostel-north', 'main-gate'],
    handoverDesk: 'Student Union Helpdesk (Lobby)',
  },
  {
    id: 'auditorium',
    name: 'Main Auditorium',
    shortName: 'Auditorium',
    x: 3,
    y: 1,
    adjacent: ['central-library', 'main-gate'],
    handoverDesk: 'Auditorium Info Kiosk',
  },
  {
    id: 'sports-complex',
    name: 'Sports Complex & Gym',
    shortName: 'Sports Complex',
    x: 7,
    y: 6,
    adjacent: ['hostel-north'],
    handoverDesk: 'Sports Complex Equipment Check-In Desk',
  },
  {
    id: 'hostel-north',
    name: 'North Residence Hall',
    shortName: 'North Hostel',
    x: 6,
    y: 4,
    adjacent: ['student-union', 'sports-complex'],
    handoverDesk: 'North Residence Warden Desk',
  },
  {
    id: 'main-gate',
    name: 'Main Gate & Campus Security',
    shortName: 'Main Gate',
    x: 4,
    y: 0,
    adjacent: ['auditorium', 'student-union'],
    handoverDesk: 'Main Gate 24/7 Campus Security Post',
  },
];

export const CAMPUS_ZONE_MAP: Record<string, CampusZone> = Object.fromEntries(
  CAMPUS_ZONES.map((z) => [z.id, z]),
);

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

export const CreateItemInputSchema = z.object({
  type: ItemTypeSchema,
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(100),
  category: z.enum(ITEM_CATEGORIES),
  description: z.string().trim().min(8, 'Please describe the item in at least 8 characters').max(1000),
  campusZoneId: z.string().refine((id) => Boolean(CAMPUS_ZONE_MAP[id]), {
    message: 'Select a valid campus zone',
  }),
  locationDetail: z.string().trim().max(160).optional().default(''),
  occurredAt: z
    .string()
    .refine((val) => !Number.isNaN(Date.parse(val)), {
      message: 'Provide a valid ISO date/time',
    })
    .refine((val) => Date.parse(val) <= Date.now() + 24 * 60 * 60 * 1000, {
      message: 'Date/time cannot be more than 24 hours in the future',
    }),
  reporterAlias: z.string().trim().min(2).max(40).optional().default('Campus Member'),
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
  campusZoneId: string;
  locationDetail: string;
  occurredAt: string;
  createdAt: string;
  reporterAlias: string;
  mediaUrl: string | null;
  hasImage: boolean;
  isDemoSeed: boolean;
  visualFingerprint: VisualFingerprint;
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
  handoverDesk: string | null;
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
