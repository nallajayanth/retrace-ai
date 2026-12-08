import { WorkflowOrchestrator } from '../agents/workflowOrchestrator.js';
import { DataStore } from '../repositories/dataStore.js';

function makeBackpackSvg(params: {
  bodyColor: string;
  accentColor: string;
  badgeText: string;
  tagColor: string;
}): Buffer {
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
  return Buffer.from(svg, 'utf-8');
}

export async function seedCampusDemoScenario(
  store: DataStore,
  orchestrator: WorkflowOrchestrator,
) {
  await store.clearDemoSeedData();

  const now = Date.now();
  const twoHoursAgo = new Date(now - 2 * 60 * 60 * 1000).toISOString();
  const ninetyMinsAgo = new Date(now - 90 * 60 * 1000).toISOString();

  // 1. True Match Found Item (Science Block, matte black JanSport backpack)
  await orchestrator.submitItemReport({
    input: {
      type: 'FOUND',
      title: 'Black Canvas Backpack (JanSport)',
      category: 'Backpacks & Bags',
      description:
        'Found a black canvas JanSport backpack left beside a charging outlet on the second-floor study tables. Has worn corners and a small zipper pocket.',
      campusZoneId: 'science-block',
      locationDetail: '2nd Floor CS Lab Corridor, Table 4',
      occurredAt: twoHoursAgo,
      reporterAlias: 'Arjun (Lab Assistant)',
      privateNotes:
        'Silver USB-C laptop charger and a red origami crane keychain tucked inside the front zipper pocket; initials CS-2026 written under the left strap.',
      isDemoSession: false,
    },
    imageBuffer: makeBackpackSvg({
      bodyColor: '#111827',
      accentColor: '#1f2937',
      badgeText: 'JANSPORT',
      tagColor: '#ef4444',
    }),
    imageMimeType: 'image/svg+xml',
    isDemoSeed: true,
  });

  // 2. Visually Similar Decoy Found Item (Sports Complex, black Nike gym bag)
  await orchestrator.submitItemReport({
    input: {
      type: 'FOUND',
      title: 'Matte Black Backpack (Nike)',
      category: 'Backpacks & Bags',
      description:
        'Black sporty backpack found near the locker benches outside the indoor basketball court.',
      campusZoneId: 'sports-complex',
      locationDetail: 'Men/Co-ed Locker Bench Row B',
      occurredAt: ninetyMinsAgo,
      reporterAlias: 'Coach Menon',
      privateNotes:
        'Blue microfiber gym towel and a silver 4-digit combination padlock inside main compartment.',
      isDemoSession: false,
    },
    imageBuffer: makeBackpackSvg({
      bodyColor: '#09090b',
      accentColor: '#18181b',
      badgeText: 'NIKE SPORT',
      tagColor: '#3b82f6',
    }),
    imageMimeType: 'image/svg+xml',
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
    await seedCampusDemoScenario(store, orchestrator);
  }
}
