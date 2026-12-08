import {
  AgentRunDTO,
  ClaimPublicDTO,
  GeocodeSuggestion,
  ItemCategory,
  ItemType,
  MatchDTO,
  NotificationDTO,
  PublicItemDTO,
} from '../../shared/domain';

export interface EnrichedMatchDTO extends MatchDTO {
  claim: ClaimPublicDTO | null;
}

export interface HealthResponse {
  status: string;
  service: string;
  storageBackend: string;
  mediaBackend: string;
  databaseConnected: boolean;
  storageConnected?: boolean;
  mapProvider?: string;
  demoSandboxMode?: boolean;
  gemini: {
    configured: boolean;
    textModel: string | null;
    embeddingModel: string | null;
    availableCount: number;
    error: string | null;
  };
  timestamp: string;
}

async function parseJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function compressImageToJpeg(file: File, maxDim = 1024): Promise<Blob> {
  if (!file.type.startsWith('image/')) return file;
  const img = new Image();
  const url = URL.createObjectURL(file);
  try {
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Failed to decode image'));
      img.src = url;
    });

    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.82),
    );
    return blob || file;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function fetchHealth(): Promise<HealthResponse> {
  return parseJson(await fetch('/api/health'));
}

export async function fetchItems(): Promise<PublicItemDTO[]> {
  const data = await parseJson<{ items: PublicItemDTO[] }>(await fetch('/api/items'));
  return data.items;
}

export async function fetchNearbyItems(params: {
  lat: number;
  lng: number;
  radiusKm: number;
  type?: ItemType;
  category?: ItemCategory;
}): Promise<PublicItemDTO[]> {
  const sp = new URLSearchParams({
    lat: String(params.lat),
    lng: String(params.lng),
    radiusKm: String(params.radiusKm),
  });
  if (params.type) sp.set('type', params.type);
  if (params.category) sp.set('category', params.category);
  const data = await parseJson<{ items: PublicItemDTO[] }>(await fetch(`/api/items/nearby?${sp.toString()}`));
  return data.items;
}

export async function geocodeSearch(query: string): Promise<GeocodeSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  const data = await parseJson<{ suggestions: GeocodeSuggestion[] }>(
    await fetch(`/api/geocode?q=${encodeURIComponent(trimmed)}&limit=6`),
  );
  return data.suggestions;
}

export async function reverseGeocode(lat: number, lng: number): Promise<GeocodeSuggestion | null> {
  const data = await parseJson<{ suggestion: GeocodeSuggestion | null }>(
    await fetch(`/api/geocode/reverse?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`),
  );
  return data.suggestion;
}

export async function fetchMatches(role: 'OWNER' | 'FINDER'): Promise<EnrichedMatchDTO[]> {
  const data = await parseJson<{ matches: EnrichedMatchDTO[] }>(
    await fetch(`/api/matches?role=${role}`),
  );
  return data.matches;
}

export async function fetchAgentRuns(): Promise<AgentRunDTO[]> {
  const data = await parseJson<{ runs: AgentRunDTO[] }>(await fetch('/api/agent-runs'));
  return data.runs;
}

export async function fetchNotifications(role: 'OWNER' | 'FINDER'): Promise<NotificationDTO[]> {
  const data = await parseJson<{ notifications: NotificationDTO[] }>(
    await fetch(`/api/notifications?role=${role}`),
  );
  return data.notifications;
}

export async function markNotificationRead(id: string): Promise<void> {
  await parseJson(await fetch(`/api/notifications/${id}/read`, { method: 'POST' }));
}

export async function submitReport(formData: FormData): Promise<{
  item: PublicItemDTO;
  matches: MatchDTO[];
  runs: AgentRunDTO[];
  correlationId: string;
}> {
  return parseJson(
    await fetch('/api/items', {
      method: 'POST',
      body: formData,
    }),
  );
}

export async function startClaim(matchId: string, claimantAlias = 'Claimant'): Promise<ClaimPublicDTO> {
  const data = await parseJson<{ claim: ClaimPublicDTO }>(
    await fetch(`/api/matches/${matchId}/claim/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ claimantAlias }),
    }),
  );
  return data.claim;
}

export async function submitClaimAnswers(
  matchId: string,
  responses: Array<{ questionId: string; answer: string }>,
): Promise<ClaimPublicDTO> {
  const data = await parseJson<{ claim: ClaimPublicDTO }>(
    await fetch(`/api/matches/${matchId}/claim/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ responses }),
    }),
  );
  return data.claim;
}

export async function submitFinderDecision(claimId: string, approve: boolean): Promise<ClaimPublicDTO> {
  const data = await parseJson<{ claim: ClaimPublicDTO }>(
    await fetch(`/api/claims/${claimId}/finder-decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ approve }),
    }),
  );
  return data.claim;
}

export async function confirmHandoverPin(claimId: string, pin: string): Promise<ClaimPublicDTO> {
  const data = await parseJson<{ claim: ClaimPublicDTO }>(
    await fetch(`/api/claims/${claimId}/confirm-handover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin }),
    }),
  );
  return data.claim;
}

export async function resetDemoScenario(): Promise<void> {
  await parseJson(await fetch('/api/demo/reset', { method: 'POST' }));
}
