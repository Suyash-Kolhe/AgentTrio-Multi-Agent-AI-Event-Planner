import { GoogleGenAI, Type, type Schema } from '@google/genai';
import type {
  AuditRoundRecord,
  BudgetSplitItem,
  CityDiscoveryIntel,
  DevilsAdvocateOutput,
  EventInput,
  EventRiskFlag,
  MastermindOutput,
  ScheduleItem,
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
import { evaluateEventRiskFlags } from '../utils/riskFlags';
import {
  buildAutonomousAudit,
  buildAutonomousCityVenues,
  buildAutonomousMastermind,
  buildAutonomousWorkhorseDraft,
} from '../utils/autonomousAgentEngine';

function shouldUseAutonomousFallback(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? '');
  if (/Operation cancelled by user|AbortError/i.test(msg)) {
    return false;
  }
  return /GEMINI_API_KEY|Missing Gemini API key|API_KEY|not configured|429|500|503|404|RESOURCE_EXHAUSTED|exceeded your current quota|Failed to fetch|NetworkError|Load failed/i.test(
    msg
  );
}

async function pauseForStepPacing(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    throw new Error('Operation cancelled by user.');
  }
  await new Promise((resolve) => setTimeout(resolve, ms));
  if (signal?.aborted) {
    throw new Error('Operation cancelled by user.');
  }
}

declare global {
  interface Window {
    aistudio?: {
      hasSelectedApiKey?: () => Promise<boolean>;
      openSelectKey?: () => Promise<void>;
    };
  }
}

const PRIMARY_MODEL = 'gemini-2.5-flash';
const FALLBACK_MODELS = ['gemini-2.5-flash', 'gemini-3.1-flash-lite', 'gemini-4-hydrogen'] as const;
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

function resolveClientApiKey(): string {
  const fromProcessApiKey =
    typeof process !== 'undefined' && process.env?.API_KEY ? process.env.API_KEY.trim() : '';
  if (fromProcessApiKey) return fromProcessApiKey;

  const fromProcessGeminiKey =
    typeof process !== 'undefined' && process.env?.GEMINI_API_KEY
      ? process.env.GEMINI_API_KEY.trim()
      : '';
  if (fromProcessGeminiKey) return fromProcessGeminiKey;

  const fromViteEnv = (
    (import.meta.env.VITE_GEMINI_API_KEY as string | undefined) ||
    (import.meta.env.VITE_API_KEY as string | undefined) ||
    ''
  ).trim();
  return fromViteEnv;
}

async function getGenAIClient(): Promise<GoogleGenAI> {
  let apiKey = resolveClientApiKey();

  if (!apiKey && typeof window !== 'undefined' && window.aistudio?.openSelectKey) {
    try {
      const hasKey = (await window.aistudio.hasSelectedApiKey?.()) ?? false;
      if (!hasKey) {
        await window.aistudio.openSelectKey();
      }
      apiKey = resolveClientApiKey();
    } catch {
      // Continue and validate apiKey below
    }
  }

  if (!apiKey) {
    throw new Error(
      'Missing Gemini API key (process.env.API_KEY). Configure GEMINI_API_KEY or API_KEY in your environment variables.'
    );
  }

  return new GoogleGenAI({ apiKey });
}

function cleanJsonText(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('```')) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();
  }
  return trimmed;
}

async function generateViaServerProxy<T>(params: {
  systemInstruction: string;
  prompt: string;
  responseSchema: Schema;
  signal?: AbortSignal;
}): Promise<T> {
  const response = await fetch('/api/gemini/structured', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: params.systemInstruction,
      prompt: params.prompt,
      responseSchema: params.responseSchema,
    }),
    signal: params.signal,
  });

  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const errMsg =
      typeof body?.error === 'string'
        ? body.error
        : `Gemini generation failed with status ${response.status}.`;
    throw new Error(errMsg);
  }
  return body.data as T;
}

let useServerProxy = false;

async function generateStructuredJson<T>(params: {
  systemInstruction: string;
  prompt: string;
  responseSchema: Schema;
  signal?: AbortSignal;
}): Promise<T> {
  if (params.signal?.aborted) {
    throw new Error('Operation cancelled by user.');
  }

  if (useServerProxy) {
    return generateViaServerProxy<T>(params);
  }

  let lastError: unknown;

  try {
    const ai = await getGenAIClient();

    for (const model of FALLBACK_MODELS) {
      for (let attempt = 0; attempt < 2; attempt++) {
        if (params.signal?.aborted) {
          throw new Error('Operation cancelled by user.');
        }

        try {
          const response = await ai.models.generateContent({
            model: model || PRIMARY_MODEL,
            contents: params.prompt,
            config: {
              systemInstruction: params.systemInstruction,
              responseMimeType: 'application/json',
              responseSchema: params.responseSchema,
            },
          });

          const rawText = cleanJsonText(response.text ?? '');
          if (!rawText) {
            throw new Error(`Model (${model}) returned an empty structured response.`);
          }
          return JSON.parse(rawText) as T;
        } catch (error) {
          lastError = error;
          const message = error instanceof Error ? error.message : String(error);

          // If browser direct fetch failed due to network/proxy TLS interception, break out to server proxy
          if (/Failed to fetch|NetworkError|Load failed/i.test(message)) {
            throw error;
          }

          // If this model is unavailable on the key (404 / no longer available) or out of quota (429),
          // switch immediately to the next fallback model.
          const shouldSwitchModel =
            /404|NOT_FOUND|no longer available|not found|exceeded your current quota|RESOURCE_EXHAUSTED/i.test(
              message
            );
          if (shouldSwitchModel) {
            break;
          }

          const isTransient =
            /429|500|502|503|504|UNAVAILABLE|DEADLINE_EXCEEDED/i.test(message);
          if (!isTransient || attempt === 1) {
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 400 * Math.pow(2, attempt)));
        }
      }
    }
  } catch (clientErr) {
    lastError = clientErr;
    const msg = clientErr instanceof Error ? clientErr.message : String(clientErr);
    if (
      /Failed to fetch|NetworkError|Load failed|Missing Gemini API key/i.test(msg)
    ) {
      try {
        const result = await generateViaServerProxy<T>(params);
        useServerProxy = true;
        return result;
      } catch (proxyErr) {
        lastError = proxyErr;
      }
    }
  }

  if (lastError instanceof Error) {
    throw lastError;
  }
  throw new Error(String(lastError ?? 'Failed to generate structured response from Gemini.'));
}

// ============================================================================
// Structured JSON Response Schemas (using Type from @google/genai)
// ============================================================================

const discoverVenuesSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    city_catering_per_plate_usd: {
      type: Type.NUMBER,
      description: 'Typical local per-guest event catering estimate in USD.',
    },
    city_catering_notes: {
      type: Type.STRING,
      description: 'Concise 1-sentence summary of local catering per-plate pricing in this city.',
    },
    regional_permits: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        '2 to 3 specific municipal event permits, sound/noise NOCs, or safety approvals required in this city.',
    },
    venues: {
      type: Type.ARRAY,
      description: 'Exactly 5 real, well-known event venues located in the requested city.',
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING, description: 'Real venue name and specific hall or room.' },
          city: { type: Type.STRING },
          country: { type: Type.STRING },
          region: {
            type: Type.STRING,
            description:
              'One of: India & South Asia, Asia-Pacific, North America, Europe, Middle East, Latin America & Africa',
          },
          setting: {
            type: Type.STRING,
            description: 'One of: Indoor, Outdoor, Semi-Outdoor, Indoor/Outdoor',
          },
          max_capacity: {
            type: Type.INTEGER,
            description: 'Verified realistic maximum guest capacity.',
          },
          estimated_rental_cost_usd: {
            type: Type.NUMBER,
            description: 'Realistic approximate single-day rental cost in USD.',
          },
          catering_per_plate_usd: {
            type: Type.NUMBER,
            description: 'Realistic local per-plate catering estimate in USD for events at this venue.',
          },
          permit_requirements: {
            type: Type.STRING,
            description: 'Concise 1-line local permit or compliance note for hosting events at this venue.',
          },
          included_amenities: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: '3 to 4 realistic amenities included with this venue.',
          },
        },
        required: [
          'name',
          'city',
          'country',
          'region',
          'setting',
          'max_capacity',
          'estimated_rental_cost_usd',
          'catering_per_plate_usd',
          'permit_requirements',
          'included_amenities',
        ],
      },
    },
  },
  required: ['city_catering_per_plate_usd', 'city_catering_notes', 'regional_permits', 'venues'],
};

const mastermindSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    per_guest_budget: { type: Type.NUMBER },
    converted_venue_cost: { type: Type.NUMBER },
    remaining_net_budget: { type: Type.NUMBER },
    days_until_event: { type: Type.INTEGER },
    urgency_level: {
      type: Type.STRING,
      description: 'One of: Critical, High, Moderate, Comfortable',
    },
    venue_assessment: {
      type: Type.STRING,
      description:
        'Concise 2-3 sentence strategic assessment of venue fit, capacity, seasonal weather, lead time, and regional logistics.',
    },
    venue_risks: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '3 to 5 specific location, weather, permit, capacity, lead-time, or equipment risks.',
    },
    risk_flags: {
      type: Type.ARRAY,
      description:
        'Structured weather and lead-time risk flags evaluated from Event Date vs Venue Indoor/Outdoor setting, city region, and <14-day booking window.',
      items: {
        type: Type.OBJECT,
        properties: {
          type: { type: Type.STRING, description: 'Strictly weather or lead_time' },
          severity: { type: Type.STRING, description: 'Strictly Critical or Warning' },
          title: { type: Type.STRING },
          detail: { type: Type.STRING },
          mitigation: { type: Type.STRING },
          season: { type: Type.STRING },
        },
        required: ['type', 'severity', 'title', 'detail', 'mitigation'],
      },
    },
    budget_guardrails: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          category: { type: Type.STRING },
          max_percentage: { type: Type.NUMBER },
          rationale: { type: Type.STRING },
        },
        required: ['category', 'max_percentage', 'rationale'],
      },
    },
    assigned_tasks: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '5 to 7 concrete execution instructions for the Workhorse Agent.',
    },
  },
  required: [
    'per_guest_budget',
    'converted_venue_cost',
    'remaining_net_budget',
    'days_until_event',
    'urgency_level',
    'venue_assessment',
    'venue_risks',
    'risk_flags',
    'budget_guardrails',
    'assigned_tasks',
  ],
};

const workhorseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    schedule: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          time_slot: { type: Type.STRING, description: 'e.g. 08:00 - 09:00' },
          duration_mins: { type: Type.INTEGER },
          activity: { type: Type.STRING },
          owner: { type: Type.STRING },
          venue_zone: { type: Type.STRING },
          buffer_notes: { type: Type.STRING },
        },
        required: ['time_slot', 'duration_mins', 'activity', 'owner', 'venue_zone', 'buffer_notes'],
      },
    },
    budget_split: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          category: { type: Type.STRING },
          item_details: { type: Type.STRING },
          allocated_amount: { type: Type.NUMBER },
          percentage: { type: Type.NUMBER },
        },
        required: ['category', 'item_details', 'allocated_amount', 'percentage'],
      },
    },
    checklist: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          phase: { type: Type.STRING, description: 'One of: Pre-Event, Day-Of, Post-Event' },
          task: { type: Type.STRING },
          priority: { type: Type.STRING, description: 'One of: High, Medium, Low' },
        },
        required: ['id', 'phase', 'task', 'priority'],
      },
    },
    revisions_applied: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          finding_issue: { type: Type.STRING },
          resolution_summary: { type: Type.STRING },
        },
        required: ['finding_issue', 'resolution_summary'],
      },
    },
  },
  required: ['schedule', 'budget_split', 'checklist', 'revisions_applied'],
};

const devilsAdvocateSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    status: {
      type: Type.STRING,
      description: 'Strictly APPROVED or REJECTED',
    },
    risk_score: {
      type: Type.INTEGER,
      description: 'Integer risk score from 1 (lowest risk) to 10 (highest risk)',
    },
    audit_summary: {
      type: Type.STRING,
      description: 'Concise 2-sentence executive audit verdict.',
    },
    audit_findings: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          severity: { type: Type.STRING, description: 'Strictly Critical or Warning' },
          category: { type: Type.STRING, description: 'Strictly Venue, Budget, Schedule, or Checklist' },
          issue: { type: Type.STRING },
          fix_instruction: { type: Type.STRING },
        },
        required: ['severity', 'category', 'issue', 'fix_instruction'],
      },
    },
  },
  required: ['status', 'risk_score', 'audit_summary', 'audit_findings'],
};

// ============================================================================
// Live Global City Venue Discovery (Client-Side @google/genai)
// ============================================================================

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

  let data: {
    city_catering_per_plate_usd: number;
    city_catering_notes: string;
    regional_permits: string[];
    venues: Array<{
      name: string;
      city: string;
      country: string;
      region: string;
      setting: string;
      max_capacity: number;
      estimated_rental_cost_usd: number;
      catering_per_plate_usd: number;
      permit_requirements: string;
      included_amenities: string[];
    }>;
  };

  try {
    data = await generateStructuredJson({
      systemInstruction:
        'You are a global event venue scout. Return 5 real, reputable event venues in the requested city with realistic maximum guest capacities, approximate single-day rental rates in USD, local event catering per-plate pricing in USD, included amenities, and regional municipal event permit requirements.',
      prompt: `Return real event venues and local planning benchmarks for "${trimmed}":
1. 5 real, reputable event venues in "${trimmed}" (mix of workshop spaces, hotel ballrooms, convention halls, and outdoor/semi-outdoor pavilions where available) with realistic guest capacities, approximate daily rental cost in USD, local per-plate catering estimate in USD, and venue/local permit notes.
2. City-level median event catering per-plate cost in USD (city_catering_per_plate_usd) and a 1-sentence local catering pricing summary (city_catering_notes).
3. 2 to 3 concrete regional event permit requirements in "${trimmed}" (regional_permits).
Return strictly valid JSON matching the schema.`,
      responseSchema: discoverVenuesSchema,
      signal,
    });
  } catch (error) {
    if (shouldUseAutonomousFallback(error)) {
      await pauseForStepPacing(450, signal);
      return buildAutonomousCityVenues(trimmed);
    }
    throw error;
  }

  const validRegions = new Set<Venue['region']>([
    'India & South Asia',
    'Asia-Pacific',
    'North America',
    'Europe',
    'Middle East',
    'Latin America & Africa',
  ]);
  const validSettings = new Set<Venue['setting']>([
    'Indoor',
    'Outdoor',
    'Semi-Outdoor',
    'Indoor/Outdoor',
  ]);

  const cityCateringUsd = Math.max(5, Math.round(Number(data.city_catering_per_plate_usd) || 28));
  const regionalPermits = Array.isArray(data.regional_permits)
    ? data.regional_permits
        .map((p) => String(p).trim())
        .filter(Boolean)
        .slice(0, 4)
    : [];

  const venues: Venue[] = (data.venues ?? []).slice(0, 5).map((v, idx) => ({
    id: `ai-${trimmed.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now()}-${idx}`,
    name: v.name,
    city: v.city || trimmed,
    country: v.country || 'International',
    region: validRegions.has(v.region as Venue['region'])
      ? (v.region as Venue['region'])
      : 'Global Urban',
    setting: validSettings.has(v.setting as Venue['setting'])
      ? (v.setting as Venue['setting'])
      : 'Indoor',
    max_capacity: Math.max(20, Math.round(Number(v.max_capacity) || 200)),
    estimated_rental_cost_usd: Math.max(0, Math.round(Number(v.estimated_rental_cost_usd) || 500)),
    catering_per_plate_usd: Math.max(
      5,
      Math.round(Number(v.catering_per_plate_usd) || cityCateringUsd)
    ),
    permit_requirements:
      typeof v.permit_requirements === 'string' && v.permit_requirements.trim()
        ? v.permit_requirements.trim().slice(0, 220)
        : regionalPermits[0] || undefined,
    included_amenities:
      Array.isArray(v.included_amenities) && v.included_amenities.length > 0
        ? v.included_amenities.slice(0, 4)
        : ['Standard Seating', 'Wi-Fi'],
    source: 'ai-discovered' as const,
  }));

  const cityIntel: CityDiscoveryIntel = {
    city: venues[0]?.city || trimmed,
    catering_per_plate_usd: cityCateringUsd,
    catering_notes:
      typeof data.city_catering_notes === 'string' && data.city_catering_notes.trim()
        ? data.city_catering_notes.trim()
        : `Typical local event catering in ${trimmed} averages ~$${cityCateringUsd} USD per guest.`,
    regional_permits:
      regionalPermits.length > 0
        ? regionalPermits
        : [`Verify municipal assembly and amplified sound permits in ${trimmed}.`],
  };

  return { venues, cityIntel };
}

// ============================================================================
// Sequential Multi-Agent Pipeline (Mastermind -> Workhorse -> Devil's Advocate)
// ============================================================================

async function executeMastermindAgent(
  input: EventInput,
  convertedVenueCost: number,
  daysUntilEvent: number,
  signal?: AbortSignal
): Promise<MastermindOutput> {
  const remainingNetBudget = input.totalBudget - convertedVenueCost;
  const perGuestBudget = Math.round(input.totalBudget / Math.max(1, input.guests));

  const deterministicRiskFlags = evaluateEventRiskFlags({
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

  const venueMarketIntelLines = [
    input.selectedVenue.catering_per_plate_usd
      ? `- Local Catering Benchmark: ~$${input.selectedVenue.catering_per_plate_usd} USD/plate`
      : null,
    input.selectedVenue.permit_requirements
      ? `- Regional Permit Requirement: ${input.selectedVenue.permit_requirements}`
      : null,
  ]
    .filter(Boolean)
    .join('\n');

  const prompt = `
Analyze this event brief as the MASTERMIND AGENT (Chief Strategist & Risk Planner).

EVENT BRIEF:
- Event Type: ${input.eventType}
- Event Date: ${input.eventDate} (${daysUntilEvent} days from today)
- Total Budget: ${input.totalBudget} ${input.currency}
- Guest Count: ${input.guests}
- Computed Per-Guest Budget: ${perGuestBudget} ${input.currency}
- Optional Notes / Constraints: ${input.notes || 'None provided'}

SELECTED VENUE:
- Name: ${input.selectedVenue.name}
- Location: ${input.selectedVenue.city}, ${input.selectedVenue.country} (${input.selectedVenue.region})
- Setting: ${input.selectedVenue.setting}
- Max Capacity: ${input.selectedVenue.max_capacity} guests (User requested ${input.guests} guests; ${input.guests > input.selectedVenue.max_capacity ? `OVER CAPACITY BY ${input.guests - input.selectedVenue.max_capacity} GUESTS` : 'Within capacity'})
- Estimated Rental Cost: $${input.selectedVenue.estimated_rental_cost_usd} USD (~${convertedVenueCost} ${input.currency})
- Remaining Net Budget after Venue Rental: ${remainingNetBudget} ${input.currency}
- Included Amenities: ${input.selectedVenue.included_amenities.join(', ') || 'None specified'}
${venueMarketIntelLines}

AUTOMATIC WEATHER & LEAD-TIME RISK SIGNALS DETECTED:
${deterministicRiskFlags.length > 0 ? JSON.stringify(deterministicRiskFlags, null, 2) : 'None triggered (Indoor venue and >= 14 days lead time).'}

REQUIREMENTS:
1. Keep numeric calculations strictly aligned with ${input.currency}: per_guest_budget=${perGuestBudget}, converted_venue_cost=${convertedVenueCost}, remaining_net_budget=${remainingNetBudget}, days_until_event=${daysUntilEvent}.
2. Determine urgency_level ("Critical" if <=7 days, "High" if <14 days or <=21 days, "Moderate" if <=45 days, "Comfortable" if >45 days).
3. WEATHER & LEAD-TIME CHECK: Check Event Date (${input.eventDate}) against Venue Setting (${input.selectedVenue.setting}) and city/region (${input.selectedVenue.city}, ${input.selectedVenue.region}):
   - If the venue is Outdoor, Semi-Outdoor, or Indoor/Outdoor, explicitly flag seasonal monsoon, winter cold/snow, typhoon, or extreme heat risks in risk_flags (type: "weather") with concrete mitigations (waterproof tents/marquees, heaters, indoor backup hall).
   - If days_until_event < 14, explicitly flag a tight booking lead-time risk in risk_flags (type: "lead_time") with rapid vendor/permit lock mitigations.
   - Preserve and enrich every detected risk signal above inside risk_flags.
4. Provide budget_guardrails (5-6 categories summing to ~100%) including a mandatory 10% "Contingency Reserve" (incorporating weather shelter/heating or rush fees if flagged, and local catering benchmarks if provided).
5. Provide concrete assigned_tasks for the Workhorse Agent. Remind Workhorse NOT to rent equipment already listed in included_amenities and TO account for missing essentials, weather contingencies, and regional permits.
`;

  let result: {
    per_guest_budget: number;
    converted_venue_cost: number;
    remaining_net_budget: number;
    days_until_event: number;
    urgency_level: 'Critical' | 'High' | 'Moderate' | 'Comfortable';
    venue_assessment: string;
    venue_risks: string[];
    risk_flags?: Array<{
      type: string;
      severity: string;
      title: string;
      detail: string;
      mitigation: string;
      season?: string;
    }>;
    budget_guardrails: Array<{ category: string; max_percentage: number; rationale: string }>;
    assigned_tasks: string[];
  };

  try {
    result = await generateStructuredJson({
      systemInstruction:
        'You are the Mastermind Agent in AgentTrio, a senior global event strategist. Produce sharp, realistic, venue-aware strategic guardrails and weather/lead-time risk flags in strict JSON.',
      prompt,
      responseSchema: mastermindSchema,
      signal,
    });
  } catch (error) {
    if (shouldUseAutonomousFallback(error)) {
      await pauseForStepPacing(650, signal);
      return buildAutonomousMastermind(input, convertedVenueCost, daysUntilEvent);
    }
    throw error;
  }

  const aiFlags: EventRiskFlag[] = Array.isArray(result.risk_flags)
    ? result.risk_flags
        .filter((f) => f && typeof f.title === 'string' && f.title.trim())
        .map((f, idx) => ({
          id: `ai-flag-${idx}-${f.type === 'lead_time' ? 'lead' : 'weather'}`,
          type: f.type === 'lead_time' ? ('lead_time' as const) : ('weather' as const),
          severity: f.severity === 'Critical' ? ('Critical' as const) : ('Warning' as const),
          title: f.title.trim(),
          detail: String(f.detail ?? '').trim(),
          mitigation: String(f.mitigation ?? '').trim(),
          season: typeof f.season === 'string' && f.season.trim() ? f.season.trim() : undefined,
        }))
    : [];

  const mergedFlags: EventRiskFlag[] = [...aiFlags];
  for (const det of deterministicRiskFlags) {
    const existingIdx = mergedFlags.findIndex((f) => f.type === det.type);
    if (existingIdx === -1) {
      mergedFlags.push(det);
    } else if (det.severity === 'Critical' && mergedFlags[existingIdx].severity !== 'Critical') {
      mergedFlags[existingIdx] = {
        ...mergedFlags[existingIdx],
        severity: 'Critical',
      };
    }
  }

  return {
    ...result,
    risk_flags: mergedFlags,
  };
}

async function executeWorkhorseAgent(params: {
  input: EventInput;
  mastermind: MastermindOutput;
  version: number;
  previousDraft?: WorkhorseDraft;
  auditFindings?: DevilsAdvocateOutput['audit_findings'];
  signal?: AbortSignal;
}): Promise<WorkhorseDraft> {
  const { input, mastermind, version, previousDraft, auditFindings = [], signal } = params;
  const isRevision = version > 1 && Boolean(previousDraft) && auditFindings.length > 0;

  const prompt = isRevision
    ? `
You are the WORKHORSE AGENT producing REVISED DRAFT v${version} to fix EVERY issue flagged by the Devil's Advocate Agent while preserving valid items.

EVENT BRIEF:
- Event Type: ${input.eventType} | Date: ${input.eventDate} | Guests: ${input.guests} | Total Budget: ${input.totalBudget} ${input.currency}
- Notes: ${input.notes || 'None'}
- Venue: ${input.selectedVenue.name} (${input.selectedVenue.city}, ${input.selectedVenue.country}) | Setting: ${input.selectedVenue.setting} | Max Capacity: ${input.selectedVenue.max_capacity} | Rental: ~${mastermind.converted_venue_cost ?? 0} ${input.currency}
- Included Amenities (DO NOT pay to rent these): ${input.selectedVenue.included_amenities.join(', ')}

DEVIL'S ADVOCATE FINDINGS TO FIX (MANDATORY):
${JSON.stringify(auditFindings, null, 2)}

PREVIOUS DRAFT (v${version - 1}):
${JSON.stringify(previousDraft, null, 2)}

CRITICAL REVISION RULES:
1. Fix EVERY Critical and Warning finding thoroughly.
2. Total sum of budget_split.allocated_amount MUST be <= ${input.totalBudget} ${input.currency} (strict math check!), MUST include Venue Rental (${mastermind.converted_venue_cost ?? 0} ${input.currency}), and MUST include a "Contingency Reserve" item that is at least 10% (or at least 6% if budget is severely constrained).
3. If guests (${input.guests}) exceed venue max_capacity (${input.selectedVenue.max_capacity}), explicitly redesign the schedule into staggered attendance batches (e.g., Batch A Morning & Batch B Afternoon so peak simultaneous occupancy never exceeds ${input.selectedVenue.max_capacity}) OR allocate an overflow room/livestream lounge, and add capacity control tasks to the checklist.
4. Ensure schedule has zero overlapping time slots, includes explicit Pre-Event Setup and Post-Event Teardown buffers, and uses realistic local timing for ${input.selectedVenue.city}.
5. Populate revisions_applied with one entry per resolved finding explaining the exact concrete fix implemented in v${version}.
6. Ensure checklist has 10-14 actionable items across Pre-Event, Day-Of, and Post-Event with unique IDs (chk-1, chk-2, ...).
`
    : `
You are the WORKHORSE AGENT producing DRAFT v1 of the complete operational event plan based on the Mastermind Agent's strategic guardrails.

EVENT BRIEF:
- Event Type: ${input.eventType} | Date: ${input.eventDate} | Guests: ${input.guests} | Total Budget: ${input.totalBudget} ${input.currency}
- Notes: ${input.notes || 'None'}
- Selected Venue: ${input.selectedVenue.name} (${input.selectedVenue.city}, ${input.selectedVenue.country})
- Venue Setting: ${input.selectedVenue.setting} | Max Capacity: ${input.selectedVenue.max_capacity}
- Estimated Venue Rental in ${input.currency}: ${mastermind.converted_venue_cost ?? 0}
- Included Amenities (DO NOT charge rental for these): ${input.selectedVenue.included_amenities.join(', ')}

MASTERMIND STRATEGIC BRIEF:
${JSON.stringify(mastermind, null, 2)}

REQUIREMENTS:
1. schedule: 7 to 10 chronological, non-overlapping time blocks (format "HH:MM - HH:MM") including Venue Setup / Load-in and Post-Event Teardown buffers, tailored to ${input.selectedVenue.name} and local etiquette in ${input.selectedVenue.city}.
2. budget_split: 6 to 8 itemized categories in ${input.currency}. MUST include "Venue Rental" (${mastermind.converted_venue_cost ?? 0} ${input.currency}), MUST omit equipment already listed in included_amenities, MUST budget for missing essentials required by the event/venue, MUST include a "Contingency Reserve" line item, and total allocated_amount must respect the Total Budget of ${input.totalBudget} ${input.currency}. Percentages must accurately reflect share of Total Budget.
3. checklist: 10 to 14 concrete tasks split across "Pre-Event", "Day-Of", and "Post-Event" with unique IDs ("chk-1", "chk-2", ...) and priorities ("High", "Medium", "Low").
4. revisions_applied: return an empty array [] for Draft v1.
`;

  let result: {
    schedule: ScheduleItem[];
    budget_split: BudgetSplitItem[];
    checklist: Array<{ id: string; phase: string; task: string; priority: string }>;
    revisions_applied: Array<{ finding_issue: string; resolution_summary: string }>;
  };

  try {
    result = await generateStructuredJson({
      systemInstruction:
        'You are the Workhorse Agent in AgentTrio, a detail-oriented international event operations producer. Return accurate, mathematically consistent, venue-specific event deliverables in strict JSON.',
      prompt,
      responseSchema: workhorseSchema,
      signal,
    });
  } catch (error) {
    if (shouldUseAutonomousFallback(error)) {
      await pauseForStepPacing(750, signal);
      return buildAutonomousWorkhorseDraft({
        input,
        mastermind,
        version,
        auditFindings,
      });
    }
    throw error;
  }

  const validPhases = new Set(['Pre-Event', 'Day-Of', 'Post-Event']);
  const validPriorities = new Set(['High', 'Medium', 'Low']);

  const normalizedChecklist = (result.checklist ?? []).map((item, index) => ({
    id: item.id || `chk-${index + 1}`,
    phase: (validPhases.has(item.phase) ? item.phase : 'Pre-Event') as
      | 'Pre-Event'
      | 'Day-Of'
      | 'Post-Event',
    task: item.task,
    priority: (validPriorities.has(item.priority) ? item.priority : 'Medium') as
      | 'High'
      | 'Medium'
      | 'Low',
    completed: false,
  }));

  return {
    version,
    schedule: result.schedule ?? [],
    budget_split: result.budget_split ?? [],
    checklist: normalizedChecklist,
    revisions_applied: result.revisions_applied ?? [],
  };
}

async function executeDevilsAdvocateAgent(params: {
  input: EventInput;
  mastermind: MastermindOutput;
  draft: WorkhorseDraft;
  auditRound: number;
  budgetMath: ReturnType<typeof analyzeBudgetSplit>;
  signal?: AbortSignal;
}): Promise<DevilsAdvocateOutput> {
  const { input, mastermind, draft, auditRound, budgetMath, signal } = params;
  const isOverCapacity = input.guests > input.selectedVenue.max_capacity;

  const prompt = `
You are the DEVIL'S ADVOCATE AGENT (Audit Round #${auditRound}, auditing Workhorse Draft v${draft.version ?? auditRound}).
Independently and rigorously audit the draft plan against ALL user constraints, venue specs, and budget math.

USER CONSTRAINTS & VENUE SPECS:
- Event: ${input.eventType} on ${input.eventDate}
- Requested Guests: ${input.guests}
- Total Budget: ${input.totalBudget} ${input.currency}
- Notes: ${input.notes || 'None'}
- Venue: ${input.selectedVenue.name} (${input.selectedVenue.city}, ${input.selectedVenue.country})
- Setting: ${input.selectedVenue.setting}
- Venue Max Capacity: ${input.selectedVenue.max_capacity} (${isOverCapacity ? `CRITICAL OVERAGE: ${input.guests} guests > ${input.selectedVenue.max_capacity} max capacity!` : 'Within capacity'})
- Expected Venue Rental: ~${mastermind.converted_venue_cost ?? 0} ${input.currency}
- Included Amenities: ${input.selectedVenue.included_amenities.join(', ')}
- Mastermind Weather & Lead-Time Risk Flags: ${JSON.stringify(mastermind.risk_flags ?? [], null, 2)}

PROGRAMMATIC BUDGET MATH VERIFICATION (GROUND TRUTH):
${JSON.stringify(budgetMath ?? {}, null, 2)}

WORKHORSE DRAFT v${draft.version ?? auditRound} TO AUDIT:
${JSON.stringify(draft, null, 2)}

MANDATORY AUDIT CHECKLIST:
(a) VENUE CAPACITY CHECK: If requested guests (${input.guests}) > venue max_capacity (${input.selectedVenue.max_capacity}):
    - On Draft v1 (or if the draft fails to explicitly split guests into staggered batches each <= ${input.selectedVenue.max_capacity} OR allocate an overflow venue/room), you MUST flag a "Critical" "Venue" finding and return status "REJECTED" with concrete fix instructions (staggered batches or switching/adding overflow capacity).
    - If Draft v2+ explicitly mitigates overcrowding via staggered attendance batches (peak occupancy <= ${input.selectedVenue.max_capacity}) AND includes access/headcount control in checklist, you may downgrade to a resolved/residual "Warning" rather than blocking approval.
(b) BUDGET MATH CHECK:
    - If programmatic totalAllocated > ${input.totalBudget}, OR contingencyPct < 5%, OR Venue Rental cost is omitted when rental > 0, OR the draft wastes money renting equipment already listed in included_amenities, flag a "Critical" "Budget" finding and return status "REJECTED".
(c) SCHEDULE, WEATHER, LEAD-TIME & LOGISTICS CHECK:
    - Check for overlapping time slots, missing setup/teardown buffers, or missing venue-gap essentials (e.g., waterproof tents/heaters/weather backup whenever Mastermind flagged an outdoor monsoon/winter weather risk, rapid 24–48h vendor/permit lock tasks whenever Mastermind flagged a <14-day lead time, microphones/projection when NOT in included_amenities, dietary notes, regional permits in ${input.selectedVenue.city}).
    - On Audit Round #1: Be thorough and skeptical—if ANY genuine Critical safety, budget, weather, or venue-gap flaw exists, return "REJECTED".
    - On Audit Round #2+: If all Critical flaws have been resolved cleanly (valid budget <= totalBudget, contingency >= 5%, capacity mitigated, no overlapping times, weather/lead-time/venue gaps addressed), return "APPROVED" with an honest risk_score (1-10) and any minor residual Warnings.
`;

  let result: {
    status: string;
    risk_score: number;
    audit_summary: string;
    audit_findings: Array<{
      severity: string;
      category: string;
      issue: string;
      fix_instruction: string;
    }>;
  };

  try {
    result = await generateStructuredJson({
      systemInstruction:
        "You are the Devil's Advocate Agent in AgentTrio, an uncompromising event safety, finance, and logistics auditor. Never gloss over math errors, overcrowding, or missing venue essentials. Output strict JSON.",
      prompt,
      responseSchema: devilsAdvocateSchema,
      signal,
    });
  } catch (error) {
    if (shouldUseAutonomousFallback(error)) {
      await pauseForStepPacing(650, signal);
      return buildAutonomousAudit({
        input,
        mastermind,
        draft,
        auditRound,
      });
    }
    throw error;
  }

  const normalizedStatus: 'APPROVED' | 'REJECTED' =
    result.status?.toUpperCase() === 'APPROVED' ? 'APPROVED' : 'REJECTED';
  const normalizedScore = Math.min(10, Math.max(1, Math.round(Number(result.risk_score) || 5)));

  const validSeverities = new Set(['Critical', 'Warning']);
  const validCategories = new Set(['Venue', 'Budget', 'Schedule', 'Checklist']);

  const normalizedFindings = (result.audit_findings ?? []).map((f) => ({
    severity: (validSeverities.has(f.severity) ? f.severity : 'Warning') as
      | 'Critical'
      | 'Warning',
    category: (validCategories.has(f.category) ? f.category : 'Venue') as
      | 'Venue'
      | 'Budget'
      | 'Schedule'
      | 'Checklist',
    issue: f.issue,
    fix_instruction: f.fix_instruction,
  }));

  return {
    status: normalizedStatus,
    risk_score: normalizedScore,
    audit_summary: result.audit_summary || 'Audit completed.',
    audit_findings: normalizedFindings,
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
    mastermind = await executeMastermindAgent(
      input,
      preFlight.convertedVenueCost,
      daysUntilEvent,
      signal
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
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
      const draft = await executeWorkhorseAgent({
        input,
        mastermind,
        version,
        previousDraft,
        auditFindings,
        signal,
      });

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
      const message = error instanceof Error ? error.message : String(error);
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
      const audit = await executeDevilsAdvocateAgent({
        input,
        mastermind,
        draft,
        auditRound: round,
        budgetMath,
        signal,
      });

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
      const message = error instanceof Error ? error.message : String(error);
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
