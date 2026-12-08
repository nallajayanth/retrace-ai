import fs from 'node:fs/promises';
import path from 'node:path';
import {
  AgentRunDTO,
  calculateHaversineKm,
  ClaimVerdict,
  ConfidenceTier,
  GeoLocation,
  ItemCategory,
  ItemStatus,
  ItemType,
  MatchStatus,
  ModalityBreakdown,
  NotificationDTO,
  VerificationQuestionPublic,
  VisualFingerprint,
} from '../../shared/domain.js';
import { AppConfig } from '../config/env.js';
import { SupabaseDataStore } from './supabaseDataStore.js';

export interface StoredItemRecord {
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
  mediaId: string | null;
  mediaUrl: string | null;
  hasImage: boolean;
  isDemoSeed: boolean;
  isDemoSession?: boolean;
  visualFingerprint: VisualFingerprint;
  embedding: number[] | null;
}

export interface StoredVaultRecord {
  itemId: string;
  finderPrivateNotes: string;
  concealedTraits: string[];
  createdAt: string;
}

export interface StoredMatchRecord {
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
}

export interface StoredClaimRecord {
  id: string;
  matchId: string;
  claimantAlias: string;
  attemptCount: number;
  maxAttempts: number;
  questions: VerificationQuestionPublic[];
  expectedRubricHints: Array<{ questionId: string; expectedDetail: string }>;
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
  createdAt: string;
  updatedAt: string;
}

export interface VerificationAttemptRecord {
  claimId: string;
  attemptNumber: number;
  responses: Array<{ questionId: string; answer: string }>;
  perQuestionScores: StoredClaimRecord['perQuestionScores'];
  verdict: ClaimVerdict;
  verdictScore: number;
  rationale: string;
  injectionDetected: boolean;
  createdAt: string;
}

export interface StoredMediaRecord {
  id: string;
  itemId?: string | null;
  itemType?: ItemType | null;
  publicBucket?: string;
  publicPath?: string;
  publicUrl?: string;
  privateBucket?: string;
  privatePath?: string;
  mimeType: string;
  byteSize?: number;
  exifStripped?: boolean;
  base64Data?: string;
  privateBase64Data?: string;
  createdAt: string;
}

export interface NearbySearchParams {
  latitude: number;
  longitude: number;
  radiusKm: number;
  type?: ItemType;
  category?: ItemCategory;
  limit?: number;
}

export interface NearbyItemResult {
  item: StoredItemRecord;
  distanceKm: number;
}

export interface DataStore {
  readonly backendName: 'supabase' | 'local-json' | 'memory';
  checkConnectivity(): Promise<boolean>;

  saveItem(item: StoredItemRecord): Promise<void>;
  getItem(id: string): Promise<StoredItemRecord | null>;
  listItems(): Promise<StoredItemRecord[]>;
  updateItemStatus(id: string, status: ItemStatus): Promise<void>;
  searchNearbyItems(params: NearbySearchParams): Promise<NearbyItemResult[]>;

  saveVault(vault: StoredVaultRecord): Promise<void>;
  getVault(itemId: string): Promise<StoredVaultRecord | null>;

  saveMatch(match: StoredMatchRecord): Promise<void>;
  getMatch(id: string): Promise<StoredMatchRecord | null>;
  listMatches(): Promise<StoredMatchRecord[]>;
  updateMatchStatus(id: string, status: MatchStatus): Promise<void>;

  saveClaim(claim: StoredClaimRecord): Promise<void>;
  getClaim(id: string): Promise<StoredClaimRecord | null>;
  getClaimByMatchId(matchId: string): Promise<StoredClaimRecord | null>;
  listClaims(): Promise<StoredClaimRecord[]>;
  saveVerificationAttempt(attempt: VerificationAttemptRecord): Promise<void>;
  listVerificationAttempts(claimId: string): Promise<VerificationAttemptRecord[]>;

  saveAgentRun(run: AgentRunDTO): Promise<void>;
  listAgentRuns(limit?: number): Promise<AgentRunDTO[]>;

  saveNotification(notification: NotificationDTO): Promise<void>;
  listNotifications(limit?: number): Promise<NotificationDTO[]>;
  markNotificationRead(id: string): Promise<void>;

  saveMediaRecord(media: StoredMediaRecord): Promise<void>;
  getMediaRecord(id: string): Promise<StoredMediaRecord | null>;

  clearDemoSeedData(): Promise<void>;
  clearAll(): Promise<void>;
}

interface LocalDbSnapshot {
  items: Record<string, StoredItemRecord>;
  item_vaults: Record<string, StoredVaultRecord>;
  matches: Record<string, StoredMatchRecord>;
  claims: Record<string, StoredClaimRecord>;
  verification_attempts: VerificationAttemptRecord[];
  agent_runs: Record<string, AgentRunDTO>;
  notifications: Record<string, NotificationDTO>;
  report_media: Record<string, StoredMediaRecord>;
}

function emptySnapshot(): LocalDbSnapshot {
  return {
    items: {},
    item_vaults: {},
    matches: {},
    claims: {},
    verification_attempts: [],
    agent_runs: {},
    notifications: {},
    report_media: {},
  };
}

export class LocalDataStore implements DataStore {
  readonly backendName: 'local-json' | 'memory';
  private data: LocalDbSnapshot = emptySnapshot();
  private loaded = false;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(private readonly filePath: string | ':memory:') {
    this.backendName = filePath === ':memory:' ? 'memory' : 'local-json';
  }

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    if (this.filePath === ':memory:') return;
    try {
      const raw = await fs.readFile(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<LocalDbSnapshot>;
      this.data = { ...emptySnapshot(), ...parsed };
    } catch {
      this.data = emptySnapshot();
    }
  }

  private async persist(): Promise<void> {
    if (this.filePath === ':memory:') return;
    const dir = path.dirname(this.filePath);
    const snapshot = JSON.stringify(this.data);
    this.writeChain = this.writeChain.then(async () => {
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(this.filePath, snapshot, 'utf-8');
    });
    await this.writeChain;
  }

  async checkConnectivity(): Promise<boolean> {
    await this.ensureLoaded();
    return true;
  }

  async saveItem(item: StoredItemRecord): Promise<void> {
    await this.ensureLoaded();
    this.data.items[item.id] = structuredClone(item);
    await this.persist();
  }

  async getItem(id: string): Promise<StoredItemRecord | null> {
    await this.ensureLoaded();
    return this.data.items[id] ? structuredClone(this.data.items[id]) : null;
  }

  async listItems(): Promise<StoredItemRecord[]> {
    await this.ensureLoaded();
    return Object.values(this.data.items)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((i) => structuredClone(i));
  }

  async updateItemStatus(id: string, status: ItemStatus): Promise<void> {
    await this.ensureLoaded();
    if (this.data.items[id]) {
      this.data.items[id].status = status;
      await this.persist();
    }
  }

  async searchNearbyItems(params: NearbySearchParams): Promise<NearbyItemResult[]> {
    await this.ensureLoaded();
    const limit = Math.max(1, Math.min(params.limit ?? 60, 200));
    const origin = { latitude: params.latitude, longitude: params.longitude };
    return Object.values(this.data.items)
      .filter((item) => (!params.type || item.type === params.type) && (!params.category || item.category === params.category))
      .map((item) => ({
        item: structuredClone(item),
        distanceKm: calculateHaversineKm(origin, item.location),
      }))
      .filter((entry) => entry.distanceKm <= Math.max(params.radiusKm, 0.1))
      .sort((a, b) => a.distanceKm - b.distanceKm || b.item.createdAt.localeCompare(a.item.createdAt))
      .slice(0, limit);
  }

  async saveVault(vault: StoredVaultRecord): Promise<void> {
    await this.ensureLoaded();
    this.data.item_vaults[vault.itemId] = structuredClone(vault);
    await this.persist();
  }

  async getVault(itemId: string): Promise<StoredVaultRecord | null> {
    await this.ensureLoaded();
    return this.data.item_vaults[itemId] ? structuredClone(this.data.item_vaults[itemId]) : null;
  }

  async saveMatch(match: StoredMatchRecord): Promise<void> {
    await this.ensureLoaded();
    const existingDuplicate = Object.values(this.data.matches).find(
      (m) => m.lostItemId === match.lostItemId && m.foundItemId === match.foundItemId && m.id !== match.id,
    );
    if (existingDuplicate) {
      delete this.data.matches[existingDuplicate.id];
    }
    this.data.matches[match.id] = structuredClone(match);
    await this.persist();
  }

  async getMatch(id: string): Promise<StoredMatchRecord | null> {
    await this.ensureLoaded();
    return this.data.matches[id] ? structuredClone(this.data.matches[id]) : null;
  }

  async listMatches(): Promise<StoredMatchRecord[]> {
    await this.ensureLoaded();
    return Object.values(this.data.matches)
      .sort((a, b) => b.overallScore - a.overallScore)
      .map((m) => structuredClone(m));
  }

  async updateMatchStatus(id: string, status: MatchStatus): Promise<void> {
    await this.ensureLoaded();
    if (this.data.matches[id]) {
      this.data.matches[id].status = status;
      await this.persist();
    }
  }

  async saveClaim(claim: StoredClaimRecord): Promise<void> {
    await this.ensureLoaded();
    this.data.claims[claim.id] = structuredClone(claim);
    await this.persist();
  }

  async getClaim(id: string): Promise<StoredClaimRecord | null> {
    await this.ensureLoaded();
    return this.data.claims[id] ? structuredClone(this.data.claims[id]) : null;
  }

  async getClaimByMatchId(matchId: string): Promise<StoredClaimRecord | null> {
    await this.ensureLoaded();
    const match = Object.values(this.data.claims).find((c) => c.matchId === matchId);
    return match ? structuredClone(match) : null;
  }

  async listClaims(): Promise<StoredClaimRecord[]> {
    await this.ensureLoaded();
    return Object.values(this.data.claims).map((c) => structuredClone(c));
  }

  async saveVerificationAttempt(attempt: VerificationAttemptRecord): Promise<void> {
    await this.ensureLoaded();
    this.data.verification_attempts.push(structuredClone(attempt));
    await this.persist();
  }

  async listVerificationAttempts(claimId: string): Promise<VerificationAttemptRecord[]> {
    await this.ensureLoaded();
    return this.data.verification_attempts
      .filter((a) => a.claimId === claimId)
      .sort((a, b) => a.attemptNumber - b.attemptNumber)
      .map((a) => structuredClone(a));
  }

  async saveAgentRun(run: AgentRunDTO): Promise<void> {
    await this.ensureLoaded();
    this.data.agent_runs[run.id] = structuredClone(run);
    await this.persist();
  }

  async listAgentRuns(limit = 60): Promise<AgentRunDTO[]> {
    await this.ensureLoaded();
    return Object.values(this.data.agent_runs)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
      .map((r) => structuredClone(r));
  }

  async saveNotification(notification: NotificationDTO): Promise<void> {
    await this.ensureLoaded();
    this.data.notifications[notification.id] = structuredClone(notification);
    await this.persist();
  }

  async listNotifications(limit = 40): Promise<NotificationDTO[]> {
    await this.ensureLoaded();
    return Object.values(this.data.notifications)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
      .map((n) => structuredClone(n));
  }

  async markNotificationRead(id: string): Promise<void> {
    await this.ensureLoaded();
    if (this.data.notifications[id]) {
      this.data.notifications[id].read = true;
      await this.persist();
    }
  }

  async saveMediaRecord(media: StoredMediaRecord): Promise<void> {
    await this.ensureLoaded();
    this.data.report_media[media.id] = structuredClone(media);
    await this.persist();
  }

  async getMediaRecord(id: string): Promise<StoredMediaRecord | null> {
    await this.ensureLoaded();
    return this.data.report_media[id] ? structuredClone(this.data.report_media[id]) : null;
  }

  async clearDemoSeedData(): Promise<void> {
    await this.ensureLoaded();
    const demoItemIds = new Set(
      Object.values(this.data.items)
        .filter((i) => i.isDemoSeed || i.isDemoSession)
        .map((i) => i.id),
    );
    for (const id of demoItemIds) {
      const item = this.data.items[id];
      if (item?.mediaId) delete this.data.report_media[item.mediaId];
      delete this.data.items[id];
      delete this.data.item_vaults[id];
    }
    const demoMatchIds = new Set(
      Object.values(this.data.matches)
        .filter((m) => demoItemIds.has(m.lostItemId) || demoItemIds.has(m.foundItemId))
        .map((m) => m.id),
    );
    for (const mId of demoMatchIds) {
      delete this.data.matches[mId];
    }
    const removedClaimIds = new Set<string>();
    for (const [cId, claim] of Object.entries(this.data.claims)) {
      if (demoMatchIds.has(claim.matchId)) {
        removedClaimIds.add(cId);
        delete this.data.claims[cId];
      }
    }
    this.data.verification_attempts = this.data.verification_attempts.filter(
      (a) => !removedClaimIds.has(a.claimId),
    );
    for (const [nId, notif] of Object.entries(this.data.notifications)) {
      if (demoItemIds.has(notif.itemId)) delete this.data.notifications[nId];
    }
    for (const [rId, run] of Object.entries(this.data.agent_runs)) {
      if ((run.itemId && demoItemIds.has(run.itemId)) || (run.matchId && demoMatchIds.has(run.matchId))) {
        delete this.data.agent_runs[rId];
      }
    }
    await this.persist();
  }

  async clearAll(): Promise<void> {
    this.data = emptySnapshot();
    this.loaded = true;
    await this.persist();
  }
}

export function createDataStore(config: AppConfig): DataStore {
  const shouldUseSupabase =
    (config.storageMode === 'supabase' || config.storageMode === 'auto') &&
    Boolean(config.supabaseUrl && config.supabaseServiceKey);

  if (shouldUseSupabase) {
    return new SupabaseDataStore(config.supabaseUrl, config.supabaseServiceKey);
  }

  if (config.nodeEnv === 'production') {
    throw new Error(
      'Supabase credentials (SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY/SUPABASE_SECRET_KEY) are required in production',
    );
  }

  return new LocalDataStore(path.resolve(process.cwd(), '.retrace-local-data', 'store.json'));
}
