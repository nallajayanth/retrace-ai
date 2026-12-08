import React from 'react';
import { CAMPUS_ZONE_MAP, CAMPUS_ZONES } from '../../shared/domain';

interface CampusZoneMapProps {
  selectedZoneId: string;
  onSelectZone: (zoneId: string) => void;
}

function projectCoord(x: number, y: number): { px: number; py: number } {
  // Maps x in [2..7] and y in [0..6] onto a clean 460x220 schematic canvas
  const px = 45 + ((x - 2) / 5) * 370;
  const py = 185 - (y / 6) * 145;
  return { px, py };
}

export const CampusZoneMap: React.FC<CampusZoneMapProps> = ({
  selectedZoneId,
  onSelectZone,
}) => {
  const selectedZone = CAMPUS_ZONE_MAP[selectedZoneId];
  const adjacentSet = new Set(selectedZone?.adjacent ?? []);

  // Deduplicate undirected adjacency edges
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
    <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-medium text-slate-200">
          Interactive Campus Zone Schematic (Click a zone to select)
        </span>
        <span className="text-slate-400">
          Selected:{' '}
          <strong className="text-sky-300">
            {selectedZone?.shortName || selectedZoneId}
          </strong>
        </span>
      </div>

      <div className="overflow-x-auto">
        <svg
          viewBox="0 0 460 220"
          role="img"
          aria-label="Campus zone adjacency schematic"
          className="h-44 w-full min-w-[320px] select-none rounded-lg bg-slate-900/70"
        >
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
                stroke={isHighlighted ? '#38bdf8' : '#334155'}
                strokeWidth={isHighlighted ? 2.5 : 1.5}
                strokeDasharray={isHighlighted ? undefined : '4 3'}
              />
            );
          })}

          {CAMPUS_ZONES.map((zone) => {
            const { px, py } = projectCoord(zone.x, zone.y);
            const isSelected = zone.id === selectedZoneId;
            const isAdjacent = adjacentSet.has(zone.id);
            return (
              <g
                key={zone.id}
                role="button"
                tabIndex={0}
                aria-pressed={isSelected}
                aria-label={`Select ${zone.name}${isAdjacent ? ' (adjacent zone)' : ''}`}
                onClick={() => onSelectZone(zone.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectZone(zone.id);
                  }
                }}
                className="cursor-pointer focus:outline-none"
              >
                <circle
                  cx={px}
                  cy={py}
                  r={isSelected ? 14 : 11}
                  fill={isSelected ? '#0ea5e9' : isAdjacent ? '#1e293b' : '#0f172a'}
                  stroke={isSelected ? '#e0f2fe' : isAdjacent ? '#38bdf8' : '#64748b'}
                  strokeWidth={isSelected ? 2.5 : 1.75}
                />
                <text
                  x={px}
                  y={py + 24}
                  textAnchor="middle"
                  fontSize="10"
                  fontWeight={isSelected ? '700' : '500'}
                  fill={isSelected ? '#7dd3fc' : '#cbd5e1'}
                >
                  {zone.shortName}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <p className="mt-2 text-[11px] text-slate-400">
        Highlighted lines show 1-hop adjacent campus zones used by ContextAgent spatial scoring.
      </p>
    </div>
  );
};
