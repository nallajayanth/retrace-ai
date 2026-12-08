import React from 'react';
import { Activity, Bot, Cpu, ShieldAlert } from 'lucide-react';
import { AgentRunDTO } from '../../shared/domain';

interface AgentActivityCenterProps {
  runs: AgentRunDTO[];
}

const MODE_BADGES = {
  AI: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  DETERMINISTIC: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
  FALLBACK: 'border-amber-500/40 bg-amber-500/15 text-amber-200',
};

export const AgentActivityCenter: React.FC<AgentActivityCenterProps> = ({ runs }) => {
  return (
    <section
      aria-labelledby="agent-activity-heading"
      aria-live="polite"
      className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-xl"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-4">
        <div>
          <h2 id="agent-activity-heading" className="flex items-center gap-2 text-xl font-semibold text-white">
            <Activity className="h-5 w-5 text-sky-400" aria-hidden="true" />
            Agent Activity Center
          </h2>
          <p className="mt-1 text-sm text-slate-300">
            Auditable execution log across all five agents. Honest labeling distinguishes{' '}
            <strong className="text-emerald-300">AI</strong>,{' '}
            <strong className="text-sky-300">DETERMINISTIC</strong>, and{' '}
            <strong className="text-amber-200">FALLBACK</strong> steps.
          </p>
        </div>
        <span className="rounded-full bg-slate-800 px-3 py-1 text-xs text-slate-300">
          {runs.length} recorded steps
        </span>
      </div>

      {runs.length === 0 ? (
        <p className="py-8 text-center text-sm text-slate-400">
          No agent executions recorded yet. Submit a report to observe the 5-agent workflow.
        </p>
      ) : (
        <ol className="space-y-3">
          {runs.map((run) => (
            <li
              key={run.id}
              className="rounded-xl border border-slate-800 bg-slate-950/70 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {run.mode === 'AI' ? (
                    <Bot className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                  ) : run.mode === 'FALLBACK' ? (
                    <ShieldAlert className="h-4 w-4 text-amber-300" aria-hidden="true" />
                  ) : (
                    <Cpu className="h-4 w-4 text-sky-400" aria-hidden="true" />
                  )}
                  <span className="font-semibold text-white">{run.agentName}</span>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${MODE_BADGES[run.mode]}`}
                  >
                    {run.mode}
                  </span>
                  <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-300">
                    {run.decision}
                  </span>
                </div>

                <div className="flex items-center gap-3 text-xs text-slate-400">
                  {run.modelUsed && <span className="font-mono">{run.modelUsed}</span>}
                  <span>{run.latencyMs} ms</span>
                  <span>{new Date(run.createdAt).toLocaleTimeString()}</span>
                </div>
              </div>

              <p className="mt-2 text-sm text-slate-200">{run.summary}</p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
};
