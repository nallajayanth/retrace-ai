import React, { useRef } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Clock,
  Cpu,
  MapPin,
  ShieldAlert,
  ShieldCheck,
  Tag,
  X,
} from 'lucide-react';
import {
  AgentRunDTO,
  formatShortLocation,
  PublicItemDTO,
} from '../../shared/domain';
import { EnrichedMatchDTO } from '../api/client';
import {
  buildMatchPipeline,
  PipelineStage,
  toExactPercentWeights,
} from '../utils/investigationUtils';
import { useModalA11y } from '../utils/useModalA11y';
import { GlobalLocationPicker } from './GlobalLocationPicker';

interface CaseDetailDrawerProps {
  match: EnrichedMatchDTO | null;
  item: PublicItemDTO | null;
  runs: AgentRunDTO[];
  role: 'OWNER' | 'FINDER';
  onClose: () => void;
  onStartVerify?: (match: EnrichedMatchDTO) => void;
}

const STAGE_STYLE: Record<PipelineStage['status'], string> = {
  COMPLETED: 'border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]',
  IN_PROGRESS: 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]',
  AWAITING_REVIEW: 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]',
  ATTENTION: 'border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]',
  PENDING: 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]',
};

function FingerprintCard({ label, item }: { label: string; item: PublicItemDTO }) {
  const fp = item.visualFingerprint;
  return (
    <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span
          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
            item.type === 'LOST'
              ? 'bg-[#FFFBEB] text-[#B45309]'
              : 'bg-[#ECFDF5] text-[#047857]'
          }`}
        >
          {label} · {item.status}
        </span>
        {item.isDemoSeed && (
          <span className="rounded-full bg-[#EEF2FF] px-2 py-0.5 text-[11px] font-medium text-[#4338CA]">
            Demo Seeded
          </span>
        )}
      </div>

      {item.mediaUrl ? (
        <img
          src={item.mediaUrl}
          alt={`${label}: ${item.title}`}
          className="mb-3 h-44 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] object-contain p-2"
        />
      ) : (
        <div className="mb-3 flex h-32 items-center justify-center rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] text-xs text-[#475569]">
          No photograph uploaded
        </div>
      )}

      <h3 className="text-sm font-semibold text-[#0F172A]">{item.title}</h3>
      <p className="mt-1 text-xs leading-relaxed text-[#475569]">{item.description}</p>

      <div className="mt-3 space-y-1.5 text-xs text-[#475569]">
        <div className="flex items-center gap-1.5">
          <MapPin className="h-3.5 w-3.5 text-[#475569]" aria-hidden="true" />
          <span>
            {formatShortLocation(item.location)}
            {item.locationDetail ? ` — ${item.locationDetail}` : ''}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <Clock className="h-3.5 w-3.5 text-[#475569]" aria-hidden="true" />
          <span>{new Date(item.occurredAt).toLocaleString()}</span>
        </div>
      </div>

      {/* Extracted Visual Fingerprint */}
      <div className="mt-3 border-t border-[#E2E8F0] pt-3">
        <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
          <Tag className="h-3 w-3" aria-hidden="true" />
          Extracted Visual Fingerprint
        </div>
        <div className="flex flex-wrap gap-1.5 text-[11px]">
          {fp.primaryColors.map((c) => (
            <span
              key={`c-${c}`}
              className="rounded-md bg-[#F1F5F9] px-2 py-0.5 font-medium text-[#0F172A]"
            >
              Color: {c}
            </span>
          ))}
          {fp.brandOrText && (
            <span className="rounded-md bg-[#EFF6FF] px-2 py-0.5 font-medium text-[#1D4ED8]">
              Brand: {fp.brandOrText}
            </span>
          )}
          {fp.materialOrTexture && (
            <span className="rounded-md bg-[#F1F5F9] px-2 py-0.5 font-medium text-[#334155]">
              Material: {fp.materialOrTexture}
            </span>
          )}
          {fp.distinctiveFeatures.slice(0, 4).map((f) => (
            <span
              key={`f-${f}`}
              className="rounded-md border border-[#E2E8F0] bg-white px-2 py-0.5 text-[#475569]"
            >
              {f}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

export const CaseDetailDrawer: React.FC<CaseDetailDrawerProps> = ({
  match,
  item,
  runs,
  role,
  onClose,
  onStartVerify,
}) => {
  const drawerRef = useRef<HTMLDivElement>(null);
  const isOpen = Boolean(match || item);
  useModalA11y(isOpen, drawerRef, onClose);

  if (!match && !item) return null;

  const pipeline = match ? buildMatchPipeline(match, runs) : null;
  const pctWeights = match
    ? toExactPercentWeights(match.modalityBreakdown.weightsUsed)
    : null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#0F172A]/45 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="case-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={drawerRef}
        tabIndex={-1}
        className="flex h-full w-full max-w-3xl flex-col bg-[#F8FAFC] shadow-2xl"
      >
        {/* Forensic Dark Drawer Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#1E293B] bg-[#0F172A] px-6 py-4 text-white">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#93C5FD]">
              {match ? 'Case Investigation Dossier' : 'Global Report Dossier'}
            </div>
            <h2 id="case-drawer-title" className="mt-0.5 text-lg font-bold">
              {match
                ? `${match.lostItem?.title || 'Lost Item'} ↔ ${match.foundItem?.title || 'Found Item'}`
                : item?.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close case investigation drawer"
            className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {match && match.lostItem && match.foundItem && pctWeights && (
            <>
              {/* Score & Uncertainty Banner */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-white p-4">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="tabular-nums rounded-lg bg-[#EFF6FF] px-3 py-1 text-sm font-bold text-[#1D4ED8]">
                    {Math.round(match.overallScore * 100)}% Match Signal
                  </span>
                  <span className="rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1 text-xs font-semibold text-[#0F172A]">
                    {match.confidenceTier.replace('_', ' ')}
                  </span>
                  <span className="tabular-nums rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1 text-xs text-[#475569]">
                    Completeness: {Math.round(match.evidenceCompleteness * 100)}%
                  </span>
                </div>

                {role === 'OWNER' && match.status !== 'RECOVERED' && onStartVerify && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onStartVerify(match);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF]"
                  >
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    {match.claim?.verdict === 'AUTO_VERIFIED'
                      ? 'View Handover PIN'
                      : 'Verify Ownership'}
                  </button>
                )}
              </div>

              {/* Side-by-Side Photographs & Visual Fingerprints */}
              <div className="grid gap-4 md:grid-cols-2">
                <FingerprintCard label="Lost Report" item={match.lostItem} />
                <FingerprintCard label="Found Submission" item={match.foundItem} />
              </div>

              {/* 4-Modality Breakdown */}
              <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-[#475569]">
                  Four-Modality Evidence Breakdown (Dynamic Weights = 100%)
                </h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  {[
                    {
                      label: 'Visual / Semantic Embedding',
                      score: match.modalityBreakdown.visualEmbedding,
                      weight: pctWeights.visualEmbedding,
                    },
                    {
                      label: 'Attribute & Brand Overlap',
                      score: match.modalityBreakdown.attributeMatch,
                      weight: pctWeights.attributeMatch,
                    },
                    {
                      label: 'Geospatial Proximity',
                      score: match.modalityBreakdown.locationProximity,
                      weight: pctWeights.locationProximity,
                    },
                    {
                      label: 'Temporal Plausibility',
                      score: match.modalityBreakdown.temporalPlausibility,
                      weight: pctWeights.temporalPlausibility,
                    },
                  ].map((m) => (
                    <div key={m.label} className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[#0F172A]">{m.label}</span>
                        <span className="tabular-nums font-mono text-[#475569]">
                          weight {m.weight}%
                        </span>
                      </div>
                      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                        <div
                          className="h-full rounded-full bg-[#1D4ED8]"
                          style={{
                            width: `${m.score === null ? 0 : Math.round(m.score * 100)}%`,
                          }}
                        />
                      </div>
                      <div className="tabular-nums mt-1 text-right text-xs font-semibold text-[#0F172A]">
                        {m.score === null ? 'Not provided' : `${Math.round(m.score * 100)}%`}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Supporting, Conflicting & Missing Evidence */}
              <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5]/60 p-4">
                  <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[#047857]">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    Supporting Evidence
                  </h3>
                  <ul className="space-y-1.5 text-xs text-[#0F172A]">
                    {match.supportingEvidence.map((e, i) => (
                      <li key={i}>• {e}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB]/70 p-4">
                  <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[#B45309]">
                    <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                    Conflicting & Missing Signals
                  </h3>
                  <ul className="space-y-1.5 text-xs text-[#0F172A]">
                    {match.conflictingEvidence.map((e, i) => (
                      <li key={`c-${i}`} className="font-medium text-[#BE123C]">
                        • Conflict: {e}
                      </li>
                    ))}
                    {match.missingSignals.map((e, i) => (
                      <li key={`m-${i}`} className="text-[#475569]">
                        • Missing: {e}
                      </li>
                    ))}
                    {match.conflictingEvidence.length === 0 &&
                      match.missingSignals.length === 0 && (
                        <li className="text-[#475569]">No conflicts or missing signals.</li>
                      )}
                  </ul>
                </div>
              </div>

              {/* Dual-Point Global Spatial Map */}
              <GlobalLocationPicker
                readOnly
                location={match.lostItem.location}
                secondaryLocation={match.foundItem.location}
                distanceKm={match.distanceKm}
                primaryLabel="Lost Pin"
                secondaryLabel="Found Pin"
                heightClass="h-56"
              />

              {/* Per-Case 5-Agent Execution Trace */}
              {pipeline && (
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
                  <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-[#475569]">
                    Per-Case Five-Agent Investigation Trace
                  </h3>
                  <ol className="space-y-2.5">
                    {pipeline.stages.map((st) => (
                      <li
                        key={st.agentName}
                        className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            {st.mode === 'AI' ? (
                              <Bot className="h-3.5 w-3.5 text-[#047857]" aria-hidden="true" />
                            ) : st.mode === 'FALLBACK' ? (
                              <ShieldAlert
                                className="h-3.5 w-3.5 text-[#B45309]"
                                aria-hidden="true"
                              />
                            ) : (
                              <Cpu className="h-3.5 w-3.5 text-[#1D4ED8]" aria-hidden="true" />
                            )}
                            <span className="text-xs font-semibold text-[#0F172A]">
                              {st.label} ({st.agentName})
                            </span>
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${STAGE_STYLE[st.status]}`}
                            >
                              {st.status.replace('_', ' ')}
                            </span>
                            {st.mode && (
                              <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#475569] ring-1 ring-[#E2E8F0]">
                                {st.mode}
                              </span>
                            )}
                          </div>
                          {st.latencyMs !== null && (
                            <span className="tabular-nums font-mono text-[11px] text-[#475569]">
                              {st.latencyMs} ms
                            </span>
                          )}
                        </div>
                        <p className="mt-1.5 text-xs text-[#475569]">{st.summary}</p>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </>
          )}

          {!match && item && (
            <>
              <FingerprintCard label={`${item.type} Report`} item={item} />
              <GlobalLocationPicker
                readOnly
                location={item.location}
                primaryLabel={item.type === 'LOST' ? 'Lost Pin' : 'Found Pin'}
                heightClass="h-56"
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
};
