import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type, type Schema } from '@google/genai';
import { evaluateEventRiskFlags } from './src/utils/riskFlags';
import type { EventRiskFlag } from './src/types/planner';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MODEL_NAME = 'gemini-4-hydrogen';
const PORT = Number(process.env.PORT) || 3000;
const ALLOWED_CURRENCIES = new Set(['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'JPY']);

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error(
      'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to run live multi-agent planning.'
    ) as Error & { statusCode?: number };
    err.statusCode = 503;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function generateStructuredJson<T>(params: {
  systemInstruction: string;
  prompt: string;
  responseSchema: Schema;
}): Promise<T> {
  const ai = getGeminiClient();
  let lastError: unknown;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: params.prompt,
        config: {
          systemInstruction: params.systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: params.responseSchema,
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.LOW,
          },
        },
      });

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        throw new Error('Model returned an empty structured response.');
      }
      return JSON.parse(rawText) as T;
    } catch (error) {
      lastError = error;
      const message = error instanceof Error ? error.message : String(error);
      const isHardQuota = /exceeded your current quota/i.test(message);
      const isTransient =
        !isHardQuota &&
        /429|500|502|503|504|UNAVAILABLE|DEADLINE_EXCEEDED|fetch failed/i.test(message);
      if (!isTransient || attempt === 2) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 500 * Math.pow(2, attempt)));
    }
  }

  throw lastError;
}

function extractCleanErrorMessage(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as { error?: { message?: string }; message?: string };
      if (parsed?.error?.message) return parsed.error.message;
      if (parsed?.message) return parsed.message;
    } catch {
      // Fall through to raw string
    }
  }
  return trimmed;
}

function handleApiError(res: Response, error: unknown, contextLabel: string): void {
  const rawMessage = error instanceof Error ? error.message : 'Unexpected server error';
  const cleanMessage = extractCleanErrorMessage(rawMessage);
  const statusFromErr =
    typeof error === 'object' && error !== null && 'statusCode' in error
      ? Number((error as { statusCode?: number }).statusCode)
      : undefined;

  if (statusFromErr === 503 || cleanMessage.includes('GEMINI_API_KEY')) {
    res.status(503).json({
      error: cleanMessage,
      code: 'API_KEY_MISSING',
    });
    return;
  }

  const combinedMessage = `${rawMessage} ${cleanMessage}`;

  if (/PERMISSION_DENIED|API_KEY_INVALID|403/i.test(combinedMessage)) {
    res.status(403).json({
      error:
        'Gemini API access was denied. Please check your GEMINI_API_KEY in Settings > Secrets.',
      code: 'API_KEY_INVALID',
    });
    return;
  }

  if (/RESOURCE_EXHAUSTED|429|exceeded your current quota|rate[- ]limit/i.test(combinedMessage)) {
    res.status(429).json({
      error:
        'Gemini API rate limit or quota reached. Please wait a moment and retry, or check your quota in Settings > Secrets.',
      code: 'QUOTA_EXCEEDED',
    });
    return;
  }

  console.error(`[AgentTrio ${contextLabel}]`, cleanMessage);
  res.status(500).json({
    error: `${contextLabel} failed: ${cleanMessage.slice(0, 260)}`,
    code: 'AGENT_EXECUTION_ERROR',
  });
}

interface VenuePayload {
  id: string;
  name: string;
  city: string;
  country: string;
  region: string;
  setting: string;
  max_capacity: number;
  estimated_rental_cost_usd: number;
  included_amenities: string[];
  catering_per_plate_usd?: number;
  permit_requirements?: string;
}

interface EventInputPayload {
  eventType: string;
  eventDate: string;
  currency: string;
  totalBudget: number;
  guests: number;
  notes?: string;
  selectedVenue: VenuePayload;
}

function validateEventInputPayload(body: unknown): { ok: true; data: EventInputPayload } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Missing request payload.' };
  }
  const b = body as Record<string, unknown>;
  const eventType = typeof b.eventType === 'string' ? b.eventType.trim() : '';
  const eventDate = typeof b.eventDate === 'string' ? b.eventDate.trim() : '';
  const currency = typeof b.currency === 'string' ? b.currency.trim().toUpperCase() : '';
  const totalBudget = Number(b.totalBudget);
  const guests = Number(b.guests);
  const notes = typeof b.notes === 'string' ? b.notes.trim().slice(0, 1200) : '';
  const venue = b.selectedVenue as Record<string, unknown> | undefined;

  if (eventType.length < 2 || eventType.length > 140) {
    return { ok: false, error: 'Event type must be between 2 and 140 characters.' };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) {
    return { ok: false, error: 'Event date must be a valid YYYY-MM-DD date.' };
  }
  if (!ALLOWED_CURRENCIES.has(currency)) {
    return { ok: false, error: 'Unsupported currency selected.' };
  }
  if (!Number.isFinite(totalBudget) || totalBudget <= 0 || totalBudget > 1_000_000_000) {
    return { ok: false, error: 'Total budget must be a positive number.' };
  }
  if (!Number.isFinite(guests) || guests < 1 || guests > 500_000) {
    return { ok: false, error: 'Guest count must be at least 1.' };
  }
  if (!venue || typeof venue !== 'object' || typeof venue.name !== 'string' || !venue.name.trim()) {
    return { ok: false, error: 'A valid selectedVenue object is required.' };
  }

  return {
    ok: true,
    data: {
      eventType,
      eventDate,
      currency,
      totalBudget,
      guests: Math.round(guests),
      notes,
      selectedVenue: {
        id: String(venue.id ?? 'custom').slice(0, 100),
        name: String(venue.name).trim().slice(0, 160),
        city: String(venue.city ?? 'Global').trim().slice(0, 100),
        country: String(venue.country ?? 'Worldwide').trim().slice(0, 100),
        region: String(venue.region ?? 'Global Urban').trim().slice(0, 80),
        setting: String(venue.setting ?? 'Indoor').trim().slice(0, 40),
        max_capacity: Math.max(1, Math.round(Number(venue.max_capacity) || 50)),
        estimated_rental_cost_usd: Math.max(0, Number(venue.estimated_rental_cost_usd) || 0),
        included_amenities: Array.isArray(venue.included_amenities)
          ? venue.included_amenities.map((a) => String(a).trim().slice(0, 100)).filter(Boolean).slice(0, 12)
          : [],
        catering_per_plate_usd:
          Number.isFinite(Number(venue.catering_per_plate_usd)) && Number(venue.catering_per_plate_usd) > 0
            ? Math.round(Number(venue.catering_per_plate_usd))
            : undefined,
        permit_requirements:
          typeof venue.permit_requirements === 'string' && venue.permit_requirements.trim()
            ? venue.permit_requirements.trim().slice(0, 220)
            : undefined,
      },
    },
  };
}

// ---------- Structured JSON Schemas ----------

const discoverVenuesSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    city_catering_per_plate_usd: {
      type: Type.NUMBER,
      description: 'Typical local per-guest event catering estimate in USD based on live web pricing.',
    },
    city_catering_notes: {
      type: Type.STRING,
      description: 'Concise 1-sentence summary of local catering per-plate pricing in this city.',
    },
    regional_permits: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2 to 3 specific municipal event permits, sound/noise NOCs, or safety approvals required in this city.',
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
          max_capacity: { type: Type.INTEGER, description: 'Verified realistic maximum guest capacity.' },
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
      description: 'Concise 2-3 sentence strategic assessment of venue fit, capacity, seasonal weather, lead time, and regional logistics.',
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

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '512kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, model: MODEL_NAME });
  });

  // 1. Live Global City Venue Discovery
  app.post('/api/venues/discover', async (req: Request, res: Response) => {
    try {
      const cityQuery =
        typeof req.body?.cityQuery === 'string' ? req.body.cityQuery.trim() : '';
      if (cityQuery.length < 2 || cityQuery.length > 80) {
        res.status(400).json({ error: 'Please enter a city name (2 to 80 characters).' });
        return;
      }

      const data = await generateStructuredJson<{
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
      }>({
        systemInstruction:
          'You are a global event venue scout. Return 5 real, reputable event venues in the requested city with realistic maximum guest capacities, approximate single-day rental rates in USD, local event catering per-plate pricing in USD, included amenities, and regional municipal event permit requirements.',
        prompt: `Return real event venues and local planning benchmarks for "${cityQuery}":
1. 5 real, reputable event venues in "${cityQuery}" (mix of workshop spaces, hotel ballrooms, convention halls, and outdoor/semi-outdoor pavilions where available) with realistic guest capacities, approximate daily rental cost in USD, local per-plate catering estimate in USD, and venue/local permit notes.
2. City-level median event catering per-plate cost in USD (city_catering_per_plate_usd) and a 1-sentence local catering pricing summary (city_catering_notes).
3. 2 to 3 concrete regional event permit requirements in "${cityQuery}" (regional_permits).
Return strictly valid JSON matching the schema.`,
        responseSchema: discoverVenuesSchema,
      });

      const validRegions = new Set([
        'India & South Asia',
        'Asia-Pacific',
        'North America',
        'Europe',
        'Middle East',
        'Latin America & Africa',
      ]);
      const validSettings = new Set(['Indoor', 'Outdoor', 'Semi-Outdoor', 'Indoor/Outdoor']);

      const cityCateringUsd = Math.max(
        5,
        Math.round(Number(data.city_catering_per_plate_usd) || 28)
      );
      const regionalPermits = Array.isArray(data.regional_permits)
        ? data.regional_permits
            .map((p) => String(p).trim())
            .filter(Boolean)
            .slice(0, 4)
        : [];

      const normalized = (data.venues ?? []).slice(0, 5).map((v, idx) => ({
        id: `ai-${cityQuery.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now()}-${idx}`,
        name: v.name,
        city: v.city || cityQuery,
        country: v.country || 'International',
        region: validRegions.has(v.region) ? v.region : 'Global Urban',
        setting: validSettings.has(v.setting) ? v.setting : 'Indoor',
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
        included_amenities: Array.isArray(v.included_amenities) && v.included_amenities.length > 0
          ? v.included_amenities.slice(0, 4)
          : ['Standard Seating', 'Wi-Fi'],
        source: 'ai-discovered' as const,
      }));

      res.json({
        venues: normalized,
        cityIntel: {
          city: normalized[0]?.city || cityQuery,
          catering_per_plate_usd: cityCateringUsd,
          catering_notes:
            typeof data.city_catering_notes === 'string' && data.city_catering_notes.trim()
              ? data.city_catering_notes.trim()
              : `Typical local event catering in ${cityQuery} averages ~$${cityCateringUsd} USD per guest.`,
          regional_permits:
            regionalPermits.length > 0
              ? regionalPermits
              : [`Verify municipal assembly and amplified sound permits in ${cityQuery}.`],
        },
      });
    } catch (error) {
      handleApiError(res, error, 'City Venue Discovery');
    }
  });

  // 2. Step 1: Mastermind Agent
  app.post('/api/agents/mastermind', async (req: Request, res: Response) => {
    const validated = validateEventInputPayload(req.body?.input);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }

    try {
      const { data: input } = validated;
      const convertedVenueCost = Math.max(0, Number(req.body?.convertedVenueCost) || 0);
      const daysUntilEvent = Math.round(Number(req.body?.daysUntilEvent) || 30);
      const remainingNetBudget = input.totalBudget - convertedVenueCost;
      const perGuestBudget = Math.round(input.totalBudget / input.guests);

      // Deterministic weather & lead-time risk evaluation (< 14 days & Outdoor seasonal check)
      const deterministicRiskFlags = evaluateEventRiskFlags({
        eventDate: input.eventDate,
        venue: {
          name: input.selectedVenue.name,
          city: input.selectedVenue.city,
          country: input.selectedVenue.country,
          region: input.selectedVenue.region as Parameters<typeof evaluateEventRiskFlags>[0]['venue']['region'],
          setting: input.selectedVenue.setting as Parameters<typeof evaluateEventRiskFlags>[0]['venue']['setting'],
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

      const result = await generateStructuredJson<{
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
      }>({
        systemInstruction:
          'You are the Mastermind Agent in AgentTrio, a senior global event strategist. Produce sharp, realistic, venue-aware strategic guardrails and weather/lead-time risk flags in strict JSON.',
        prompt,
        responseSchema: mastermindSchema,
      });

      // Normalize and merge Mastermind's risk_flags with deterministic guarantees so no <14d or outdoor seasonal risk is dropped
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

      res.json({
        ...result,
        risk_flags: mergedFlags,
      });
    } catch (error) {
      handleApiError(res, error, 'Mastermind Agent');
    }
  });

  // 3. Step 2 & Step 4: Workhorse Agent (Draft v1 / Revision v2+)
  app.post('/api/agents/workhorse', async (req: Request, res: Response) => {
    const validated = validateEventInputPayload(req.body?.input);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }

    try {
      const { data: input } = validated;
      const mastermind = req.body?.mastermind;
      const version = Math.max(1, Math.round(Number(req.body?.version) || 1));
      const previousDraft = req.body?.previousDraft;
      const auditFindings = Array.isArray(req.body?.auditFindings) ? req.body.auditFindings : [];

      const isRevision = version > 1 && previousDraft && auditFindings.length > 0;

      const prompt = isRevision
        ? `
You are the WORKHORSE AGENT producing REVISED DRAFT v${version} to fix EVERY issue flagged by the Devil's Advocate Agent while preserving valid items.

EVENT BRIEF:
- Event Type: ${input.eventType} | Date: ${input.eventDate} | Guests: ${input.guests} | Total Budget: ${input.totalBudget} ${input.currency}
- Notes: ${input.notes || 'None'}
- Venue: ${input.selectedVenue.name} (${input.selectedVenue.city}, ${input.selectedVenue.country}) | Setting: ${input.selectedVenue.setting} | Max Capacity: ${input.selectedVenue.max_capacity} | Rental: ~${mastermind?.converted_venue_cost ?? 0} ${input.currency}
- Included Amenities (DO NOT pay to rent these): ${input.selectedVenue.included_amenities.join(', ')}

DEVIL'S ADVOCATE FINDINGS TO FIX (MANDATORY):
${JSON.stringify(auditFindings, null, 2)}

PREVIOUS DRAFT (v${version - 1}):
${JSON.stringify(previousDraft, null, 2)}

CRITICAL REVISION RULES:
1. Fix EVERY Critical and Warning finding thoroughly.
2. Total sum of budget_split.allocated_amount MUST be <= ${input.totalBudget} ${input.currency} (strict math check!), MUST include Venue Rental (${mastermind?.converted_venue_cost ?? 0} ${input.currency}), and MUST include a "Contingency Reserve" item that is at least 10% (or at least 6% if budget is severely constrained).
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
- Estimated Venue Rental in ${input.currency}: ${mastermind?.converted_venue_cost ?? 0}
- Included Amenities (DO NOT charge rental for these): ${input.selectedVenue.included_amenities.join(', ')}

MASTERMIND STRATEGIC BRIEF:
${JSON.stringify(mastermind, null, 2)}

REQUIREMENTS:
1. schedule: 7 to 10 chronological, non-overlapping time blocks (format "HH:MM - HH:MM") including Venue Setup / Load-in and Post-Event Teardown buffers, tailored to ${input.selectedVenue.name} and local etiquette in ${input.selectedVenue.city}.
2. budget_split: 6 to 8 itemized categories in ${input.currency}. MUST include "Venue Rental" (${mastermind?.converted_venue_cost ?? 0} ${input.currency}), MUST omit equipment already listed in included_amenities, MUST budget for missing essentials required by the event/venue, MUST include a "Contingency Reserve" line item, and total allocated_amount must respect the Total Budget of ${input.totalBudget} ${input.currency}. Percentages must accurately reflect share of Total Budget.
3. checklist: 10 to 14 concrete tasks split across "Pre-Event", "Day-Of", and "Post-Event" with unique IDs ("chk-1", "chk-2", ...) and priorities ("High", "Medium", "Low").
4. revisions_applied: return an empty array [] for Draft v1.
`;

      const result = await generateStructuredJson<{
        schedule: unknown[];
        budget_split: unknown[];
        checklist: Array<{ id: string; phase: string; task: string; priority: string }>;
        revisions_applied: unknown[];
      }>({
        systemInstruction:
          'You are the Workhorse Agent in AgentTrio, a detail-oriented international event operations producer. Return accurate, mathematically consistent, venue-specific event deliverables in strict JSON.',
        prompt,
        responseSchema: workhorseSchema,
      });

      const validPhases = new Set(['Pre-Event', 'Day-Of', 'Post-Event']);
      const validPriorities = new Set(['High', 'Medium', 'Low']);

      const normalizedChecklist = (result.checklist ?? []).map((item, index) => ({
        id: item.id || `chk-${index + 1}`,
        phase: validPhases.has(item.phase) ? item.phase : 'Pre-Event',
        task: item.task,
        priority: validPriorities.has(item.priority) ? item.priority : 'Medium',
        completed: false,
      }));

      res.json({
        version,
        schedule: result.schedule ?? [],
        budget_split: result.budget_split ?? [],
        checklist: normalizedChecklist,
        revisions_applied: result.revisions_applied ?? [],
      });
    } catch (error) {
      handleApiError(res, error, 'Workhorse Agent');
    }
  });

  // 4. Step 3 & Step 4 Verification: Devil's Advocate Agent
  app.post('/api/agents/devils-advocate', async (req: Request, res: Response) => {
    const validated = validateEventInputPayload(req.body?.input);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }

    try {
      const { data: input } = validated;
      const draft = req.body?.draft;
      const mastermind = req.body?.mastermind;
      const auditRound = Math.max(1, Math.round(Number(req.body?.auditRound) || 1));
      const budgetMath = req.body?.budgetMath;

      if (!draft || typeof draft !== 'object') {
        res.status(400).json({ error: 'Workhorse draft is required for auditing.' });
        return;
      }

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
- Expected Venue Rental: ~${mastermind?.converted_venue_cost ?? 0} ${input.currency}
- Included Amenities: ${input.selectedVenue.included_amenities.join(', ')}
- Mastermind Weather & Lead-Time Risk Flags: ${JSON.stringify(mastermind?.risk_flags ?? [], null, 2)}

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

      const result = await generateStructuredJson<{
        status: string;
        risk_score: number;
        audit_summary: string;
        audit_findings: Array<{
          severity: string;
          category: string;
          issue: string;
          fix_instruction: string;
        }>;
      }>({
        systemInstruction:
          "You are the Devil's Advocate Agent in AgentTrio, an uncompromising event safety, finance, and logistics auditor. Never gloss over math errors, overcrowding, or missing venue essentials. Output strict JSON.",
        prompt,
        responseSchema: devilsAdvocateSchema,
      });

      const normalizedStatus =
        result.status?.toUpperCase() === 'APPROVED' ? 'APPROVED' : 'REJECTED';
      const normalizedScore = Math.min(10, Math.max(1, Math.round(Number(result.risk_score) || 5)));

      const validSeverities = new Set(['Critical', 'Warning']);
      const validCategories = new Set(['Venue', 'Budget', 'Schedule', 'Checklist']);

      const normalizedFindings = (result.audit_findings ?? []).map((f) => ({
        severity: validSeverities.has(f.severity) ? f.severity : 'Warning',
        category: validCategories.has(f.category) ? f.category : 'Venue',
        issue: f.issue,
        fix_instruction: f.fix_instruction,
      }));

      res.json({
        status: normalizedStatus,
        risk_score: normalizedScore,
        audit_summary: result.audit_summary || 'Audit completed.',
        audit_findings: normalizedFindings,
      });
    } catch (error) {
      handleApiError(res, error, "Devil's Advocate Agent");
    }
  });

  // Mount Vite dev middleware in development or serve built dist/ in production
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(__dirname, 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AgentTrio server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start AgentTrio server:', err);
  process.exit(1);
});
