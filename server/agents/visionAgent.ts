import { ExecutionMode, VisualFingerprint } from '../../shared/domain.js';
import { GeminiAdapter } from '../services/geminiService.js';

const KNOWN_COLORS = [
  'black', 'navy', 'blue', 'red', 'green', 'grey', 'gray', 'silver',
  'white', 'brown', 'tan', 'yellow', 'orange', 'purple', 'pink', 'gold',
];

const KNOWN_BRANDS = [
  'jansport', 'nike', 'adidas', 'apple', 'samsung', 'sony', 'lenovo', 'dell',
  'hp', 'hydroflask', 'hydro flask', 'casio', 'fossil', 'north face', 'herschel',
  'puma', 'wildcraft', 'american tourister', 'asus', 'anker',
];

const KNOWN_MATERIALS = [
  'canvas', 'leather', 'metal', 'aluminum', 'nylon', 'plastic', 'silicone', 'denim', 'cotton', 'rubber',
];

export const DESCRIPTIVE_STOP_WORDS = new Set([
  'the', 'and', 'with', 'near', 'from', 'lost', 'found', 'this', 'that', 'have',
  'has', 'had', 'was', 'were', 'are', 'for', 'but', 'not', 'you', 'your', 'its',
  'our', 'inside', 'around', 'about', 'item', 'campus', 'some', 'very', 'left',
  'while', 'beside', 'outside', 'slightly', 'misplaced', 'studying', 'floor',
  'table', 'tables', '2nd', '1st', '3rd', 'small', 'large',
]);

function matchesWholeTerm(text: string, term: string): boolean {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\b${escaped}\\b`, 'i').test(text);
}

function fallbackExtractFingerprint(params: {
  title: string;
  category: string;
  description: string;
  privateNotes?: string;
}): {
  fingerprint: VisualFingerprint;
  concealedTraits: string[];
} {
  const combined = `${params.title} ${params.description}`.toLowerCase();
  const colors = KNOWN_COLORS.filter((c) => matchesWholeTerm(combined, c));
  const brandMatch = KNOWN_BRANDS.find((b) => matchesWholeTerm(combined, b)) ?? null;
  const materialMatch = KNOWN_MATERIALS.find((m) => matchesWholeTerm(combined, m)) ?? null;
  const tokens = combined
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !DESCRIPTIVE_STOP_WORDS.has(w));

  const concealedTraits = (params.privateNotes || '')
    .split(/[;\n.]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 4);

  return {
    fingerprint: {
      category: params.category,
      primaryColors: colors.length > 0 ? colors.slice(0, 2) : [],
      secondaryColors: colors.slice(2, 4),
      brandOrText: brandMatch,
      materialOrTexture: materialMatch,
      distinctiveFeatures: Array.from(new Set(tokens)).slice(0, 6),
      conditionNotes: null,
      keywords: Array.from(new Set(tokens)).slice(0, 10),
    },
    concealedTraits,
  };
}

function deterministicFallbackVector(text: string): number[] {
  // Deterministic 64-dim hashed bag-of-words embedding for zero-credential fallback
  const dims = 64;
  const vec = new Array<number>(dims).fill(0);
  const clean = text.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ');
  const words = clean
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !DESCRIPTIVE_STOP_WORDS.has(w));
  for (const w of words) {
    let hash = 2166136261;
    for (let i = 0; i < w.length; i += 1) {
      hash ^= w.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const idx = Math.abs(hash) % dims;
    vec[idx] += 1;
  }
  const norm = Math.sqrt(vec.reduce((acc, v) => acc + v * v, 0)) || 1;
  return vec.map((v) => Number((v / norm).toFixed(5)));
}

export interface VisionAgentResult {
  fingerprint: VisualFingerprint;
  concealedTraits: string[];
  embedding: number[];
  mode: ExecutionMode;
  modelUsed: string | null;
  summary: string;
}

export async function runVisionAgent(
  gemini: GeminiAdapter,
  params: {
    type: 'LOST' | 'FOUND';
    title: string;
    category: string;
    description: string;
    privateNotes?: string;
    imageBase64?: string;
    imageMimeType?: string;
  },
): Promise<VisionAgentResult> {
  const aiAnalysis = await gemini.analyzeItem(params);
  const embedInputText = `${params.category} ${params.title} ${params.description}`;
  const aiEmbed = await gemini.embedItem({
    text: embedInputText,
    imageBase64: params.imageBase64,
    imageMimeType: params.imageMimeType,
  });

  if (aiAnalysis) {
    const hasPrivateOrImage = Boolean(params.privateNotes?.trim()) || Boolean(params.imageBase64);
    const cleanedAiTraits = hasPrivateOrImage
      ? aiAnalysis.concealedTraits.filter(
          (t) => Boolean(t.trim()) && !/^(exact|presence of|unique|specific)\b/i.test(t.trim()),
        )
      : [];
    const concealed = [
      ...cleanedAiTraits,
      ...(params.privateNotes?.trim() ? [params.privateNotes.trim()] : []),
    ];
    return {
      fingerprint: aiAnalysis.fingerprint,
      concealedTraits: Array.from(new Set(concealed)),
      embedding: aiEmbed?.vector ?? deterministicFallbackVector(embedInputText),
      mode: 'AI',
      modelUsed: aiEmbed ? `${aiAnalysis.modelUsed} + ${aiEmbed.modelUsed}` : aiAnalysis.modelUsed,
      summary: `Extracted ${aiAnalysis.fingerprint.primaryColors.join('/') || 'visual'} fingerprint and ${concealed.length} concealed trait(s) via ${aiAnalysis.modelUsed}.`,
    };
  }

  const fallback = fallbackExtractFingerprint(params);
  return {
    fingerprint: fallback.fingerprint,
    concealedTraits: fallback.concealedTraits,
    embedding: aiEmbed?.vector ?? deterministicFallbackVector(embedInputText),
    mode: gemini.isConfigured() ? 'FALLBACK' : 'FALLBACK',
    modelUsed: aiEmbed?.modelUsed ?? 'deterministic-fingerprint-fallback',
    summary: gemini.isConfigured()
      ? 'Gemini vision unavailable or timed out; used deterministic keyword/color extractor fallback.'
      : 'Gemini API key not configured; used deterministic keyword/color extractor fallback.',
  };
}
