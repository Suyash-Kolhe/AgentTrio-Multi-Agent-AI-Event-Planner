import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEventPlanCsv, escapeCsvCell } from './exportCsv';
import { CURATED_GLOBAL_VENUES } from '../data/globalVenues';
import type { VerifiedEventPlan } from '../types/planner';

test('escapeCsvCell neutralizes spreadsheet formula prefixes and quotes commas', () => {
  assert.equal(escapeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(escapeCsvCell('+cmd|calc'), "'+cmd|calc");
  assert.equal(escapeCsvCell('Stage, PA, "Mic"'), '"Stage, PA, ""Mic"""');
  assert.equal(escapeCsvCell('Normal text'), 'Normal text');
});

test('buildEventPlanCsv outputs venue summary, budget, schedule, checklist, and audit sections', () => {
  const samplePlan: VerifiedEventPlan = {
    input: {
      eventType: 'Hackathon',
      eventDate: '2027-01-10',
      currency: 'INR',
      totalBudget: 180000,
      guests: 300,
      notes: 'Vegetarian meals only',
      selectedVenue: CURATED_GLOBAL_VENUES[0],
    },
    mastermind: {
      per_guest_budget: 600,
      converted_venue_cost: 0,
      remaining_net_budget: 180000,
      days_until_event: 33,
      urgency_level: 'Moderate',
      venue_assessment: 'Strong fit for 300 student builders.',
      venue_risks: ['Wi-Fi load'],
      risk_flags: [],
      budget_guardrails: [{ category: 'Catering', max_percentage: 45, rationale: 'All-day meals' }],
      assigned_tasks: ['Plan check-in'],
    },
    finalDraft: {
      version: 2,
      schedule: [
        {
          time_slot: '08:00 - 09:00',
          duration_mins: 60,
          activity: 'Registration & Badge Pickup',
          owner: 'Ops Lead',
          venue_zone: 'Main Lobby',
          buffer_notes: '15m late arrival buffer',
        },
      ],
      budget_split: [
        {
          category: 'Venue Rental',
          item_details: 'Campus Main Auditorium (Institutional)',
          allocated_amount: 0,
          percentage: 0,
        },
        {
          category: 'Contingency Reserve',
          item_details: 'Emergency backup',
          allocated_amount: 18000,
          percentage: 10,
        },
      ],
      checklist: [
        {
          id: 'chk-1',
          phase: 'Pre-Event',
          task: 'Test projector and PA system',
          priority: 'High',
          completed: true,
        },
      ],
    },
    draftHistory: [],
    auditHistory: [
      {
        round: 1,
        draftVersion: 1,
        audit: {
          status: 'REJECTED',
          risk_score: 7,
          audit_summary: 'Missing power strip allocation.',
          audit_findings: [
            {
              severity: 'Warning',
              category: 'Budget',
              issue: 'No power strips budgeted for 300 laptops',
              fix_instruction: 'Add extension boards line item',
            },
          ],
        },
      },
    ],
    finalAudit: {
      status: 'APPROVED',
      risk_score: 3,
      audit_summary: 'Verified and ready.',
      audit_findings: [],
    },
    completedAt: '2026-12-08T21:00:00.000Z',
  };

  const csv = buildEventPlanCsv(samplePlan, samplePlan.finalDraft.checklist);
  assert.match(csv, /SECTION 1: EVENT & VENUE SUMMARY/);
  assert.match(csv, /Campus Main Auditorium/);
  assert.match(csv, /SECTION 2: BUDGET SPLIT/);
  assert.match(csv, /Contingency Reserve/);
  assert.match(csv, /SECTION 3: CHRONOLOGICAL SCHEDULE/);
  assert.match(csv, /Registration & Badge Pickup/);
  assert.match(csv, /SECTION 4: EXECUTION CHECKLIST/);
  assert.match(csv, /Completed/);
  assert.match(csv, /SECTION 5: AUDIT & REVISIONS LOG/);
});
