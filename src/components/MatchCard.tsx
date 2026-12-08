import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  KeyRound,
  MapPin,
  ShieldCheck,
} from 'lucide-react';
import { formatShortLocation } from '../../shared/domain';
import {
  confirmHandoverPin,
  EnrichedMatchDTO,
  submitFinderDecision,
} from '../api/client';

interface MatchCardProps {
  match: EnrichedMatchDTO;
  role: 'OWNER' | 'FINDER';
  onInspectCase: (match: EnrichedMatchDTO) => void;
  onOpenVerify: (match: EnrichedMatchDTO) => void;
  onRefresh: () => Promise<void>;
}

const TIER_STYLES = {
  HIGH_EVIDENCE: {
    label: 'High Evidence',
    cls: 'border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]',
  },
  MODERATE_EVIDENCE: {
    label: 'Moderate Evidence',
    cls: 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]',
  },
  INSUFFICIENT_EVIDENCE: {
    label: 'Low / Insufficient Evidence',
    cls: 'border-[#CBD5E1] bg-[#F1F5F9] text-[#475569]',
  },
};

export const MatchCard: React.FC<MatchCardProps> = ({
  match,
  role,
  onInspectCase,
  onOpenVerify,
  onRefresh,
}) => {
  const [pinInput, setPinInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const tier = TIER_STYLES[match.confidenceTier];
  const scorePct = Math.round(match.overallScore * 100);
  const completenessPct = Math.round(match.evidenceCompleteness * 100);
  const lost = match.lostItem;
  const found = match.foundItem;
  const claim = match.claim;

  const handleConfirmPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!claim) return;
    setBusy(true);
    setActionError(null);
    try {
      await confirmHandoverPin(claim.id, pinInput);
      setPinInput('');
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'PIN verification failed');
    } finally {
      setBusy(false);
    }
  };

  const handleFinderDecision = async (approve: boolean) => {
    if (!claim) return;
    setBusy(true);
    setActionError(null);
    try {
      await submitFinderDecision(claim.id, approve);
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Decision failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-xs transition hover:border-[#CBD5E1]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="tabular-nums rounded-lg bg-[#EFF6FF] px-2.5 py-1 text-sm font-bold text-[#1D4ED8]">
            {scorePct}% Match Signal
          </span>
          <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${tier.cls}`}>
            {tier.label}
          </span>
          <span className="tabular-nums rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-0.5 text-xs text-[#475569]">
            Completeness {completenessPct}%
          </span>
          {typeof match.distanceKm === 'number' && (
            <span className="tabular-nums rounded-full border border-[#CBD5E1] bg-white px-2.5 py-0.5 text-xs font-medium text-[#0F172A]">
              {match.distanceKm.toFixed(1)} km apart
            </span>
          )}
          {match.status === 'RECOVERED' && (
            <span className="rounded-full bg-[#ECFDF5] px-2.5 py-0.5 text-xs font-bold text-[#047857] ring-1 ring-[#A7F3D0]">
              RECOVERED
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => onInspectCase(match)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC]"
        >
          <Eye className="h-3.5 w-3.5 text-[#475569]" aria-hidden="true" />
          Inspect Case Dossier
        </button>
      </div>

      {/* Compact Lost vs Found Pair */}
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        {[
          { label: 'Lost Report', item: lost, pill: 'bg-[#FFFBEB] text-[#B45309]' },
          { label: 'Found Submission', item: found, pill: 'bg-[#ECFDF5] text-[#047857]' },
        ].map(({ label, item, pill }) =>
          item ? (
            <div key={label} className="flex gap-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              {item.mediaUrl && (
                <img
                  src={item.mediaUrl}
                  alt={`${label}: ${item.title}`}
                  className="h-16 w-20 shrink-0 rounded-md border border-[#E2E8F0] bg-white object-contain p-1"
                />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${pill}`}>
                    {label}
                  </span>
                  {item.isDemoSeed && (
                    <span className="rounded bg-[#EEF2FF] px-1.5 py-0.5 text-[10px] font-medium text-[#4338CA]">
                      Demo Sample
                    </span>
                  )}
                </div>
                <h3 className="mt-1 truncate text-sm font-semibold text-[#0F172A]">
                  {item.title}
                </h3>
                <div className="mt-1 flex items-center gap-1 text-xs text-[#475569]">
                  <MapPin className="h-3 w-3 shrink-0 text-[#475569]" aria-hidden="true" />
                  <span className="truncate">
                    {formatShortLocation(item.location)}
                  </span>
                </div>
              </div>
            </div>
          ) : null,
        )}
      </div>

      {/* 4-Modality Signal Micro-Strip */}
      <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 sm:grid-cols-4">
        {[
          {
            label: 'Visual',
            val: match.modalityBreakdown.visualEmbedding,
            bar: 'bg-[#1D4ED8]',
          },
          {
            label: 'Attributes',
            val: match.modalityBreakdown.attributeMatch,
            bar: 'bg-[#047857]',
          },
          {
            label: 'Geospatial',
            val: match.modalityBreakdown.locationProximity,
            bar: 'bg-[#4F46E5]',
          },
          {
            label: 'Timeline',
            val: match.modalityBreakdown.temporalPlausibility,
            bar: 'bg-[#B45309]',
          },
        ].map((mod) => {
          const pct = mod.val === null ? null : Math.round(mod.val * 100);
          return (
            <div key={mod.label} className="text-[11px]">
              <div className="flex items-center justify-between font-medium text-[#475569]">
                <span>{mod.label}</span>
                <span className="tabular-nums font-semibold text-[#0F172A]">
                  {pct === null ? 'N/A' : `${pct}%`}
                </span>
              </div>
              <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                <div
                  className={`h-full rounded-full ${mod.bar}`}
                  style={{ width: `${pct ?? 0}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* Concise Supporting vs Conflict Highlights */}
      <div className="mt-3 grid gap-2.5 text-xs md:grid-cols-2">
        <div className="flex items-start gap-2 rounded-lg bg-[#ECFDF5]/60 px-3 py-2 text-[#0F172A]">
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#047857]" aria-hidden="true" />
          <span>{match.supportingEvidence[0] || 'Evidence details available in dossier.'}</span>
        </div>
        <div className="flex items-start gap-2 rounded-lg bg-[#FFFBEB]/70 px-3 py-2 text-[#0F172A]">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B45309]" aria-hidden="true" />
          <span>
            {match.conflictingEvidence[0]
              ? `Conflict: ${match.conflictingEvidence[0]}`
              : match.missingSignals[0]
                ? `Missing: ${match.missingSignals[0]}`
                : 'No timeline or location conflicts detected.'}
          </span>
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="mt-3 rounded-lg border border-[#FECDD3] bg-[#FFF1F2] px-3 py-2 text-xs text-[#BE123C]"
        >
          {actionError}
        </div>
      )}

      {/* Role-Scoped Verification & Handover Footer */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] pt-3.5">
        {role === 'OWNER' ? (
          <>
            <div className="text-xs text-[#475569]">
              {claim?.verdict === 'AUTO_VERIFIED' && claim.handoverPin ? (
                <div className="space-y-1">
                  <div className="inline-flex flex-wrap items-center gap-2 font-semibold text-[#047857]">
                    <KeyRound className="h-4 w-4 shrink-0" aria-hidden="true" />
                    Owner-Only Handover PIN:{' '}
                    <code className="rounded bg-[#0F172A] px-2 py-0.5 font-mono text-sm tracking-wider text-white">
                      {claim.handoverPin}
                    </code>
                    <span className="text-[#0F172A]">· {claim.handoverLocation}</span>
                  </div>
                  <p className="text-[11px] text-[#475569]">
                    Next: Switch to <strong>Finder View</strong> in the demo bar above so the
                    finder can confirm this PIN and complete recovery.
                  </p>
                </div>
              ) : claim?.verdict === 'RECOVERED' ? (
                <span className="font-semibold text-[#047857]">
                  Handover verified and closed as recovered.
                </span>
              ) : (
                <span>Private vault traits stay hidden until you pass ownership verification.</span>
              )}
            </div>

            {match.status !== 'RECOVERED' && (
              <button
                type="button"
                onClick={() => onOpenVerify(match)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#1E40AF]"
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                {claim?.verdict === 'AUTO_VERIFIED' ? 'View Handover Steps' : 'Verify Ownership'}
              </button>
            )}
          </>
        ) : (
          <div className="flex w-full flex-wrap items-center justify-between gap-3">
            {claim?.verdict === 'PENDING_FINDER_REVIEW' && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-[#B45309]">
                  Borderline match ({Math.round((claim.verdictScore || 0) * 100)}%). Trait rubric:{' '}
                  {claim.perQuestionScores.map((s) => s.status).join(' / ')}
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleFinderDecision(true)}
                  className="rounded-lg bg-[#047857] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#065F46] disabled:opacity-50"
                >
                  Approve Handover
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleFinderDecision(false)}
                  className="rounded-lg border border-[#FECDD3] bg-white px-3 py-1.5 text-xs font-semibold text-[#BE123C] hover:bg-[#FFF1F2] disabled:opacity-50"
                >
                  Reject
                </button>
              </div>
            )}

            {claim?.verdict === 'AUTO_VERIFIED' && (
              <form onSubmit={handleConfirmPin} className="flex flex-wrap items-center gap-2">
                <label htmlFor={`pin-${claim.id}`} className="text-xs font-medium text-[#0F172A]">
                  Enter Owner&apos;s 6-Char Handover PIN:
                </label>
                <input
                  id={`pin-${claim.id}`}
                  type="text"
                  required
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value.toUpperCase())}
                  placeholder="e.g. R7K4M9"
                  className="w-32 rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1.5 font-mono text-xs text-[#0F172A]"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-[#047857] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#065F46] disabled:opacity-50"
                >
                  {busy ? 'Confirming...' : 'Complete Recovery'}
                </button>
              </form>
            )}

            {(!claim ||
              (claim.verdict !== 'AUTO_VERIFIED' && claim.verdict !== 'PENDING_FINDER_REVIEW')) && (
              <span className="text-xs text-[#475569]">
                {claim?.verdict === 'RECOVERED'
                  ? 'Handover PIN confirmed — recovery completed.'
                  : 'Awaiting claimant ownership verification.'}
              </span>
            )}
          </div>
        )}
      </div>
    </article>
  );
};
