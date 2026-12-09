export type CurrencyCode = 'INR' | 'USD' | 'EUR' | 'GBP' | 'AED' | 'SGD' | 'JPY';

export type VenueRegion =
  | 'India & South Asia'
  | 'Asia-Pacific'
  | 'North America'
  | 'Europe'
  | 'Middle East'
  | 'Latin America & Africa'
  | 'Global Urban';

export type RegionFilter = 'All Regions' | Exclude<VenueRegion, 'Global Urban'>;

export type VenueSetting = 'Indoor' | 'Outdoor' | 'Semi-Outdoor' | 'Indoor/Outdoor';

export interface CityDiscoveryIntel {
  city: string;
  catering_per_plate_usd: number;
  catering_notes: string;
  regional_permits: string[];
}

export interface Venue {
  id: string;
  name: string;
  city: string;
  country: string;
  region: VenueRegion;
  setting: VenueSetting;
  max_capacity: number;
  estimated_rental_cost_usd: number;
  cost_note?: string;
  included_amenities: string[];
  catering_per_plate_usd?: number;
  permit_requirements?: string;
  source: 'curated' | 'ai-discovered' | 'custom';
}

export interface EventInput {
  eventType: string;
  eventDate: string;
  currency: CurrencyCode;
  totalBudget: number;
  guests: number;
  notes: string;
  selectedVenue: Venue;
}

export interface BudgetGuardrail {
  category: string;
  max_percentage: number;
  rationale: string;
}

export type RiskFlagType = 'weather' | 'lead_time';
export type RiskFlagSeverity = 'Critical' | 'Warning';

export interface EventRiskFlag {
  id: string;
  type: RiskFlagType;
  severity: RiskFlagSeverity;
  title: string;
  detail: string;
  mitigation: string;
  season?: string;
}

export interface MastermindOutput {
  per_guest_budget: number;
  converted_venue_cost: number;
  remaining_net_budget: number;
  days_until_event: number;
  urgency_level: 'Critical' | 'High' | 'Moderate' | 'Comfortable';
  venue_assessment: string;
  venue_risks: string[];
  risk_flags?: EventRiskFlag[];
  budget_guardrails: BudgetGuardrail[];
  assigned_tasks: string[];
}

export interface ScheduleItem {
  time_slot: string;
  duration_mins: number;
  activity: string;
  owner: string;
  venue_zone: string;
  buffer_notes: string;
}

export interface BudgetSplitItem {
  category: string;
  item_details: string;
  allocated_amount: number;
  percentage: number;
}

export type ChecklistPhase = 'Pre-Event' | 'Day-Of' | 'Post-Event';
export type ChecklistPriority = 'High' | 'Medium' | 'Low';

export interface ChecklistItem {
  id: string;
  phase: ChecklistPhase;
  task: string;
  priority: ChecklistPriority;
  completed: boolean;
}

export interface RevisionResolution {
  finding_issue: string;
  resolution_summary: string;
}

export interface WorkhorseDraft {
  version: number;
  schedule: ScheduleItem[];
  budget_split: BudgetSplitItem[];
  checklist: ChecklistItem[];
  revisions_applied?: RevisionResolution[];
}

export type AuditSeverity = 'Critical' | 'Warning';
export type AuditCategory = 'Venue' | 'Budget' | 'Schedule' | 'Checklist';

export interface AuditFinding {
  severity: AuditSeverity;
  category: AuditCategory;
  issue: string;
  fix_instruction: string;
}

export interface DevilsAdvocateOutput {
  status: 'APPROVED' | 'REJECTED';
  risk_score: number;
  audit_summary: string;
  audit_findings: AuditFinding[];
}

export interface AuditRoundRecord {
  round: number;
  draftVersion: number;
  audit: DevilsAdvocateOutput;
  resolutionsAppliedInNextDraft?: RevisionResolution[];
}

export type WarRoomAgentRole = 'Mastermind' | 'Workhorse' | "Devil's Advocate" | 'Verified Plan';
export type WarRoomStepStatus = 'running' | 'completed' | 'rejected' | 'approved' | 'error';

export interface WarRoomStep {
  id: string;
  agent: WarRoomAgentRole;
  title: string;
  subtitle: string;
  status: WarRoomStepStatus;
  timestamp: string;
  durationMs?: number;
  highlights?: string[];
  riskFlags?: EventRiskFlag[];
  findings?: AuditFinding[];
  riskScore?: number;
  errorMessage?: string;
}

export interface VerifiedEventPlan {
  input: EventInput;
  mastermind: MastermindOutput;
  finalDraft: WorkhorseDraft;
  draftHistory: WorkhorseDraft[];
  auditHistory: AuditRoundRecord[];
  finalAudit: DevilsAdvocateOutput;
  completedAt: string;
}

export interface DemoPreset {
  id: string;
  label: string;
  shortTag: string;
  eventType: string;
  daysFromNow: number;
  currency: CurrencyCode;
  totalBudget: number;
  guests: number;
  venueId: string;
  notes: string;
}
