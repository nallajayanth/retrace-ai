import React from 'react';
import { CAMPUS_ZONE_MAP, CAMPUS_ZONES } from '../../shared/domain';

interface CampusZoneMapProps {
  selectedZoneId: string;
  onSelectZone?: (zoneId: string) => void;
  secondaryZoneId?: string;
  secondaryLabel?: string;
  primaryLabel?: string;
  readOnly?: boolean;
}

function projectCoord(x: number, y: number): { leftPct: number; topPct: number; px: number; py: number } {
  // Maps x in [2..7] and y in [0..6] with generous side padding so edge labels never clip
  const px = 72 + ((x - 2) / 5) * 316;
  const py = 186 - (y / 6) * 144;
  return {
    px,
    py,
    leftPct: (px / 460) * 100,
    topPct: (py / 220) * 100,
  };
}

export const CampusZoneMap: React.FC<CampusZoneMapProps> = ({
  selectedZoneId,
  onSelectZone,
  secondaryZoneId,
  primaryLabel = 'Selected',
  secondaryLabel = 'Match Zone',
  readOnly = false,
}) => {
  const selectedZone = CAMPUS_ZONE_MAP[selectedZoneId];
  const secondaryZone = secondaryZoneId ? CAMPUS_ZONE_MAP[secondaryZoneId] : undefined;
  const adjacentSet = new Set(selectedZone?.adjacent ?? []);

  const edges: Array<{ from: string; to: string }> = [];
  const seen = new Set<string>();
  for (const zone of CAMPUS_ZONES) {
    for (const neighbor of zone.adjacent) {
      const key = [zone.id, neighbor].sort().join('::');
      if (!seen.has(key)) {
        seen.add(key);
        edges.push({ from: zone.id, to: neighbor });
      }
    }
  }

  return (
    <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-[#0F172A]">
          {readOnly
            ? 'Campus Spatial Relationship'
            : 'Interactive Campus Zone Schematic'}
        </span>
        <div className="flex flex-wrap items-center gap-3 text-[#475569]">
          <span>
            {primaryLabel}:{' '}
            <strong className="text-[#1D4ED8]">
              {selectedZone?.shortName || selectedZoneId}
            </strong>
          </span>
          {secondaryZone && (
            <span>
              {secondaryLabel}:{' '}
              <strong className="text-[#047857]">{secondaryZone.shortName}</strong>
            </span>
          )}
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-[#E2E8F0] bg-white">
        <div className="relative h-56 min-w-[460px] w-full overflow-hidden">
        <svg
          viewBox="0 0 460 220"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="h-full w-full select-none"
        >
          <defs>
            <pattern id="campus-grid" width="23" height="22" patternUnits="userSpaceOnUse">
              <path d="M 23 0 L 0 0 0 22" fill="none" stroke="#F1F5F9" strokeWidth="1" />
            </pattern>
          </defs>
          <rect width="460" height="220" fill="url(#campus-grid)" />

          {edges.map(({ from, to }) => {
            const zA = CAMPUS_ZONE_MAP[from];
            const zB = CAMPUS_ZONE_MAP[to];
            if (!zA || !zB) return null;
            const pA = projectCoord(zA.x, zA.y);
            const pB = projectCoord(zB.x, zB.y);
            const isHighlighted = from === selectedZoneId || to === selectedZoneId;
            return (
              <line
                key={`${from}-${to}`}
                x1={pA.px}
                y1={pA.py}
                x2={pB.px}
                y2={pB.py}
                stroke={isHighlighted ? '#93C5FD' : '#E2E8F0'}
                strokeWidth={isHighlighted ? 2.5 : 1.5}
                strokeDasharray={isHighlighted ? undefined : '4 3'}
              />
            );
          })}

          {secondaryZone && selectedZone && secondaryZoneId !== selectedZoneId && (
            <line
              x1={projectCoord(selectedZone.x, selectedZone.y).px}
              y1={projectCoord(selectedZone.x, selectedZone.y).py}
              x2={projectCoord(secondaryZone.x, secondaryZone.y).px}
              y2={projectCoord(secondaryZone.x, secondaryZone.y).py}
              stroke="#1D4ED8"
              strokeWidth={2.5}
              strokeDasharray="6 4"
            />
          )}
        </svg>

        <div
          role={readOnly ? 'list' : 'group'}
          aria-label="Campus Zones"
          className="absolute inset-0"
        >
          {CAMPUS_ZONES.map((zone) => {
            const { leftPct, topPct } = projectCoord(zone.x, zone.y);
            const isSelected = zone.id === selectedZoneId;
            const isSecondary = zone.id === secondaryZoneId && !isSelected;
            const isAdjacent = !secondaryZoneId && adjacentSet.has(zone.id);

            const pillStyle = isSelected
              ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white shadow-sm'
              : isSecondary
                ? 'border-[#047857] bg-[#ECFDF5] text-[#047857] shadow-sm'
                : isAdjacent
                  ? 'border-[#93C5FD] bg-[#EFF6FF] text-[#1E40AF]'
                  : 'border-[#CBD5E1] bg-white text-[#334155] hover:border-[#64748B]';

            if (readOnly) {
              return (
                <div
                  key={zone.id}
                  role="listitem"
                  style={{ left: `${leftPct}%`, top: `${topPct}%` }}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${pillStyle}`}
                >
                  {zone.shortName}
                </div>
              );
            }

            return (
              <button
                key={zone.id}
                type="button"
                aria-pressed={isSelected}
                aria-label={`Select ${zone.name}${isAdjacent ? ' (adjacent zone)' : ''}`}
                onClick={() => onSelectZone?.(zone.id)}
                style={{ left: `${leftPct}%`, top: `${topPct}%` }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${pillStyle}`}
              >
                {zone.shortName}
              </button>
            );
          })}
        </div>
        </div>
      </div>

      <p className="mt-2 text-[11px] text-[#64748B]">
        {readOnly
          ? 'Dashed line links Lost and Found zones used by ContextAgent spatial scoring.'
          : 'Click or tab to any zone to sync your location; blue lines highlight 1-hop adjacent zones.'}
      </p>
    </div>
  );
};
