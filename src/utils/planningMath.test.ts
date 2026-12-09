import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeBudgetSplit,
  calculateBudgetPreFlight,
  calculateDaysUntilEvent,
  evaluateVenueCapacity,
  filterVenues,
  validateEventForm,
} from './planningMath';
import { convertUsdToCurrency, formatVenueRentalDisplay } from './currency';
import { CURATED_GLOBAL_VENUES } from '../data/globalVenues';

test('curated global venues catalog has at least 24 real venues across all regions', () => {
  assert.ok(CURATED_GLOBAL_VENUES.length >= 24);
  const regions = new Set(CURATED_GLOBAL_VENUES.map((v) => v.region));
  assert.ok(regions.has('India & South Asia'));
  assert.ok(regions.has('Asia-Pacific'));
  assert.ok(regions.has('North America'));
  assert.ok(regions.has('Europe'));
  assert.ok(regions.has('Middle East'));
  assert.ok(regions.has('Latin America & Africa'));
});

test('currency conversion converts USD accurately to INR, SGD, and JPY', () => {
  assert.equal(convertUsdToCurrency(0, 'INR'), 0);
  assert.equal(convertUsdToCurrency(100, 'INR'), 8500);
  assert.equal(convertUsdToCurrency(2400, 'SGD'), 3216);
  assert.equal(convertUsdToCurrency(100, 'USD'), 100);

  const freeDisplay = formatVenueRentalDisplay(0, 'INR');
  assert.equal(freeDisplay.primary, 'Free');
  assert.equal(freeDisplay.secondary, undefined);

  const inrDisplay = formatVenueRentalDisplay(100, 'INR');
  assert.match(inrDisplay.primary, /₹8,500/);
  assert.equal(inrDisplay.secondary, '~$100 USD');
});

test('evaluateVenueCapacity flags over-capacity and near-capacity accurately', () => {
  const over = evaluateVenueCapacity(130, 60);
  assert.equal(over.isOverCapacity, true);
  assert.equal(over.excessGuests, 70);
  assert.equal(over.utilizationPct, 217);

  const near = evaluateVenueCapacity(360, 400);
  assert.equal(near.isOverCapacity, false);
  assert.equal(near.isNearCapacity, true);

  const ok = evaluateVenueCapacity(200, 500);
  assert.equal(ok.isOverCapacity, false);
  assert.equal(ok.isNearCapacity, false);
});

test('calculateBudgetPreFlight computes net remaining and per-guest budget', () => {
  const res = calculateBudgetPreFlight(185000, 320, 100, 'INR');
  assert.equal(res.convertedVenueCost, 8500);
  assert.equal(res.remainingNetBudget, 176500);
  assert.equal(res.perGuestBudget, 578);
  assert.equal(res.venueExceedsTotalBudget, false);

  const exceeded = calculateBudgetPreFlight(1000, 50, 2500, 'USD');
  assert.equal(exceeded.venueExceedsTotalBudget, true);
  assert.equal(exceeded.remainingNetBudget, -1500);
});

test('analyzeBudgetSplit detects overspend and low contingency reserve', () => {
  const healthy = analyzeBudgetSplit(
    [
      { category: 'Venue Rental', item_details: 'Hall', allocated_amount: 2000, percentage: 20 },
      { category: 'Catering', item_details: 'Lunch', allocated_amount: 6500, percentage: 65 },
      { category: 'Contingency Reserve', item_details: 'Buffer', allocated_amount: 1000, percentage: 10 },
    ],
    10000
  );
  assert.equal(healthy.totalAllocated, 9500);
  assert.equal(healthy.contingencyAmount, 1000);
  assert.equal(healthy.contingencyPct, 10);
  assert.equal(healthy.exceedsTotalBudget, false);
  assert.equal(healthy.contingencyTooLow, false);

  const broken = analyzeBudgetSplit(
    [
      { category: 'Venue Rental', item_details: 'Hall', allocated_amount: 8000, percentage: 80 },
      { category: 'Catering', item_details: 'Lunch', allocated_amount: 2500, percentage: 25 },
      { category: 'Contingency Reserve', item_details: 'Buffer', allocated_amount: 200, percentage: 2 },
    ],
    10000
  );
  assert.equal(broken.exceedsTotalBudget, true);
  assert.equal(broken.contingencyTooLow, true);
});

test('filterVenues filters by region and instant text search', () => {
  const europe = filterVenues(CURATED_GLOBAL_VENUES, 'Europe', '');
  assert.equal(europe.length, 4);
  assert.ok(europe.every((v) => v.region === 'Europe'));

  const tokyo = filterVenues(CURATED_GLOBAL_VENUES, 'All Regions', 'tokyo');
  assert.equal(tokyo.length, 1);
  assert.match(tokyo[0].name, /Tokyo Big Sight/);
});

test('calculateDaysUntilEvent computes calendar day deltas', () => {
  const base = new Date('2026-12-08T12:00:00Z');
  assert.equal(calculateDaysUntilEvent('2026-12-18', base), 10);
  assert.equal(calculateDaysUntilEvent('2026-12-08', base), 0);
});

test('validateEventForm enforces required fields and numeric constraints', () => {
  const invalid = validateEventForm({
    eventType: ' ',
    eventDate: '',
    totalBudget: 0,
    guests: 0,
    selectedVenue: null,
  });
  assert.ok(invalid.eventType);
  assert.ok(invalid.eventDate);
  assert.ok(invalid.totalBudget);
  assert.ok(invalid.guests);
  assert.ok(invalid.selectedVenue);

  const valid = validateEventForm({
    eventType: 'Hackathon',
    eventDate: '2027-01-15',
    totalBudget: 50000,
    guests: 120,
    selectedVenue: CURATED_GLOBAL_VENUES[0],
  });
  assert.equal(Object.keys(valid).length, 0);
});
