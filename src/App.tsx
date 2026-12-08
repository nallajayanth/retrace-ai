import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  Compass,
  PlusCircle,
  RefreshCw,
  SearchCheck,
  Shield,
} from 'lucide-react';
import { AgentRunDTO, CAMPUS_ZONE_MAP, NotificationDTO, PublicItemDTO } from '../shared/domain';
import {
  EnrichedMatchDTO,
  fetchAgentRuns,
  fetchHealth,
  fetchItems,
  fetchMatches,
  fetchNotifications,
  HealthResponse,
  markNotificationRead,
  resetDemoScenario,
} from './api/client';
import { AgentActivityCenter } from './components/AgentActivityCenter';
import { MatchCard } from './components/MatchCard';
import { ReportForm } from './components/ReportForm';
import { VerificationModal } from './components/VerificationModal';

type TabId = 'matches' | 'report' | 'agents';

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>('matches');
  const [role, setRole] = useState<'OWNER' | 'FINDER'>('OWNER');
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [items, setItems] = useState<PublicItemDTO[]>([]);
  const [matches, setMatches] = useState<EnrichedMatchDTO[]>([]);
  const [runs, setRuns] = useState<AgentRunDTO[]>([]);
  const [notifications, setNotifications] = useState<NotificationDTO[]>([]);
  const [verifyTarget, setVerifyTarget] = useState<EnrichedMatchDTO | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadAll = useCallback(async () => {
    try {
      const [h, it, ma, ru, no] = await Promise.all([
        fetchHealth(),
        fetchItems(),
        fetchMatches(role),
        fetchAgentRuns(),
        fetchNotifications(role),
      ]);
      setHealth(h);
      setItems(it);
      setMatches(ma);
      setRuns(ru);
      setNotifications(no);
    } finally {
      setLoading(false);
    }
  }, [role]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleReportSubmitted = async (res: { itemTitle: string; matchCount: number }) => {
    setBanner(
      `Analyzed "${res.itemTitle}" — ${res.matchCount} candidate match(es) ranked across 5 agents.`,
    );
    await loadAll();
    setActiveTab('matches');
  };

  const handleResetDemo = async () => {
    await resetDemoScenario();
    setBanner(
      'Demo sandbox reset cleanly: 2 seeded Found backpacks restored, test matches/claims/logs cleared. Click "Prefill Guided Demo" to run the flow.',
    );
    await loadAll();
    setActiveTab('report');
  };

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-sky-500 focus:px-4 focus:py-2 focus:text-slate-950"
      >
        Skip to main content
      </a>

      <header className="border-b border-slate-800 bg-slate-900/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400">
              <Compass className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-white">RETRACE AI</h1>
              <p className="text-xs text-slate-400">Every lost item has a way back</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div
              role="group"
              aria-label="Demo Perspective Switcher"
              className="inline-flex rounded-xl border border-slate-700 bg-slate-950 p-1"
            >
              {(['OWNER', 'FINDER'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={role === r}
                  onClick={() => setRole(r)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    role === r
                      ? 'bg-sky-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {r === 'OWNER' ? 'Owner / Claimant View' : 'Finder View'}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleResetDemo}
              title={
                health?.demoSandboxMode
                  ? 'Clears sandbox test data and restores the 2 seeded demo backpacks'
                  : 'Restores only demo-seeded and guided-demo records without touching user data'
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/70 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              {health?.demoSandboxMode === false ? 'Reset Demo Items' : 'Reset Demo Sandbox'}
            </button>
          </div>
        </div>

        {/* Google Services & System Health Telemetry Strip */}
        <div className="border-t border-slate-800/80 bg-slate-950/70">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs text-slate-400">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5 text-emerald-300">
                <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                Blind-Vault Privacy Active
              </span>
              <span>
                DB: <strong className="text-slate-200">{health?.storageBackend || '...'}</strong>
              </span>
              <span>
                Media: <strong className="text-slate-200">{health?.mediaBackend || '...'}</strong>
              </span>
              <span>
                Gemini:{' '}
                <strong className={health?.gemini.textModel ? 'text-emerald-300' : 'text-amber-300'}>
                  {health?.gemini.textModel
                    ? `${health.gemini.textModel} (verified)`
                    : 'Deterministic fallback (no API key)'}
                </strong>
              </span>
            </div>
            <span>Items indexed: {items.length}</span>
          </div>
        </div>
      </header>

      <nav
        aria-label="Primary sections"
        className="mx-auto mt-5 flex max-w-6xl flex-wrap gap-2 px-4"
      >
        {[
          { id: 'matches' as const, label: `Matches & Recovery (${matches.length})`, icon: SearchCheck },
          { id: 'report' as const, label: 'Report Lost / Found', icon: PlusCircle },
          { id: 'agents' as const, label: `Agent Activity Center (${runs.length})`, icon: Activity },
        ].map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-current={activeTab === id ? 'page' : undefined}
            onClick={() => setActiveTab(id)}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition ${
              activeTab === id
                ? 'bg-sky-500 text-slate-950'
                : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            {label}
          </button>
        ))}
      </nav>

      <main id="main-content" className="mx-auto max-w-6xl space-y-6 px-4 py-6">
        {banner && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center justify-between gap-3 rounded-xl border border-sky-500/40 bg-sky-500/10 px-4 py-3 text-sm text-sky-200"
          >
            <span>{banner}</span>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="text-xs underline hover:text-white"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Role Notifications Bar */}
        {notifications.length > 0 && (
          <section
            aria-label={`${role} notifications`}
            className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4"
          >
            <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
              <Bell className="h-4 w-4 text-sky-400" aria-hidden="true" />
              {role === 'OWNER' ? 'Owner Notifications' : 'Finder Notifications'} ({unreadCount} unread)
            </div>
            <div className="grid gap-2 md:grid-cols-2">
              {notifications.slice(0, 4).map((n) => (
                <div
                  key={n.id}
                  className={`flex items-start justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                    n.read
                      ? 'border-slate-800 bg-slate-950/50 text-slate-400'
                      : 'border-sky-500/30 bg-sky-950/20 text-slate-200'
                  }`}
                >
                  <div>
                    <div className="font-semibold text-white">{n.title}</div>
                    <p className="mt-0.5">{n.body}</p>
                  </div>
                  {!n.read && (
                    <button
                      type="button"
                      onClick={() => markNotificationRead(n.id).then(loadAll)}
                      className="shrink-0 text-[11px] text-sky-300 hover:underline"
                    >
                      Mark read
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {activeTab === 'report' && <ReportForm onSubmitted={handleReportSubmitted} />}

        {activeTab === 'agents' && <AgentActivityCenter runs={runs} />}

        {activeTab === 'matches' && (
          <section aria-labelledby="matches-heading" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 id="matches-heading" className="text-xl font-semibold text-white">
                  Explainable Match Candidates
                </h2>
                <p className="text-sm text-slate-300">
                  Visual similarity never proves ownership. Verify private vault traits before handover.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('report')}
                className="rounded-xl bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
              >
                + Report Lost or Found Item
              </button>
            </div>

            {loading ? (
              <p className="py-10 text-center text-sm text-slate-400">Loading workspace...</p>
            ) : matches.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-900/50 p-8 text-center">
                <p className="text-sm text-slate-200">
                  No active match pairs yet. Below are the currently indexed campus reports—submit
                  the Lost Backpack report to see live evidence-driven matching against the target
                  and decoy backpacks.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab('report')}
                  className="mt-4 rounded-xl bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-sky-400"
                >
                  Submit Lost Backpack to See Live Matching
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {matches.map((match) => (
                  <MatchCard
                    key={match.id}
                    match={match}
                    role={role}
                    onOpenVerify={(m) => setVerifyTarget(m)}
                    onRefresh={loadAll}
                  />
                ))}
              </div>
            )}

            {/* Indexed Campus Board */}
            {items.length > 0 && (
              <div className="pt-4">
                <h3 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-300">
                  Indexed Campus Reports ({items.length}) — Public DTO View (Vault Concealed)
                </h3>
                <div className="grid gap-3 md:grid-cols-2">
                  {items.map((item) => (
                    <article
                      key={item.id}
                      className="flex gap-3 rounded-xl border border-slate-800 bg-slate-900/70 p-3.5"
                    >
                      {item.mediaUrl && (
                        <img
                          src={item.mediaUrl}
                          alt={item.title}
                          className="h-16 w-20 shrink-0 rounded-lg border border-slate-800 object-cover"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              item.type === 'LOST'
                                ? 'bg-amber-500/15 text-amber-300'
                                : 'bg-emerald-500/15 text-emerald-300'
                            }`}
                          >
                            {item.type}
                          </span>
                          <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                            {item.status}
                          </span>
                          {item.isDemoSeed && (
                            <span className="rounded-full bg-indigo-500/15 px-2 py-0.5 text-[11px] text-indigo-300">
                              Demo Seeded
                            </span>
                          )}
                        </div>
                        <h4 className="mt-1 truncate text-sm font-semibold text-white">
                          {item.title}
                        </h4>
                        <p className="mt-0.5 line-clamp-1 text-xs text-slate-400">
                          {CAMPUS_ZONE_MAP[item.campusZoneId]?.shortName || item.campusZoneId} ·{' '}
                          {item.description}
                        </p>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}
      </main>

      {verifyTarget && (
        <VerificationModal
          matchId={verifyTarget.id}
          foundTitle={verifyTarget.foundItem?.title || 'Found Item'}
          existingClaim={verifyTarget.claim}
          onClose={() => setVerifyTarget(null)}
          onClaimUpdated={loadAll}
        />
      )}
    </div>
  );
}

export default App;
