import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, KeyRound, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { ClaimPublicDTO } from '../../shared/domain';
import { startClaim, submitClaimAnswers } from '../api/client';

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
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeBtnRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="verify-dialog-title"
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
        <div className="mb-4 flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-300">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              Blind-Vault Ownership Verification
            </div>
            <h3 id="verify-dialog-title" className="mt-1 text-lg font-semibold text-white">
              Verify Ownership: {foundTitle}
            </h3>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close verification dialog"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-rose-500/40 bg-rose-950/40 px-4 py-3 text-sm text-rose-200"
          >
            {error}
          </div>
        )}

        {loading && !claim && (
          <p className="py-6 text-center text-sm text-slate-300">
            Generating private vault questions...
          </p>
        )}

        {claim && (claim.verdict === 'AUTO_VERIFIED' || claim.verdict === 'RECOVERED') && (
          <div className="space-y-4 rounded-xl border border-emerald-500/40 bg-emerald-950/30 p-5">
            <div className="flex items-center gap-2 text-emerald-300">
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              <span className="font-semibold">
                {claim.verdict === 'RECOVERED'
                  ? 'Item Successfully Recovered!'
                  : 'Ownership Verified — Handover Ready'}
              </span>
            </div>
            <p className="text-sm text-slate-200">{claim.verdictRationale}</p>
            {claim.handoverPin && (
              <div className="rounded-xl border border-emerald-500/30 bg-slate-950 p-4">
                <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
                  <KeyRound className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                  Your Handover Confirmation PIN
                </div>
                <div className="mt-1 font-mono text-2xl font-bold tracking-widest text-emerald-300">
                  {claim.handoverPin}
                </div>
                <p className="mt-2 text-xs text-slate-200">
                  Meetup Point: <strong className="text-white">{claim.handoverDesk}</strong>
                </p>
                <ol className="mt-2 list-inside list-decimal space-y-1 text-xs text-slate-300">
                  <li>Keep this PIN private — only the authorized owner can view it here.</li>
                  <li>
                    Switch to <strong>Finder View</strong> using the top header toggle (or meet the
                    finder at the desk).
                  </li>
                  <li>
                    Have the finder enter this 6-character PIN under{' '}
                    <strong>Confirm Owner&apos;s 6-Char Handover PIN</strong> and click{' '}
                    <strong>Complete Recovery</strong>.
                  </li>
                </ol>
              </div>
            )}
          </div>
        )}

        {claim && claim.verdict === 'PENDING_FINDER_REVIEW' && (
          <div className="space-y-3 rounded-xl border border-amber-500/40 bg-amber-950/30 p-5">
            <div className="flex items-center gap-2 text-amber-300">
              <ShieldAlert className="h-5 w-5" aria-hidden="true" />
              <span className="font-semibold">Routed to Finder Review</span>
            </div>
            <p className="text-sm text-slate-200">{claim.verdictRationale}</p>
            <p className="text-xs text-slate-300">
              Switch to <strong>Finder View</strong> in the header to approve or reject based on
              pass/partial/fail trait indicators (your raw answers stay private).
            </p>
          </div>
        )}

        {claim &&
          (claim.verdict === 'PENDING' || claim.verdict === 'REJECTED') && (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>
                  Attempts used: {claim.attemptCount} / {claim.maxAttempts}
                </span>
                <span>Rubric gate: avg ≥ 80%, min ≥ 50%</span>
              </div>

              {claim.verdict === 'REJECTED' && claim.verdictRationale && (
                <div className="space-y-2 rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
                  <p>{claim.verdictRationale}</p>
                  {claim.perQuestionScores.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {claim.perQuestionScores.map((s, idx) => (
                        <span
                          key={s.questionId}
                          className="rounded bg-slate-950/70 px-2 py-0.5 font-mono text-[11px]"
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
                    className="block text-sm font-medium text-slate-100"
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
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500"
                  />
                </div>
              ))}

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading || claim.attemptCount >= claim.maxAttempts}
                  className="rounded-xl bg-indigo-500 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-400 disabled:opacity-50"
                >
                  {loading ? 'Evaluating...' : 'Submit Answers'}
                </button>
              </div>
            </form>
          )}
      </div>
    </div>
  );
};
