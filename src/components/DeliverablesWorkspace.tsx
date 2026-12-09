import { useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  CloudRain,
  Download,
  Loader2,
  Play,
  Printer,
  ShieldCheck,
  Snowflake,
} from 'lucide-react';
import type {
  ChecklistItem,
  ChecklistPhase,
  VerifiedEventPlan,
  WorkhorseDraft,
} from '../types/planner';
import { formatMoney } from '../utils/currency';
import { analyzeBudgetSplit } from '../utils/planningMath';
import { buildEventPlanCsv, triggerCsvDownload } from '../utils/exportCsv';

type DeliverableTab = 'schedule' | 'budget' | 'checklist' | 'audit';

interface DeliverablesWorkspaceProps {
  plan: VerifiedEventPlan | null;
  liveDraft: WorkhorseDraft | null;
  checklist: ChecklistItem[];
  isRunning: boolean;
  isHighlighted?: boolean;
  onToggleChecklistItem: (id: string) => void;
  onRunPlan: () => void;
  onLoadStressPreset: () => void;
}

/* Harmonious Lilac Arbor nocturnal botanical palette — strictly zero green */
const BUDGET_BAR_COLORS = [
  'bg-[#9c7be0]',
  'bg-[#d8466e]',
  'bg-[#f0a060]',
  'bg-[#6e4fc8]',
  'bg-[#ff7fb0]',
  'bg-[#8c345a]',
  'bg-[#b8764a]',
  'bg-[#dcc8ff]',
];

export function DeliverablesWorkspace({
  plan,
  liveDraft,
  checklist,
  isRunning,
  isHighlighted = false,
  onToggleChecklistItem,
  onRunPlan,
  onLoadStressPreset,
}: DeliverablesWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<DeliverableTab>('schedule');
  const [phaseFilter, setPhaseFilter] = useState<'All' | ChecklistPhase>('All');

  const activeDraft = plan?.finalDraft ?? liveDraft;
  const currency = plan?.input.currency ?? 'USD';
  const totalBudget = plan?.input.totalBudget ?? 0;

  const budgetMetrics = useMemo(() => {
    if (!activeDraft || totalBudget <= 0) return null;
    return analyzeBudgetSplit(activeDraft.budget_split, totalBudget);
  }, [activeDraft, totalBudget]);

  const filteredChecklist = useMemo(() => {
    if (phaseFilter === 'All') return checklist;
    return checklist.filter((item) => item.phase === phaseFilter);
  }, [checklist, phaseFilter]);

  const completedCount = checklist.filter((c) => c.completed).length;
  const completionPct =
    checklist.length > 0 ? Math.round((completedCount / checklist.length) * 100) : 0;

  const handleExportCsv = () => {
    if (!plan) return;
    const csv = buildEventPlanCsv(plan, checklist);
    const slug = plan.input.eventType
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    triggerCsvDownload(csv, `agenttrio-${slug || 'event-plan'}-${plan.input.eventDate}.csv`);
  };

  const handlePrintPdf = () => {
    window.print();
  };

  // Empty State before any run
  if (!plan && !liveDraft) {
    return (
      <section
        id="deliverables"
        className={`glass-panel scroll-mt-24 flex flex-col justify-between rounded-2xl p-6 sm:p-8 transition-shadow ${
          isHighlighted ? 'section-spotlight' : ''
        }`}
      >
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-[#dcc8ff]">
            Sequential Multi-Agent Architecture
          </p>
          <h2 className="mt-2.5 max-w-2xl font-display text-3xl font-normal leading-[1.04] tracking-wide text-[#f5efe2] sm:text-4xl [text-wrap:balance]">
            Plan, stress-test, and verify global events with three independent AI agents
          </h2>
          <p className="mt-3.5 max-w-2xl text-sm leading-relaxed text-[#f5efe2]/74">
            Configure your event above or pick a one-click demo preset. AgentTrio runs separate
            sequential Gemini calls so financial math, venue capacity, equipment gaps,
            and regional logistics are independently audited before you export.
          </p>

          <div className="mt-7 grid grid-cols-1 gap-4 border-t border-[#f5efe2]/14 pt-6 md:grid-cols-3">
            <div className="glass-subcard rounded-xl p-4 transition-colors hover:border-[#dcc8ff]/35">
              <div className="font-mono text-[11px] text-[#dcc8ff]">01</div>
              <h3 className="mt-1 font-display text-xl font-normal tracking-wide text-[#f5efe2]">
                Mastermind Agent
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#f5efe2]/68">
                Converts global venue costs, checks Event Date against Indoor/Outdoor seasonal
                monsoon &amp; winter weather or &lt;14-day lead times, and sets 10% guardrails.
              </p>
            </div>
            <div className="glass-subcard rounded-xl p-4 transition-colors hover:border-[#ffd8a8]/35">
              <div className="font-mono text-[11px] text-[#ffd8a8]">02</div>
              <h3 className="mt-1 font-display text-xl font-normal tracking-wide text-[#f5efe2]">
                Workhorse Agent
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#f5efe2]/68">
                Produces a venue-tailored timeline, itemized budget (omitting already-included
                amenities), and phased operational checklist.
              </p>
            </div>
            <div className="glass-subcard rounded-xl p-4 transition-colors hover:border-[#ff7fb0]/35">
              <div className="font-mono text-[11px] text-[#ff7fb0]">03</div>
              <h3 className="mt-1 font-display text-xl font-normal tracking-wide text-[#f5efe2]">
                Devil&apos;s Advocate Loop
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#f5efe2]/68">
                Audits overcrowding, budget overruns, and venue gaps. Rejected drafts automatically
                loop back to Workhorse for verified v2 fixes.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-[#f5efe2]/10 pt-5">
          {isRunning ? (
            <div className="inline-flex items-center gap-2 text-sm font-medium text-[#dcc8ff]">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Mastermind is analyzing your brief...
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={onRunPlan}
                className="inline-flex items-center gap-2 rounded-full bg-[#f5efe2] px-6 py-2.5 text-xs font-semibold uppercase tracking-[0.14em] text-[#151510] hover:bg-[#fffbf2] transition-colors cursor-pointer"
              >
                <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                Run Multi-Agent Plan
              </button>
              <button
                type="button"
                onClick={onLoadStressPreset}
                className="inline-flex items-center gap-2 rounded-full border border-[#f0a060]/45 bg-[#281b12] px-5 py-2.5 text-xs font-semibold text-[#ffd8a8] hover:border-[#f0a060]/80 hover:bg-[#332216] transition-colors cursor-pointer"
              >
                Load Over-Capacity Stress Test
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      </section>
    );
  }

  return (
    <section
      id="deliverables"
      className={`glass-panel scroll-mt-24 flex flex-col rounded-2xl transition-shadow ${
        isHighlighted ? 'section-spotlight' : ''
      }`}
    >
      {/* Top Deliverable Header + Export Controls */}
      <div className="flex flex-col gap-4 border-b border-[#f5efe2]/10 px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#f5efe2]/55">
            <span>{plan ? plan.input.selectedVenue.name : 'Live Draft Preview'}</span>
            {plan && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {plan.input.selectedVenue.city}, {plan.input.selectedVenue.country}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{plan.input.eventDate}</span>
              </>
            )}
          </div>
          <h2 className="mt-1 font-display text-3xl font-normal tracking-wide text-[#f5efe2]">
            {plan ? plan.input.eventType : 'Generating Verified Plan...'}
          </h2>
          {plan && (
            <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs">
              <span
                className={`inline-flex items-center gap-1 font-semibold ${
                  plan.finalAudit.status === 'APPROVED' ? 'text-[#dcc8ff]' : 'text-[#ffd8a8]'
                }`}
              >
                {plan.finalAudit.status === 'APPROVED' ? (
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                )}
                {plan.finalAudit.status === 'APPROVED'
                  ? `Verified Final Plan (Draft v${plan.finalDraft.version})`
                  : `Draft v${plan.finalDraft.version} (Advisories Remain)`}
              </span>
              <span aria-hidden="true" className="text-[#f5efe2]/25">
                |
              </span>
              <span className="font-mono tabular-nums text-[#f5efe2]/68">
                Risk Score: <strong className="text-[#f5efe2]">{plan.finalAudit.risk_score}/10</strong>
              </span>
              <span aria-hidden="true" className="text-[#f5efe2]/25">
                |
              </span>
              <span className="font-mono tabular-nums text-[#f5efe2]/68">
                {plan.auditHistory.length} audit round{plan.auditHistory.length > 1 ? 's' : ''}
              </span>
            </div>
          )}
        </div>

        {/* Export Actions */}
        <div className="no-print flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={!plan}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#f5efe2]/20 bg-[#0d0a12] px-4 py-2 text-xs font-semibold text-[#f5efe2] hover:border-[#f5efe2]/45 hover:bg-[#1b1625] disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Export CSV
          </button>
          <button
            type="button"
            disabled={!plan}
            onClick={handlePrintPdf}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#f5efe2]/20 bg-[#0d0a12] px-4 py-2 text-xs font-semibold text-[#f5efe2] hover:border-[#f5efe2]/45 hover:bg-[#1b1625] disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            Print / Save PDF
          </button>
        </div>
      </div>

      {/* Tab Bar */}
      <div
        role="tablist"
        aria-label="Deliverable views"
        className="no-print flex items-center gap-1 overflow-x-auto border-b border-[#f5efe2]/12 bg-[#0e0b18]/48 px-5 pt-2"
      >
        {(
          [
            { id: 'schedule', label: `Schedule (${activeDraft?.schedule.length ?? 0})` },
            { id: 'budget', label: `Budget Split (${activeDraft?.budget_split.length ?? 0})` },
            {
              id: 'checklist',
              label: `Checklist (${completedCount}/${checklist.length})`,
            },
            {
              id: 'audit',
              label: `Audit & Fixes Log (${plan?.auditHistory.length ?? 0})`,
            },
          ] as const
        ).map((tab) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setActiveTab(tab.id)}
              className={`border-b-2 px-3.5 py-2.5 text-xs font-semibold transition-all duration-200 whitespace-nowrap shrink-0 cursor-pointer ${
                isSelected
                  ? 'border-[#dcc8ff] text-[#dcc8ff]'
                  : 'border-transparent text-[#f5efe2]/58 hover:text-[#f5efe2]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Interactive Tab Panels (Screen View) */}
      <div className="no-print p-5">
        {/* TAB 1: SCHEDULE */}
        {activeTab === 'schedule' && activeDraft && (
          <div
            key="tab-schedule"
            role="tabpanel"
            aria-label="Schedule"
            className="panel-enter space-y-3"
          >
            {activeDraft.schedule.map((slot, index) => (
              <div
                key={`${slot.time_slot}-${index}`}
                className="glass-subcard flex flex-col gap-2 rounded-xl p-4 sm:flex-row sm:items-start sm:gap-5"
              >
                <div className="sm:w-36 shrink-0">
                  <div className="font-mono text-xs font-semibold tabular-nums text-[#dcc8ff]">
                    {slot.time_slot}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] tabular-nums text-[#f5efe2]/50">
                    {slot.duration_mins} mins
                  </div>
                </div>

                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-semibold text-[#f5efe2]">{slot.activity}</h3>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#f5efe2]/58">
                    <span>
                      <strong className="font-medium text-[#f5efe2]/82">Owner:</strong> {slot.owner}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      <strong className="font-medium text-[#f5efe2]/82">Zone:</strong> {slot.venue_zone}
                    </span>
                  </div>
                  {slot.buffer_notes && (
                    <p className="mt-1.5 text-xs text-[#f5efe2]/68">
                      <span className="font-medium text-[#ffd8a8]">Buffer:</span> {slot.buffer_notes}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* TAB 2: BUDGET SPLIT */}
        {activeTab === 'budget' && activeDraft && plan && budgetMetrics && (
          <div
            key="tab-budget"
            role="tabpanel"
            aria-label="Budget Split"
            className="panel-enter space-y-6"
          >
            {/* 4-Column KPI Strip */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="rounded-xl border border-[#f5efe2]/10 bg-[#171320] p-4">
                <div className="text-[11px] uppercase tracking-[0.12em] text-[#f5efe2]/52">
                  Total Budget
                </div>
                <div className="mt-1.5 font-mono text-lg font-bold tabular-nums text-[#f5efe2]">
                  {formatMoney(plan.input.totalBudget, currency)}
                </div>
                <div className="mt-0.5 text-[11px] text-[#f5efe2]/48">{currency} ceiling</div>
              </div>

              <div className="rounded-xl border border-[#f5efe2]/10 bg-[#171320] p-4">
                <div className="text-[11px] uppercase tracking-[0.12em] text-[#f5efe2]/52">
                  Venue & Ops Allocated
                </div>
                <div className="mt-1.5 font-mono text-lg font-bold tabular-nums text-[#f5efe2]">
                  {formatMoney(budgetMetrics.venueAndOpsAmount, currency)}
                </div>
                <div className="mt-0.5 font-mono text-[11px] tabular-nums text-[#f5efe2]/48">
                  Total planned: {formatMoney(budgetMetrics.totalAllocated, currency)}
                </div>
              </div>

              <div className="rounded-xl border border-[#f5efe2]/10 bg-[#171320] p-4">
                <div className="text-[11px] uppercase tracking-[0.12em] text-[#f5efe2]/52">
                  Contingency Buffer
                </div>
                <div
                  className={`mt-1.5 font-mono text-lg font-bold tabular-nums ${
                    budgetMetrics.contingencyTooLow ? 'text-[#ffd8a8]' : 'text-[#dcc8ff]'
                  }`}
                >
                  {formatMoney(budgetMetrics.contingencyAmount, currency)}
                </div>
                <div className="mt-0.5 font-mono text-[11px] tabular-nums text-[#f5efe2]/48">
                  {budgetMetrics.contingencyPct}% reserve
                </div>
              </div>

              <div className="rounded-xl border border-[#f5efe2]/10 bg-[#171320] p-4">
                <div className="text-[11px] uppercase tracking-[0.12em] text-[#f5efe2]/52">
                  Per-Guest Cost
                </div>
                <div className="mt-1.5 font-mono text-lg font-bold tabular-nums text-[#f5efe2]">
                  {formatMoney(
                    Math.round(budgetMetrics.totalAllocated / Math.max(1, plan.input.guests)),
                    currency
                  )}
                </div>
                <div className="mt-0.5 font-mono text-[11px] tabular-nums text-[#f5efe2]/48">
                  Across {plan.input.guests.toLocaleString()} guests
                </div>
              </div>
            </div>

            {/* Visual Horizontal Stacked Bar Breakdown */}
            <div>
              <div className="flex items-center justify-between text-xs text-[#f5efe2]/68">
                <span className="font-semibold text-[#f5efe2]">Allocation Breakdown</span>
                <span className="font-mono tabular-nums">
                  {Math.round((budgetMetrics.totalAllocated / Math.max(1, totalBudget)) * 100)}% of
                  budget allocated
                </span>
              </div>
              <div className="mt-2.5 flex h-3.5 w-full overflow-hidden rounded-full bg-[#0d0a12]">
                {activeDraft.budget_split.map((item, idx) => {
                  const widthPct = Math.max(
                    0,
                    Math.min(
                      100,
                      (item.allocated_amount / Math.max(1, budgetMetrics.totalAllocated)) * 100
                    )
                  );
                  if (widthPct <= 0) return null;
                  return (
                    <div
                      key={`${item.category}-${idx}`}
                      style={{ width: `${widthPct}%` }}
                      title={`${item.category}: ${formatMoney(item.allocated_amount, currency)} (${item.percentage}%)`}
                      className={`${BUDGET_BAR_COLORS[idx % BUDGET_BAR_COLORS.length]} h-full transition-all`}
                    />
                  );
                })}
              </div>
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-[#f5efe2]/72">
                {activeDraft.budget_split.map((item, idx) => (
                  <div key={`${item.category}-leg-${idx}`} className="flex items-center gap-1.5">
                    <span
                      className={`h-2.5 w-2.5 rounded-full ${BUDGET_BAR_COLORS[idx % BUDGET_BAR_COLORS.length]}`}
                      aria-hidden="true"
                    />
                    <span>{item.category}</span>
                    <span className="font-mono tabular-nums text-[#f5efe2]/45">
                      {item.percentage}%
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Itemized Budget Table */}
            <div className="overflow-x-auto rounded-xl border border-[#f5efe2]/10">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#f5efe2]/10 bg-[#0f0c15] text-[#f5efe2]/62">
                    <th className="px-4 py-3 font-semibold">Category</th>
                    <th className="px-4 py-3 font-semibold">Item Details</th>
                    <th className="px-4 py-3 text-right font-semibold">Allocated ({currency})</th>
                    <th className="px-4 py-3 text-right font-semibold">Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f5efe2]/8">
                  {activeDraft.budget_split.map((item, idx) => (
                    <tr key={`${item.category}-row-${idx}`} className="hover:bg-[#1a1526]">
                      <td className="px-4 py-3 font-semibold text-[#f5efe2] whitespace-nowrap">
                        {item.category}
                      </td>
                      <td className="px-4 py-3 text-[#f5efe2]/68">{item.item_details}</td>
                      <td className="px-4 py-3 text-right font-mono font-medium tabular-nums text-[#f5efe2] whitespace-nowrap">
                        {formatMoney(item.allocated_amount, currency)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#f5efe2]/62 whitespace-nowrap">
                        {item.percentage}%
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-[#f5efe2]/12 bg-[#0f0c15] font-semibold text-[#f5efe2]">
                    <td className="px-4 py-3" colSpan={2}>
                      Total Planned Spend
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#dcc8ff]">
                      {formatMoney(budgetMetrics.totalAllocated, currency)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      {Math.round((budgetMetrics.totalAllocated / Math.max(1, totalBudget)) * 100)}%
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: INTERACTIVE CHECKLIST */}
        {activeTab === 'checklist' && (
          <div
            key="tab-checklist"
            role="tabpanel"
            aria-label="Interactive Checklist"
            className="panel-enter space-y-4"
          >
            {/* Progress & Phase Filter Bar */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div
                role="group"
                aria-label="Filter checklist by phase"
                className="flex flex-wrap items-center gap-1 rounded-full border border-[#f5efe2]/10 bg-[#0d0a12] p-1"
              >
                {(['All', 'Pre-Event', 'Day-Of', 'Post-Event'] as const).map((phase) => {
                  const isActivePhase = phaseFilter === phase;
                  return (
                    <button
                      key={phase}
                      type="button"
                      aria-pressed={isActivePhase}
                      onClick={() => setPhaseFilter(phase)}
                      className={`rounded-full px-3 py-1.5 text-xs font-medium transition-all duration-200 whitespace-nowrap shrink-0 cursor-pointer ${
                        isActivePhase
                          ? 'bg-[#f5efe2] text-[#151510]'
                          : 'text-[#f5efe2]/62 hover:text-[#f5efe2] hover:bg-[#f5efe2]/6'
                      }`}
                    >
                      {phase}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-3">
                <span className="font-mono text-xs tabular-nums text-[#f5efe2]/68">
                  {completedCount}/{checklist.length} done ({completionPct}%)
                </span>
                <div className="h-2 w-28 overflow-hidden rounded-full bg-[#0d0a12]">
                  <div
                    className="h-full bg-[#9c7be0] transition-all"
                    style={{ width: `${completionPct}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Checklist Items */}
            <ul className="divide-y divide-[#f5efe2]/8 rounded-xl border border-[#f5efe2]/10 bg-[#171320]">
              {filteredChecklist.map((item) => (
                <li key={item.id} className="hover:bg-[#1e182a] transition-colors">
                  <label className="flex cursor-pointer items-start gap-3 px-4 py-3">
                    <input
                      type="checkbox"
                      checked={item.completed}
                      onChange={() => onToggleChecklistItem(item.id)}
                      className="mt-0.5 h-4 w-4 rounded border-[#f5efe2]/30 bg-[#0d0a12] accent-[#9c7be0] cursor-pointer"
                    />
                    <div className="min-w-0 flex-1">
                      <span
                        className={`block text-sm ${
                          item.completed ? 'text-[#f5efe2]/38 line-through' : 'text-[#f5efe2]'
                        }`}
                      >
                        {item.task}
                      </span>
                      <span className="mt-0.5 flex items-center gap-2 text-xs text-[#f5efe2]/52">
                        <span>{item.phase}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            item.priority === 'High'
                              ? 'font-semibold text-[#ff7fb0]'
                              : item.priority === 'Medium'
                                ? 'font-medium text-[#ffd8a8]'
                                : 'text-[#f5efe2]/52'
                          }
                        >
                          {item.priority} priority
                        </span>
                      </span>
                    </div>
                  </label>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* TAB 4: AUDIT & FIXES LOG */}
        {activeTab === 'audit' && plan && (
          <div
            key="tab-audit"
            role="tabpanel"
            aria-label="Audit and Fixes Log"
            className="panel-enter space-y-5"
          >
            {/* Mastermind Weather & Lead-Time Risk Flags */}
            {plan.mastermind.risk_flags && plan.mastermind.risk_flags.length > 0 && (
              <div className="glass-subcard rounded-xl p-4">
                <h3 className="font-display text-xl font-normal tracking-wide text-[#f5efe2]">
                  Mastermind Weather &amp; Lead-Time Risk Flags
                </h3>
                <div
                  className={
                    plan.mastermind.risk_flags.length === 1
                      ? 'mt-3 grid grid-cols-1 gap-3'
                      : 'mt-3 grid grid-cols-1 gap-3 md:grid-cols-2'
                  }
                >
                  {plan.mastermind.risk_flags.map((flag, rfIdx) => {
                    const isCritical = flag.severity === 'Critical';
                    const isWeather = flag.type === 'weather';
                    const isWinter =
                      isWeather &&
                      /winter|freeze|snow|chill/i.test(`${flag.title} ${flag.season ?? ''}`);
                    return (
                      <div
                        key={flag.id || rfIdx}
                        className={`rounded-lg border p-3 text-xs ${
                          isCritical
                            ? 'border-[#d8466e]/50 bg-[#2a121f]/85 text-[#ffdce9]'
                            : 'border-[#f0a060]/42 bg-[#291b12]/85 text-[#ffe5c6]'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 font-semibold">
                          {isWeather ? (
                            isWinter ? (
                              <Snowflake
                                className={`h-3.5 w-3.5 shrink-0 ${isCritical ? 'text-[#ff7fb0]' : 'text-[#f0a060]'}`}
                                aria-hidden="true"
                              />
                            ) : (
                              <CloudRain
                                className={`h-3.5 w-3.5 shrink-0 ${isCritical ? 'text-[#ff7fb0]' : 'text-[#f0a060]'}`}
                                aria-hidden="true"
                              />
                            )
                          ) : (
                            <Clock
                              className={`h-3.5 w-3.5 shrink-0 ${isCritical ? 'text-[#ff7fb0]' : 'text-[#f0a060]'}`}
                              aria-hidden="true"
                            />
                          )}
                          <span>
                            {flag.severity} · {flag.title}
                          </span>
                        </div>
                        <p className="mt-1 leading-relaxed">{flag.detail}</p>
                        {flag.mitigation && (
                          <p className="mt-1 opacity-85">
                            <span className="font-semibold">Mitigation:</span> {flag.mitigation}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {plan.auditHistory.map((round) => {
              const isApproved = round.audit.status === 'APPROVED';
              return (
                <div
                  key={`audit-round-${round.round}`}
                  className="rounded-xl border border-[#f5efe2]/12 bg-[#171320] p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f5efe2]/10 pb-3">
                    <div>
                      <h3 className="font-display text-xl font-normal tracking-wide text-[#f5efe2]">
                        Audit Round {round.round} · Draft v{round.draftVersion}
                      </h3>
                      <p className="mt-0.5 text-xs text-[#f5efe2]/65">{round.audit.audit_summary}</p>
                    </div>
                    <div className="flex items-center gap-2.5 text-xs">
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          isApproved ? 'text-[#dcc8ff]' : 'text-[#ff7fb0]'
                        }`}
                      >
                        {isApproved ? (
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <AlertOctagon className="h-4 w-4" aria-hidden="true" />
                        )}
                        {round.audit.status}
                      </span>
                      <span aria-hidden="true" className="text-[#f5efe2]/25">
                        |
                      </span>
                      <span className="font-mono tabular-nums text-[#f5efe2]/78">
                        Risk {round.audit.risk_score}/10
                      </span>
                    </div>
                  </div>

                  {/* Findings Caught */}
                  {round.audit.audit_findings.length === 0 ? (
                    <p className="mt-3 text-xs text-[#dcc8ff]">
                      Zero critical or warning issues detected in this audit round.
                    </p>
                  ) : (
                    <div className="mt-3 space-y-2.5">
                      {round.audit.audit_findings.map((finding, idx) => {
                        const isCritical = finding.severity === 'Critical';
                        return (
                          <div
                            key={idx}
                            className={`rounded-lg border p-3 text-xs ${
                              isCritical
                                ? 'border-[#d8466e]/45 bg-[#2a121f] text-[#ffdce9]'
                                : 'border-[#f0a060]/40 bg-[#291b12] text-[#ffe5c6]'
                            }`}
                          >
                            <div className="font-semibold">
                              {finding.severity} · {finding.category}
                            </div>
                            <p className="mt-1 leading-relaxed">{finding.issue}</p>
                            <p className="mt-1 opacity-85">
                              <span className="font-semibold">Required Fix:</span>{' '}
                              {finding.fix_instruction}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Resolutions applied in next draft */}
                  {round.resolutionsAppliedInNextDraft &&
                    round.resolutionsAppliedInNextDraft.length > 0 && (
                      <div className="mt-4 rounded-lg border border-[#9c7be0]/45 bg-[#201633] p-3.5">
                        <div className="text-xs font-semibold text-[#dcc8ff]">
                          How Workhorse Draft v{round.draftVersion + 1} Resolved These Findings
                        </div>
                        <ul className="mt-2 space-y-1.5 text-xs text-[#f5efe2]/85">
                          {round.resolutionsAppliedInNextDraft.map((res, rIdx) => (
                            <li key={rIdx} className="leading-relaxed">
                              <span className="font-semibold text-[#f5efe2]">
                                {res.finding_issue}:
                              </span>{' '}
                              {res.resolution_summary}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Print / Save PDF Full Deliverable Document (clean black-on-white paper output) */}
      {plan && activeDraft && budgetMetrics && (
        <div className="hidden print-only space-y-6 p-6 text-slate-900">
          <div className="border-b border-slate-300 pb-4">
            <h1 className="font-display text-2xl font-bold">
              AgentTrio Event Plan — {plan.input.eventType}
            </h1>
            <p className="mt-1 text-xs text-slate-600">
              {plan.input.eventDate} · {plan.input.guests} Guests ·{' '}
              {formatMoney(plan.input.totalBudget, currency)} ({currency}) ·{' '}
              {plan.input.selectedVenue.name} ({plan.input.selectedVenue.city},{' '}
              {plan.input.selectedVenue.country})
            </p>
            <p className="mt-1 text-xs text-slate-600">
              Audit Verdict: {plan.finalAudit.status} · Risk Score: {plan.finalAudit.risk_score}/10
              · Draft v{plan.finalDraft.version}
            </p>
          </div>

          {plan.mastermind.risk_flags && plan.mastermind.risk_flags.length > 0 && (
            <div className="print-break-avoid">
              <h2 className="font-display text-base font-bold">
                Mastermind Weather &amp; Lead-Time Risk Flags
              </h2>
              <ul className="mt-2 space-y-1 text-xs">
                {plan.mastermind.risk_flags.map((f, idx) => (
                  <li key={f.id || idx}>
                    <strong>
                      [{f.severity}] {f.title}:
                    </strong>{' '}
                    {f.detail} Mitigation: {f.mitigation}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="print-break-avoid">
            <h2 className="font-display text-base font-bold">1. Chronological Schedule</h2>
            <table className="mt-2 w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-300 text-left">
                  <th className="py-1.5 pr-3">Time</th>
                  <th className="py-1.5 pr-3">Activity</th>
                  <th className="py-1.5 pr-3">Owner</th>
                  <th className="py-1.5">Zone & Buffer</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {activeDraft.schedule.map((s, idx) => (
                  <tr key={idx}>
                    <td className="py-1.5 pr-3 font-mono whitespace-nowrap">{s.time_slot}</td>
                    <td className="py-1.5 pr-3 font-medium">{s.activity}</td>
                    <td className="py-1.5 pr-3">{s.owner}</td>
                    <td className="py-1.5">
                      {s.venue_zone} — {s.buffer_notes}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="print-break-avoid">
            <h2 className="font-display text-base font-bold">2. Budget Split ({currency})</h2>
            <table className="mt-2 w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-300 text-left">
                  <th className="py-1.5 pr-3">Category</th>
                  <th className="py-1.5 pr-3">Details</th>
                  <th className="py-1.5 text-right">Amount</th>
                  <th className="py-1.5 text-right">%</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {activeDraft.budget_split.map((b, idx) => (
                  <tr key={idx}>
                    <td className="py-1.5 pr-3 font-medium">{b.category}</td>
                    <td className="py-1.5 pr-3">{b.item_details}</td>
                    <td className="py-1.5 text-right font-mono">
                      {formatMoney(b.allocated_amount, currency)}
                    </td>
                    <td className="py-1.5 text-right font-mono">{b.percentage}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="print-break-avoid">
            <h2 className="font-display text-base font-bold">3. Execution Checklist</h2>
            <ul className="mt-2 space-y-1 text-xs">
              {checklist.map((c) => (
                <li key={c.id}>
                  [{c.completed ? 'x' : ' '}] ({c.phase} · {c.priority}) {c.task}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}
