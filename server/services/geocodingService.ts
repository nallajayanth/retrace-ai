import { GeocodeSuggestion } from '../../shared/domain.js';
import { AppConfig } from '../config/env.js';

export interface GeocodingService {
  readonly providerName: 'osm-nominatim' | 'fallback';
  search(query: string, limit?: number): Promise<GeocodeSuggestion[]>;
  reverse(latitude: number, longitude: number): Promise<GeocodeSuggestion | null>;
}

interface NominatimAddress {
  city?: string;
  town?: string;
  village?: string;
  municipality?: string;
  county?: string;
  state_district?: string;
  state?: string;
  country?: string;
}

interface NominatimItem {
  place_id?: number | string;
  lat: string;
  lon: string;
  display_name: string;
  address?: NominatimAddress;
}

function normalizeSuggestion(item: NominatimItem): GeocodeSuggestion {
  const addr = item.address ?? {};
  const city =
    addr.city ||
    addr.town ||
    addr.village ||
    addr.municipality ||
    addr.state_district ||
    addr.county ||
    addr.state ||
    '';
  return {
    placeId: item.place_id ? `osm:${item.place_id}` : `osm:${item.lat},${item.lon}`,
    formattedAddress: item.display_name,
    city,
    country: addr.country ?? '',
    latitude: Number(Number.parseFloat(item.lat).toFixed(6)),
    longitude: Number(Number.parseFloat(item.lon).toFixed(6)),
  };
}

export class NominatimGeocodingService implements GeocodingService {
  readonly providerName = 'osm-nominatim' as const;
  private readonly cache = new Map<string, { expiresAt: number; data: GeocodeSuggestion[] }>();

  async search(query: string, limit = 6): Promise<GeocodeSuggestion[]> {
    const trimmed = query.trim();
    if (trimmed.length < 2) return [];

    const clampedLimit = Math.max(1, Math.min(limit, 8));
    const cacheKey = `search:${clampedLimit}:${trimmed.toLowerCase()}`;
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }

    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.searchParams.set('q', trimmed);
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('addressdetails', '1');
    url.searchParams.set('limit', String(clampedLimit));

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);

    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'RetraceAI-GlobalLostFound/2.0 (contact@retrace.ai)',
          Accept: 'application/json',
        },
        signal: controller.signal,
      });
      if (!res.ok) return [];
      const payload = (await res.json()) as NominatimItem[];
      const suggestions = Array.isArray(payload) ? payload.map(normalizeSuggestion) : [];
      this.cache.set(cacheKey, { expiresAt: Date.now() + 10 * 60_000, data: suggestions });
      return suggestions;
    } catch {
      return [];
    } finally {
      clearTimeout(timer);
    }
  }

  async reverse(latitude: number, longitude: number): Promise<GeocodeSuggestion | null> {
    const lat = Number(latitude.toFixed(5));
    const lon = Number(longitude.toFixed(5));
    const cacheKey = `rev:${lat}:${lon}`;
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data[0] ?? null;
    }

    const url = new URL('https://nominatim.openstreetmap.org/reverse');
    url.searchParams.set('lat', String(lat));
    url.searchParams.set('lon', String(lon));
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('addressdetails', '1');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);

    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'RetraceAI-GlobalLostFound/2.0 (contact@retrace.ai)',
          Accept: 'application/json',
        },
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const payload = (await res.json()) as NominatimItem & { error?: string };
      if (!payload || payload.error || !payload.lat || !payload.lon) {
        return null;
      }
      const suggestion = normalizeSuggestion(payload);
      this.cache.set(cacheKey, { expiresAt: Date.now() + 10 * 60_000, data: [suggestion] });
      return suggestion;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}

export function createGeocodingService(_config: AppConfig): GeocodingService {
  return new NominatimGeocodingService();
}
