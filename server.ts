import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type, type Schema } from '@google/genai';

interface EventRiskFlag {
  id: string;
  type: 'weather' | 'lead_time';
  severity: 'Critical' | 'Warning';
  title: string;
  detail: string;
  mitigation: string;
  season?: string;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function isWeatherExposedSetting(setting: string): boolean {
  const normalized = setting.trim().toLowerCase();
  return (
    normalized === 'outdoor' ||
    normalized === 'semi-outdoor' ||
    normalized === 'indoor/outdoor' ||
    normalized.includes('outdoor')
  );
}

function parseMonthFromIso(eventDateIso: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(eventDateIso.trim());
  if (!match) return null;
  const month = Number(match[2]);
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  return month;
}

function evaluateEventRiskFlags(params: {
  eventDate: string;
  venue: {
    name: string;
    city: string;
    country: string;
    region: string;
    setting: string;
  };
  daysUntilEvent: number;
}): EventRiskFlag[] {
  const flags: EventRiskFlag[] = [];
  const daysUntil = Math.round(params.daysUntilEvent);

  if (params.eventDate) {
    if (daysUntil < 0) {
      flags.push({
        id: 'lead-time-past',
        type: 'lead_time',
        severity: 'Critical',
        title: `Event Date Is ${Math.abs(daysUntil)} Days in the Past`,
        detail: `Selected date (${params.eventDate}) has already passed. Update the Event Date to a future date before locking vendors.`,
        mitigation: 'Select an upcoming date at least 14–30 days out to allow venue contracting and permits.',
      });
    } else if (daysUntil <= 7) {
      flags.push({
        id: 'lead-time-critical',
        type: 'lead_time',
        severity: 'Critical',
        title: `Critical Lead Time (${daysUntil} ${daysUntil === 1 ? 'Day' : 'Days'} Away)`,
        detail: `Fewer than 8 days remain before ${params.eventDate}. Venue contracts, catering headcount guarantees, AV rigging, and local permits face severe rush-booking bottlenecks.`,
        mitigation:
          'Lock venue & catering within 24 hours, use in-house AV only, skip custom print shipping, and reserve 15% rush contingency.',
      });
    } else if (daysUntil < 14) {
      flags.push({
        id: 'lead-time-tight',
        type: 'lead_time',
        severity: 'Warning',
        title: `Tight Booking Lead Time (${daysUntil} Days Away)`,
        detail: `Only ${daysUntil} days remain (under the 14-day planning threshold). Municipal permits, venue holds, and specialty caterers in ${params.venue.city} typically require 2+ weeks.`,
        mitigation:
          'Confirm venue deposit and permit filings within 48 hours and prioritize turnkey vendors with ready inventory.',
      });
    }
  }

  if (!isWeatherExposedSetting(params.venue.setting)) {
    return flags;
  }

  const month = parseMonthFromIso(params.eventDate);
  if (!month) {
    return flags;
  }

  const monthName = MONTH_NAMES[month - 1];
  const isFullyOutdoor = params.venue.setting.trim().toLowerCase() === 'outdoor';
  const exposedSeverity: EventRiskFlag['severity'] = isFullyOutdoor ? 'Critical' : 'Warning';
  const locText = `${params.venue.city} ${params.venue.country}`.toLowerCase();
  const region = params.venue.region;

  if (
    region === 'India & South Asia' ||
    /\b(india|pune|mumbai|bengaluru|bangalore|delhi|chennai|hyderabad|kolkata|goa|jaipur|kochi|ahmedabad|sri lanka|colombo|nepal|kathmandu|bangladesh|dhaka|pakistan|karachi|lahore)\b/.test(
      locText
    )
  ) {
    if (month >= 6 && month <= 9) {
      flags.push({
        id: 'weather-south-asia-monsoon',
        type: 'weather',
        severity: exposedSeverity,
        season: 'Southwest Monsoon',
        title: `Monsoon Weather Risk (${monthName} · ${params.venue.setting})`,
        detail: `${params.venue.city} experiences heavy Southwest Monsoon downpours, gusty winds, and waterlogged grounds in ${monthName}, posing major disruption to ${params.venue.setting.toLowerCase()} venues.`,
        mitigation:
          'Budget for waterproof German hangar/marquee tents, raised wooden decking, covered silent DG power backup, and a standby indoor hall.',
      });
    } else if (
      (month === 10 || month === 11) &&
      /\b(chennai|bengaluru|bangalore|hyderabad|kochi|kolkata|colombo|sri lanka)\b/.test(locText)
    ) {
      flags.push({
        id: 'weather-south-asia-ne-monsoon',
        type: 'weather',
        severity: 'Warning',
        season: 'Northeast Monsoon',
        title: `Retreating Monsoon Rain Risk (${monthName} · ${params.venue.setting})`,
        detail: `${params.venue.city} sees frequent evening showers and cyclone-linked rain during the ${monthName} Northeast Monsoon window.`,
        mitigation:
          'Reserve waterproof canopies over stage/AV consoles and build a 30-minute rain-shift buffer into the run-of-show.',
      });
    } else if (month === 4 || month === 5) {
      flags.push({
        id: 'weather-south-asia-heat',
        type: 'weather',
        severity: 'Warning',
        season: 'Pre-Monsoon Heat',
        title: `Extreme Pre-Monsoon Heat Risk (${monthName} · ${params.venue.setting})`,
        detail: `Daytime temperatures across ${params.venue.city} often exceed 38–42°C in ${monthName}, creating heat exhaustion risks for ${params.venue.setting.toLowerCase()} crowds.`,
        mitigation:
          'Schedule outdoor sessions after sunset, install shaded pergolas, industrial misting fans, and chilled electrolyte hydration stations.',
      });
    } else if (
      (month === 12 || month === 1) &&
      /\b(delhi|new delhi|jaipur|chandigarh|amritsar|lucknow|kathmandu|lahore|islamabad)\b/.test(locText)
    ) {
      flags.push({
        id: 'weather-north-india-winter',
        type: 'weather',
        severity: 'Warning',
        season: 'Northern Winter & Fog',
        title: `Winter Chill & Dense Fog Risk (${monthName} · ${params.venue.setting})`,
        detail: `Evening temperatures drop sharply with dense fog in ${params.venue.city} during ${monthName}, impacting outdoor comfort and speaker transit.`,
        mitigation:
          'Add patio heaters, wind-shielded tent sidewalls, hot beverage stations, and extra travel buffer for arriving guests.',
      });
    }
    return flags;
  }

  if (
    region === 'Middle East' ||
    /\b(uae|dubai|abu dhabi|qatar|doha|saudi|riyadh|jeddah|oman|muscat|bahrain|kuwait|jordan|amman)\b/.test(
      locText
    )
  ) {
    if (month >= 5 && month <= 9) {
      flags.push({
        id: 'weather-middle-east-heat',
        type: 'weather',
        severity: exposedSeverity,
        season: 'Desert Summer Heat',
        title: `Extreme Desert Heat Risk (${monthName} · ${params.venue.setting})`,
        detail: `${params.venue.city} regularly reaches 42–48°C with intense humidity in ${monthName}, making unprotected outdoor gatherings unsafe.`,
        mitigation:
          'Require fully air-conditioned enclosed marquees, shaded valet drop-off, or shift programming strictly to post-sunset hours.',
      });
    } else if (month === 12 || month === 1 || month === 2) {
      flags.push({
        id: 'weather-middle-east-winter-wind',
        type: 'weather',
        severity: 'Warning',
        season: 'Cool Desert Evenings',
        title: `Cool Desert Night & Wind Advisory (${monthName} · ${params.venue.setting})`,
        detail: `Occasional winter rain squalls and cool desert gusts can affect open-air staging in ${params.venue.city} during ${monthName}.`,
        mitigation:
          'Use weighted stage truss ballasts, standby wind screens, and light evening patio heating.',
      });
    }
    return flags;
  }

  if (
    region === 'Asia-Pacific' ||
    /\b(singapore|tokyo|japan|seoul|korea|sydney|melbourne|australia|auckland|new zealand|bangkok|thailand|manila|philippines|jakarta|indonesia|kuala lumpur|malaysia|hong kong|taipei|vietnam|ho chi minh|hanoi|beijing|shanghai)\b/.test(
      locText
    )
  ) {
    const isAustral = /\b(sydney|melbourne|brisbane|perth|australia|auckland|wellington|new zealand)\b/.test(
      locText
    );
    const isEastAsia = /\b(tokyo|osaka|kyoto|japan|seoul|busan|korea|beijing|shanghai|taipei|hong kong)\b/.test(
      locText
    );

    if (isAustral) {
      if (month >= 6 && month <= 8) {
        flags.push({
          id: 'weather-austral-winter',
          type: 'weather',
          severity: exposedSeverity,
          season: 'Southern Hemisphere Winter',
          title: `Winter Cold & Coastal Wind Risk (${monthName} · ${params.venue.setting})`,
          detail: `${monthName} is peak winter in ${params.venue.city}, bringing cold evening temperatures, brisk harbour winds, and winter rain showers.`,
          mitigation:
            'Install enclosed clear-span marquees with perimeter heating, wind-rated rigging, and an indoor wet-weather fallback.',
        });
      }
    } else if (isEastAsia) {
      if (month === 12 || month === 1 || month === 2) {
        flags.push({
          id: 'weather-east-asia-winter',
          type: 'weather',
          severity: exposedSeverity,
          season: 'East Asian Winter',
          title: `Winter Freeze & Snow Risk (${monthName} · ${params.venue.setting})`,
          detail: `${params.venue.city} experiences near-freezing winter temperatures and potential snowfall in ${monthName}, unsuitable for unheated ${params.venue.setting.toLowerCase()} setups.`,
          mitigation:
            'Require heated enclosed tents, sheltered walkways, warm beverage service, or relocate primary sessions indoors.',
        });
      } else if (month >= 6 && month <= 9) {
        flags.push({
          id: 'weather-east-asia-typhoon',
          type: 'weather',
          severity: exposedSeverity,
          season: 'Rainy & Typhoon Season',
          title: `Monsoon & Typhoon Risk (${monthName} · ${params.venue.setting})`,
          detail: `${monthName} falls within ${params.venue.city}'s rainy and typhoon season, bringing heavy rainbands and high wind gusts.`,
          mitigation:
            'Secure a wind-rated structural tent or indoor backup room, waterproof all AV cabling, and define a 24h weather-pivot trigger.',
        });
      }
    } else if (month === 11 || month === 12 || month === 1 || (month >= 5 && month <= 10)) {
      flags.push({
        id: 'weather-sea-monsoon',
        type: 'weather',
        severity: exposedSeverity,
        season: 'Tropical Monsoon',
        title: `Tropical Monsoon Squall Risk (${monthName} · ${params.venue.setting})`,
        detail: `${params.venue.city} sees sudden heavy monsoon downpours and high humidity during ${monthName}, creating electrical and crowd-shelter risks outdoors.`,
        mitigation:
          'Include full waterproof tenting, grounded weatherproof power distribution, covered guest drop-off, and backup indoor space.',
      });
    }
    return flags;
  }

  if (
    region === 'Europe' ||
    /\b(uk|london|manchester|edinburgh|germany|berlin|munich|france|paris|lyon|austria|vienna|switzerland|zurich|geneva|netherlands|amsterdam|spain|madrid|barcelona|italy|milan|rome|ireland|dublin|sweden|stockholm|norway|oslo|denmark|copenhagen|poland|warsaw|belgium|brussels|prague|lisbon|portugal)\b/.test(
      locText
    )
  ) {
    if (month === 11 || month === 12 || month === 1 || month === 2 || month === 3) {
      flags.push({
        id: 'weather-europe-winter',
        type: 'weather',
        severity: exposedSeverity,
        season: 'European Winter',
        title: `Winter Cold, Rain & Early Sunset Risk (${monthName} · ${params.venue.setting})`,
        detail: `${params.venue.city} faces freezing or chilly temperatures, winter precipitation, and sunset before 17:00 in ${monthName}.`,
        mitigation:
          'Deploy insulated heated marquees, full perimeter lighting from 16:00 onward, coat check, and a confirmed indoor backup.',
      });
    } else if (month === 4 || month === 10) {
      flags.push({
        id: 'weather-europe-shoulder-rain',
        type: 'weather',
        severity: 'Warning',
        season: 'Shoulder-Season Rain',
        title: `Unpredictable Rain & Chill Risk (${monthName} · ${params.venue.setting})`,
        detail: `Shoulder-season weather in ${params.venue.city} during ${monthName} brings frequent showers and brisk evening drops.`,
        mitigation:
          'Book clear-span rain canopies, patio heaters for evening sessions, and weatherproof AV housings.',
      });
    }
    return flags;
  }

  if (
    region === 'North America' ||
    /\b(usa|united states|san francisco|chicago|new york|nyc|boston|seattle|austin|miami|los angeles|denver|atlanta|dallas|washington|canada|vancouver|toronto|montreal|calgary|mexico)\b/.test(
      locText
    )
  ) {
    const isWarmSouth = /\b(austin|miami|phoenix|houston|dallas|los angeles|san diego|orlando|mexico city|cancun)\b/.test(
      locText
    );
    if (month === 11 || month === 12 || month === 1 || month === 2 || month === 3) {
      flags.push({
        id: 'weather-na-winter',
        type: 'weather',
        severity: isWarmSouth ? 'Warning' : exposedSeverity,
        season: isWarmSouth ? 'Winter Evening Chill' : 'North American Winter',
        title: isWarmSouth
          ? `Cool Winter Evening & Rain Risk (${monthName} · ${params.venue.setting})`
          : `Winter Freeze, Wind & Snow Risk (${monthName} · ${params.venue.setting})`,
        detail: isWarmSouth
          ? `Evenings in ${params.venue.city} during ${monthName} can turn brisk with sudden cold fronts and wind gusts.`
          : `${params.venue.city} experiences cold winter temperatures, wind chill, and rain/snow risk in ${monthName}, posing severe comfort and safety hazards outdoors.`,
        mitigation: isWarmSouth
          ? 'Stage portable patio heaters, wind screens, and a standby tented rain plan.'
          : 'Mandate heated enclosed tent structures, snow/rain ingress matting, insulated power drops, or an indoor backup hall.',
      });
    } else if (isWarmSouth && month >= 6 && month <= 9) {
      flags.push({
        id: 'weather-na-summer-heat',
        type: 'weather',
        severity: 'Warning',
        season: 'Peak Summer Heat & Storms',
        title: `Peak Summer Heat / Storm Risk (${monthName} · ${params.venue.setting})`,
        detail: `${params.venue.city} sees extreme daytime heat and sudden afternoon thunderstorms in ${monthName}.`,
        mitigation:
          'Provide high-capacity shade structures, misting fans, lightning-safety pause protocol, and chilled hydration.',
      });
    }
    return flags;
  }

  if (
    region === 'Latin America & Africa' ||
    /\b(brazil|são paulo|sao paulo|rio|argentina|buenos aires|chile|santiago|colombia|bogota|peru|lima|south africa|cape town|johannesburg|kenya|nairobi|rwanda|kigali|nigeria|lagos|egypt|cairo|morocco|marrakech|casablanca)\b/.test(
      locText
    )
  ) {
    const isSouthernTemperate = /\b(buenos aires|argentina|cape town|johannesburg|south africa|santiago|chile|montevideo|uruguay)\b/.test(
      locText
    );
    if (isSouthernTemperate && month >= 6 && month <= 8) {
      flags.push({
        id: 'weather-latam-africa-winter',
        type: 'weather',
        severity: exposedSeverity,
        season: 'Southern Winter',
        title: `Winter Cold & Rain Front Risk (${monthName} · ${params.venue.setting})`,
        detail: `${monthName} is winter in ${params.venue.city}, bringing cold fronts, winter storms, and brisk winds across open-air grounds.`,
        mitigation:
          'Reserve weather-sealed marquees with space heaters, wind anchors, and an indoor rain contingency.',
      });
    } else if (
      /\b(são paulo|sao paulo|rio|brazil)\b/.test(locText) &&
      (month === 11 || month === 12 || month === 1 || month === 2 || month === 3)
    ) {
      flags.push({
        id: 'weather-brazil-summer-rains',
        type: 'weather',
        severity: exposedSeverity,
        season: 'Summer Rainy Season',
        title: `Heavy Tropical Summer Rain Risk (${monthName} · ${params.venue.setting})`,
        detail: `${params.venue.city} experiences intense late-afternoon summer downpours and lightning during ${monthName}.`,
        mitigation:
          'Include waterproof canopy cover, lightning grounding, covered cable ramps, and indoor backup space.',
      });
    } else if (
      /\b(nairobi|kenya|kigali|rwanda|lagos|nigeria)\b/.test(locText) &&
      ((month >= 3 && month <= 5) || (month >= 10 && month <= 12))
    ) {
      flags.push({
        id: 'weather-africa-rainy',
        type: 'weather',
        severity: exposedSeverity,
        season: 'Seasonal Rains',
        title: `Seasonal Heavy Rain Risk (${monthName} · ${params.venue.setting})`,
        detail: `${monthName} falls in ${params.venue.city}'s rainy season, creating mud, drainage, and AV-exposure risks for ${params.venue.setting.toLowerCase()} sites.`,
        mitigation:
          'Budget for peaked waterproof tents with side flaps, raised walkways, and covered backup generators.',
      });
    }
    return flags;
  }

  if (month === 11 || month === 12 || month === 1 || month === 2 || month === 3) {
    flags.push({
      id: 'weather-global-winter',
      type: 'weather',
      severity: exposedSeverity,
      season: 'Winter Exposure',
      title: `Winter Weather Exposure Risk (${monthName} · ${params.venue.setting})`,
      detail: `Selected venue (${params.venue.name}) is ${params.venue.setting}. Hosting during ${monthName} carries cold-snap, wind-chill, and precipitation exposure risks.`,
      mitigation:
        'Confirm perimeter heaters, retractable weather enclosures, waterproof AV protection, and a 48h indoor fallback.',
    });
  } else if (month >= 6 && month <= 9) {
    flags.push({
      id: 'weather-global-monsoon-storm',
      type: 'weather',
      severity: exposedSeverity,
      season: 'Monsoon / Summer Storm Window',
      title: `Monsoon & Summer Storm Risk (${monthName} · ${params.venue.setting})`,
      detail: `Selected venue (${params.venue.name}) is ${params.venue.setting}. ${monthName} brings heightened monsoon/summer squall and heat exposure risks.`,
      mitigation:
        'Reserve waterproof canopy/tent coverage, covered power distribution, and an indoor rain contingency room.',
    });
  } else {
    flags.push({
      id: 'weather-global-openair',
      type: 'weather',
      severity: 'Warning',
      season: 'Open-Air Contingency',
      title: `Open-Air Weather Contingency Required (${monthName} · ${params.venue.setting})`,
      detail: `${params.venue.name} has ${params.venue.setting.toLowerCase()} exposure without full structural enclosure.`,
      mitigation:
        'Verify rain-plan tent availability, wind-rated rigging, and 72-hour forecast review in the Pre-Event checklist.',
    });
  }

  return flags;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MODEL_NAME = 'gemini-2.5-flash';
const MODEL_CANDIDATES = ['gemini-2.5-flash', 'gemini-3.1-flash-lite', 'gemini-4-hydrogen'] as const;
const PORT = Number(process.env.PORT) || 3000;
const ALLOWED_CURRENCIES = new Set(['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'JPY']);

function resolveServerApiKey(): string {
  const direct = (
    process.env.GEMINI_API_KEY ||
    process.env.API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.VITE_GEMINI_API_KEY ||
    process.env.VITE_API_KEY ||
    process.env.NEXT_PUBLIC_GEMINI_API_KEY ||
    process.env.REACT_APP_GEMINI_API_KEY ||
    ''
  ).trim();
  if (direct) return direct;

  for (const [key, val] of Object.entries(process.env)) {
    const trimmedVal = (val ?? '').trim();
    if (!trimmedVal) continue;
    if (/^AIza[0-9A-Za-z_-]{30,}$/.test(trimmedVal)) {
      return trimmedVal;
    }
    if (/^(GEMINI|GOOGLE_API)/i.test(key.trim()) && trimmedVal.length > 15) {
      return trimmedVal;
    }
  }
  return '';
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = resolveServerApiKey();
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

  for (const model of MODEL_CANDIDATES) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const supportsThinkingLevel = model !== 'gemini-2.5-flash';
        const response = await ai.models.generateContent({
          model,
          contents: params.prompt,
          config: {
            systemInstruction: params.systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: params.responseSchema,
            ...(supportsThinkingLevel
              ? {
                  thinkingConfig: {
                    thinkingLevel: ThinkingLevel.LOW,
                  },
                }
              : {}),
          },
        });

        const rawText = (response.text ?? '')
          .trim()
          .replace(/^```(?:json)?\s*/i, '')
          .replace(/\s*```$/, '')
          .trim();
        if (!rawText) {
          throw new Error('Model returned an empty structured response.');
        }
        return JSON.parse(rawText) as T;
      } catch (error) {
        lastError = error;
        const message = error instanceof Error ? error.message : String(error);
        const shouldSwitchModel =
          /404|NOT_FOUND|no longer available|not found|exceeded your current quota|RESOURCE_EXHAUSTED/i.test(
            message
          );
        if (shouldSwitchModel) {
          break;
        }
        const isTransient =
          /429|500|502|503|504|UNAVAILABLE|DEADLINE_EXCEEDED|fetch failed/i.test(message);
        if (!isTransient || attempt === 1) {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 400 * Math.pow(2, attempt)));
      }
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

export function createApiApp() {
  const app = express();
  app.use(express.json({ limit: '512kb' }));

  // Normalize serverless function paths where the hosting platform (e.g. Vercel / Netlify)
  // may strip the leading "/api" prefix before invoking the handler.
  app.use((req: Request, _res: Response, next) => {
    if (
      req.url.startsWith('/agents/') ||
      req.url.startsWith('/venues/') ||
      req.url.startsWith('/gemini/') ||
      req.url === '/health' ||
      req.url.startsWith('/health?')
    ) {
      req.url = `/api${req.url}`;
    }
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, model: MODEL_NAME });
  });

  // Generic structured JSON route for client-side agentOrchestrator fallback
  app.post('/api/gemini/structured', async (req: Request, res: Response) => {
    try {
      const systemInstruction =
        typeof req.body?.systemInstruction === 'string' ? req.body.systemInstruction : '';
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt : '';
      const responseSchema = req.body?.responseSchema as Schema | undefined;

      if (!prompt || !responseSchema) {
        res.status(400).json({ error: 'prompt and responseSchema are required.' });
        return;
      }

      const data = await generateStructuredJson<unknown>({
        systemInstruction,
        prompt,
        responseSchema,
      });
      res.json({ data });
    } catch (error) {
      handleApiError(res, error, 'Gemini Structured Generation');
    }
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

  return app;
}

export const app = createApiApp();
export default app;

async function startServer() {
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

if (!process.env.VERCEL && !process.env.NETLIFY) {
  startServer().catch((err) => {
    console.error('Failed to start AgentTrio server:', err);
    process.exit(1);
  });
}
