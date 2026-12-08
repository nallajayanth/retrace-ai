import { createClient, SupabaseClient } from '@supabase/supabase-js';
import {
  AgentRunDTO,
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
import type {
  DataStore,
  NearbyItemResult,
  NearbySearchParams,
  StoredClaimRecord,
  StoredItemRecord,
  StoredMatchRecord,
  StoredMediaRecord,
  StoredVaultRecord,
  VerificationAttemptRecord,
} from './dataStore.js';

interface ItemRow {
  id: string;
  reporter_alias: string;
  status: ItemStatus;
  title: string;
  category: ItemCategory;
  description: string;
  location_detail: string;
  latitude: number;
  longitude: number;
  formatted_address: string;
  city: string;
  country: string;
  place_id: string | null;
  occurred_at: string;
  media_id: string | null;
  has_image: boolean;
  is_demo_seed: boolean;
  is_demo_session: boolean;
  visual_fingerprint: VisualFingerprint;
  embedding_json: number[] | null;
  created_at: string;
}

interface RecoveryRow {
  claim_id: string;
  match_id: string;
  handover_pin: string;
  handover_location: string;
  issued_at: string;
  confirmed_at: string | null;
}

interface ClaimRow {
  id: string;
  match_id: string;
  claimant_alias: string;
  attempt_count: number;
  max_attempts: number;
  questions: VerificationQuestionPublic[];
  expected_rubric_hints: Array<{ questionId: string; expectedDetail: string }>;
  responses: Array<{ questionId: string; answer: string }>;
  per_question_scores: StoredClaimRecord['perQuestionScores'];
  verdict: ClaimVerdict;
  verdict_score: number | null;
  verdict_rationale: string | null;
  created_at: string;
  updated_at: string;
}

function toPointWkt(loc: Pick<GeoLocation, 'latitude' | 'longitude'>): string {
  return `SRID=4326;POINT(${loc.longitude} ${loc.latitude})`;
}

function rowToItem(row: ItemRow, type: ItemType, mediaUrlMap?: Map<string, string>): StoredItemRecord {
  return {
    id: row.id,
    type,
    status: row.status,
    title: row.title,
    category: row.category,
    description: row.description,
    location: {
      latitude: row.latitude,
      longitude: row.longitude,
      formattedAddress: row.formatted_address,
      city: row.city ?? '',
      country: row.country ?? '',
      placeId: row.place_id ?? null,
    },
    locationDetail: row.location_detail ?? '',
    occurredAt: new Date(row.occurred_at).toISOString(),
    createdAt: new Date(row.created_at).toISOString(),
    reporterAlias: row.reporter_alias,
    mediaId: row.media_id,
    mediaUrl: row.media_id ? (mediaUrlMap?.get(row.media_id) ?? `/api/media/${row.media_id}`) : null,
    hasImage: row.has_image,
    isDemoSeed: row.is_demo_seed,
    isDemoSession: row.is_demo_session,
    visualFingerprint: row.visual_fingerprint,
    embedding: Array.isArray(row.embedding_json) ? row.embedding_json : null,
  };
}

function itemToRow(item: StoredItemRecord) {
  return {
    id: item.id,
    reporter_alias: item.reporterAlias,
    status: item.status,
    title: item.title,
    category: item.category,
    description: item.description,
    location_detail: item.locationDetail,
    location_point: toPointWkt(item.location),
    latitude: item.location.latitude,
    longitude: item.location.longitude,
    formatted_address: item.location.formattedAddress,
    city: item.location.city,
    country: item.location.country,
    place_id: item.location.placeId,
    occurred_at: item.occurredAt,
    media_id: item.mediaId,
    has_image: item.hasImage,
    is_demo_seed: item.isDemoSeed,
    is_demo_session: Boolean(item.isDemoSession),
    visual_fingerprint: item.visualFingerprint,
    embedding_json: item.embedding,
    created_at: item.createdAt,
  };
}

export class SupabaseDataStore implements DataStore {
  readonly backendName = 'supabase' as const;
  private readonly client: SupabaseClient;

  constructor(supabaseUrl: string, serviceKey: string) {
    this.client = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  getClient(): SupabaseClient {
    return this.client;
  }

  async checkConnectivity(): Promise<boolean> {
    try {
      const { error } = await this.client.from('lost_items').select('id').limit(1);
      return !error;
    } catch {
      return false;
    }
  }

  private tableForType(type: ItemType): 'lost_items' | 'found_items' {
    return type === 'LOST' ? 'lost_items' : 'found_items';
  }

  private async getMediaUrlMap(mediaIds: string[]): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    const unique = [...new Set(mediaIds.filter(Boolean))];
    if (unique.length === 0) return map;
    const { data } = await this.client
      .from('item_images')
      .select('id, public_url')
      .in('id', unique);
    for (const row of data ?? []) {
      if (row.id && row.public_url) {
        map.set(row.id as string, row.public_url as string);
      }
    }
    return map;
  }

  async saveItem(item: StoredItemRecord): Promise<void> {
    const table = this.tableForType(item.type);
    const { error } = await this.client.from(table).upsert(itemToRow(item), { onConflict: 'id' });
    if (error) {
      throw new Error(`Supabase saveItem(${table}) failed: ${error.message}`);
    }
  }

  async getItem(id: string): Promise<StoredItemRecord | null> {
    const [lostRes, foundRes] = await Promise.all([
      this.client.from('lost_items').select('*').eq('id', id).maybeSingle(),
      this.client.from('found_items').select('*').eq('id', id).maybeSingle(),
    ]);
    if (lostRes.error) throw new Error(`Supabase getItem(lost_items) failed: ${lostRes.error.message}`);
    if (foundRes.error) throw new Error(`Supabase getItem(found_items) failed: ${foundRes.error.message}`);

    const row = (lostRes.data as ItemRow | null) ?? (foundRes.data as ItemRow | null);
    if (!row) return null;
    const type: ItemType = lostRes.data ? 'LOST' : 'FOUND';
    const urlMap = row.media_id ? await this.getMediaUrlMap([row.media_id]) : undefined;
    return rowToItem(row, type, urlMap);
  }

  async listItems(): Promise<StoredItemRecord[]> {
    const [lostRes, foundRes] = await Promise.all([
      this.client.from('lost_items').select('*').order('created_at', { ascending: false }),
      this.client.from('found_items').select('*').order('created_at', { ascending: false }),
    ]);
    if (lostRes.error) throw new Error(`Supabase listItems(lost_items) failed: ${lostRes.error.message}`);
    if (foundRes.error) throw new Error(`Supabase listItems(found_items) failed: ${foundRes.error.message}`);

    const lostRows = (lostRes.data ?? []) as ItemRow[];
    const foundRows = (foundRes.data ?? []) as ItemRow[];
    const mediaIds = [...lostRows, ...foundRows]
      .map((r) => r.media_id)
      .filter((m): m is string => Boolean(m));
    const urlMap = await this.getMediaUrlMap(mediaIds);

    return [
      ...lostRows.map((r) => rowToItem(r, 'LOST', urlMap)),
      ...foundRows.map((r) => rowToItem(r, 'FOUND', urlMap)),
    ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async updateItemStatus(id: string, status: ItemStatus): Promise<void> {
    const [lostRes, foundRes] = await Promise.all([
      this.client.from('lost_items').update({ status }).eq('id', id),
      this.client.from('found_items').update({ status }).eq('id', id),
    ]);
    if (lostRes.error) throw new Error(`Supabase updateItemStatus(lost_items): ${lostRes.error.message}`);
    if (foundRes.error) throw new Error(`Supabase updateItemStatus(found_items): ${foundRes.error.message}`);
  }

  async searchNearbyItems(params: NearbySearchParams): Promise<NearbyItemResult[]> {
    const { data, error } = await this.client.rpc('search_nearby_items', {
      target_lat: params.latitude,
      target_lng: params.longitude,
      radius_km: params.radiusKm,
      target_type: params.type ?? null,
      target_category: params.category ?? null,
      max_results: params.limit ?? 60,
    });
    if (error) {
      throw new Error(`PostGIS search_nearby_items failed: ${error.message}`);
    }

    const rows = (data ?? []) as Array<
      ItemRow & { item_type: ItemType; distance_km: number }
    >;
    const mediaIds = rows.map((r) => r.media_id).filter((m): m is string => Boolean(m));
    const urlMap = await this.getMediaUrlMap(mediaIds);

    return rows.map((row) => ({
      item: rowToItem(row, row.item_type, urlMap),
      distanceKm: Number(Number(row.distance_km).toFixed(2)),
    }));
  }

  async saveVault(vault: StoredVaultRecord): Promise<void> {
    const item = await this.getItem(vault.itemId);
    const { error } = await this.client.from('item_vaults').upsert(
      {
        item_id: vault.itemId,
        item_type: item?.type ?? 'FOUND',
        finder_private_notes: vault.finderPrivateNotes,
        concealed_traits: vault.concealedTraits,
        created_at: vault.createdAt,
      },
      { onConflict: 'item_id' },
    );
    if (error) throw new Error(`Supabase saveVault failed: ${error.message}`);
  }

  async getVault(itemId: string): Promise<StoredVaultRecord | null> {
    const { data, error } = await this.client
      .from('item_vaults')
      .select('*')
      .eq('item_id', itemId)
      .maybeSingle();
    if (error) throw new Error(`Supabase getVault failed: ${error.message}`);
    if (!data) return null;
    return {
      itemId: data.item_id as string,
      finderPrivateNotes: (data.finder_private_notes as string) ?? '',
      concealedTraits: (data.concealed_traits as string[]) ?? [],
      createdAt: new Date(data.created_at as string).toISOString(),
    };
  }

  async saveMatch(match: StoredMatchRecord): Promise<void> {
    const { error } = await this.client.from('matches').upsert(
      {
        id: match.id,
        lost_item_id: match.lostItemId,
        found_item_id: match.foundItemId,
        overall_score: match.overallScore,
        evidence_completeness: match.evidenceCompleteness,
        confidence_tier: match.confidenceTier,
        modality_breakdown: match.modalityBreakdown,
        supporting_evidence: match.supportingEvidence,
        conflicting_evidence: match.conflictingEvidence,
        missing_signals: match.missingSignals,
        distance_km: match.distanceKm ?? null,
        status: match.status,
        created_at: match.createdAt,
      },
      { onConflict: 'lost_item_id,found_item_id' },
    );
    if (error) throw new Error(`Supabase saveMatch failed: ${error.message}`);
  }

  private rowToMatch(row: Record<string, unknown>): StoredMatchRecord {
    return {
      id: row.id as string,
      lostItemId: row.lost_item_id as string,
      foundItemId: row.found_item_id as string,
      overallScore: row.overall_score as number,
      evidenceCompleteness: row.evidence_completeness as number,
      confidenceTier: row.confidence_tier as ConfidenceTier,
      modalityBreakdown: row.modality_breakdown as ModalityBreakdown,
      supportingEvidence: (row.supporting_evidence as string[]) ?? [],
      conflictingEvidence: (row.conflicting_evidence as string[]) ?? [],
      missingSignals: (row.missing_signals as string[]) ?? [],
      distanceKm: typeof row.distance_km === 'number' ? row.distance_km : null,
      status: row.status as MatchStatus,
      createdAt: new Date(row.created_at as string).toISOString(),
    };
  }

  async getMatch(id: string): Promise<StoredMatchRecord | null> {
    const { data, error } = await this.client.from('matches').select('*').eq('id', id).maybeSingle();
    if (error) throw new Error(`Supabase getMatch failed: ${error.message}`);
    return data ? this.rowToMatch(data) : null;
  }

  async listMatches(): Promise<StoredMatchRecord[]> {
    const { data, error } = await this.client
      .from('matches')
      .select('*')
      .order('overall_score', { ascending: false });
    if (error) throw new Error(`Supabase listMatches failed: ${error.message}`);
    return (data ?? []).map((row) => this.rowToMatch(row));
  }

  async updateMatchStatus(id: string, status: MatchStatus): Promise<void> {
    const { error } = await this.client.from('matches').update({ status }).eq('id', id);
    if (error) throw new Error(`Supabase updateMatchStatus failed: ${error.message}`);
  }

  private async mergeRecoveryIntoClaims(claims: ClaimRow[]): Promise<StoredClaimRecord[]> {
    if (claims.length === 0) return [];
    const claimIds = claims.map((c) => c.id);
    const { data: recData, error: recErr } = await this.client
      .from('recovery_records')
      .select('*')
      .in('claim_id', claimIds);
    if (recErr) throw new Error(`Supabase list recovery_records failed: ${recErr.message}`);

    const recMap = new Map<string, RecoveryRow>();
    for (const row of (recData ?? []) as RecoveryRow[]) {
      recMap.set(row.claim_id, row);
    }

    return claims.map((row) => {
      const rec = recMap.get(row.id);
      return {
        id: row.id,
        matchId: row.match_id,
        claimantAlias: row.claimant_alias,
        attemptCount: row.attempt_count,
        maxAttempts: row.max_attempts,
        questions: row.questions ?? [],
        expectedRubricHints: row.expected_rubric_hints ?? [],
        responses: row.responses ?? [],
        perQuestionScores: row.per_question_scores ?? [],
        verdict: row.verdict,
        verdictScore: row.verdict_score,
        verdictRationale: row.verdict_rationale,
        handoverPin: rec?.handover_pin ?? null,
        handoverLocation: rec?.handover_location ?? null,
        createdAt: new Date(row.created_at).toISOString(),
        updatedAt: new Date(row.updated_at).toISOString(),
      };
    });
  }

  async saveClaim(claim: StoredClaimRecord): Promise<void> {
    const { error } = await this.client.from('claims').upsert(
      {
        id: claim.id,
        match_id: claim.matchId,
        claimant_alias: claim.claimantAlias,
        attempt_count: claim.attemptCount,
        max_attempts: claim.maxAttempts,
        questions: claim.questions,
        expected_rubric_hints: claim.expectedRubricHints,
        responses: claim.responses,
        per_question_scores: claim.perQuestionScores,
        verdict: claim.verdict,
        verdict_score: claim.verdictScore,
        verdict_rationale: claim.verdictRationale,
        created_at: claim.createdAt,
        updated_at: claim.updatedAt,
      },
      { onConflict: 'id' },
    );
    if (error) throw new Error(`Supabase saveClaim failed: ${error.message}`);

    if (claim.handoverPin && claim.handoverLocation) {
      const { error: recError } = await this.client.from('recovery_records').upsert(
        {
          claim_id: claim.id,
          match_id: claim.matchId,
          handover_pin: claim.handoverPin,
          handover_location: claim.handoverLocation,
          confirmed_at: claim.verdict === 'RECOVERED' ? claim.updatedAt : null,
        },
        { onConflict: 'claim_id' },
      );
      if (recError) throw new Error(`Supabase save recovery_records failed: ${recError.message}`);
    }
  }

  async getClaim(id: string): Promise<StoredClaimRecord | null> {
    const { data, error } = await this.client.from('claims').select('*').eq('id', id).maybeSingle();
    if (error) throw new Error(`Supabase getClaim failed: ${error.message}`);
    if (!data) return null;
    const merged = await this.mergeRecoveryIntoClaims([data as ClaimRow]);
    return merged[0] ?? null;
  }

  async getClaimByMatchId(matchId: string): Promise<StoredClaimRecord | null> {
    const { data, error } = await this.client
      .from('claims')
      .select('*')
      .eq('match_id', matchId)
      .maybeSingle();
    if (error) throw new Error(`Supabase getClaimByMatchId failed: ${error.message}`);
    if (!data) return null;
    const merged = await this.mergeRecoveryIntoClaims([data as ClaimRow]);
    return merged[0] ?? null;
  }

  async listClaims(): Promise<StoredClaimRecord[]> {
    const { data, error } = await this.client.from('claims').select('*');
    if (error) throw new Error(`Supabase listClaims failed: ${error.message}`);
    return this.mergeRecoveryIntoClaims((data ?? []) as ClaimRow[]);
  }

  async saveVerificationAttempt(attempt: VerificationAttemptRecord): Promise<void> {
    const { error } = await this.client.from('verification_attempts').insert({
      claim_id: attempt.claimId,
      attempt_number: attempt.attemptNumber,
      responses: attempt.responses,
      per_question_scores: attempt.perQuestionScores,
      verdict: attempt.verdict,
      verdict_score: attempt.verdictScore,
      rationale: attempt.rationale,
      injection_detected: attempt.injectionDetected,
      created_at: attempt.createdAt,
    });
    if (error) throw new Error(`Supabase saveVerificationAttempt failed: ${error.message}`);
  }

  async listVerificationAttempts(claimId: string): Promise<VerificationAttemptRecord[]> {
    const { data, error } = await this.client
      .from('verification_attempts')
      .select('*')
      .eq('claim_id', claimId)
      .order('attempt_number', { ascending: true });
    if (error) throw new Error(`Supabase listVerificationAttempts failed: ${error.message}`);
    return (data ?? []).map((row) => ({
      claimId: row.claim_id as string,
      attemptNumber: row.attempt_number as number,
      responses: (row.responses as Array<{ questionId: string; answer: string }>) ?? [],
      perQuestionScores: (row.per_question_scores as StoredClaimRecord['perQuestionScores']) ?? [],
      verdict: row.verdict as ClaimVerdict,
      verdictScore: row.verdict_score as number,
      rationale: row.rationale as string,
      injectionDetected: Boolean(row.injection_detected),
      createdAt: new Date(row.created_at as string).toISOString(),
    }));
  }

  async saveAgentRun(run: AgentRunDTO): Promise<void> {
    const { error } = await this.client.from('agent_runs').upsert(
      {
        id: run.id,
        correlation_id: run.correlationId,
        item_id: run.itemId,
        match_id: run.matchId,
        agent_name: run.agentName,
        decision: run.decision,
        mode: run.mode,
        model_used: run.modelUsed,
        latency_ms: run.latencyMs,
        summary: run.summary,
        details: run.details,
        created_at: run.createdAt,
      },
      { onConflict: 'id' },
    );
    if (error) throw new Error(`Supabase saveAgentRun failed: ${error.message}`);
  }

  async listAgentRuns(limit = 60): Promise<AgentRunDTO[]> {
    const { data, error } = await this.client
      .from('agent_runs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw new Error(`Supabase listAgentRuns failed: ${error.message}`);
    return (data ?? []).map((row) => ({
      id: row.id as string,
      correlationId: row.correlation_id as string,
      itemId: (row.item_id as string | null) ?? null,
      matchId: (row.match_id as string | null) ?? null,
      agentName: row.agent_name as AgentRunDTO['agentName'],
      decision: row.decision as string,
      mode: row.mode as AgentRunDTO['mode'],
      modelUsed: (row.model_used as string | null) ?? null,
      latencyMs: row.latency_ms as number,
      summary: row.summary as string,
      details: (row.details as Record<string, unknown>) ?? {},
      createdAt: new Date(row.created_at as string).toISOString(),
    }));
  }

  async saveNotification(notification: NotificationDTO): Promise<void> {
    const { error } = await this.client.from('notifications').upsert(
      {
        id: notification.id,
        recipient_role: notification.recipientRole,
        item_id: notification.itemId,
        match_id: notification.matchId,
        title: notification.title,
        body: notification.body,
        channel: notification.channel,
        read: notification.read,
        created_at: notification.createdAt,
      },
      { onConflict: 'id' },
    );
    if (error) throw new Error(`Supabase saveNotification failed: ${error.message}`);
  }

  async listNotifications(limit = 40): Promise<NotificationDTO[]> {
    const { data, error } = await this.client
      .from('notifications')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw new Error(`Supabase listNotifications failed: ${error.message}`);
    return (data ?? []).map((row) => ({
      id: row.id as string,
      recipientRole: row.recipient_role as NotificationDTO['recipientRole'],
      itemId: row.item_id as string,
      matchId: (row.match_id as string | null) ?? null,
      title: row.title as string,
      body: row.body as string,
      channel: row.channel as NotificationDTO['channel'],
      read: Boolean(row.read),
      createdAt: new Date(row.created_at as string).toISOString(),
    }));
  }

  async markNotificationRead(id: string): Promise<void> {
    const { error } = await this.client.from('notifications').update({ read: true }).eq('id', id);
    if (error) throw new Error(`Supabase markNotificationRead failed: ${error.message}`);
  }

  async saveMediaRecord(media: StoredMediaRecord): Promise<void> {
    const { error } = await this.client.from('item_images').upsert(
      {
        id: media.id,
        item_id: media.itemId ?? null,
        item_type: media.itemType ?? null,
        public_bucket: media.publicBucket ?? 'retrace-public-items',
        public_path: media.publicPath ?? '',
        public_url: media.publicUrl ?? `/api/media/${media.id}`,
        private_bucket: media.privateBucket ?? 'retrace-private-originals',
        private_path: media.privatePath ?? '',
        mime_type: media.mimeType,
        byte_size: media.byteSize ?? 0,
        exif_stripped: media.exifStripped ?? true,
        created_at: media.createdAt,
      },
      { onConflict: 'id' },
    );
    if (error) throw new Error(`Supabase saveMediaRecord failed: ${error.message}`);
  }

  async getMediaRecord(id: string): Promise<StoredMediaRecord | null> {
    const { data, error } = await this.client
      .from('item_images')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw new Error(`Supabase getMediaRecord failed: ${error.message}`);
    if (!data) return null;
    return {
      id: data.id as string,
      itemId: (data.item_id as string | null) ?? null,
      itemType: (data.item_type as ItemType | null) ?? null,
      publicBucket: data.public_bucket as string,
      publicPath: data.public_path as string,
      publicUrl: data.public_url as string,
      privateBucket: data.private_bucket as string,
      privatePath: data.private_path as string,
      mimeType: data.mime_type as string,
      byteSize: data.byte_size as number,
      exifStripped: Boolean(data.exif_stripped),
      createdAt: new Date(data.created_at as string).toISOString(),
    };
  }

  async clearDemoSeedData(): Promise<void> {
    const [lostDemo, foundDemo] = await Promise.all([
      this.client
        .from('lost_items')
        .select('id, media_id')
        .or('is_demo_seed.eq.true,is_demo_session.eq.true'),
      this.client
        .from('found_items')
        .select('id, media_id')
        .or('is_demo_seed.eq.true,is_demo_session.eq.true'),
    ]);

    const demoItemIds = [
      ...(lostDemo.data ?? []).map((r) => r.id as string),
      ...(foundDemo.data ?? []).map((r) => r.id as string),
    ];
    const demoMediaIds = [
      ...(lostDemo.data ?? []).map((r) => r.media_id as string | null),
      ...(foundDemo.data ?? []).map((r) => r.media_id as string | null),
    ].filter((m): m is string => Boolean(m));

    if (demoItemIds.length === 0) return;

    const { data: demoMatches } = await this.client
      .from('matches')
      .select('id, lost_item_id, found_item_id');
    const demoMatchIds = (demoMatches ?? [])
      .filter(
        (m) =>
          demoItemIds.includes(m.lost_item_id as string) ||
          demoItemIds.includes(m.found_item_id as string),
      )
      .map((m) => m.id as string);

    await this.client.from('item_vaults').delete().in('item_id', demoItemIds);
    await this.client.from('notifications').delete().in('item_id', demoItemIds);
    await this.client.from('agent_runs').delete().in('item_id', demoItemIds);
    if (demoMatchIds.length > 0) {
      await this.client.from('agent_runs').delete().in('match_id', demoMatchIds);
      await this.client.from('matches').delete().in('id', demoMatchIds);
    }
    if (demoMediaIds.length > 0) {
      await this.client.from('item_images').delete().in('id', demoMediaIds);
    }
    await this.client.from('lost_items').delete().in('id', demoItemIds);
    await this.client.from('found_items').delete().in('id', demoItemIds);
  }

  async clearAll(): Promise<void> {
    // Delete in dependency order with safe always-true filter
    await this.client.from('verification_attempts').delete().neq('claim_id', '');
    await this.client.from('recovery_records').delete().neq('claim_id', '');
    await this.client.from('claims').delete().neq('id', '');
    await this.client.from('matches').delete().neq('id', '');
    await this.client.from('item_vaults').delete().neq('item_id', '');
    await this.client.from('notifications').delete().neq('id', '');
    await this.client.from('agent_runs').delete().neq('id', '');
    await this.client.from('item_images').delete().neq('id', '');
    await this.client.from('lost_items').delete().neq('id', '');
    await this.client.from('found_items').delete().neq('id', '');
  }
}
