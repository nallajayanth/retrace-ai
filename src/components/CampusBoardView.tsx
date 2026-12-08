import React, { useMemo, useState } from 'react';
import { Clock, Compass, Eye, MapPin, Search, X } from 'lucide-react';
import {
  formatShortLocation,
  GeocodeSuggestion,
  ITEM_CATEGORIES,
  PublicItemDTO,
} from '../../shared/domain';
import { fetchNearbyItems, geocodeSearch } from '../api/client';
import { BoardFilters, filterBoardItems } from '../utils/investigationUtils';
import { GlobalDiscoveryMap } from './GlobalLocationPicker';

interface CampusBoardViewProps {
  items: PublicItemDTO[];
  loading: boolean;
  onInspectItem: (item: PublicItemDTO) => void;
  onReportClick: () => void;
}

export const CampusBoardView: React.FC<CampusBoardViewProps> = ({
  items,
  loading,
  onInspectItem,
  onReportClick,
}) => {
  const [filters, setFilters] = useState<BoardFilters>({
    statusTab: 'ALL',
    query: '',
    category: 'ALL',
    cityQuery: '',
  });
  const [nearbyPlaceQuery, setNearbyPlaceQuery] = useState('');
  const [radiusKm, setRadiusKm] = useState<number>(25);
  const [nearbyCenter, setNearbyCenter] = useState<GeocodeSuggestion | null>(null);
  const [nearbyItems, setNearbyItems] = useState<PublicItemDTO[] | null>(null);
  const [searchingNearby, setSearchingNearby] = useState(false);

  const sourceItems = nearbyItems ?? items;
  const filtered = useMemo(() => filterBoardItems(sourceItems, filters), [sourceItems, filters]);

  const hasActiveFilter =
    filters.statusTab !== 'ALL' ||
    filters.query.trim() !== '' ||
    filters.category !== 'ALL' ||
    filters.cityQuery.trim() !== '' ||
    nearbyItems !== null;

  const clearFilters = () => {
    setFilters({ statusTab: 'ALL', query: '', category: 'ALL', cityQuery: '' });
    setNearbyCenter(null);
    setNearbyItems(null);
    setNearbyPlaceQuery('');
  };

  const runNearbySearch = async (targetLat: number, targetLng: number, radKm: number) => {
    setSearchingNearby(true);
    try {
      const results = await fetchNearbyItems({
        lat: targetLat,
        lng: targetLng,
        radiusKm: radKm,
      });
      setNearbyItems(results);
    } finally {
      setSearchingNearby(false);
    }
  };

  const handleGeocodeNearby = async () => {
    if (nearbyPlaceQuery.trim().length < 2) return;
    setSearchingNearby(true);
    try {
      const hits = await geocodeSearch(nearbyPlaceQuery);
      if (hits[0]) {
        setNearbyCenter(hits[0]);
        await runNearbySearch(hits[0].latitude, hits[0].longitude, radiusKm);
      }
    } finally {
      setSearchingNearby(false);
    }
  };

  return (
    <section aria-labelledby="discovery-board-heading" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="discovery-board-heading" className="text-xl font-bold text-[#0F172A]">
            Global Lost &amp; Found Discovery Board
          </h2>
          <p className="text-sm text-[#475569]">
            Privacy-safe global reports backed by PostGIS radius search. Private vault traits stay sealed.
          </p>
        </div>

        <button
          type="button"
          onClick={onReportClick}
          className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF]"
        >
          + Report Lost or Found Item
        </button>
      </div>

      {/* Live Discovery Map */}
      <GlobalDiscoveryMap items={filtered} onSelectItem={onInspectItem} />

      {/* Filter & PostGIS Radius Bar */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="group"
            aria-label="Filter reports by status"
            className="inline-flex flex-wrap rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-1"
          >
            {(
              [
                { id: 'ALL', label: 'All' },
                { id: 'FOUND', label: 'Found' },
                { id: 'LOST', label: 'Lost' },
                { id: 'RECOVERED', label: 'Recovered' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                aria-pressed={filters.statusTab === tab.id}
                onClick={() => setFilters((f) => ({ ...f, statusTab: tab.id }))}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                  filters.statusTab === tab.id
                    ? 'bg-[#0F172A] text-white'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <span className="tabular-nums text-xs text-[#64748B]">
            Showing {filtered.length} of {sourceItems.length} reports
            {nearbyCenter ? ` within ${radiusKm} km of ${nearbyCenter.city || nearbyCenter.formattedAddress}` : ''}
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="relative">
            <label htmlFor="board-search" className="sr-only">
              Search reports by keyword, brand, or color
            </label>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
              aria-hidden="true"
            />
            <input
              id="board-search"
              type="search"
              value={filters.query}
              onChange={(e) => setFilters((f) => ({ ...f, query: e.target.value }))}
              placeholder="Search item, color, brand..."
              className="w-full rounded-lg border border-[#CBD5E1] bg-white py-2 pl-9 pr-3 text-sm text-[#0F172A] placeholder-[#64748B]"
            />
          </div>

          <div>
            <label htmlFor="board-category" className="sr-only">
              Filter by category
            </label>
            <select
              id="board-category"
              value={filters.category}
              onChange={(e) => setFilters((f) => ({ ...f, category: e.target.value }))}
              className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A]"
            >
              <option value="ALL">All Categories</option>
              {ITEM_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="board-city" className="sr-only">
              Filter by city or country
            </label>
            <input
              id="board-city"
              type="text"
              value={filters.cityQuery}
              onChange={(e) => setFilters((f) => ({ ...f, cityQuery: e.target.value }))}
              placeholder="Filter by city / country..."
              className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A] placeholder-[#64748B]"
            />
          </div>
        </div>

        {/* PostGIS Radius Search Row */}
        <div className="flex flex-wrap items-center gap-2 border-t border-[#F1F5F9] pt-3">
          <div className="relative flex-1 min-w-[200px]">
            <Compass
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#1D4ED8]"
              aria-hidden="true"
            />
            <input
              type="text"
              aria-label="Radius search center place"
              value={nearbyPlaceQuery}
              onChange={(e) => setNearbyPlaceQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleGeocodeNearby();
                }
              }}
              placeholder="Geo radius search near place (e.g., MG Road Bengaluru, Heathrow)..."
              className="w-full rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] py-2 pl-9 pr-3 text-xs text-[#0F172A] placeholder-[#64748B]"
            />
          </div>
          <select
            aria-label="Search radius in kilometers"
            value={radiusKm}
            onChange={(e) => {
              const nextR = Number(e.target.value);
              setRadiusKm(nextR);
              if (nearbyCenter) {
                void runNearbySearch(nearbyCenter.latitude, nearbyCenter.longitude, nextR);
              }
            }}
            className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs text-[#0F172A]"
          >
            <option value={5}>Within 5 km</option>
            <option value={10}>Within 10 km</option>
            <option value={25}>Within 25 km</option>
            <option value={100}>Within 100 km</option>
            <option value={500}>Within 500 km</option>
          </select>
          <button
            type="button"
            onClick={handleGeocodeNearby}
            disabled={searchingNearby}
            className="rounded-lg bg-[#0F172A] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1E293B] disabled:opacity-50"
          >
            {searchingNearby ? 'Searching...' : 'Search Radius'}
          </button>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={clearFilters}
              aria-label="Clear filters"
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-2 text-xs font-medium text-[#475569] hover:text-[#0F172A]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Results */}
      {loading ? (
        <div className="grid gap-3 md:grid-cols-2">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-32 animate-pulse rounded-xl border border-[#E2E8F0] bg-white"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-white p-8 text-center">
          <p className="text-sm font-medium text-[#0F172A]">
            No reports match your current filters.
          </p>
          <button
            type="button"
            onClick={clearFilters}
            className="mt-3 rounded-lg border border-[#CBD5E1] px-3 py-1.5 text-xs font-semibold text-[#1D4ED8] hover:bg-[#F8FAFC]"
          >
            Reset all filters
          </button>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filtered.map((item) => (
            <article
              key={item.id}
              className="flex flex-col justify-between rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-xs transition hover:border-[#CBD5E1]"
            >
              <div className="flex gap-3.5">
                {item.mediaUrl ? (
                  <img
                    src={item.mediaUrl}
                    alt={item.title}
                    className="h-20 w-20 shrink-0 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] object-contain p-1"
                  />
                ) : (
                  <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-medium text-[#64748B]">
                    No photo
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        item.type === 'LOST'
                          ? 'bg-[#FFFBEB] text-[#B45309]'
                          : 'bg-[#ECFDF5] text-[#047857]'
                      }`}
                    >
                      {item.type}
                    </span>
                    <span className="rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[11px] font-medium text-[#475569]">
                      {item.category}
                    </span>
                    {typeof item.distanceKm === 'number' && (
                      <span className="tabular-nums rounded-full bg-[#EFF6FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D4ED8]">
                        {item.distanceKm.toFixed(1)} km
                      </span>
                    )}
                    {item.isDemoSeed && (
                      <span className="rounded-full bg-[#EEF2FF] px-2 py-0.5 text-[11px] font-medium text-[#4338CA]">
                        Demo Sample
                      </span>
                    )}
                  </div>
                  <h3 className="mt-1.5 truncate text-sm font-semibold text-[#0F172A]">
                    {item.title}
                  </h3>
                  <p className="mt-1 line-clamp-2 text-xs text-[#475569]">
                    {item.description}
                  </p>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-3 text-xs text-[#64748B]">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                    {formatShortLocation(item.location)}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    {new Date(item.occurredAt).toLocaleDateString()}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => onInspectItem(item)}
                  className="inline-flex items-center gap-1 font-semibold text-[#1D4ED8] hover:underline"
                >
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  Inspect Dossier
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
};
