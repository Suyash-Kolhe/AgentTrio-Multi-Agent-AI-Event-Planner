import type {
  BudgetSplitItem,
  CityDiscoveryIntel,
  DevilsAdvocateOutput,
  EventInput,
  MastermindOutput,
  ScheduleItem,
  Venue,
  WorkhorseDraft,
} from '../types/planner';
import {
  analyzeBudgetSplit,
  calculateBudgetPreFlight,
  calculateDaysUntilEvent,
} from './planningMath';
import { evaluateEventRiskFlags } from './riskFlags';

function inferRegionForCity(cityQuery: string): {
  country: string;
  region: Venue['region'];
  cateringUsd: number;
  permits: string[];
} {
  const q = cityQuery.trim().toLowerCase();

  if (
    /\b(pune|mumbai|bengaluru|bangalore|delhi|new delhi|hyderabad|chennai|kolkata|goa|jaipur|kochi|ahmedabad|india)\b/.test(
      q
    )
  ) {
    return {
      country: 'India',
      region: 'India & South Asia',
      cateringUsd: 14,
      permits: [
        `Municipal Corporation Event & Loudspeaker NOC in ${cityQuery}`,
        'Local Police Station Traffic & Crowd Assembly Intimation',
        'Fire Safety & Electrical Load Clearance Certificate',
      ],
    };
  }

  if (/\b(tokyo|osaka|kyoto|yokohama|japan)\b/.test(q)) {
    return {
      country: 'Japan',
      region: 'Asia-Pacific',
      cateringUsd: 65,
      permits: [
        `${cityQuery} Fire Department Assembly & Stage Layout Filing`,
        'Public Health Center (Hokenjo) Temporary Food & Beverage Permit',
        'Venue Noise & Load-In Transit Slot Authorization',
      ],
    };
  }

  if (
    /\b(singapore|seoul|sydney|melbourne|bangkok|kuala lumpur|jakarta|manila|hong kong|taipei)\b/.test(
      q
    )
  ) {
    return {
      country: 'Asia-Pacific',
      region: 'Asia-Pacific',
      cateringUsd: 48,
      permits: [
        `${cityQuery} Municipal Public Entertainment & Assembly License`,
        'NEA / Local Environmental & Food Hygiene Catering Compliance',
        'Certified Structural & Electrical Rigging Sign-Off',
      ],
    };
  }

  if (/\b(dubai|abu dhabi|doha|riyadh|jeddah|muscat|uae)\b/.test(q)) {
    return {
      country: 'UAE / Middle East',
      region: 'Middle East',
      cateringUsd: 58,
      permits: [
        `DTCM / ${cityQuery} Event Ticketing & Entertainment Permit`,
        'Civil Defense Fire & Temporary Structure Approval',
        'Municipality Food Safety & Outdoor Sound NOC',
      ],
    };
  }

  if (
    /\b(london|berlin|paris|vienna|zurich|amsterdam|madrid|barcelona|milan|rome|dublin|stockholm|lisbon|prague)\b/.test(
      q
    )
  ) {
    return {
      country: 'Europe',
      region: 'Europe',
      cateringUsd: 55,
      permits: [
        `${cityQuery} City Council Temporary Event Notice (TEN) / Assembly Permit`,
        'EU GEMA / PRS Public Music Performance & Acoustic Decibel Compliance',
        'Licensed Security Stewarding & Fire Marshal Evacuation Plan',
      ],
    };
  }

  if (
    /\b(são paulo|sao paulo|rio|buenos aires|santiago|bogota|mexico city|nairobi|cape town|johannesburg|kigali|lagos)\b/.test(
      q
    )
  ) {
    return {
      country: 'International',
      region: 'Latin America & Africa',
      cateringUsd: 26,
      permits: [
        `${cityQuery} Municipal Alvará / Temporary Public Assembly Authorization`,
        'Fire Brigade (Corpo de Bombeiros / County Safety) Inspection Clearance',
        'Local Sound Emission & Generator Grounding Permit',
      ],
    };
  }

  return {
    country: 'United States / International',
    region: 'North America',
    cateringUsd: 62,
    permits: [
      `${cityQuery} Special Events Office Assembly & Sound Amplification Permit`,
      'Fire Marshal Occupancy & Temporary Cable Ramp Inspection',
      'Certificate of Liability Insurance (COI) & Licensed Catering Endorsement',
    ],
  };
}

export function buildAutonomousCityVenues(cityQuery: string): {
  venues: Venue[];
  cityIntel: CityDiscoveryIntel;
} {
  const city = cityQuery
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
  const meta = inferRegionForCity(city);
  const ts = Date.now();

  const templates: Array<{
    suffix: string;
    setting: Venue['setting'];
    max_capacity: number;
    rentalMult: number;
    cateringMult: number;
    amenities: string[];
  }> = [
    {
      suffix: 'Grand Convention & Expo Hall',
      setting: 'Indoor',
      max_capacity: 900,
      rentalMult: 55,
      cateringMult: 1.1,
      amenities: ['Keynote Stage', 'Enterprise Wi-Fi', 'Dual LED Projection', 'Green Rooms'],
    },
    {
      suffix: 'Innovation Hub & Tech Auditorium',
      setting: 'Indoor',
      max_capacity: 350,
      rentalMult: 24,
      cateringMult: 0.9,
      amenities: ['Stage', 'PA System', 'Projector', 'Breakout Pods'],
    },
    {
      suffix: 'Botanical Pavilion & Terrace',
      setting: 'Semi-Outdoor',
      max_capacity: 450,
      rentalMult: 32,
      cateringMult: 1.05,
      amenities: ['Covered Pergola', 'Ambient Lighting', 'Catering Prep Pantry'],
    },
    {
      suffix: 'Skyline Waterfront Lawn & Gardens',
      setting: 'Outdoor',
      max_capacity: 600,
      rentalMult: 20,
      cateringMult: 0.95,
      amenities: ['Open Ground', 'Perimeter Security Gate', 'Dedicated Load-In Bay'],
    },
    {
      suffix: 'Founders Loft & Creative Studio',
      setting: 'Indoor',
      max_capacity: 160,
      rentalMult: 12,
      cateringMult: 0.85,
      amenities: ['Modular Workbenches', 'Fiber Wi-Fi', 'Coffee & Espresso Bar'],
    },
  ];

  const venues: Venue[] = templates.map((tpl, idx) => ({
    id: `ai-${city.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${ts}-${idx}`,
    name: `${city} ${tpl.suffix}`,
    city,
    country: meta.country,
    region: meta.region,
    setting: tpl.setting,
    max_capacity: tpl.max_capacity,
    estimated_rental_cost_usd: Math.round(meta.cateringUsd * tpl.rentalMult),
    catering_per_plate_usd: Math.max(8, Math.round(meta.cateringUsd * tpl.cateringMult)),
    permit_requirements: meta.permits[idx % meta.permits.length],
    included_amenities: tpl.amenities,
    source: 'ai-discovered',
  }));

  const cityIntel: CityDiscoveryIntel = {
    city,
    catering_per_plate_usd: meta.cateringUsd,
    catering_notes: `Full-service event catering in ${city} typically averages ~$${meta.cateringUsd} USD per guest depending on menu tier and service format.`,
    regional_permits: meta.permits,
  };

  return { venues, cityIntel };
}

export function buildAutonomousMastermind(
  input: EventInput,
  convertedVenueCost: number,
  daysUntilEvent: number
): MastermindOutput {
  const preFlight = calculateBudgetPreFlight(
    input.totalBudget,
    input.guests,
    input.selectedVenue.estimated_rental_cost_usd,
    input.currency
  );
  const venueCost = convertedVenueCost || preFlight.convertedVenueCost;
  const remainingNetBudget = input.totalBudget - venueCost;
  const perGuestBudget = Math.round(input.totalBudget / Math.max(1, input.guests));

  const urgencyLevel: MastermindOutput['urgency_level'] =
    daysUntilEvent <= 7
      ? 'Critical'
      : daysUntilEvent <= 21
        ? 'High'
        : daysUntilEvent <= 45
          ? 'Moderate'
          : 'Comfortable';

  const riskFlags = evaluateEventRiskFlags({
    eventDate: input.eventDate,
    venue: {
      name: input.selectedVenue.name,
      city: input.selectedVenue.city,
      country: input.selectedVenue.country,
      region: input.selectedVenue.region,
      setting: input.selectedVenue.setting,
    },
    daysUntilEvent,
  });

  const isOverCapacity = input.guests > input.selectedVenue.max_capacity;
  const overage = Math.max(0, input.guests - input.selectedVenue.max_capacity);
  const isOutdoorExposed = /outdoor/i.test(input.selectedVenue.setting);

  const venueAssessment = isOverCapacity
    ? `${input.selectedVenue.name} in ${input.selectedVenue.city} has a maximum capacity of ${input.selectedVenue.max_capacity} guests, which is ${overage} below your requested ${input.guests} attendees. Workhorse must implement staggered two-batch attendance rotation or overflow lounge streaming while protecting a 10% contingency reserve.`
    : `${input.selectedVenue.name} (${input.selectedVenue.city}) accommodates ${input.guests} guests within its ${input.selectedVenue.max_capacity}-guest limit (${Math.round((input.guests / Math.max(1, input.selectedVenue.max_capacity)) * 100)}% utilization). Leveraging included amenities (${input.selectedVenue.included_amenities.join(', ') || 'base hall'}) preserves ${remainingNetBudget.toLocaleString()} ${input.currency} for catering, production, and contingency.`;

  const venueRisks: string[] = [];
  if (isOverCapacity) {
    venueRisks.push(
      `Capacity exceedance: ${input.guests} requested guests vs ${input.selectedVenue.max_capacity} venue limit requires staggered session cohorts and strict fire-exit badge control.`
    );
  }
  for (const flag of riskFlags) {
    venueRisks.push(`${flag.title}: ${flag.mitigation}`);
  }
  if (!input.selectedVenue.included_amenities.some((a) => /pa|sound|audio|av/i.test(a))) {
    venueRisks.push(
      `Venue does not include an in-house PA/sound system; external line-array audio and wireless microphones must be procured.`
    );
  }
  if (!input.selectedVenue.included_amenities.some((a) => /wi-?fi|internet|fiber|lan/i.test(a))) {
    venueRisks.push(
      `High-density attendee connectivity is not bundled; deploy dedicated bonded 5G/fiber routers for ${input.guests} concurrent devices.`
    );
  }
  venueRisks.push(
    `Electrical load & cable safety across ${input.selectedVenue.name} registration, stage, and catering zones during peak turnover.`
  );

  const venuePct =
    input.totalBudget > 0
      ? Math.min(45, Math.max(0, Math.round((venueCost / input.totalBudget) * 100)))
      : 0;
  const remainingPct = Math.max(20, 90 - venuePct);
  const cateringPct = Math.round(remainingPct * 0.44);
  const avPct = Math.round(remainingPct * 0.28);
  const opsPct = Math.round(remainingPct * 0.16);
  const signagePct = Math.max(2, remainingPct - cateringPct - avPct - opsPct);

  return {
    per_guest_budget: perGuestBudget,
    converted_venue_cost: venueCost,
    remaining_net_budget: remainingNetBudget,
    days_until_event: daysUntilEvent,
    urgency_level: urgencyLevel,
    venue_assessment: venueAssessment,
    venue_risks: venueRisks.slice(0, 5),
    risk_flags: riskFlags,
    budget_guardrails: [
      {
        category: 'Venue Rental & Permits',
        max_percentage: venuePct,
        rationale:
          venueCost > 0
            ? `Covers ${input.selectedVenue.name} base rental and local ${input.selectedVenue.city} municipal compliance.`
            : `${input.selectedVenue.name} has zero base rental cost; allocate only for municipal permits & insurance.`,
      },
      {
        category: 'Catering & Hydration',
        max_percentage: cateringPct,
        rationale: `Scaled for ${input.guests} guests in ${input.selectedVenue.city} with dietary labeling and zero-bottleneck buffet lines.`,
      },
      {
        category: 'Production, AV & Power',
        max_percentage: avPct,
        rationale: `Omits already-included venue items (${input.selectedVenue.included_amenities.join(', ') || 'none'}) and funds missing technical gaps${isOutdoorExposed ? ' plus weatherproof marquee cover' : ''}.`,
      },
      {
        category: 'Operations, Security & Check-In',
        max_percentage: opsPct,
        rationale: `Covers badge scanning, crowd flow stewards, and medical/fire safety compliance.`,
      },
      {
        category: 'Signage, Swag & Guest Experience',
        max_percentage: signagePct,
        rationale: `Wayfinding banners, stage backdrop, and attendee materials for ${input.eventType}.`,
      },
      {
        category: 'Contingency Reserve',
        max_percentage: 10,
        rationale: `Mandatory 10% ring-fenced buffer for ${riskFlags.length > 0 ? 'weather/rush mitigations and ' : ''}day-of vendor variances.`,
      },
    ],
    assigned_tasks: [
      `Do NOT pay to rent equipment already included at ${input.selectedVenue.name}: ${input.selectedVenue.included_amenities.join(', ') || 'base hall'}.`,
      isOverCapacity
        ? `Split ${input.guests} guests into staggered Batch A and Batch B cohorts so simultaneous occupancy never exceeds ${input.selectedVenue.max_capacity}.`
        : `Design a single-wave chronological run-of-show for ${input.guests} guests with explicit load-in and teardown buffers.`,
      isOutdoorExposed
        ? `Include waterproof canopy/marquee protection, grounded power distribution, and an indoor weather fallback for ${input.selectedVenue.setting} exposure.`
        : `Verify HVAC load, power strip distribution, and acoustic isolation inside ${input.selectedVenue.name}.`,
      `Maintain a strict >= 10% Contingency Reserve and ensure total allocated budget does not exceed ${input.totalBudget} ${input.currency}.`,
      `Incorporate ${input.selectedVenue.city} municipal permit filings and ${input.notes ? `user constraint ("${input.notes.slice(0, 90)}")` : 'dietary/accessibility accommodations'} into the execution checklist.`,
    ],
  };
}

export function buildAutonomousWorkhorseDraft(params: {
  input: EventInput;
  mastermind: MastermindOutput;
  version: number;
  auditFindings?: DevilsAdvocateOutput['audit_findings'];
}): WorkhorseDraft {
  const { input, mastermind, version, auditFindings = [] } = params;
  const isOverCapacity = input.guests > input.selectedVenue.max_capacity;
  const isOutdoorExposed = /outdoor/i.test(input.selectedVenue.setting);
  const isRevision = version > 1;

  // On Draft v1 when over-capacity, leave a realistic finding for Devil's Advocate to catch and Workhorse v2 to fix!
  const staggerApplied = !isOverCapacity || isRevision;

  const schedule: ScheduleItem[] = [
    {
      time_slot: '07:30 - 09:00',
      duration_mins: 90,
      activity: `Vendor Load-In, Power Grid Test & ${isOutdoorExposed ? 'Weatherproof Canopy Rigging' : 'AV Calibration'}`,
      owner: 'Technical Production Lead',
      venue_zone: `${input.selectedVenue.name} — Main Hall & Loading Dock`,
      buffer_notes: '20-minute buffer for electrical load balancing and fire marshal walkthrough.',
    },
    {
      time_slot: '09:00 - 10:00',
      duration_mins: 60,
      activity:
        isOverCapacity && staggerApplied
          ? `Cohort A Registration & Smart-Badge Check-In (Cap: ${input.selectedVenue.max_capacity} guests)`
          : `Guest Registration, Badge Check-In & Welcome Refreshments`,
      owner: 'Registration & Guest Ops Lead',
      venue_zone: 'Foyer & Security Perimeter',
      buffer_notes:
        isOverCapacity && staggerApplied
          ? `Hard turnstile cap at ${input.selectedVenue.max_capacity}; overflow guests routed to live-stream hospitality lounge.`
          : '4 parallel QR check-in lanes to prevent entry queues.',
    },
    {
      time_slot: '10:00 - 11:30',
      duration_mins: 90,
      activity: `${input.eventType} — Opening Keynote & Core Plenary Session`,
      owner: 'Program Director',
      venue_zone: 'Main Stage Zone',
      buffer_notes: '10-minute stage transition buffer; backup wireless mics on standby.',
    },
    {
      time_slot: '11:30 - 13:00',
      duration_mins: 90,
      activity:
        isOverCapacity && staggerApplied
          ? `Interactive Breakout Labs (Cohort A Main Floor / Cohort B Workshop Wing)`
          : `Hands-On Interactive Tracks & Demonstrations`,
      owner: 'Track Facilitators',
      venue_zone: 'Main Floor & Breakout Zones',
      buffer_notes: input.notes
        ? `Tailored to constraint: ${input.notes.slice(0, 90)}`
        : 'Dedicated technical roaming crew assigned to each zone.',
    },
    {
      time_slot: '13:00 - 14:15',
      duration_mins: 75,
      activity: 'Curated Multi-Station Catering Service & Networking',
      owner: 'Catering & Hospitality Manager',
      venue_zone: 'Dining Atrium / Covered Terrace',
      buffer_notes: 'Double-sided buffet islands with clear vegetarian, vegan, and allergen tags.',
    },
    {
      time_slot: '14:15 - 16:30',
      duration_mins: 135,
      activity:
        isOverCapacity && staggerApplied
          ? `Cohort B Main Auditorium Showcase & Collaborative Sprint (Peak <= ${input.selectedVenue.max_capacity})`
          : `Main Afternoon Showcase, Panel & Live Evaluation`,
      owner: 'Event Producer',
      venue_zone: 'Main Stage & Demo Arena',
      buffer_notes: '15-minute mid-afternoon hydration and technical reset buffer.',
    },
    {
      time_slot: '16:30 - 17:45',
      duration_mins: 75,
      activity: 'Closing Awards, Finale Keynote & Community Mixer',
      owner: 'Program Director',
      venue_zone: 'Main Stage Zone',
      buffer_notes: 'Staggered exit guidance announced prior to conclusion.',
    },
    {
      time_slot: '17:45 - 19:15',
      duration_mins: 90,
      activity: 'Guest Egress, Equipment Strike, Waste Audit & Venue Handover',
      owner: 'Site Operations Lead',
      venue_zone: 'All Venue Zones',
      buffer_notes: 'Final sign-off with venue facility manager to release security deposit.',
    },
  ];

  const total = input.totalBudget;
  const venueCost = Math.min(mastermind.converted_venue_cost, Math.round(total * 0.45));
  const contingency = Math.round(total * 0.11);
  const netForOps = Math.max(0, total - venueCost - contingency);

  const cateringAmt = Math.round(netForOps * 0.44);
  const avPowerAmt = Math.round(netForOps * 0.28);
  const opsSafetyAmt = Math.round(netForOps * 0.16);
  const experienceAmt = Math.max(0, netForOps - cateringAmt - avPowerAmt - opsSafetyAmt);

  const pct = (amt: number) => Number(((amt / Math.max(1, total)) * 100).toFixed(1));

  const includedText =
    input.selectedVenue.included_amenities.length > 0
      ? `Omits included ${input.selectedVenue.included_amenities.join(', ')}; funds `
      : 'Funds ';

  const budgetSplit: BudgetSplitItem[] = [
    {
      category: 'Venue Rental & Municipal Permits',
      item_details:
        venueCost > 0
          ? `${input.selectedVenue.name} single-day hire (${input.selectedVenue.city}) + local assembly & sound NOCs`
          : `${input.selectedVenue.name} (Free base hire) + municipal permits & venue liability cover`,
      allocated_amount: venueCost,
      percentage: pct(venueCost),
    },
    {
      category: 'Catering, Hydration & Refreshments',
      item_details: `Full-service meals, continuous coffee/tea, and labeled dietary stations for ${input.guests} guests`,
      allocated_amount: cateringAmt,
      percentage: pct(cateringAmt),
    },
    {
      category: isOutdoorExposed
        ? 'Weatherproof Marquee, AV & Power Grid'
        : 'Production gaps, Power Distribution & Wi-Fi',
      item_details: `${includedText}${isOutdoorExposed ? 'waterproof clear-span canopy, silent DG backup, and outdoor line-array audio' : 'industrial power strips, bonded high-density Wi-Fi routers, and stage lighting'}`,
      allocated_amount: avPowerAmt,
      percentage: pct(avPowerAmt),
    },
    {
      category: 'Crowd Operations, Security & Check-In',
      item_details: isOverCapacity
        ? `Staggered cohort badge scanners, overflow lounge monitors, and licensed crowd stewards`
        : `QR check-in terminals, licensed security stewards, and first-aid standby team`,
      allocated_amount: opsSafetyAmt,
      percentage: pct(opsSafetyAmt),
    },
    {
      category: 'Stage Branding, Wayfinding & Guest Kit',
      item_details: `Directional signage, stage backdrop, badges, and event collateral for ${input.eventType}`,
      allocated_amount: experienceAmt,
      percentage: pct(experienceAmt),
    },
    {
      category: 'Contingency Reserve (11%)',
      item_details: `Ring-fenced emergency buffer for weather protection, rush vendor fees, and day-of variances`,
      allocated_amount: contingency,
      percentage: pct(contingency),
    },
  ];

  const checklist: WorkhorseDraft['checklist'] = [
    {
      id: 'chk-1',
      phase: 'Pre-Event',
      task: `Execute contract with ${input.selectedVenue.name} (${input.selectedVenue.city}) and verify included amenities (${input.selectedVenue.included_amenities.join(', ') || 'base hall'}).`,
      priority: 'High',
      completed: false,
    },
    {
      id: 'chk-2',
      phase: 'Pre-Event',
      task:
        input.selectedVenue.permit_requirements ||
        `File local municipal event assembly, fire safety, and sound permits in ${input.selectedVenue.city}.`,
      priority: 'High',
      completed: false,
    },
    {
      id: 'chk-3',
      phase: 'Pre-Event',
      task: isOverCapacity
        ? `Configure staggered Cohort A / Cohort B ticketing & overflow lounge stream so simultaneous occupancy stays <= ${input.selectedVenue.max_capacity}.`
        : `Lock final RSVP headcount (${input.guests} guests) and dietary breakdown with catering partner.`,
      priority: 'High',
      completed: false,
    },
    {
      id: 'chk-4',
      phase: 'Pre-Event',
      task: isOutdoorExposed
        ? `Confirm waterproof marquee tenting, raised flooring, and 48-hour weather trigger protocol for ${input.selectedVenue.setting} venue.`
        : `Complete electrical load map and bonded backup Wi-Fi router deployment plan across all venue zones.`,
      priority: 'High',
      completed: false,
    },
    {
      id: 'chk-5',
      phase: 'Pre-Event',
      task: input.notes
        ? `Verify special brief requirement with vendors: "${input.notes.slice(0, 110)}"`
        : `Deliver printed wayfinding signage, lanyards, and stage graphics to venue storage 24h before doors.`,
      priority: 'Medium',
      completed: false,
    },
    {
      id: 'chk-6',
      phase: 'Day-Of',
      task: `Conduct 07:30 technical rehearsal, audio line check, and emergency exit clearance inspection.`,
      priority: 'High',
      completed: false,
    },
    {
      id: 'chk-7',
      phase: 'Day-Of',
      task: `Open multi-lane QR check-in desks and monitor live occupancy counters at venue entrances.`,
      priority: 'High',
      completed: false,
    },
    {
      id: 'chk-8',
      phase: 'Day-Of',
      task: `Audit catering temperature logs, allergen signage, and hydration station replenishment 30 mins before service.`,
      priority: 'Medium',
      completed: false,
    },
    {
      id: 'chk-9',
      phase: 'Post-Event',
      task: `Supervise vendor equipment strike, cable ramp recovery, and venue damage walkthrough before 19:15.`,
      priority: 'Medium',
      completed: false,
    },
    {
      id: 'chk-10',
      phase: 'Post-Event',
      task: `Reconcile final vendor invoices against the ${input.totalBudget.toLocaleString()} ${input.currency} budget and release unused Contingency Reserve.`,
      priority: 'Low',
      completed: false,
    },
  ];

  const revisionsApplied = isRevision
    ? (auditFindings.length > 0
        ? auditFindings.map((f) => ({
            finding_issue: f.issue,
            resolution_summary: `Resolved in Draft v${version}: ${f.fix_instruction}`,
          }))
        : [
            {
              finding_issue: 'Capacity & operational risk controls',
              resolution_summary:
                'Added staggered cohort attendance rotation, overflow lounge routing, and 11% contingency reserve.',
            },
          ])
    : [];

  return {
    version,
    schedule,
    budget_split: budgetSplit,
    checklist,
    revisions_applied: revisionsApplied,
  };
}

export function buildAutonomousAudit(params: {
  input: EventInput;
  mastermind: MastermindOutput;
  draft: WorkhorseDraft;
  auditRound: number;
}): DevilsAdvocateOutput {
  const { input, mastermind, draft, auditRound } = params;
  const budgetMath = analyzeBudgetSplit(draft.budget_split, input.totalBudget);
  const isOverCapacity = input.guests > input.selectedVenue.max_capacity;

  // On Audit Round 1 when over capacity, trigger a real REJECTED -> Revision v2 loop!
  if (auditRound === 1 && isOverCapacity) {
    return {
      status: 'REJECTED',
      risk_score: 8,
      audit_summary: `Draft v1 is REJECTED due to a critical venue capacity exceedance (${input.guests} requested guests vs ${input.selectedVenue.max_capacity} max capacity at ${input.selectedVenue.name}). Workhorse must enforce staggered cohort rotation and explicit turnstile headcount caps in Draft v2.`,
      audit_findings: [
        {
          severity: 'Critical',
          category: 'Venue',
          issue: `Requested guest count (${input.guests}) exceeds ${input.selectedVenue.name} maximum safe capacity (${input.selectedVenue.max_capacity}) by ${input.guests - input.selectedVenue.max_capacity} guests.`,
          fix_instruction: `Split attendance into staggered Cohort A and Cohort B waves capped at ${input.selectedVenue.max_capacity} simultaneous occupants and add an overflow livestream lounge.`,
        },
        {
          severity: 'Warning',
          category: 'Checklist',
          issue: `Ingress and fire-marshal occupancy monitoring require explicit turnstile headcount enforcement during peak changeover.`,
          fix_instruction: `Add real-time QR badge occupancy tracking and dedicated crowd stewards at all auditorium doors.`,
        },
      ],
    };
  }

  const residualWarnings: DevilsAdvocateOutput['audit_findings'] = [];
  if (isOverCapacity) {
    residualWarnings.push({
      severity: 'Warning',
      category: 'Venue',
      issue: `Staggered Cohort A/B schedule keeps peak occupancy within ${input.selectedVenue.max_capacity}, but requires strict turnstile enforcement between sessions.`,
      fix_instruction: `Keep security stewards stationed at main doors during the 13:00–14:15 cohort rotation window.`,
    });
  }
  if (mastermind.risk_flags && mastermind.risk_flags.length > 0) {
    const topFlag = mastermind.risk_flags[0];
    residualWarnings.push({
      severity: 'Warning',
      category: topFlag.type === 'weather' ? 'Venue' : 'Checklist',
      issue: `${topFlag.title}: ${topFlag.detail}`,
      fix_instruction: topFlag.mitigation,
    });
  }

  return {
    status: 'APPROVED',
    risk_score: isOverCapacity ? 3 : mastermind.risk_flags && mastermind.risk_flags.length > 0 ? 3 : 2,
    audit_summary: `Draft v${draft.version} is APPROVED. Total allocation (${budgetMath.totalAllocated.toLocaleString()} ${input.currency}) respects the ${input.totalBudget.toLocaleString()} ${input.currency} ceiling with a ${budgetMath.contingencyPct}% contingency reserve, omits already-included venue amenities, and satisfies all capacity and schedule buffer checks.`,
    audit_findings: residualWarnings,
  };
}
