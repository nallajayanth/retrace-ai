import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Compass,
  LayoutGrid,
  PlusCircle,
  RefreshCw,
  SearchCheck,
  Shield,
  Sparkles,
} from 'lucide-react';
import { AgentRunDTO, NotificationDTO, PublicItemDTO } from '../shared/domain';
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
import { CampusBoardView } from './components/CampusBoardView';
import { CaseDetailDrawer } from './components/CaseDetailDrawer';
import { GlobalDiscoveryMap } from './components/GlobalLocationPicker';
import { MatchCard } from './components/MatchCard';
import { NotificationPopover } from './components/NotificationPopover';
import { ReportForm } from './components/ReportForm';
import { VerificationModal } from './components/VerificationModal';

type ViewId = 'overview' | 'board' | 'report' | 'pipeline';

export function App() {
  const [activeView, setActiveView] = useState<ViewId>('overview');
  const [role, setRole] = useState<'OWNER' | 'FINDER'>('OWNER');
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [items, setItems] = useState<PublicItemDTO[]>([]);
  const [matches, setMatches] = useState<EnrichedMatchDTO[]>([]);
  const [runs, setRuns] = useState<AgentRunDTO[]>([]);
  const [notifications, setNotifications] = useState<NotificationDTO[]>([]);
  const [verifyTarget, setVerifyTarget] = useState<EnrichedMatchDTO | null>(null);
  const [drawerMatch, setDrawerMatch] = useState<EnrichedMatchDTO | null>(null);
  const [drawerItem, setDrawerItem] = useState<PublicItemDTO | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [resetting, setResetting] = useState(false);

  const loadAll = useCallback(async () => {
    setLoadError(null);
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
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Unable to reach RETRACE AI investigation server.',
      );
    } finally {
      setLoading(false);
    }
  }, [role]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [activeView]);

  const handleReportSubmitted = async (res: { itemTitle: string; matchCount: number }) => {
    setBanner(
      `Analyzed "${res.itemTitle}" across 5 agents — ${res.matchCount} candidate match(es) ranked.`,
    );
    await loadAll();
    setActiveView('overview');
  };

  const handleResetDemo = async () => {
    setResetting(true);
    setLoadError(null);
    try {
      await resetDemoScenario();
      setDrawerMatch(null);
      setDrawerItem(null);
      setVerifyTarget(null);
      setBanner(
        'Demo sandbox restored: 2 Found backpacks seeded (MG Road Metro match + Koramangala decoy, Bengaluru). Prefill or submit a Lost Backpack to start.',
      );
      await loadAll();
      setActiveView('report');
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Demo reset failed');
    } finally {
      setResetting(false);
    }
  };

  const metrics = useMemo(() => {
    const openLost = items.filter((i) => i.type === 'LOST' && i.status !== 'RECOVERED').length;
    const openFound = items.filter((i) => i.type === 'FOUND' && i.status !== 'RECOVERED').length;
    const activeMatches = matches.filter((m) => m.status !== 'RECOVERED').length;
    const recovered = matches.filter((m) => m.status === 'RECOVERED').length;
    return { openLost, openFound, activeMatches, recovered };
  }, [items, matches]);

  const navItems = [
    { id: 'overview' as const, label: 'Overview', icon: SearchCheck, badge: matches.length },
    { id: 'board' as const, label: 'Discovery Board', icon: LayoutGrid, badge: items.length },
    { id: 'report' as const, label: 'Report Item', icon: PlusCircle, badge: null },
    { id: 'pipeline' as const, label: 'Agent Pipeline', icon: Activity, badge: runs.length },
  ];

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-[#1D4ED8] focus:px-4 focus:py-2 focus:text-white"
      >
        Skip to main content
      </a>

      {/* Top Sticky Application Header (sticky on md+ desktop, normal flow on narrow mobile) */}
      <header className="z-30 border-b border-[#E2E8F0] bg-white/95 backdrop-blur md:sticky md:top-0">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0F172A] text-white">
              <Compass className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <span className="block text-base font-bold tracking-tight text-[#0F172A]">
                RETRACE AI
              </span>
              <span className="hidden text-[11px] text-[#475569] sm:block">
                Evidence-Driven Lost &amp; Found Recovery
              </span>
            </div>
          </div>

          <nav aria-label="Primary navigation" className="hidden items-center gap-1 md:flex">
            {navItems.map(({ id, label, icon: Icon, badge }) => {
              const active = activeView === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setActiveView(id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                    active
                      ? 'bg-[#0F172A] text-white'
                      : 'text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{label}</span>
                  {badge !== null && (
                    <span
                      className={`tabular-nums rounded-full px-1.5 py-0.5 text-[10px] ${
                        active ? 'bg-white/20 text-white' : 'bg-[#F1F5F9] text-[#475569]'
                      }`}
                    >
                      {badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <NotificationPopover
              role={role}
              notifications={notifications}
              onMarkRead={async (id) => {
                await markNotificationRead(id);
                await loadAll();
              }}
            />
            <button
              type="button"
              onClick={() => setActiveView('report')}
              className="hidden rounded-lg bg-[#1D4ED8] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] sm:inline-flex"
            >
              + Report Item
            </button>
          </div>
        </div>

        {/* Mobile Nav Row */}
        <nav
          aria-label="Mobile navigation"
          className="grid grid-cols-2 gap-1.5 border-t border-[#E2E8F0] px-4 py-2 md:hidden"
        >
          {navItems.map(({ id, label, icon: Icon, badge }) => {
            const active = activeView === id;
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setActiveView(id)}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold ${
                  active ? 'bg-[#0F172A] text-white' : 'bg-[#F8FAFC] text-[#475569]'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{label}</span>
                {badge !== null && <span className="tabular-nums text-[10px]">({badge})</span>}
              </button>
            );
          })}
        </nav>

        {/* Compact Interactive Demo Controls & Service Strip */}
        <div className="border-t border-[#E2E8F0] bg-[#0F172A] text-slate-200">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-1 text-[#6EE7B7]">
                <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                Blind Vault Active
              </span>
              <span className="text-slate-400">·</span>
              <span className="text-slate-300">
                Engine:{' '}
                <strong className={health?.gemini.textModel ? 'text-[#6EE7B7]' : 'text-[#FCD34D]'}>
                  {health?.gemini.textModel
                    ? `${health.gemini.textModel} + ${health.storageBackend === 'supabase' ? 'Supabase PostGIS' : health.storageBackend}`
                    : `Fallback Mode (${health?.storageBackend || 'local'})`}
                </strong>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Demo Perspective Switcher"
                className="inline-flex rounded-md border border-slate-700 bg-slate-950 p-0.5"
              >
                {(['OWNER', 'FINDER'] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    aria-pressed={role === r}
                    onClick={() => setRole(r)}
                    className={`rounded px-2.5 py-1 text-[11px] font-semibold transition ${
                      role === r
                        ? 'bg-[#1D4ED8] text-white'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {r === 'OWNER' ? 'Owner View' : 'Finder View'}
                  </button>
                ))}
              </div>

              {health?.demoSandboxMode === false ? (
                <button
                  type="button"
                  onClick={() => setActiveView('report')}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-100 hover:bg-slate-700"
                >
                  <Sparkles className="h-3 w-3 text-[#6EE7B7]" aria-hidden="true" />
                  Try Guided Demo
                </button>
              ) : (
                <button
                  type="button"
                  disabled={resetting}
                  onClick={handleResetDemo}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-100 hover:bg-slate-700 disabled:opacity-50"
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  Reset Demo Sandbox
                </button>
              )}
            </div>
          </div>
        </div>
      </header>

      <main id="main-content" className="mx-auto max-w-6xl space-y-6 px-4 py-6">
        {loadError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-3 text-sm text-[#BE123C]"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{loadError}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadAll()}
              className="rounded-lg bg-[#BE123C] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#9F1239]"
            >
              Retry
            </button>
          </div>
        )}

        {banner && (
          <div
            role="status"
            aria-live="polite"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] px-4 py-3 text-sm text-[#1E40AF]"
          >
            <span>{banner}</span>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="text-xs font-semibold underline hover:text-[#0F172A]"
            >
              Dismiss
            </button>
          </div>
        )}

        {activeView === 'overview' && (
          <section aria-labelledby="overview-heading" className="space-y-6">
            {/* Value Proposition, Stack Telemetry & Guided Demo Header */}
            <div className="rounded-xl border border-[#E2E8F0] bg-gradient-to-br from-white via-white to-[#EFF6FF]/60 p-6 shadow-xs">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EEF2FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#4338CA]">
                      PS 01 · The Lost &amp; Found Detective
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#ECFDF5] px-2.5 py-0.5 text-[11px] font-semibold text-[#047857]">
                      5 Autonomous Agents Live
                    </span>
                  </div>
                  <h1 id="overview-heading" className="mt-2.5 text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl">
                    Every lost item has a verified way back.
                  </h1>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#475569]">
                    RETRACE AI connects global lost and found reports across visual traits,
                    descriptions, timestamps, and geographic coordinates—then proves ownership
                    privately through a Blind Verification Vault before issuing a Handover PIN.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] font-medium">
                    <span className="rounded-md border border-[#A7F3D0] bg-[#ECFDF5] px-2 py-0.5 text-[#047857]">
                      Google Gemini ({health?.gemini.textModel || 'auto'})
                    </span>
                    <span className="rounded-md border border-[#BFDBFE] bg-[#EFF6FF] px-2 py-0.5 text-[#1D4ED8]">
                      Embeddings ({health?.gemini.embeddingModel || '3072d'})
                    </span>
                    <span className="rounded-md border border-[#CBD5E1] bg-white px-2 py-0.5 text-[#0F172A]">
                      Supabase PostGIS + Storage
                    </span>
                    <span className="rounded-md border border-[#CBD5E1] bg-white px-2 py-0.5 text-[#0F172A]">
                      EXIF Privacy Stripping
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() => setActiveView('report')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#1E40AF]"
                  >
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    Start Guided Demo
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveView('board')}
                    className="rounded-lg border border-[#CBD5E1] bg-white px-4 py-2.5 text-xs font-semibold text-[#0F172A] transition hover:bg-[#F8FAFC]"
                  >
                    Discovery Board ({items.length})
                  </button>
                </div>
              </div>

              {/* Live Metrics Strip */}
              <div className="mt-5 grid grid-cols-2 gap-3 border-t border-[#E2E8F0] pt-5 sm:grid-cols-4">
                {[
                  { label: 'Open Lost Reports', value: metrics.openLost, tone: 'text-[#B45309]' },
                  { label: 'Open Found Reports', value: metrics.openFound, tone: 'text-[#047857]' },
                  { label: 'Active Match Pairs', value: metrics.activeMatches, tone: 'text-[#1D4ED8]' },
                  { label: 'Verified Recoveries', value: metrics.recovered, tone: 'text-[#0F172A]' },
                ].map((k) => (
                  <div
                    key={k.label}
                    className="rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-3 shadow-2xs"
                  >
                    <div className="text-xs font-medium text-[#475569]">{k.label}</div>
                    <div className={`tabular-nums mt-1 text-2xl font-bold ${k.tone}`}>
                      {k.value}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Live Global Incident & Recovery Map */}
            {items.length > 0 && (
              <GlobalDiscoveryMap
                title="Live Global Command Map"
                items={items}
                matches={matches}
                heightClass="h-72"
                onSelectItem={(item) => {
                  setDrawerMatch(null);
                  setDrawerItem(item);
                }}
                onSelectMatch={(match) => {
                  setDrawerItem(null);
                  setDrawerMatch(match);
                }}
              />
            )}

            {/* Active Investigations */}
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold text-[#0F172A]">
                    Active Investigations ({matches.length})
                  </h2>
                  <p className="text-xs text-[#475569]">
                    Viewing as{' '}
                    <strong>{role === 'OWNER' ? 'Owner / Claimant' : 'Finder'}</strong>. Click
                    Inspect Case Dossier for side-by-side fingerprints, spatial map, and agent trace.
                  </p>
                </div>
              </div>

              {loading ? (
                <div className="space-y-3">
                  {[1, 2].map((n) => (
                    <div
                      key={n}
                      className="h-44 animate-pulse rounded-xl border border-[#E2E8F0] bg-white"
                    />
                  ))}
                </div>
              ) : matches.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-white p-8 text-center">
                  <p className="text-sm font-semibold text-[#0F172A]">
                    No match pairs analyzed yet — {items.length} report(s) are ready.
                  </p>
                  <p className="mt-1 text-xs text-[#475569]">
                    Run the Guided Backpack Demo to compare a Lost JanSport backpack against the
                    MG Road Station match and Koramangala decoy in real time.
                  </p>
                  <div className="mt-4 flex flex-wrap justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => setActiveView('report')}
                      className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF]"
                    >
                      Report Lost Backpack &amp; Run Agents
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveView('board')}
                      className="rounded-lg border border-[#CBD5E1] bg-white px-4 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC]"
                    >
                      Inspect Seeded Found Items
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {matches.map((match) => (
                    <MatchCard
                      key={match.id}
                      match={match}
                      role={role}
                      onInspectCase={(m) => {
                        setDrawerItem(null);
                        setDrawerMatch(m);
                      }}
                      onOpenVerify={(m) => setVerifyTarget(m)}
                      onRefresh={loadAll}
                    />
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {activeView === 'board' && (
          <CampusBoardView
            items={items}
            loading={loading}
            onInspectItem={(item) => {
              setDrawerMatch(null);
              setDrawerItem(item);
            }}
            onReportClick={() => setActiveView('report')}
          />
        )}

        {activeView === 'report' && <ReportForm onSubmitted={handleReportSubmitted} />}

        {activeView === 'pipeline' && (
          <AgentActivityCenter runs={runs} matches={matches} items={items} />
        )}
      </main>

      <footer className="mt-10 border-t border-[#E2E8F0] bg-white py-5 text-xs text-[#475569]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4">
          <span>
            <strong className="text-[#0F172A]">RETRACE AI</strong> · Privacy-Preserving Global Lost &amp; Found Investigation Platform
          </span>
          <span>
            Powered by Google Gemini, Supabase PostgreSQL + PostGIS, &amp; OpenStreetMap
          </span>
        </div>
      </footer>

      {(drawerMatch || drawerItem) && (
        <CaseDetailDrawer
          match={drawerMatch}
          item={drawerItem}
          runs={runs}
          role={role}
          onClose={() => {
            setDrawerMatch(null);
            setDrawerItem(null);
          }}
          onStartVerify={(m) => setVerifyTarget(m)}
        />
      )}

      {verifyTarget && (
        <VerificationModal
          matchId={verifyTarget.id}
          foundTitle={verifyTarget.foundItem?.title || 'Found Item'}
          existingClaim={verifyTarget.claim}
          onClose={() => setVerifyTarget(null)}
          onClaimUpdated={loadAll}
          onSwitchToFinder={() => {
            setRole('FINDER');
            setVerifyTarget(null);
          }}
        />
      )}
    </div>
  );
}

export default App;
