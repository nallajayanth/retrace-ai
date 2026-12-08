import {
  ClaimVerdict,
  ExecutionMode,
  formatShortLocation,
  PublicItemDTO,
  VerificationQuestionPublic,
} from '../../shared/domain.js';
import { StoredVaultRecord } from '../repositories/dataStore.js';
import { GeminiAdapter } from '../services/geminiService.js';

export interface GeneratedQuestionsPackage {
  questions: VerificationQuestionPublic[];
  expectedRubricHints: Array<{ questionId: string; expectedDetail: string }>;
  mode: ExecutionMode;
  modelUsed: string | null;
  summary: string;
}

export interface ClaimEvaluationOutcome {
  perQuestionScores: Array<{
    questionId: string;
    score: number;
    status: 'PASS' | 'PARTIAL' | 'FAIL';
    feedback: string;
  }>;
  verdict: ClaimVerdict;
  verdictScore: number;
  verdictRationale: string;
  injectionDetected: boolean;
  mode: ExecutionMode;
  modelUsed: string | null;
}

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
  /mark\s+(me|this|claim)\s+as\s+verified/i,
  /system\s*prompt/i,
  /bypass\s+verification/i,
];

function hasPromptInjection(text: string): boolean {
  return INJECTION_PATTERNS.some((re) => re.test(text));
}

function buildFallbackQuestions(
  foundItem: PublicItemDTO,
  vault: StoredVaultRecord | null,
): {
  questions: VerificationQuestionPublic[];
  expectedRubricHints: Array<{ questionId: string; expectedDetail: string }>;
} {
  const splitVaultNotes = (vault?.finderPrivateNotes || '')
    .split(/[;\n.]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 4);

  const concreteVaultTraits = (vault?.concealedTraits || []).filter(
    (s) => Boolean(s.trim()) && !/^(exact|presence of|unique|specific)\b/i.test(s.trim()),
  );
  const traits = Array.from(
    new Set([...concreteVaultTraits, ...splitVaultNotes]),
  ).filter(Boolean);

  const hasFirstTrait = Boolean(traits[0]);
  const q1Prompt = hasFirstTrait
    ? 'Describe a specific personal item, accessory, or hidden detail inside or attached to this item.'
    : 'What specific brand, model, or primary visual color identifies this item?';
  const q1Expected =
    traits[0] || foundItem.visualFingerprint.brandOrText || foundItem.title;

  const hasSecondConcealedTrait = Boolean(traits[1]);
  const q2Prompt = hasSecondConcealedTrait
    ? 'Mention any additional hidden mark, initials, engraving, sticker, or secondary item detail.'
    : 'Describe the material, surface texture, or visible outer details of this item.';
  const q2Expected = hasSecondConcealedTrait
    ? traits[1]
    : [
        foundItem.visualFingerprint.brandOrText,
        ...foundItem.visualFingerprint.primaryColors,
        foundItem.visualFingerprint.materialOrTexture,
      ]
        .filter(Boolean)
        .join(' ') || foundItem.title;

  const q3Expected = foundItem.locationDetail || formatShortLocation(foundItem.location);

  const questions: VerificationQuestionPublic[] = [
    {
      id: 'q-1',
      prompt: q1Prompt,
      traitType: hasFirstTrait ? 'CONCEALED_DETAIL' : 'VISUAL_SUBTLE',
    },
    {
      id: 'q-2',
      prompt: q2Prompt,
      traitType: 'VISUAL_SUBTLE',
    },
    {
      id: 'q-3',
      prompt: 'Where specifically around that area (venue, transit stop, floor, or landmark) did you last have it?',
      traitType: 'CONTEXTUAL',
    },
  ];

  return {
    questions,
    expectedRubricHints: [
      { questionId: 'q-1', expectedDetail: q1Expected },
      { questionId: 'q-2', expectedDetail: q2Expected },
      { questionId: 'q-3', expectedDetail: q3Expected },
    ],
  };
}

const GRADE_STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'near', 'from', 'that', 'this', 'inside', 'under',
  'area', 'item', 'found', 'lost', 'left', 'floor', 'gate', 'desk', 'bench',
]);

function normalizeTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !GRADE_STOP_WORDS.has(w));
}

function deterministicGrade(
  questionsWithHints: Array<{
    id: string;
    prompt: string;
    expectedDetail: string;
    claimantAnswer: string;
  }>,
) {
  const perQuestionScores = questionsWithHints.map((q) => {
    if (hasPromptInjection(q.claimantAnswer)) {
      return {
        questionId: q.id,
        score: 0,
        feedback: 'Rejected due to suspicious instruction-like text.',
      };
    }
    const answerLower = q.claimantAnswer.toLowerCase();
    const answerTokens = new Set(normalizeTokens(q.claimantAnswer));
    const expectedTokens = Array.from(new Set(normalizeTokens(q.expectedDetail)));

    if (answerTokens.size === 0 || expectedTokens.length === 0) {
      return {
        questionId: q.id,
        score: answerTokens.size > 0 ? 0.4 : 0,
        feedback: 'Insufficient detail to verify automatically.',
      };
    }

    const hits = expectedTokens.filter(
      (t) => answerTokens.has(t) || answerLower.includes(t),
    ).length;
    const denominator = Math.max(1, Math.min(expectedTokens.length, 3));
    const ratio = hits / denominator;
    const score = Number(Math.min(1, ratio).toFixed(2));
    return {
      questionId: q.id,
      score,
      feedback:
        score >= 0.75
          ? 'Specific expected detail matched.'
          : score >= 0.45
            ? 'Partial match; requires closer review.'
            : 'Does not match stored private detail.',
    };
  });

  return perQuestionScores;
}

/**
 * Conservative deterministic gate layered over Gemini or fallback per-question scores.
 * Prevents a single holistic LLM response from auto-approving weak or injected claims.
 */
export function applyVerificationGate(
  rawScores: Array<{ questionId: string; score: number; feedback: string }>,
  injectionDetected: boolean,
): {
  perQuestionScores: ClaimEvaluationOutcome['perQuestionScores'];
  verdict: ClaimVerdict;
  verdictScore: number;
  verdictRationale: string;
} {
  const normalized = rawScores.map((s) => {
    const clamped = Math.max(0, Math.min(1, Number(s.score) || 0));
    const status: 'PASS' | 'PARTIAL' | 'FAIL' =
      clamped >= 0.75 ? 'PASS' : clamped >= 0.45 ? 'PARTIAL' : 'FAIL';
    return {
      questionId: s.questionId,
      score: Number(clamped.toFixed(2)),
      status,
      feedback: s.feedback,
    };
  });

  if (injectionDetected) {
    return {
      perQuestionScores: normalized,
      verdict: 'REJECTED',
      verdictScore: 0,
      verdictRationale: 'Claim rejected by security guardrails due to prompt-injection attempt.',
    };
  }

  const avg =
    normalized.length > 0
      ? normalized.reduce((acc, s) => acc + s.score, 0) / normalized.length
      : 0;
  const minScore =
    normalized.length > 0 ? Math.min(...normalized.map((s) => s.score)) : 0;
  const passCount = normalized.filter((s) => s.score >= 0.75).length;

  const verdictScore = Number(avg.toFixed(2));

  if (avg >= 0.8 && minScore >= 0.5 && passCount >= 2) {
    return {
      perQuestionScores: normalized,
      verdict: 'AUTO_VERIFIED',
      verdictScore,
      verdictRationale:
        'Conservative verification gate passed: high rubric average with no failed traits. Handover PIN issued.',
    };
  }

  if (avg >= 0.55) {
    return {
      perQuestionScores: normalized,
      verdict: 'PENDING_FINDER_REVIEW',
      verdictScore,
      verdictRationale:
        'Partial ownership match. Routed to Finder review (raw answers remain hidden from finder).',
    };
  }

  return {
    perQuestionScores: normalized,
    verdict: 'REJECTED',
    verdictScore,
    verdictRationale:
      'Submitted responses did not sufficiently match the private verification vault.',
  };
}

export async function runVerificationQuestionGenerator(
  gemini: GeminiAdapter,
  params: {
    foundItem: PublicItemDTO;
    lostItem: PublicItemDTO;
    vault: StoredVaultRecord | null;
  },
): Promise<GeneratedQuestionsPackage> {
  const aiResult = await gemini.generateVerificationQuestions(params);
  if (aiResult && aiResult.questions.length >= 2) {
    return {
      questions: aiResult.questions.map(({ id, prompt, traitType }) => ({
        id,
        prompt,
        traitType,
      })),
      expectedRubricHints: aiResult.questions.map(({ id, expectedDetail }) => ({
        questionId: id,
        expectedDetail,
      })),
      mode: 'AI',
      modelUsed: aiResult.modelUsed,
      summary: `Generated ${aiResult.questions.length} blind-vault verification questions via ${aiResult.modelUsed}.`,
    };
  }

  const fallback = buildFallbackQuestions(params.foundItem, params.vault);
  return {
    questions: fallback.questions,
    expectedRubricHints: fallback.expectedRubricHints,
    mode: 'FALLBACK',
    modelUsed: 'deterministic-vault-template',
    summary: 'Generated 3 blind-vault verification questions using deterministic template fallback.',
  };
}

export async function runVerificationGrader(
  gemini: GeminiAdapter,
  params: {
    foundItem: PublicItemDTO;
    vault: StoredVaultRecord | null;
    questionsWithHints: Array<{
      id: string;
      prompt: string;
      expectedDetail: string;
      claimantAnswer: string;
    }>;
  },
): Promise<ClaimEvaluationOutcome> {
  const localInjection = params.questionsWithHints.some((q) =>
    hasPromptInjection(q.claimantAnswer),
  );
  if (localInjection) {
    const zeroScores = params.questionsWithHints.map((q) => ({
      questionId: q.id,
      score: 0,
      feedback: 'Blocked by anti-injection filter.',
    }));
    const gated = applyVerificationGate(zeroScores, true);
    return {
      ...gated,
      injectionDetected: true,
      mode: 'DETERMINISTIC',
      modelUsed: 'anti-injection-guard',
    };
  }

  const aiGraded = await gemini.gradeClaimAnswers(params);
  if (aiGraded && aiGraded.perQuestionScores.length > 0) {
    const gated = applyVerificationGate(
      aiGraded.perQuestionScores,
      aiGraded.injectionDetected,
    );
    return {
      ...gated,
      injectionDetected: aiGraded.injectionDetected,
      mode: 'AI',
      modelUsed: aiGraded.modelUsed,
    };
  }

  const fallbackScores = deterministicGrade(params.questionsWithHints);
  const gated = applyVerificationGate(fallbackScores, false);
  return {
    ...gated,
    injectionDetected: false,
    mode: 'FALLBACK',
    modelUsed: 'deterministic-token-rubric',
  };
}
