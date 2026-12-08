import crypto from 'node:crypto';
import { formatShortLocation, GeoLocation, NotificationDTO } from '../../shared/domain.js';
import { DataStore, StoredClaimRecord, StoredItemRecord } from '../repositories/dataStore.js';

export function generateHandoverPin(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let pin = '';
  for (let i = 0; i < 6; i += 1) {
    pin += alphabet[bytes[i] % alphabet.length];
  }
  return pin;
}

export function selectNeutralHandoverLocation(location: GeoLocation): string {
  const shortArea = formatShortLocation(location);
  return `Verified Public Meetup Hub — ${shortArea} (transit station helpdesk, public civic counter, or staffed community desk)`;
}

export async function emitMatchNotifications(
  store: DataStore,
  lostItem: StoredItemRecord,
  foundItem: StoredItemRecord,
  matchId: string,
  overallScore: number,
): Promise<NotificationDTO[]> {
  const now = new Date().toISOString();
  const pct = Math.round(overallScore * 100);
  const foundArea = formatShortLocation(foundItem.location);
  const notifications: NotificationDTO[] = [
    {
      id: `notif-${crypto.randomUUID().slice(0, 8)}`,
      recipientRole: 'OWNER',
      itemId: lostItem.id,
      matchId,
      title: `Potential match (${pct}%) for "${lostItem.title}"`,
      body: `A found "${foundItem.title}" was analyzed near ${foundArea}. Review supporting evidence and start ownership verification.`,
      channel: 'IN_APP',
      read: false,
      createdAt: now,
    },
    {
      id: `notif-${crypto.randomUUID().slice(0, 8)}`,
      recipientRole: 'FINDER',
      itemId: foundItem.id,
      matchId,
      title: `Possible owner report linked to "${foundItem.title}"`,
      body: `[Simulated Email/SMS Dispatch] A matching lost report was submitted. Private vault traits remain protected until verification completes.`,
      channel: 'SIMULATED_EMAIL',
      read: false,
      createdAt: now,
    },
  ];

  for (const n of notifications) {
    await store.saveNotification(n);
  }
  return notifications;
}

export async function issueHandoverAndNotify(
  store: DataStore,
  claim: StoredClaimRecord,
  foundItem: StoredItemRecord,
  lostItem: StoredItemRecord,
): Promise<StoredClaimRecord> {
  const pin = claim.handoverPin || generateHandoverPin();
  const handoverLocation =
    claim.handoverLocation || selectNeutralHandoverLocation(foundItem.location);
  const updated: StoredClaimRecord = {
    ...claim,
    verdict: 'AUTO_VERIFIED',
    handoverPin: pin,
    handoverLocation,
    updatedAt: new Date().toISOString(),
  };

  await store.saveClaim(updated);
  await store.updateMatchStatus(claim.matchId, 'VERIFIED');
  await store.updateItemStatus(lostItem.id, 'CLAIM_ACTIVE');
  await store.updateItemStatus(foundItem.id, 'CLAIM_ACTIVE');

  await store.saveNotification({
    id: `notif-${crypto.randomUUID().slice(0, 8)}`,
    recipientRole: 'OWNER',
    itemId: lostItem.id,
    matchId: claim.matchId,
    title: `Ownership Verified — Handover PIN Ready`,
    body: `Your ownership is verified. Open your verified claim in Owner View to retrieve your 6-character PIN and arrange meetup at ${handoverLocation} for "${foundItem.title}".`,
    channel: 'IN_APP',
    read: false,
    createdAt: new Date().toISOString(),
  });

  await store.saveNotification({
    id: `notif-${crypto.randomUUID().slice(0, 8)}`,
    recipientRole: 'FINDER',
    itemId: foundItem.id,
    matchId: claim.matchId,
    title: `Verified Claimant Ready for Handover`,
    body: `[Simulated Email/SMS Dispatch] Claimant verified for "${foundItem.title}". Coordinate at ${handoverLocation} and confirm their 6-character PIN to close recovery.`,
    channel: 'SIMULATED_EMAIL',
    read: false,
    createdAt: new Date().toISOString(),
  });

  return updated;
}
