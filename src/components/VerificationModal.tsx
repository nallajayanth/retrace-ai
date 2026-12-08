import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  HelpCircle,
  KeyRound,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { ClaimPublicDTO, VerificationQuestionPublic } from '../../shared/domain';
import { startClaim, submitClaimAnswers } from '../api/client';
import { useModalA11y } from '../utils/useModalA11y';

interface VerificationModalProps {
  matchId: string;
  foundTitle: string;
  existingClaim: ClaimPublicDTO | null;
  onClose: () => void;
  onClaimUpdated: () => Promise<void>;
  onSwitchToFinder?: () => void;
}

const TRAIT_META: Record<
  VerificationQuestionPublic['traitType'],
  { label: string; badgeClass: string; tip: string }
> = {
  CONCEALED_DETAIL: {
    label: 'Concealed Proof',
    badgeClass: 'bg-[#EEF2FF] text-[#4338CA] ring-[#C7D2FE]',
    tip: 'Specific inside item, inscription, serial, or hidden feature',
  },
  VISUAL_SUBTLE: {
    label: 'Subtle Visual',
    badgeClass: 'bg-[#F0FDF4] text-[#047857] ring-[#BBF7D0]',
    tip: 'Small mark, color accent, keychain, or wear not obvious at a glance',
  },
  CONTEXTUAL: {
    label: 'Context Detail',
    badgeClass: 'bg-[#FFFBEB] text-[#B45309] ring-[#FDE68A]',
    tip: 'Exact spot, bench, gate, or time window where it was left',
  },
};

const SCORE_BADGE: Record<'PASS' | 'PARTIAL' | 'FAIL', string> = {
  PASS: 'bg-[#ECFDF5] text-[#047857] ring-[#A7F3D0]',
  PARTIAL: 'bg-[#FFFBEB] text-[#B45309] ring-[#FDE68A]',
  FAIL: 'bg-[#FFF1F2] text-[#BE123C] ring-[#FECDD3]',
};

export const VerificationModal: React.FC<VerificationModalProps> = ({
  matchId,
  foundTitle,
  existingClaim,
  onClose,
  onClaimUpdated,
  onSwitchToFinder,
}) => {
  const [claim, setClaim] = useState<ClaimPublicDTO | null>(existingClaim);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const modalRef = useRef<HTMLDivElement>(null);

  useModalA11y(true, modalRef, onClose);

  useEffect(() => {
    if (!claim) {
      setLoading(true);
      startClaim(matchId, 'Owner Claimant')
        .then((started) => {
          setClaim(started);
          const prefill: Record<string, string> = {};
          started.questions.forEach((q) => {
            prefill[q.id] = '';
          });
          setAnswers(prefill);
        })
        .catch((err) => setError(err instanceof Error ? err.message : 'Unable to start claim'))
        .finally(() => setLoading(false));
    }
  }, [matchId, claim]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!claim) return;

    const missing = claim.questions.some((q) => !(answers[q.id] || '').trim());
    if (missing) {
      setError('Please answer every verification question with specific details before submitting.');
      return;
    }

    setError(null);
    setLoading(true);
    try {
      const payload = claim.questions.map((q) => ({
        questionId: q.id,
        answer: (answers[q.id] || '').trim(),
      }));
      const updated = await submitClaimAnswers(matchId, payload);
      setClaim(updated);
      await onClaimUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setLoading(false);
    }
  };

  const activeStage =
    claim?.verdict === 'AUTO_VERIFIED' || claim?.verdict === 'RECOVERED'
      ? 3
      : claim?.verdict === 'PENDING_FINDER_REVIEW' || claim?.verdict === 'REJECTED'
        ? 2
        : 1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/55 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="verify-dialog-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={modalRef}
        tabIndex={-1}
        className="max-h-[92vh] w-full max-w-2xl overflow-hidden rounded-2xl border border-[#CBD5E1] bg-white shadow-2xl"
      >
        {/* Forensic Dark Header */}
        <div className="flex items-start justify-between gap-4 bg-[#0F172A] px-6 py-4 text-white">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#A5B4FC]">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Blind-Vault Ownership Verification
            </div>
            <h3 id="verify-dialog-title" className="mt-1 text-base font-bold">
              Verify Ownership: {foundTitle}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close verification dialog"
            className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* 3-Step Verification Progress Bar */}
        <div className="grid grid-cols-3 border-b border-[#E2E8F0] bg-[#F8FAFC] px-6 py-2.5 text-xs">
          {[
            { num: 1, label: '1. Vault Questions' },
            { num: 2, label: '2. AI Rubric Check' },
            { num: 3, label: '3. PIN & Handover' },
          ].map((step) => {
            const done = activeStage > step.num;
            const current = activeStage === step.num;
            return (
              <div
                key={step.num}
                className={`flex items-center gap-1.5 font-semibold ${
                  done
                    ? 'text-[#047857]'
                    : current
                      ? 'text-[#1D4ED8]'
                      : 'text-[#64748B]'
                }`}
              >
                <span
                  className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                    done
                      ? 'bg-[#047857] text-white'
                      : current
                        ? 'bg-[#1D4ED8] text-white'
                        : 'bg-[#E2E8F0] text-[#475569]'
                  }`}
                >
                  {done ? '✓' : step.num}
                </span>
                <span>{step.label}</span>
              </div>
            );
          })}
        </div>

        <div className="max-h-[75vh] overflow-y-auto p-6 space-y-4">
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-[#FECDD3] bg-[#FFF1F2] px-4 py-3 text-sm font-medium text-[#BE123C]"
            >
              {error}
            </div>
          )}

          {loading && !claim && (
            <p className="py-8 text-center text-sm text-[#475569]">
              Generating grounded Blind-Vault questions from hidden finder notes...
            </p>
          )}

          {claim && (claim.verdict === 'AUTO_VERIFIED' || claim.verdict === 'RECOVERED') && (
            <div className="space-y-4 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5]/60 p-5">
              <div className="flex items-center justify-between gap-2 text-[#047857]">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                  <span className="font-bold">
                    {claim.verdict === 'RECOVERED'
                      ? 'Item Successfully Recovered!'
                      : 'Ownership Verified — Handover Ready'}
                  </span>
                </div>
                {claim.verdictScore !== null && (
                  <span className="tabular-nums rounded-full bg-white px-2.5 py-0.5 text-xs font-bold text-[#047857] ring-1 ring-[#A7F3D0]">
                    Match Score: {Math.round(claim.verdictScore * 100)}%
                  </span>
                )}
              </div>

              <p className="text-sm text-[#0F172A]">{claim.verdictRationale}</p>

              {claim.perQuestionScores.length > 0 && (
                <div className="space-y-1.5 rounded-lg border border-[#A7F3D0] bg-white p-3">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#047857]">
                    Rubric Evaluation Summary
                  </div>
                  {claim.perQuestionScores.map((s, idx) => (
                    <div
                      key={s.questionId}
                      className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#0F172A]"
                    >
                      <span>
                        <strong>Q{idx + 1}:</strong> {s.feedback}
                      </span>
                      <span
                        className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold ring-1 ${SCORE_BADGE[s.status]}`}
                      >
                        {s.status} ({Math.round(s.score * 100)}%)
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {claim.handoverPin && (
                <div className="rounded-xl border border-[#1E293B] bg-[#0F172A] p-4 text-white">
                  <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-300">
                    <KeyRound className="h-4 w-4 text-[#6EE7B7]" aria-hidden="true" />
                    Owner-Only Handover PIN
                  </div>
                  <div className="mt-1 font-mono text-2xl font-bold tracking-widest text-[#6EE7B7]">
                    {claim.handoverPin}
                  </div>
                  <p className="mt-2 text-xs text-slate-200">
                    Meetup Guidance: <strong className="text-white">{claim.handoverLocation}</strong>
                  </p>
                  <ol className="mt-2 list-inside list-decimal space-y-1 text-xs text-slate-300">
                    <li>Keep this PIN private — only the verified owner can view it here.</li>
                    <li>
                      Switch to <strong>Finder View</strong> to simulate meeting the finder at the
                      pickup point.
                    </li>
                    <li>
                      Enter this 6-character PIN under{' '}
                      <strong>Enter Owner&apos;s 6-Char Handover PIN</strong> and click{' '}
                      <strong>Complete Recovery</strong>.
                    </li>
                  </ol>
                  {claim.verdict === 'AUTO_VERIFIED' && onSwitchToFinder && (
                    <button
                      type="button"
                      onClick={onSwitchToFinder}
                      className="mt-3 inline-flex items-center gap-2 rounded-lg bg-[#059669] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#047857]"
                    >
                      Switch to Finder View to Complete Handover
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {claim && claim.verdict === 'PENDING_FINDER_REVIEW' && (
            <div className="space-y-3 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-5">
              <div className="flex items-center justify-between gap-2 text-[#B45309]">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="h-5 w-5" aria-hidden="true" />
                  <span className="font-bold">Partial Match — Routed to Finder Review</span>
                </div>
                {claim.verdictScore !== null && (
                  <span className="tabular-nums rounded-full bg-white px-2.5 py-0.5 text-xs font-bold text-[#B45309] ring-1 ring-[#FDE68A]">
                    Score: {Math.round(claim.verdictScore * 100)}%
                  </span>
                )}
              </div>
              <p className="text-sm text-[#0F172A]">{claim.verdictRationale}</p>

              {claim.perQuestionScores.length > 0 && (
                <div className="space-y-1.5 rounded-lg border border-[#FDE68A] bg-white p-3">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#B45309]">
                    Privacy-Safe Trait Indicators Sent to Finder
                  </div>
                  {claim.perQuestionScores.map((s, idx) => (
                    <div
                      key={s.questionId}
                      className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#0F172A]"
                    >
                      <span>
                        <strong>Q{idx + 1}:</strong> {s.feedback}
                      </span>
                      <span
                        className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold ring-1 ${SCORE_BADGE[s.status]}`}
                      >
                        {s.status} ({Math.round(s.score * 100)}%)
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <p className="text-xs text-[#475569]">
                Your raw answers stay hidden. Switch to <strong>Finder View</strong> so the finder can
                approve the claim and unlock the secure handover PIN.
              </p>

              {onSwitchToFinder && (
                <button
                  type="button"
                  onClick={onSwitchToFinder}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#B45309] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#92400E]"
                >
                  Switch to Finder View to Approve Claim
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          )}

          {claim && (claim.verdict === 'PENDING' || claim.verdict === 'REJECTED') && (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="rounded-xl border border-[#C7D2FE] bg-[#EEF2FF]/60 p-3.5 text-xs text-[#334155]">
                <div className="flex items-start gap-2">
                  <HelpCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#4338CA]" aria-hidden="true" />
                  <div>
                    <strong className="text-[#0F172A]">How to pass verification cleanly:</strong>{' '}
                    Answer directly with concrete facts — colors, inside pocket items, serial digits,
                    or landmarks. Short concrete answers (e.g., <em>&ldquo;USB-C charger and red origami
                    crane&rdquo;</em>) grade higher than vague statements.
                  </div>
                </div>
              </div>

              <div className="tabular-nums flex flex-wrap items-center justify-between gap-2 text-xs text-[#475569]">
                <span>
                  Attempts used: <strong>{claim.attemptCount}</strong> / {claim.maxAttempts}
                </span>
                <span>Auto-Verify: avg ≥ 80%, min ≥ 50% · Finder Review: avg ≥ 45%</span>
              </div>

              {claim.verdict === 'REJECTED' && claim.verdictRationale && (
                <div className="space-y-2 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] p-3.5 text-xs text-[#BE123C]">
                  <p className="font-semibold">{claim.verdictRationale}</p>
                  {claim.perQuestionScores.length > 0 && (
                    <div className="space-y-1.5 rounded-lg bg-white p-2.5 text-[#0F172A] ring-1 ring-[#FECDD3]">
                      {claim.perQuestionScores.map((s, idx) => (
                        <div
                          key={s.questionId}
                          className="flex flex-wrap items-center justify-between gap-2"
                        >
                          <span>
                            <strong>Q{idx + 1}:</strong> {s.feedback}
                          </span>
                          <span
                            className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold ring-1 ${SCORE_BADGE[s.status]}`}
                          >
                            {s.status} ({Math.round(s.score * 100)}%)
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {claim.questions.map((q, idx) => {
                const meta = TRAIT_META[q.traitType];
                return (
                  <div
                    key={q.id}
                    className="space-y-1.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]/60 p-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor={`verify-q-${q.id}`}
                        className="text-sm font-semibold text-[#0F172A]"
                      >
                        {idx + 1}. {q.prompt}
                      </label>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${meta.badgeClass}`}
                      >
                        {meta.label}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#475569]">{meta.tip}</p>
                    <input
                      id={`verify-q-${q.id}`}
                      type="text"
                      required
                      value={answers[q.id] ?? ''}
                      onChange={(e) =>
                        setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                      }
                      placeholder="Type specific detail known only to the owner..."
                      className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-sm text-[#0F172A] placeholder-[#94A3B8]"
                    />
                  </div>
                );
              })}

              {claim.attemptCount >= claim.maxAttempts && (
                <div className="rounded-lg border border-[#FECDD3] bg-[#FFF1F2] p-3 text-xs font-medium text-[#BE123C]">
                  Maximum verification attempts ({claim.maxAttempts}) reached for this claim. This lock
                  protects finder blind-vault privacy against guessing.
                </div>
              )}

              <div className="flex justify-end gap-3 border-t border-[#E2E8F0] pt-4">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-[#CBD5E1] bg-white px-4 py-2 text-sm font-semibold text-[#475569] hover:bg-[#F8FAFC]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading || claim.attemptCount >= claim.maxAttempts}
                  className="rounded-lg bg-[#1D4ED8] px-5 py-2 text-sm font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-50"
                >
                  {loading ? 'Evaluating...' : 'Submit Answers'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
