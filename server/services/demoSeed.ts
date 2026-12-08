import sharp from 'sharp';
import { WorkflowOrchestrator } from '../agents/workflowOrchestrator.js';
import { DataStore } from '../repositories/dataStore.js';

async function makeBackpackPng(params: {
  bodyColor: string;
  accentColor: string;
  badgeText: string;
  tagColor: string;
}): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="320" viewBox="0 0 420 320">
  <rect width="420" height="320" fill="#0f172a"/>
  <rect x="20" y="20" width="380" height="280" rx="18" fill="#1e293b" stroke="#334155" stroke-width="2"/>
  <path d="M165 65 C165 38 255 38 255 65" fill="none" stroke="#64748b" stroke-width="12" stroke-linecap="round"/>
  <rect x="125" y="65" width="170" height="205" rx="34" fill="${params.bodyColor}" stroke="#475569" stroke-width="3"/>
  <rect x="148" y="150" width="124" height="92" rx="16" fill="${params.accentColor}" stroke="#475569" stroke-width="2"/>
  <line x1="154" y1="166" x2="266" y2="166" stroke="#94a3b8" stroke-width="3" stroke-dasharray="6 4"/>
  <circle cx="258" cy="186" r="10" fill="${params.tagColor}"/>
  <rect x="165" y="96" width="90" height="26" rx="6" fill="#0f172a" opacity="0.75"/>
  <text x="210" y="114" font-family="sans-serif" font-size="13" font-weight="bold" fill="#e2e8f0" text-anchor="middle">${params.badgeText}</text>
</svg>`;
  return sharp(Buffer.from(svg, 'utf-8')).png().toBuffer();
}

export async function seedGlobalDemoScenario(
  store: DataStore,
  orchestrator: WorkflowOrchestrator,
) {
  await store.clearDemoSeedData();

  const now = Date.now();
  const twoHoursAgo = new Date(now - 2 * 60 * 60 * 1000).toISOString();
  const ninetyMinsAgo = new Date(now - 90 * 60 * 1000).toISOString();

  const [jansportPng, nikePng] = await Promise.all([
    makeBackpackPng({
      bodyColor: '#111827',
      accentColor: '#1f2937',
      badgeText: 'JANSPORT',
      tagColor: '#ef4444',
    }),
    makeBackpackPng({
      bodyColor: '#09090b',
      accentColor: '#18181b',
      badgeText: 'NIKE SPORT',
      tagColor: '#3b82f6',
    }),
  ]);

  // 1. True Match Found Item (MG Road Metro Hub, Bengaluru)
  await orchestrator.submitItemReport({
    input: {
      type: 'FOUND',
      title: 'Black Canvas Backpack (JanSport)',
      category: 'Backpacks & Bags',
      description:
        'Found a black canvas JanSport backpack left beside a charging bench near the concourse exit. Has worn corners and a small front zipper pocket.',
      location: {
        latitude: 12.9756,
        longitude: 77.6066,
        formattedAddress: 'MG Road Metro Station, Bengaluru, Karnataka, India',
        city: 'Bengaluru',
        country: 'India',
        placeId: 'osm:seed-mg-road-blr',
      },
      locationDetail: 'Platform Concourse Charging Bench, Gate B',
      occurredAt: twoHoursAgo,
      reporterAlias: 'Arjun (Station Commuter)',
      privateNotes:
        'Silver USB-C laptop charger and a red origami crane keychain tucked inside the front zipper pocket; initials CS-2026 written under the left strap.',
      isDemoSession: false,
    },
    imageBuffer: jansportPng,
    imageMimeType: 'image/png',
    isDemoSeed: true,
  });

  // 2. Visually Similar Decoy Found Item (~5.7 km away in Koramangala)
  await orchestrator.submitItemReport({
    input: {
      type: 'FOUND',
      title: 'Matte Black Backpack (Nike)',
      category: 'Backpacks & Bags',
      description:
        'Black sporty backpack found near the spectator benches outside the indoor courts.',
      location: {
        latitude: 12.9345,
        longitude: 77.6245,
        formattedAddress: 'Koramangala Indoor Complex, Bengaluru, Karnataka, India',
        city: 'Bengaluru',
        country: 'India',
        placeId: 'osm:seed-koramangala-blr',
      },
      locationDetail: 'Indoor Court Locker Bench Row B',
      occurredAt: ninetyMinsAgo,
      reporterAlias: 'Coach Menon',
      privateNotes:
        'Blue microfiber gym towel and a silver 4-digit combination padlock inside main compartment.',
      isDemoSession: false,
    },
    imageBuffer: nikePng,
    imageMimeType: 'image/png',
    isDemoSeed: true,
  });

  return { seededFoundCount: 2 };
}

export async function ensureDemoSeededIfEmpty(
  store: DataStore,
  orchestrator: WorkflowOrchestrator,
) {
  const existing = await store.listItems();
  if (existing.length === 0) {
    await seedGlobalDemoScenario(store, orchestrator);
  }
}
