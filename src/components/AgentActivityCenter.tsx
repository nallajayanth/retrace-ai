import React, { useMemo, useState } from 'react';
import {
  Activity,
  Bot,
  CheckCircle2,
  Clock,
  Cpu,
  ShieldAlert,
} from 'lucide-react';
import { AgentRunDTO, PublicItemDTO } from '../../shared/domain';
import { EnrichedMatchDTO } from '../api/client';
import {
  buildAllPipelines,
  PipelineStage,
} from '../utils/investigationUtils';

interface AgentActivityCenterProps {
  runs: AgentRunDTO[];
  matches: EnrichedMatchDTO[];
  items: PublicItemDTO[];
}

const MODE_BADGES = {
  AI: 'border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]',
  DETERMINISTIC: 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]',
  FALLBACK: 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]',
};

const STAGE_BADGE: Record<PipelineStage['status'], string> = {
  COMPLETED: 'border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]',
  IN_PROGRESS: 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]',
  AWAITING_REVIEW: 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]',
  ATTENTION: 'border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]',
  PENDING: 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]',
};

export const AgentActivityCenter: React.FC<AgentActivityCenterProps> = ({
  runs,
  matches,
  items,
}) => {
  const [filterMode, setFilterMode] = useState<'ALL' | 'AI' | 'FALLBACK'>('ALL');
  const [showRawLog, setShowRawLog] = useState(false);

  const pipelines = useMemo(
    () => buildAllPipelines(matches, items, runs),
    [matches, items, runs],
  );

  const filteredRuns = useMemo(() => {
    if (filterMode === 'ALL') return runs;
    return runs.filter((r) => r.mode === filterMode);
  }, [runs, filterMode]);

  return (
    <section
      aria-labelledby="agent-activity-heading"
      aria-live="polite"
      className="space-y-5"
    >
      {/* Header & Honest Legend */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2
              id="agent-activity-heading"
              className="flex items-center gap-2 text-xl font-bold text-[#0F172A]"
            >
              <Activity className="h-5 w-5 text-[#1D4ED8]" aria-hidden="true" />
              Five-Agent Investigation Pipeline
            </h2>
            <p className="mt-1 text-sm text-[#475569]">
              Grouped by case. Future stages remain{' '}
              <strong className="text-[#0F172A]">Pending</strong> until triggered, and execution
              modes honestly distinguish{' '}
              <strong className="text-[#047857]">AI</strong>,{' '}
              <strong className="text-[#1D4ED8]">DETERMINISTIC</strong>, and{' '}
              <strong className="text-[#B45309]">FALLBACK</strong>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Filter execution logs by mode"
              className="inline-flex rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-1"
            >
              {(
                [
                  { id: 'ALL', label: `All (${runs.length})` },
                  { id: 'AI', label: 'AI Only' },
                  { id: 'FALLBACK', label: 'Fallbacks' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={filterMode === t.id}
                  onClick={() => setFilterMode(t.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                    filterMode === t.id
                      ? 'bg-[#0F172A] text-white'
                      : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 5-Agent System Role & Live Telemetry Overview */}
        <div className="grid gap-2.5 border-t border-[#E2E8F0] pt-4 sm:grid-cols-2 lg:grid-cols-5">
          {[
            { name: 'VisionAgent', tech: 'Gemini Multimodal + 3072d Embeddings', role: 'Extracts traits & concealed vault hints' },
            { name: 'ContextAgent', tech: 'PostGIS & WGS84 Haversine', role: 'Scores global proximity & timeline' },
            { name: 'MatchingAgent', tech: 'Dynamic Multi-Signal Fusion', role: 'Ranks pairs + conflict ledger' },
            { name: 'VerificationAgent', tech: 'Gemini + Anti-Injection Gate', role: '3 blind-vault ownership questions' },
            { name: 'RecoveryCoordinator', tech: 'PIN State Machine + Alerts', role: 'Issues 6-char PIN & confirms handover' },
          ].map((meta, i) => {
            const count = runs.filter((r) => r.agentName === meta.name).length;
            return (
              <div
                key={meta.name}
                className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-bold text-[#0F172A]">
                    {i + 1}. {meta.name}
                  </span>
                  <span className="tabular-nums rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-[#1D4ED8] ring-1 ring-[#E2E8F0]">
                    {count} run{count === 1 ? '' : 's'}
                  </span>
                </div>
                <div className="mt-1 font-medium text-[#047857]">{meta.tech}</div>
                <div className="mt-0.5 text-[11px] text-[#475569]">{meta.role}</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Grouped Case Steppers */}
      {pipelines.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-white p-10 text-center text-sm text-[#475569]">
          No agent investigations recorded yet. Submit a report to observe the 5-agent workflow.
        </div>
      ) : (
        <div className="space-y-4">
          {pipelines.map((p) => (
            <article
              key={p.caseId}
              className="rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-xs"
            >
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
                    {p.kind === 'MATCH_CASE' ? 'Match Investigation' : 'Intake Monitoring'}
                  </span>
                  <h3 className="text-base font-bold text-[#0F172A]">{p.title}</h3>
                </div>
                <span className="rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1 text-xs font-semibold text-[#0F172A]">
                  {p.subtitle}
                </span>
              </div>

              <ol className="grid gap-3 md:grid-cols-5">
                {p.stages.map((st) => (
                  <li
                    key={st.agentName}
                    className="flex flex-col justify-between rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-bold text-[#0F172A]">{st.label}</span>
                        {st.status === 'COMPLETED' ? (
                          <CheckCircle2
                            className="h-4 w-4 text-[#047857]"
                            aria-hidden="true"
                          />
                        ) : (
                          <Clock className="h-3.5 w-3.5 text-[#475569]" aria-hidden="true" />
                        )}
                      </div>

                      <div className="mt-1.5 flex flex-wrap gap-1">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${STAGE_BADGE[st.status]}`}
                        >
                          {st.status.replace('_', ' ')}
                        </span>
                        {st.mode && (
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${MODE_BADGES[st.mode]}`}
                          >
                            {st.mode}
                          </span>
                        )}
                      </div>

                      <p className="mt-2 text-xs leading-relaxed text-[#475569]">{st.summary}</p>
                    </div>

                    <div className="mt-2 flex items-center justify-between border-t border-[#E2E8F0] pt-2 text-[10px] text-[#475569]">
                      <span className="truncate font-mono">{st.decision}</span>
                      {st.latencyMs !== null && (
                        <span className="tabular-nums shrink-0 font-mono">{st.latencyMs}ms</span>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            </article>
          ))}
        </div>
      )}

      {/* Expandable Chronological Audit Log */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-xs">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#0F172A]">
              Raw Chronological Audit Log ({filteredRuns.length})
            </h3>
            <p className="text-xs text-[#475569]">
              Immutable server-logged execution events across all runs (private vaults excluded).
            </p>
          </div>
          <button
            type="button"
            aria-expanded={showRawLog}
            onClick={() => setShowRawLog((prev) => !prev)}
            className="rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-[#F1F5F9]"
          >
            {showRawLog ? 'Hide Audit Log' : 'Show Audit Log'}
          </button>
        </div>

        {showRawLog && (
          <ol className="mt-4 space-y-2.5">
            {filteredRuns.map((run) => (
              <li
                key={run.id}
                className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {run.mode === 'AI' ? (
                      <Bot className="h-4 w-4 text-[#047857]" aria-hidden="true" />
                    ) : run.mode === 'FALLBACK' ? (
                      <ShieldAlert className="h-4 w-4 text-[#B45309]" aria-hidden="true" />
                    ) : (
                      <Cpu className="h-4 w-4 text-[#1D4ED8]" aria-hidden="true" />
                    )}
                    <span className="text-xs font-bold text-[#0F172A]">{run.agentName}</span>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${MODE_BADGES[run.mode]}`}
                    >
                      {run.mode}
                    </span>
                    <span className="rounded bg-white px-2 py-0.5 font-mono text-[10px] text-[#334155] ring-1 ring-[#E2E8F0]">
                      {run.decision}
                    </span>
                  </div>

                  <div className="tabular-nums flex items-center gap-3 text-[11px] text-[#475569]">
                    {run.modelUsed && <span className="font-mono">{run.modelUsed}</span>}
                    <span>{run.latencyMs} ms</span>
                    <span>{new Date(run.createdAt).toLocaleTimeString()}</span>
                  </div>
                </div>
                <p className="mt-1.5 text-xs text-[#475569]">{run.summary}</p>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
};
