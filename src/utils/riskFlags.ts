import type { EventRiskFlag, Venue, VenueRegion, VenueSetting } from '../types/planner';
import { calculateDaysUntilEvent } from './planningMath';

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

export function isWeatherExposedSetting(setting: VenueSetting | string): boolean {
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

export interface RiskEvaluationInput {
  eventDate: string;
  venue: Pick<Venue, 'name' | 'city' | 'country' | 'region' | 'setting'>;
  daysUntilEvent?: number;
  now?: Date;
}

/**
 * Deterministic pre-flight & Mastermind risk evaluator.
 * Checks:
 *  1) Booking lead time (< 14 days away, with <= 7 days escalated to Critical).
 *  2) Seasonal weather risks (monsoon, winter freeze/rain, typhoon, extreme heat)
 *     whenever the venue setting has Outdoor / Semi-Outdoor / Indoor-Outdoor exposure.
 */
export function evaluateEventRiskFlags(params: RiskEvaluationInput): EventRiskFlag[] {
  const flags: EventRiskFlag[] = [];
  const daysUntil =
    typeof params.daysUntilEvent === 'number'
      ? Math.round(params.daysUntilEvent)
      : calculateDaysUntilEvent(params.eventDate, params.now);

  // 1. Lead-Time Risk Evaluation (< 14 days)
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

  // 2. Seasonal Weather Risk Evaluation for Outdoor / Semi-Outdoor / Indoor-Outdoor venues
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
  const region: VenueRegion | string = params.venue.region;

  // India & South Asia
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

  // Middle East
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

  // Asia-Pacific (split by sub-climate)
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
    } else {
      // Southeast Asia tropical monsoon
      if (month === 11 || month === 12 || month === 1 || (month >= 5 && month <= 10)) {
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
    }
    return flags;
  }

  // Europe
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

  // North America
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

  // Latin America & Africa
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

  // Global Urban / Fallback for any exposed Outdoor or Semi-Outdoor venue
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
