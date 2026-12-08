import { calculateHaversineKm, formatShortLocation } from '../../shared/domain.js';
import { StoredItemRecord } from '../repositories/dataStore.js';

export interface ContextEvaluation {
  locationScore: number;
  temporalScore: number;
  distanceKm: number;
  hoursDelta: number;
  decision: 'PLAUSIBLE' | 'TEMPORAL_ANOMALY' | 'DISTANT_TRANSIT' | 'CATEGORY_MISMATCH';
  supportingNotes: string[];
  conflictingNotes: string[];
  hardContradiction: boolean;
}

/**
 * Evaluates global geospatial proximity, timeline order, and category consistency.
 * Geographic distance acts as a weighted evidence signal rather than a hard failure
 * so lost-in-transit items (airports, rail lines, highway corridors) still surface.
 */
export function evaluateContext(
  lostItem: Pick<StoredItemRecord, 'category' | 'location' | 'occurredAt' | 'locationDetail'>,
  foundItem: Pick<StoredItemRecord, 'category' | 'location' | 'occurredAt' | 'locationDetail'>,
): ContextEvaluation {
  const supportingNotes: string[] = [];
  const conflictingNotes: string[] = [];

  const distanceKm = calculateHaversineKm(lostItem.location, foundItem.location);
  const lostPlace = formatShortLocation(lostItem.location);
  const foundPlace = formatShortLocation(foundItem.location);

  let locationScore = 0.2;
  if (distanceKm <= 1) {
    locationScore = 1.0;
    supportingNotes.push(
      `Same local area: ~${distanceKm.toFixed(1)} km apart (${foundPlace}).`,
    );
  } else if (distanceKm <= 5) {
    locationScore = 0.85;
    supportingNotes.push(
      `Close metro proximity: ${distanceKm.toFixed(1)} km between ${lostPlace} and ${foundPlace}.`,
    );
  } else if (distanceKm <= 25) {
    locationScore = 0.65;
    supportingNotes.push(
      `Same metro region (~${Math.round(distanceKm)} km apart across ${lostPlace} / ${foundPlace}).`,
    );
  } else if (distanceKm <= 100) {
    locationScore = 0.42;
    conflictingNotes.push(
      `Regional distance (~${Math.round(distanceKm)} km apart): check commuter or transit route between ${lostPlace} and ${foundPlace}.`,
    );
  } else if (distanceKm <= 500) {
    locationScore = 0.25;
    conflictingNotes.push(
      `Inter-city distance (~${Math.round(distanceKm)} km apart): ${lostPlace} to ${foundPlace} (possible train/bus transit carry).`,
    );
  } else {
    locationScore = 0.15;
    conflictingNotes.push(
      `Cross-region distance (~${Math.round(distanceKm)} km apart): ${lostPlace} vs ${foundPlace} (possible flight/long-haul transit).`,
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
  } else if (distanceKm > 50) {
    decision = 'DISTANT_TRANSIT';
  }

  return {
    locationScore,
    temporalScore,
    distanceKm,
    hoursDelta,
    decision,
    supportingNotes,
    conflictingNotes,
    hardContradiction,
  };
}
