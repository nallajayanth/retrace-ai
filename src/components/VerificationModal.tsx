import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, KeyRound, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { ClaimPublicDTO } from '../../shared/domain';
import { startClaim, submitClaimAnswers } from '../api/client';
import { useModalA11y } from '../utils/useModalA11y';

interface VerificationModalProps {
  matchId: string;
  foundTitle: string;
  existingClaim: ClaimPublicDTO | null;
  onClose: () => void;
  onClaimUpdated: () => Promise<void>;
}

export const VerificationModal: React.FC<VerificationModalProps> = ({
  matchId,
  foundTitle,
  existingClaim,
  onClose,
  onClaimUpdated,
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
        className="max-h-[90vh] w-full max-w-xl overflow-hidden rounded-2xl border border-[#CBD5E1] bg-white shadow-2xl"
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

        <div className="max-h-[75vh] overflow-y-auto p-6">
          {error && (
            <div
              role="alert"
              className="mb-4 rounded-lg border border-[#FECDD3] bg-[#FFF1F2] px-4 py-3 text-sm text-[#BE123C]"
            >
              {error}
            </div>
          )}

          {loading && !claim && (
            <p className="py-6 text-center text-sm text-[#475569]">
              Preparing private vault verification questions...
            </p>
          )}

          {claim && (claim.verdict === 'AUTO_VERIFIED' || claim.verdict === 'RECOVERED') && (
            <div className="space-y-4 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5]/60 p-5">
              <div className="flex items-center gap-2 text-[#047857]">
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                <span className="font-bold">
                  {claim.verdict === 'RECOVERED'
                    ? 'Item Successfully Recovered!'
                    : 'Ownership Verified — Handover Ready'}
                </span>
              </div>
              <p className="text-sm text-[#0F172A]">{claim.verdictRationale}</p>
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
                    <li>Keep this PIN private — only the authorized owner can view it here.</li>
                    <li>
                      Switch to <strong>Finder View</strong> in the demo bar (or meet the finder at
                      the desk).
                    </li>
                    <li>
                      Enter this 6-character PIN under{' '}
                      <strong>Enter Owner&apos;s 6-Char Handover PIN</strong> and click{' '}
                      <strong>Complete Recovery</strong>.
                    </li>
                  </ol>
                </div>
              )}
            </div>
          )}

          {claim && claim.verdict === 'PENDING_FINDER_REVIEW' && (
            <div className="space-y-3 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-5">
              <div className="flex items-center gap-2 text-[#B45309]">
                <ShieldAlert className="h-5 w-5" aria-hidden="true" />
                <span className="font-bold">Routed to Finder Review</span>
              </div>
              <p className="text-sm text-[#0F172A]">{claim.verdictRationale}</p>
              <p className="text-xs text-[#475569]">
                Switch to <strong>Finder View</strong> in the demo bar to approve or reject using
                pass/partial/fail trait indicators (your raw answers stay private).
              </p>
            </div>
          )}

          {claim && (claim.verdict === 'PENDING' || claim.verdict === 'REJECTED') && (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="tabular-nums flex items-center justify-between text-xs text-[#475569]">
                <span>
                  Attempts used: <strong>{claim.attemptCount}</strong> / {claim.maxAttempts}
                </span>
                <span>Verification Gate: avg ≥ 80%, min ≥ 50%</span>
              </div>

              {claim.verdict === 'REJECTED' && claim.verdictRationale && (
                <div className="space-y-2 rounded-lg border border-[#FECDD3] bg-[#FFF1F2] p-3 text-xs text-[#BE123C]">
                  <p className="font-medium">{claim.verdictRationale}</p>
                  {claim.perQuestionScores.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {claim.perQuestionScores.map((s, idx) => (
                        <span
                          key={s.questionId}
                          className="rounded bg-white px-2 py-0.5 font-mono text-[11px] text-[#0F172A] ring-1 ring-[#FECDD3]"
                        >
                          Q{idx + 1}: {s.status}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {claim.questions.map((q, idx) => (
                <div key={q.id} className="space-y-1.5">
                  <label
                    htmlFor={`verify-q-${q.id}`}
                    className="block text-sm font-semibold text-[#0F172A]"
                  >
                    {idx + 1}. {q.prompt}
                  </label>
                  <input
                    id={`verify-q-${q.id}`}
                    type="text"
                    required
                    value={answers[q.id] ?? ''}
                    onChange={(e) =>
                      setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                    }
                    placeholder="Enter specific detail known only to the owner"
                    className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-sm text-[#0F172A] placeholder-[#94A3B8]"
                  />
                </div>
              ))}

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
