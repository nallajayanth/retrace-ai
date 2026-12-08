import { CAMPUS_ZONE_MAP } from '../../shared/domain.js';
import { StoredItemRecord } from '../repositories/dataStore.js';

export interface ContextEvaluation {
  locationScore: number;
  temporalScore: number;
  zoneHops: number;
  hoursDelta: number;
  decision: 'PLAUSIBLE' | 'TEMPORAL_ANOMALY' | 'LOW_PROXIMITY' | 'CATEGORY_MISMATCH';
  supportingNotes: string[];
  conflictingNotes: string[];
  hardContradiction: boolean;
}

function bfsZoneDistance(startId: string, targetId: string): number {
  if (startId === targetId) return 0;
  const visited = new Set<string>([startId]);
  const queue: Array<{ id: string; dist: number }> = [{ id: startId, dist: 0 }];

  while (queue.length > 0) {
    const current = queue.shift()!;
    const zone = CAMPUS_ZONE_MAP[current.id];
    if (!zone) continue;
    for (const neighbor of zone.adjacent) {
      if (neighbor === targetId) return current.dist + 1;
      if (!visited.has(neighbor)) {
        visited.add(neighbor);
        queue.push({ id: neighbor, dist: current.dist + 1 });
      }
    }
  }
  return 5;
}

export function evaluateContext(
  lostItem: Pick<StoredItemRecord, 'category' | 'campusZoneId' | 'occurredAt' | 'locationDetail'>,
  foundItem: Pick<StoredItemRecord, 'category' | 'campusZoneId' | 'occurredAt' | 'locationDetail'>,
): ContextEvaluation {
  const supportingNotes: string[] = [];
  const conflictingNotes: string[] = [];

  const lostZone = CAMPUS_ZONE_MAP[lostItem.campusZoneId];
  const foundZone = CAMPUS_ZONE_MAP[foundItem.campusZoneId];

  const zoneHops = bfsZoneDistance(lostItem.campusZoneId, foundItem.campusZoneId);
  let locationScore = 0.25;
  if (zoneHops === 0) {
    locationScore = 1.0;
    supportingNotes.push(`Both reports cite ${lostZone?.shortName ?? lostItem.campusZoneId}.`);
  } else if (zoneHops === 1) {
    locationScore = 0.78;
    supportingNotes.push(
      `Adjacent campus zones: ${lostZone?.shortName ?? lostItem.campusZoneId} and ${foundZone?.shortName ?? foundItem.campusZoneId} (1 hop apart).`,
    );
  } else if (zoneHops === 2) {
    locationScore = 0.52;
  } else {
    locationScore = 0.22;
    conflictingNotes.push(
      `Distant campus zones: lost near ${lostZone?.shortName ?? lostItem.campusZoneId}, found at ${foundZone?.shortName ?? foundItem.campusZoneId} (${zoneHops} zones apart).`,
    );
  }

  // Signed delta: positive means found AFTER lost (expected)
  const lostMs = Date.parse(lostItem.occurredAt);
  const foundMs = Date.parse(foundItem.occurredAt);
  const invalidDates = Number.isNaN(lostMs) || Number.isNaN(foundMs);
  const hoursDelta = invalidDates ? 0 : (foundMs - lostMs) / (1000 * 60 * 60);

  let temporalScore = 0.5;
  let hardContradiction = false;

  if (invalidDates) {
    temporalScore = 0.25;
    conflictingNotes.push('Unable to parse one or more report timestamps.');
  } else if (hoursDelta < -24) {
    temporalScore = 0.05;
    hardContradiction = true;
    conflictingNotes.push(
      `Temporal anomaly: item was found ~${Math.abs(Math.round(hoursDelta))}h before the reported loss time.`,
    );
  } else if (hoursDelta < -2) {
    temporalScore = 0.15;
    hardContradiction = true;
    conflictingNotes.push(
      `Temporal anomaly: found ${Math.abs(hoursDelta).toFixed(1)}h BEFORE estimated loss.`,
    );
  } else if (hoursDelta <= 6) {
    temporalScore = 1.0;
    supportingNotes.push(`Tight time alignment (found within ${Math.max(0, hoursDelta).toFixed(1)}h of loss).`);
  } else if (hoursDelta <= 36) {
    temporalScore = 0.82;
    supportingNotes.push(`Plausible recovery window (${Math.round(hoursDelta)}h between loss and find).`);
  } else if (hoursDelta <= 96) {
    temporalScore = 0.58;
  } else {
    temporalScore = 0.35;
    conflictingNotes.push(`Long gap (${Math.round(hoursDelta / 24)} days) between loss and found reports.`);
  }

  if (lostItem.category !== foundItem.category) {
    hardContradiction = true;
    conflictingNotes.push(`Category mismatch: "${lostItem.category}" vs "${foundItem.category}".`);
  } else {
    supportingNotes.push(`Matching category (${lostItem.category}).`);
  }

  let decision: ContextEvaluation['decision'] = 'PLAUSIBLE';
  if (lostItem.category !== foundItem.category) {
    decision = 'CATEGORY_MISMATCH';
  } else if (!invalidDates && hoursDelta < -2) {
    decision = 'TEMPORAL_ANOMALY';
  } else if (zoneHops >= 3) {
    decision = 'LOW_PROXIMITY';
  }

  return {
    locationScore,
    temporalScore,
    zoneHops,
    hoursDelta,
    decision,
    supportingNotes,
    conflictingNotes,
    hardContradiction,
  };
}
