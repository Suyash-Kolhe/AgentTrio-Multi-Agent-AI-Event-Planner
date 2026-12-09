import type {
  AuditRoundRecord,
  CityDiscoveryIntel,
  DevilsAdvocateOutput,
  EventInput,
  MastermindOutput,
  Venue,
  VerifiedEventPlan,
  WarRoomStep,
  WorkhorseDraft,
} from '../types/planner';
import {
  analyzeBudgetSplit,
  calculateBudgetPreFlight,
  calculateDaysUntilEvent,
} from '../utils/planningMath';
import { formatMoney } from '../utils/currency';

const MAX_REVISIONS = 2;

function nowTimestamp(): string {
  const d = new Date();
  return d.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

const API_BASE_URL = (
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? ''
)
  .trim()
  .replace(/\/+$/, '');

async function postJson<T>(
  url: string,
  payload: unknown,
  signal?: AbortSignal
): Promise<T> {
  const resolvedUrl =
    API_BASE_URL && url.startsWith('/') ? `${API_BASE_URL}${url}` : url;

  const response = await fetch(resolvedUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });

  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      typeof body?.error === 'string'
        ? body.error
        : response.status === 404
          ? `Backend endpoint ${url} returned HTTP 404. Ensure the Express API server is running (npm run dev / npm start) or deploy with the included /api serverless handler.`
          : `Request to ${url} failed with HTTP ${response.status}.`;
    throw new Error(message);
  }
  return body as T;
}

export interface CityDiscoveryResult {
  venues: Venue[];
  cityIntel: CityDiscoveryIntel | null;
}

export async function discoverVenuesInCity(
  cityQuery: string,
  signal?: AbortSignal
): Promise<CityDiscoveryResult> {
  const trimmed = cityQuery.trim();
  if (trimmed.length < 2) {
    throw new Error('Enter at least 2 characters for a city name.');
  }
  const data = await postJson<{ venues: Venue[]; cityIntel?: CityDiscoveryIntel }>(
    '/api/venues/discover',
    { cityQuery: trimmed },
    signal
  );
  return {
    venues: data.venues ?? [],
    cityIntel: data.cityIntel ?? null,
  };
}

export interface OrchestratorCallbacks {
  onStepUpdate: (steps: WarRoomStep[]) => void;
  onDraftReady?: (draft: WorkhorseDraft) => void;
}

export async function runMultiAgentPipeline(
  input: EventInput,
  callbacks: OrchestratorCallbacks,
  signal?: AbortSignal
): Promise<VerifiedEventPlan> {
  const steps: WarRoomStep[] = [];
  const pushOrUpdate = (step: WarRoomStep) => {
    const idx = steps.findIndex((s) => s.id === step.id);
    if (idx >= 0) {
      steps[idx] = step;
    } else {
      steps.push(step);
    }
    callbacks.onStepUpdate([...steps]);
  };

  const preFlight = calculateBudgetPreFlight(
    input.totalBudget,
    input.guests,
    input.selectedVenue.estimated_rental_cost_usd,
    input.currency
  );
  const daysUntilEvent = calculateDaysUntilEvent(input.eventDate);

  // =========================================================================
  // STEP 1: MASTERMIND AGENT
  // =========================================================================
  const mastermindStepId = 'step-mastermind';
  const mastermindStart = performance.now();
  pushOrUpdate({
    id: mastermindStepId,
    agent: 'Mastermind',
    title: 'Strategic Guardrails & Venue Assessment',
    subtitle: `Analyzing ${input.selectedVenue.name} (${input.selectedVenue.city}) and ${formatMoney(input.totalBudget, input.currency)} budget...`,
    status: 'running',
    timestamp: nowTimestamp(),
  });

  let mastermind: MastermindOutput;
  try {
    mastermind = await postJson<MastermindOutput>(
      '/api/agents/mastermind',
      {
        input,
        convertedVenueCost: preFlight.convertedVenueCost,
        daysUntilEvent,
      },
      signal
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Mastermind Agent failed.';
    pushOrUpdate({
      id: mastermindStepId,
      agent: 'Mastermind',
      title: 'Strategic Guardrails & Venue Assessment',
      subtitle: 'Failed during strategic analysis',
      status: 'error',
      timestamp: nowTimestamp(),
      durationMs: Math.round(performance.now() - mastermindStart),
      errorMessage: message,
    });
    throw error;
  }

  pushOrUpdate({
    id: mastermindStepId,
    agent: 'Mastermind',
    title: 'Strategic Guardrails & Venue Assessment',
    subtitle: `${mastermind.urgency_level} urgency · ${formatMoney(mastermind.per_guest_budget, input.currency)}/guest · Net ops budget ${formatMoney(mastermind.remaining_net_budget, input.currency)}`,
    status: 'completed',
    timestamp: nowTimestamp(),
    durationMs: Math.round(performance.now() - mastermindStart),
    highlights: [
      mastermind.venue_assessment,
      ...mastermind.venue_risks.slice(0, 2).map((r) => `Risk: ${r}`),
    ],
    riskFlags: mastermind.risk_flags ?? [],
  });

  // =========================================================================
  // STEP 2: WORKHORSE AGENT (Draft v1)
  // =========================================================================
  const draftHistory: WorkhorseDraft[] = [];
  const auditHistory: AuditRoundRecord[] = [];

  const runWorkhorseStep = async (
    version: number,
    previousDraft?: WorkhorseDraft,
    auditFindings?: DevilsAdvocateOutput['audit_findings']
  ): Promise<WorkhorseDraft> => {
    const stepId = `step-workhorse-v${version}`;
    const start = performance.now();
    const isRevision = version > 1;

    pushOrUpdate({
      id: stepId,
      agent: 'Workhorse',
      title: isRevision
        ? `Revised Operational Plan (Draft v${version})`
        : 'Initial Operational Plan (Draft v1)',
      subtitle: isRevision
        ? `Resolving ${auditFindings?.length ?? 0} Devil's Advocate finding(s) while preserving valid items...`
        : `Drafting venue-tailored schedule, budget split, and execution checklist...`,
      status: 'running',
      timestamp: nowTimestamp(),
    });

    try {
      const draft = await postJson<WorkhorseDraft>(
        '/api/agents/workhorse',
        {
          input,
          mastermind,
          version,
          previousDraft,
          auditFindings,
        },
        signal
      );

      const budgetCheck = analyzeBudgetSplit(draft.budget_split, input.totalBudget);
      pushOrUpdate({
        id: stepId,
        agent: 'Workhorse',
        title: isRevision
          ? `Revised Operational Plan (Draft v${version})`
          : 'Initial Operational Plan (Draft v1)',
        subtitle: `${draft.schedule.length} time blocks · ${formatMoney(budgetCheck.totalAllocated, input.currency)} allocated · ${draft.checklist.length} tasks`,
        status: 'completed',
        timestamp: nowTimestamp(),
        durationMs: Math.round(performance.now() - start),
        highlights:
          isRevision && draft.revisions_applied && draft.revisions_applied.length > 0
            ? draft.revisions_applied
                .slice(0, 3)
                .map((rev) => `Fixed: ${rev.resolution_summary}`)
            : [
                `Contingency reserve: ${formatMoney(budgetCheck.contingencyAmount, input.currency)} (${budgetCheck.contingencyPct}%)`,
                `Tailored to ${input.selectedVenue.name} (${input.selectedVenue.setting})`,
              ],
      });

      draftHistory.push(draft);
      callbacks.onDraftReady?.(draft);
      return draft;
    } catch (error) {
      const message = error instanceof Error ? error.message : `Workhorse Draft v${version} failed.`;
      pushOrUpdate({
        id: stepId,
        agent: 'Workhorse',
        title: isRevision
          ? `Revised Operational Plan (Draft v${version})`
          : 'Initial Operational Plan (Draft v1)',
        subtitle: 'Failed while generating operational deliverables',
        status: 'error',
        timestamp: nowTimestamp(),
        durationMs: Math.round(performance.now() - start),
        errorMessage: message,
      });
      throw error;
    }
  };

  // =========================================================================
  // STEP 3: DEVIL'S ADVOCATE AGENT (Audit)
  // =========================================================================
  const runAuditStep = async (
    draft: WorkhorseDraft,
    round: number
  ): Promise<DevilsAdvocateOutput> => {
    const stepId = `step-audit-r${round}`;
    const start = performance.now();
    const budgetMath = analyzeBudgetSplit(draft.budget_split, input.totalBudget);

    pushOrUpdate({
      id: stepId,
      agent: "Devil's Advocate",
      title: `Independent Audit #${round} (Draft v${draft.version})`,
      subtitle: `Stress-testing capacity (${input.guests}/${input.selectedVenue.max_capacity}), budget math, and venue logistics...`,
      status: 'running',
      timestamp: nowTimestamp(),
    });

    try {
      const audit = await postJson<DevilsAdvocateOutput>(
        '/api/agents/devils-advocate',
        {
          input,
          mastermind,
          draft,
          auditRound: round,
          budgetMath,
        },
        signal
      );

      const criticalCount = audit.audit_findings.filter((f) => f.severity === 'Critical').length;
      const warningCount = audit.audit_findings.filter((f) => f.severity === 'Warning').length;

      pushOrUpdate({
        id: stepId,
        agent: "Devil's Advocate",
        title: `Independent Audit #${round} (Draft v${draft.version})`,
        subtitle: `${audit.status} · Risk ${audit.risk_score}/10 · ${criticalCount} critical, ${warningCount} warnings`,
        status: audit.status === 'APPROVED' ? 'approved' : 'rejected',
        timestamp: nowTimestamp(),
        durationMs: Math.round(performance.now() - start),
        highlights: [audit.audit_summary],
        findings: audit.audit_findings,
        riskScore: audit.risk_score,
      });

      return audit;
    } catch (error) {
      const message = error instanceof Error ? error.message : `Devil's Advocate Audit #${round} failed.`;
      pushOrUpdate({
        id: stepId,
        agent: "Devil's Advocate",
        title: `Independent Audit #${round} (Draft v${draft.version})`,
        subtitle: 'Failed during independent audit',
        status: 'error',
        timestamp: nowTimestamp(),
        durationMs: Math.round(performance.now() - start),
        errorMessage: message,
      });
      throw error;
    }
  };

  // Run Draft v1 -> Audit #1
  let currentDraft = await runWorkhorseStep(1);
  let currentAudit = await runAuditStep(currentDraft, 1);

  auditHistory.push({
    round: 1,
    draftVersion: currentDraft.version,
    audit: currentAudit,
  });

  // =========================================================================
  // STEP 4: AUTOMATIC REVISION LOOP (Max 2 retries)
  // =========================================================================
  let revisionCount = 0;
  while (currentAudit.status === 'REJECTED' && revisionCount < MAX_REVISIONS) {
    revisionCount += 1;
    const nextVersion = revisionCount + 1;
    const revisedDraft = await runWorkhorseStep(
      nextVersion,
      currentDraft,
      currentAudit.audit_findings
    );

    // Attach resolution notes to the prior audit round so Tab 4 links critiques to fixes
    const previousRound = auditHistory[auditHistory.length - 1];
    if (previousRound && revisedDraft.revisions_applied) {
      previousRound.resolutionsAppliedInNextDraft = revisedDraft.revisions_applied;
    }

    currentDraft = revisedDraft;
    currentAudit = await runAuditStep(currentDraft, nextVersion);

    auditHistory.push({
      round: nextVersion,
      draftVersion: currentDraft.version,
      audit: currentAudit,
    });
  }

  // Final verified milestone in the War Room
  const completedAt = new Date().toISOString();
  pushOrUpdate({
    id: 'step-verified-final',
    agent: 'Verified Plan',
    title:
      currentAudit.status === 'APPROVED'
        ? `Verified Final Plan (Draft v${currentDraft.version})`
        : `Final Plan Delivered with Residual Risks (Draft v${currentDraft.version})`,
    subtitle:
      currentAudit.status === 'APPROVED'
        ? `Approved after ${auditHistory.length} audit round${auditHistory.length > 1 ? 's' : ''} · Risk score ${currentAudit.risk_score}/10`
        : `Completed max ${MAX_REVISIONS} revision rounds · Review remaining audit advisories`,
    status: currentAudit.status === 'APPROVED' ? 'approved' : 'completed',
    timestamp: nowTimestamp(),
    riskScore: currentAudit.risk_score,
  });

  return {
    input,
    mastermind,
    finalDraft: currentDraft,
    draftHistory,
    auditHistory,
    finalAudit: currentAudit,
    completedAt,
  };
}
