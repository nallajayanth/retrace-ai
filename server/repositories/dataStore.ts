import fs from 'node:fs/promises';
import path from 'node:path';
import { Firestore } from '@google-cloud/firestore';
import {
  AgentRunDTO,
  ClaimVerdict,
  ConfidenceTier,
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

export interface StoredItemRecord {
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
  mediaId: string | null;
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
  handoverDesk: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StoredMediaRecord {
  id: string;
  mimeType: string;
  base64Data: string;
  createdAt: string;
}

export interface DataStore {
  readonly backendName: 'firestore' | 'local-json' | 'memory';
  checkConnectivity(): Promise<boolean>;

  saveItem(item: StoredItemRecord): Promise<void>;
  getItem(id: string): Promise<StoredItemRecord | null>;
  listItems(): Promise<StoredItemRecord[]>;
  updateItemStatus(id: string, status: ItemStatus): Promise<void>;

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
    for (const [cId, claim] of Object.entries(this.data.claims)) {
      if (demoMatchIds.has(claim.matchId)) delete this.data.claims[cId];
    }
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

export class FirestoreDataStore implements DataStore {
  readonly backendName = 'firestore' as const;
  private readonly db: Firestore;

  constructor(projectId?: string) {
    this.db = new Firestore({
      ...(projectId ? { projectId } : {}),
      ignoreUndefinedProperties: true,
    });
  }

  async checkConnectivity(): Promise<boolean> {
    try {
      await this.db.collection('items').limit(1).get();
      return true;
    } catch {
      return false;
    }
  }

  async saveItem(item: StoredItemRecord): Promise<void> {
    await this.db.collection('items').doc(item.id).set(item);
  }

  async getItem(id: string): Promise<StoredItemRecord | null> {
    const snap = await this.db.collection('items').doc(id).get();
    return snap.exists ? (snap.data() as StoredItemRecord) : null;
  }

  async listItems(): Promise<StoredItemRecord[]> {
    const snap = await this.db.collection('items').orderBy('createdAt', 'desc').limit(100).get();
    return snap.docs.map((d) => d.data() as StoredItemRecord);
  }

  async updateItemStatus(id: string, status: ItemStatus): Promise<void> {
    await this.db.collection('items').doc(id).update({ status });
  }

  async saveVault(vault: StoredVaultRecord): Promise<void> {
    await this.db.collection('item_vaults').doc(vault.itemId).set(vault);
  }

  async getVault(itemId: string): Promise<StoredVaultRecord | null> {
    const snap = await this.db.collection('item_vaults').doc(itemId).get();
    return snap.exists ? (snap.data() as StoredVaultRecord) : null;
  }

  async saveMatch(match: StoredMatchRecord): Promise<void> {
    await this.db.collection('matches').doc(match.id).set(match);
  }

  async getMatch(id: string): Promise<StoredMatchRecord | null> {
    const snap = await this.db.collection('matches').doc(id).get();
    return snap.exists ? (snap.data() as StoredMatchRecord) : null;
  }

  async listMatches(): Promise<StoredMatchRecord[]> {
    const snap = await this.db.collection('matches').orderBy('overallScore', 'desc').limit(100).get();
    return snap.docs.map((d) => d.data() as StoredMatchRecord);
  }

  async updateMatchStatus(id: string, status: MatchStatus): Promise<void> {
    await this.db.collection('matches').doc(id).update({ status });
  }

  async saveClaim(claim: StoredClaimRecord): Promise<void> {
    await this.db.collection('claims').doc(claim.id).set(claim);
  }

  async getClaim(id: string): Promise<StoredClaimRecord | null> {
    const snap = await this.db.collection('claims').doc(id).get();
    return snap.exists ? (snap.data() as StoredClaimRecord) : null;
  }

  async getClaimByMatchId(matchId: string): Promise<StoredClaimRecord | null> {
    const snap = await this.db.collection('claims').where('matchId', '==', matchId).limit(1).get();
    if (snap.empty) return null;
    return snap.docs[0].data() as StoredClaimRecord;
  }

  async listClaims(): Promise<StoredClaimRecord[]> {
    const snap = await this.db.collection('claims').limit(100).get();
    return snap.docs.map((d) => d.data() as StoredClaimRecord);
  }

  async saveAgentRun(run: AgentRunDTO): Promise<void> {
    await this.db.collection('agent_runs').doc(run.id).set(run);
  }

  async listAgentRuns(limit = 60): Promise<AgentRunDTO[]> {
    const snap = await this.db.collection('agent_runs').orderBy('createdAt', 'desc').limit(limit).get();
    return snap.docs.map((d) => d.data() as AgentRunDTO);
  }

  async saveNotification(notification: NotificationDTO): Promise<void> {
    await this.db.collection('notifications').doc(notification.id).set(notification);
  }

  async listNotifications(limit = 40): Promise<NotificationDTO[]> {
    const snap = await this.db
      .collection('notifications')
      .orderBy('createdAt', 'desc')
      .limit(limit)
      .get();
    return snap.docs.map((d) => d.data() as NotificationDTO);
  }

  async markNotificationRead(id: string): Promise<void> {
    await this.db.collection('notifications').doc(id).update({ read: true });
  }

  async saveMediaRecord(media: StoredMediaRecord): Promise<void> {
    await this.db.collection('report_media').doc(media.id).set(media);
  }

  async getMediaRecord(id: string): Promise<StoredMediaRecord | null> {
    const snap = await this.db.collection('report_media').doc(id).get();
    return snap.exists ? (snap.data() as StoredMediaRecord) : null;
  }

  async clearDemoSeedData(): Promise<void> {
    const [seedSnap, sessionSnap] = await Promise.all([
      this.db.collection('items').where('isDemoSeed', '==', true).get(),
      this.db.collection('items').where('isDemoSession', '==', true).get(),
    ]);
    const allDemoDocs = new Map(
      [...seedSnap.docs, ...sessionSnap.docs].map((d) => [d.id, d]),
    );
    const demoIds = new Set(allDemoDocs.keys());
    if (demoIds.size === 0) return;

    const batch = this.db.batch();
    for (const doc of allDemoDocs.values()) {
      const item = doc.data() as StoredItemRecord;
      if (item.mediaId) {
        batch.delete(this.db.collection('report_media').doc(item.mediaId));
      }
      batch.delete(doc.ref);
      batch.delete(this.db.collection('item_vaults').doc(doc.id));
    }

    const matchesSnap = await this.db.collection('matches').get();
    const demoMatchIds = new Set<string>();
    for (const mDoc of matchesSnap.docs) {
      const m = mDoc.data() as StoredMatchRecord;
      if (demoIds.has(m.lostItemId) || demoIds.has(m.foundItemId)) {
        demoMatchIds.add(mDoc.id);
        batch.delete(mDoc.ref);
      }
    }

    const claimsSnap = await this.db.collection('claims').get();
    for (const cDoc of claimsSnap.docs) {
      const c = cDoc.data() as StoredClaimRecord;
      if (demoMatchIds.has(c.matchId)) batch.delete(cDoc.ref);
    }

    const notifSnap = await this.db.collection('notifications').get();
    for (const nDoc of notifSnap.docs) {
      const n = nDoc.data() as NotificationDTO;
      if (demoIds.has(n.itemId)) batch.delete(nDoc.ref);
    }

    const runsSnap = await this.db.collection('agent_runs').get();
    for (const rDoc of runsSnap.docs) {
      const r = rDoc.data() as AgentRunDTO;
      if ((r.itemId && demoIds.has(r.itemId)) || (r.matchId && demoMatchIds.has(r.matchId))) {
        batch.delete(rDoc.ref);
      }
    }

    await batch.commit();
  }

  async clearAll(): Promise<void> {
    const collections = [
      'items',
      'item_vaults',
      'matches',
      'claims',
      'agent_runs',
      'notifications',
      'report_media',
    ];
    for (const col of collections) {
      const snap = await this.db.collection(col).limit(200).get();
      if (!snap.empty) {
        const batch = this.db.batch();
        snap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    }
  }
}

export function createDataStore(config: AppConfig): DataStore {
  const shouldUseFirestore =
    config.storageMode === 'firestore' ||
    (config.storageMode === 'auto' &&
      Boolean(
        process.env.K_SERVICE ||
          config.googleCloudProject ||
          process.env.GOOGLE_APPLICATION_CREDENTIALS,
      ));

  if (shouldUseFirestore) {
    return new FirestoreDataStore(config.googleCloudProject || undefined);
  }

  return new LocalDataStore(path.resolve(process.cwd(), '.retrace-local-data', 'store.json'));
}
