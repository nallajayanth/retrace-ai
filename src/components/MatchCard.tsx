import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  HelpCircle,
  KeyRound,
  MapPin,
  ShieldCheck,
} from 'lucide-react';
import { CAMPUS_ZONE_MAP } from '../../shared/domain';
import {
  confirmHandoverPin,
  EnrichedMatchDTO,
  submitFinderDecision,
} from '../api/client';

interface MatchCardProps {
  match: EnrichedMatchDTO;
  role: 'OWNER' | 'FINDER';
  onOpenVerify: (match: EnrichedMatchDTO) => void;
  onRefresh: () => Promise<void>;
}

const TIER_STYLES = {
  HIGH_EVIDENCE: {
    label: 'High Evidence',
    cls: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  },
  MODERATE_EVIDENCE: {
    label: 'Moderate Evidence',
    cls: 'border-amber-500/40 bg-amber-500/10 text-amber-200',
  },
  INSUFFICIENT_EVIDENCE: {
    label: 'Low / Insufficient Evidence',
    cls: 'border-slate-600 bg-slate-800 text-slate-300',
  },
};

function toExactPercentWeights(weights: {
  visualEmbedding: number;
  attributeMatch: number;
  locationProximity: number;
  temporalPlausibility: number;
}) {
  const keys = [
    'visualEmbedding',
    'attributeMatch',
    'locationProximity',
    'temporalPlausibility',
  ] as const;
  const total = keys.reduce((acc, k) => acc + weights[k], 0) || 1;
  const exact = keys.map((k) => (weights[k] / total) * 100);
  const floors = exact.map((v) => Math.floor(v));
  let rem = 100 - floors.reduce((a, b) => a + b, 0);
  const order = exact
    .map((v, idx) => ({ idx, frac: v - floors[idx] }))
    .sort((a, b) => b.frac - a.frac);
  for (let i = 0; i < order.length && rem > 0; i += 1) {
    if (weights[keys[order[i].idx]] > 0) {
      floors[order[i].idx] += 1;
      rem -= 1;
    }
  }
  return {
    visualEmbedding: floors[0],
    attributeMatch: floors[1],
    locationProximity: floors[2],
    temporalPlausibility: floors[3],
  };
}

export const MatchCard: React.FC<MatchCardProps> = ({
  match,
  role,
  onOpenVerify,
  onRefresh,
}) => {
  const [pinInput, setPinInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const tier = TIER_STYLES[match.confidenceTier];
  const scorePct = Math.round(match.overallScore * 100);
  const completenessPct = Math.round(match.evidenceCompleteness * 100);
  const pctWeights = toExactPercentWeights(match.modalityBreakdown.weightsUsed);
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
    <article className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5 shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="rounded-xl bg-sky-500/15 px-3 py-1 text-sm font-bold text-sky-300">
            {scorePct}% Match Signal
          </span>
          <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${tier.cls}`}>
            {tier.label}
          </span>
          <span className="rounded-full border border-slate-700 bg-slate-950 px-3 py-1 text-xs text-slate-300">
            Evidence Completeness: {completenessPct}%
          </span>
          {match.status === 'RECOVERED' && (
            <span className="rounded-full bg-emerald-500/20 px-3 py-1 text-xs font-bold text-emerald-300">
              RECOVERED
            </span>
          )}
        </div>

        <span className="text-xs text-slate-400">Match ID: {match.id}</span>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {[
          { label: 'Lost Report', item: lost, accent: 'text-amber-300 border-amber-500/30' },
          { label: 'Found Submission', item: found, accent: 'text-emerald-300 border-emerald-500/30' },
        ].map(({ label, item, accent }) =>
          item ? (
            <div key={label} className={`rounded-xl border bg-slate-950/70 p-4 ${accent}`}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider">{label}</span>
                {item.isDemoSeed && (
                  <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                    Demo Seeded
                  </span>
                )}
              </div>
              <div className="flex gap-3">
                {item.mediaUrl && (
                  <img
                    src={item.mediaUrl}
                    alt={`${label}: ${item.title}`}
                    className="h-20 w-24 shrink-0 rounded-lg border border-slate-800 object-cover"
                  />
                )}
                <div className="min-w-0">
                  <h3 className="font-semibold text-white">{item.title}</h3>
                  <p className="mt-1 line-clamp-2 text-xs text-slate-300">{item.description}</p>
                  <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                      {CAMPUS_ZONE_MAP[item.campusZoneId]?.shortName || item.campusZoneId}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      {new Date(item.occurredAt).toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          ) : null,
        )}
      </div>

      {/* Modality Weights & Scores */}
      <div className="mt-4 grid grid-cols-2 gap-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3 sm:grid-cols-4">
        {[
          {
            label: 'Semantic / Vision',
            score: match.modalityBreakdown.visualEmbedding,
            w: pctWeights.visualEmbedding,
          },
          {
            label: 'Attributes',
            score: match.modalityBreakdown.attributeMatch,
            w: pctWeights.attributeMatch,
          },
          {
            label: 'Location Graph',
            score: match.modalityBreakdown.locationProximity,
            w: pctWeights.locationProximity,
          },
          {
            label: 'Timeline',
            score: match.modalityBreakdown.temporalPlausibility,
            w: pctWeights.temporalPlausibility,
          },
        ].map((m) => (
          <div key={m.label} className="rounded-lg bg-slate-900/90 px-3 py-2">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>{m.label}</span>
              <span>w={m.w}%</span>
            </div>
            <div className="mt-1 text-sm font-semibold text-slate-100">
              {m.score === null ? 'N/A' : `${Math.round(m.score * 100)}%`}
            </div>
          </div>
        ))}
      </div>

      {/* Explainable Evidence */}
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <div className="rounded-xl border border-emerald-500/20 bg-emerald-950/15 p-3">
          <h4 className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            Supporting Evidence
          </h4>
          <ul className="space-y-1 text-xs text-slate-200">
            {match.supportingEvidence.map((item, i) => (
              <li key={i}>• {item}</li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl border border-amber-500/20 bg-amber-950/15 p-3">
          <h4 className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-amber-300">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            Conflicting & Missing Signals
          </h4>
          <ul className="space-y-1 text-xs text-slate-200">
            {match.conflictingEvidence.map((item, i) => (
              <li key={`c-${i}`} className="text-amber-200">
                • Conflict: {item}
              </li>
            ))}
            {match.missingSignals.map((item, i) => (
              <li key={`m-${i}`} className="text-slate-400">
                • Missing: {item}
              </li>
            ))}
            {match.conflictingEvidence.length === 0 && match.missingSignals.length === 0 && (
              <li className="text-slate-400">No conflicts detected.</li>
            )}
          </ul>
        </div>
      </div>

      {actionError && (
        <div role="alert" className="mt-3 rounded-lg bg-rose-950/50 px-3 py-2 text-xs text-rose-200">
          {actionError}
        </div>
      )}

      {/* Role-Specific Verification & Handover Controls */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-4">
        {role === 'OWNER' ? (
          <>
            <div className="text-xs text-slate-300">
              {claim?.verdict === 'AUTO_VERIFIED' && claim.handoverPin ? (
                <div className="space-y-1 text-emerald-300">
                  <div className="inline-flex flex-wrap items-center gap-2 font-semibold">
                    <KeyRound className="h-4 w-4 shrink-0" aria-hidden="true" />
                    Owner-Only Handover PIN:{' '}
                    <code className="rounded bg-slate-800 px-2 py-0.5 font-mono text-sm">
                      {claim.handoverPin}
                    </code>
                    <span>· {claim.handoverDesk}</span>
                  </div>
                  <p className="text-[11px] text-slate-300">
                    Next step: Switch to <strong>Finder View</strong> in the header so the finder
                    can enter this PIN to confirm handover and mark the item RECOVERED.
                  </p>
                </div>
              ) : claim?.verdict === 'RECOVERED' ? (
                <span className="font-semibold text-emerald-300">
                  Recovery confirmed and closed.
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-slate-400">
                  <HelpCircle className="h-4 w-4" aria-hidden="true" />
                  Private vault traits stay hidden until you verify ownership.
                </span>
              )}
            </div>

            {match.status !== 'RECOVERED' && (
              <button
                type="button"
                onClick={() => onOpenVerify(match)}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-400"
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                {claim?.verdict === 'AUTO_VERIFIED'
                  ? 'View Handover Details'
                  : 'Verify Ownership'}
              </button>
            )}
          </>
        ) : (
          <div className="flex w-full flex-wrap items-center justify-between gap-3">
            {claim?.verdict === 'PENDING_FINDER_REVIEW' && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-amber-200">
                  Partial rubric match ({Math.round((claim.verdictScore || 0) * 100)}%). Traits:{' '}
                  {claim.perQuestionScores.map((s) => s.status).join(' / ')}
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleFinderDecision(true)}
                  className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                >
                  Approve Handover
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleFinderDecision(false)}
                  className="rounded-lg border border-rose-500/40 px-3 py-1.5 text-xs text-rose-200 hover:bg-rose-950/40"
                >
                  Reject
                </button>
              </div>
            )}

            {claim?.verdict === 'AUTO_VERIFIED' && (
              <form onSubmit={handleConfirmPin} className="flex flex-wrap items-center gap-2">
                <label htmlFor={`pin-${claim.id}`} className="text-xs text-slate-200">
                  Confirm Owner&apos;s 6-Char Handover PIN:
                </label>
                <input
                  id={`pin-${claim.id}`}
                  type="text"
                  required
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value.toUpperCase())}
                  placeholder="e.g. R7K4M9"
                  className="w-32 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-white"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                >
                  Complete Recovery
                </button>
              </form>
            )}

            {(!claim || (claim.verdict !== 'AUTO_VERIFIED' && claim.verdict !== 'PENDING_FINDER_REVIEW')) && (
              <span className="text-xs text-slate-400">
                {claim?.verdict === 'RECOVERED'
                  ? 'Handover PIN confirmed — recovery closed.'
                  : 'Awaiting claimant ownership verification.'}
              </span>
            )}
          </div>
        )}
      </div>
    </article>
  );
};
