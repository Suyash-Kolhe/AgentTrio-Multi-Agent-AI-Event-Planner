import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateEventRiskFlags, isWeatherExposedSetting } from './riskFlags';

test('isWeatherExposedSetting distinguishes indoor from weather-exposed venues', () => {
  assert.equal(isWeatherExposedSetting('Indoor'), false);
  assert.equal(isWeatherExposedSetting('Outdoor'), true);
  assert.equal(isWeatherExposedSetting('Semi-Outdoor'), true);
  assert.equal(isWeatherExposedSetting('Indoor/Outdoor'), true);
});

test('flags tight booking lead time when event is fewer than 14 days away', () => {
  const now = new Date('2026-12-08T12:00:00Z');
  const indoorVenue = {
    name: 'Campus Main Auditorium',
    city: 'Pune',
    country: 'India',
    region: 'India & South Asia' as const,
    setting: 'Indoor' as const,
  };

  // 5 days away -> Critical lead time
  const critical = evaluateEventRiskFlags({
    eventDate: '2026-12-13',
    venue: indoorVenue,
    now,
  });
  assert.equal(critical.length, 1);
  assert.equal(critical[0].type, 'lead_time');
  assert.equal(critical[0].severity, 'Critical');

  // 10 days away -> Warning lead time (< 14 days)
  const warning = evaluateEventRiskFlags({
    eventDate: '2026-12-18',
    venue: indoorVenue,
    now,
  });
  assert.equal(warning.length, 1);
  assert.equal(warning[0].type, 'lead_time');
  assert.equal(warning[0].severity, 'Warning');

  // 20 days away -> No lead-time flag
  const comfortable = evaluateEventRiskFlags({
    eventDate: '2026-12-28',
    venue: indoorVenue,
    now,
  });
  assert.equal(comfortable.length, 0);
});

test('flags Southwest Monsoon risk for outdoor India venue in July', () => {
  const flags = evaluateEventRiskFlags({
    eventDate: '2027-07-15',
    venue: {
      name: 'Open-Air Central Lawn',
      city: 'Bengaluru',
      country: 'India',
      region: 'India & South Asia',
      setting: 'Outdoor',
    },
    daysUntilEvent: 60,
  });

  const weather = flags.find((f) => f.type === 'weather');
  assert.ok(weather);
  assert.equal(weather.severity, 'Critical');
  assert.match(weather.title, /Monsoon/i);
});

test('flags winter cold/snow risk for outdoor European or North American venue in January', () => {
  const europeFlags = evaluateEventRiskFlags({
    eventDate: '2027-01-20',
    venue: {
      name: 'Spree Terrace Pavilion',
      city: 'Berlin',
      country: 'Germany',
      region: 'Europe',
      setting: 'Outdoor',
    },
    daysUntilEvent: 40,
  });
  const euWeather = europeFlags.find((f) => f.type === 'weather');
  assert.ok(euWeather);
  assert.equal(euWeather.severity, 'Critical');
  assert.match(euWeather.title, /Winter/i);

  const naFlags = evaluateEventRiskFlags({
    eventDate: '2027-01-22',
    venue: {
      name: 'Millennium Lawn',
      city: 'Chicago',
      country: 'USA',
      region: 'North America',
      setting: 'Outdoor',
    },
    daysUntilEvent: 45,
  });
  const naWeather = naFlags.find((f) => f.type === 'weather');
  assert.ok(naWeather);
  assert.equal(naWeather.severity, 'Critical');
  assert.match(naWeather.title, /Winter/i);
});

test('flags Southern Hemisphere winter for Sydney outdoor venue in July and desert heat for Dubai', () => {
  const sydneyFlags = evaluateEventRiskFlags({
    eventDate: '2027-07-10',
    venue: {
      name: 'Harbour Lawn',
      city: 'Sydney',
      country: 'Australia',
      region: 'Asia-Pacific',
      setting: 'Outdoor',
    },
    daysUntilEvent: 50,
  });
  assert.ok(sydneyFlags.some((f) => f.type === 'weather' && /Winter/i.test(f.title)));

  const dubaiFlags = evaluateEventRiskFlags({
    eventDate: '2027-07-10',
    venue: {
      name: 'Creek Open Courtyard',
      city: 'Dubai',
      country: 'UAE',
      region: 'Middle East',
      setting: 'Outdoor',
    },
    daysUntilEvent: 50,
  });
  assert.ok(dubaiFlags.some((f) => f.type === 'weather' && /Heat/i.test(f.title)));
});

test('does not emit outdoor weather risk flags for fully Indoor venues', () => {
  const flags = evaluateEventRiskFlags({
    eventDate: '2027-07-15',
    venue: {
      name: 'Jio World Convention Centre',
      city: 'Mumbai',
      country: 'India',
      region: 'India & South Asia',
      setting: 'Indoor',
    },
    daysUntilEvent: 45,
  });
  assert.equal(flags.length, 0);
});

test('flags both lead-time and winter exposure together for 9-day Semi-Outdoor Stress Test', () => {
  const flags = evaluateEventRiskFlags({
    eventDate: '2026-12-17',
    venue: {
      name: 'Rooftop Sky Lounge',
      city: 'Global Urban',
      country: 'Worldwide',
      region: 'Global Urban',
      setting: 'Semi-Outdoor',
    },
    daysUntilEvent: 9,
  });
  assert.equal(flags.length, 2);
  assert.ok(flags.some((f) => f.type === 'lead_time'));
  assert.ok(flags.some((f) => f.type === 'weather' && /Winter/i.test(f.title)));
});
