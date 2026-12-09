import type {
  BudgetSplitItem,
  CurrencyCode,
  RegionFilter,
  Venue,
} from '../types/planner';
import { convertUsdToCurrency } from './currency';

export function getFutureDateIso(daysFromNow: number, baseDate: Date = new Date()): string {
  const target = new Date(baseDate.getTime() + daysFromNow * 24 * 60 * 60 * 1000);
  const year = target.getFullYear();
  const month = String(target.getMonth() + 1).padStart(2, '0');
  const day = String(target.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function calculateDaysUntilEvent(eventDateIso: string, now: Date = new Date()): number {
  if (!eventDateIso) return 0;
  const parts = eventDateIso.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return 0;
  const eventUtc = Date.UTC(parts[0], parts[1] - 1, parts[2]);
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((eventUtc - todayUtc) / (24 * 60 * 60 * 1000));
}

export interface CapacityStatus {
  isOverCapacity: boolean;
  isNearCapacity: boolean;
  excessGuests: number;
  utilizationPct: number;
}

export function evaluateVenueCapacity(guests: number, maxCapacity: number): CapacityStatus {
  const safeGuests = Math.max(0, Number.isFinite(guests) ? guests : 0);
  const safeCap = Math.max(1, Number.isFinite(maxCapacity) ? maxCapacity : 1);
  const excessGuests = Math.max(0, safeGuests - safeCap);
  const utilizationPct = Math.round((safeGuests / safeCap) * 100);
  return {
    isOverCapacity: safeGuests > safeCap,
    isNearCapacity: safeGuests <= safeCap && utilizationPct >= 85,
    excessGuests,
    utilizationPct,
  };
}

export interface BudgetPreFlight {
  convertedVenueCost: number;
  remainingNetBudget: number;
  perGuestBudget: number;
  venueCostSharePct: number;
  venueExceedsTotalBudget: boolean;
}

export function calculateBudgetPreFlight(
  totalBudget: number,
  guests: number,
  venueCostUsd: number,
  currency: CurrencyCode
): BudgetPreFlight {
  const safeBudget = Math.max(0, Number.isFinite(totalBudget) ? totalBudget : 0);
  const safeGuests = Math.max(1, Number.isFinite(guests) ? guests : 1);
  const convertedVenueCost = convertUsdToCurrency(venueCostUsd, currency);
  const remainingNetBudget = safeBudget - convertedVenueCost;
  const perGuestBudget = Math.round(safeBudget / safeGuests);
  const venueCostSharePct =
    safeBudget > 0 ? Math.round((convertedVenueCost / safeBudget) * 100) : 0;

  return {
    convertedVenueCost,
    remainingNetBudget,
    perGuestBudget,
    venueCostSharePct,
    venueExceedsTotalBudget: convertedVenueCost > safeBudget,
  };
}

export interface BudgetAuditMetrics {
  totalAllocated: number;
  contingencyAmount: number;
  contingencyPct: number;
  venueAndOpsAmount: number;
  varianceFromBudget: number;
  exceedsTotalBudget: boolean;
  contingencyTooLow: boolean;
}

export function analyzeBudgetSplit(
  items: BudgetSplitItem[],
  totalBudget: number
): BudgetAuditMetrics {
  const safeBudget = Math.max(1, totalBudget);
  const totalAllocated = items.reduce(
    (sum, item) => sum + (Number.isFinite(item.allocated_amount) ? item.allocated_amount : 0),
    0
  );

  const contingencyAmount = items
    .filter((item) => /contingenc|buffer|reserve|emergency/i.test(item.category))
    .reduce(
      (sum, item) => sum + (Number.isFinite(item.allocated_amount) ? item.allocated_amount : 0),
      0
    );

  const venueAndOpsAmount = Math.max(0, totalAllocated - contingencyAmount);
  const contingencyPct = Number(((contingencyAmount / safeBudget) * 100).toFixed(1));
  const varianceFromBudget = totalBudget - totalAllocated;

  return {
    totalAllocated: Math.round(totalAllocated),
    contingencyAmount: Math.round(contingencyAmount),
    contingencyPct,
    venueAndOpsAmount: Math.round(venueAndOpsAmount),
    varianceFromBudget: Math.round(varianceFromBudget),
    exceedsTotalBudget: totalAllocated > totalBudget + 1,
    contingencyTooLow: contingencyPct < 5,
  };
}

export function filterVenues(
  venues: Venue[],
  regionFilter: RegionFilter,
  searchQuery: string
): Venue[] {
  const normalizedQuery = searchQuery.trim().toLowerCase();

  return venues.filter((venue) => {
    const matchesRegion =
      regionFilter === 'All Regions' ||
      venue.region === regionFilter ||
      venue.source === 'custom';

    if (!matchesRegion) return false;
    if (!normalizedQuery) return true;

    const haystack = [
      venue.name,
      venue.city,
      venue.country,
      venue.region,
      venue.setting,
      ...venue.included_amenities,
    ]
      .join(' ')
      .toLowerCase();

    return haystack.includes(normalizedQuery);
  });
}

export interface FormValidationErrors {
  eventType?: string;
  eventDate?: string;
  totalBudget?: string;
  guests?: string;
  selectedVenue?: string;
}

export function validateEventForm(input: {
  eventType: string;
  eventDate: string;
  totalBudget: number;
  guests: number;
  selectedVenue: Venue | null;
}): FormValidationErrors {
  const errors: FormValidationErrors = {};

  if (!input.eventType.trim() || input.eventType.trim().length < 2) {
    errors.eventType = 'Enter an event type (at least 2 characters).';
  }
  if (!input.eventDate) {
    errors.eventDate = 'Select an event date.';
  }
  if (!Number.isFinite(input.totalBudget) || input.totalBudget <= 0) {
    errors.totalBudget = 'Total budget must be greater than 0.';
  }
  if (!Number.isFinite(input.guests) || input.guests < 1 || !Number.isInteger(input.guests)) {
    errors.guests = 'Enter a whole number of guests (at least 1).';
  }
  if (!input.selectedVenue) {
    errors.selectedVenue = 'Select a venue from the carousel or create a custom venue.';
  }

  return errors;
}
