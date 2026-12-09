import type { ChecklistItem, VerifiedEventPlan } from '../types/planner';
import { formatMoney } from './currency';

/**
 * RFC 4180 CSV escaping with spreadsheet formula-injection neutralization.
 */
export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export function buildEventPlanCsv(
  plan: VerifiedEventPlan,
  checklistState: ChecklistItem[]
): string {
  const { input, mastermind, finalDraft, finalAudit } = plan;
  const rows: string[][] = [];

  rows.push(['AGENTTRIO MULTI-AGENT EVENT PLAN']);
  rows.push(['Generated At', plan.completedAt]);
  rows.push([]);

  // Section 1: Event & Global Venue Summary
  rows.push(['SECTION 1: EVENT & VENUE SUMMARY']);
  rows.push(['Field', 'Value']);
  rows.push(['Event Type', input.eventType]);
  rows.push(['Event Date', input.eventDate]);
  rows.push(['Days Until Event', String(mastermind.days_until_event)]);
  rows.push(['Urgency Level', mastermind.urgency_level]);
  rows.push(['Guests', String(input.guests)]);
  rows.push(['Currency', input.currency]);
  rows.push(['Total Budget', formatMoney(input.totalBudget, input.currency)]);
  rows.push(['Per-Guest Budget', formatMoney(mastermind.per_guest_budget, input.currency)]);
  rows.push(['Selected Venue', input.selectedVenue.name]);
  rows.push(['Location', `${input.selectedVenue.city}, ${input.selectedVenue.country}`]);
  rows.push(['Region', input.selectedVenue.region]);
  rows.push(['Setting', input.selectedVenue.setting]);
  rows.push(['Venue Max Capacity', String(input.selectedVenue.max_capacity)]);
  rows.push([
    'Estimated Venue Rental (Converted)',
    formatMoney(mastermind.converted_venue_cost, input.currency),
  ]);
  rows.push(['Included Amenities', input.selectedVenue.included_amenities.join('; ')]);
  rows.push(['Audit Status', finalAudit.status]);
  rows.push(['Final Risk Score (1-10)', String(finalAudit.risk_score)]);
  if (input.notes.trim()) {
    rows.push(['Constraints / Notes', input.notes.trim()]);
  }
  rows.push([]);

  // Section 2: Budget Split
  rows.push(['SECTION 2: BUDGET SPLIT']);
  rows.push(['Category', 'Item Details', `Allocated (${input.currency})`, 'Percentage (%)']);
  for (const item of finalDraft.budget_split) {
    rows.push([
      item.category,
      item.item_details,
      String(Math.round(item.allocated_amount)),
      `${item.percentage}%`,
    ]);
  }
  rows.push([]);

  // Section 3: Schedule
  rows.push(['SECTION 3: CHRONOLOGICAL SCHEDULE']);
  rows.push(['Time Slot', 'Duration (mins)', 'Activity', 'Owner', 'Venue Zone', 'Buffer Notes']);
  for (const slot of finalDraft.schedule) {
    rows.push([
      slot.time_slot,
      String(slot.duration_mins),
      slot.activity,
      slot.owner,
      slot.venue_zone,
      slot.buffer_notes,
    ]);
  }
  rows.push([]);

  // Section 4: Checklist
  rows.push(['SECTION 4: EXECUTION CHECKLIST']);
  rows.push(['ID', 'Phase', 'Priority', 'Status', 'Task']);
  for (const item of checklistState) {
    rows.push([
      item.id,
      item.phase,
      item.priority,
      item.completed ? 'Completed' : 'Pending',
      item.task,
    ]);
  }
  rows.push([]);

  // Section 5: Audit & Fixes Summary
  rows.push(['SECTION 5: AUDIT & REVISIONS LOG']);
  rows.push(['Round', 'Status', 'Risk Score', 'Severity', 'Category', 'Issue', 'Fix Instruction']);
  for (const round of plan.auditHistory) {
    if (round.audit.audit_findings.length === 0) {
      rows.push([
        String(round.round),
        round.audit.status,
        String(round.audit.risk_score),
        'None',
        'All',
        'No issues detected',
        'Approved as drafted',
      ]);
    } else {
      for (const finding of round.audit.audit_findings) {
        rows.push([
          String(round.round),
          round.audit.status,
          String(round.audit.risk_score),
          finding.severity,
          finding.category,
          finding.issue,
          finding.fix_instruction,
        ]);
      }
    }
  }

  return rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}

export function triggerCsvDownload(csvContent: string, filename: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
