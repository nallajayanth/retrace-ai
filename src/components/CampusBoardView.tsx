import React, { useMemo, useState } from 'react';
import { Clock, Eye, MapPin, Search, X } from 'lucide-react';
import {
  CAMPUS_ZONE_MAP,
  CAMPUS_ZONES,
  ITEM_CATEGORIES,
  PublicItemDTO,
} from '../../shared/domain';
import { BoardFilters, filterCampusItems } from '../utils/investigationUtils';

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
    zoneId: 'ALL',
  });

  const filtered = useMemo(() => filterCampusItems(items, filters), [items, filters]);

  const hasActiveFilter =
    filters.statusTab !== 'ALL' ||
    filters.query.trim() !== '' ||
    filters.category !== 'ALL' ||
    filters.zoneId !== 'ALL';

  const clearFilters = () =>
    setFilters({ statusTab: 'ALL', query: '', category: 'ALL', zoneId: 'ALL' });

  return (
    <section aria-labelledby="campus-board-heading" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="campus-board-heading" className="text-xl font-bold text-[#0F172A]">
            Campus Lost &amp; Found Board
          </h2>
          <p className="text-sm text-[#475569]">
            Privacy-protected public summaries. Private vault traits remain concealed until claim
            verification.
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

      {/* Filter Bar */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-xs">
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
            Showing {filtered.length} of {items.length} reports
          </span>
        </div>

        <div className="mt-3 grid gap-3 sm:grid-cols-3">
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

          <div className="flex gap-2">
            <label htmlFor="board-zone" className="sr-only">
              Filter by campus zone
            </label>
            <select
              id="board-zone"
              value={filters.zoneId}
              onChange={(e) => setFilters((f) => ({ ...f, zoneId: e.target.value }))}
              className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A]"
            >
              <option value="ALL">All Campus Zones</option>
              {CAMPUS_ZONES.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name}
                </option>
              ))}
            </select>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={clearFilters}
                aria-label="Clear filters"
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-2 text-xs font-medium text-[#475569] hover:text-[#0F172A]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                Clear
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Results */}
      {loading ? (
        <div className="grid gap-3 md:grid-cols-2">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-32 animate-pulse rounded-xl border border-[#E2E8F0] bg-white p-4"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-white p-10 text-center">
          <p className="text-sm font-medium text-[#0F172A]">
            No campus reports match your current filters.
          </p>
          <p className="mt-1 text-xs text-[#64748B]">
            Try clearing filters or submit a new Lost or Found report.
          </p>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={clearFilters}
              className="mt-4 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-4 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#F1F5F9]"
            >
              Clear All Filters
            </button>
          )}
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
                    className="h-20 w-24 shrink-0 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] object-contain p-1"
                  />
                ) : (
                  <div className="flex h-20 w-24 shrink-0 items-center justify-center rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] text-[11px] text-[#64748B]">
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
                      {item.status}
                    </span>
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
                    {CAMPUS_ZONE_MAP[item.campusZoneId]?.shortName || item.campusZoneId}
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
                  View Dossier
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
};
