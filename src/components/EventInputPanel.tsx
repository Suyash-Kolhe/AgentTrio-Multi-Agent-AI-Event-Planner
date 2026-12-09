import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Clock,
  CloudRain,
  Play,
  Snowflake,
  Square,
} from 'lucide-react';
import type { CurrencyCode, DemoPreset, Venue } from '../types/planner';
import { CURRENCY_LIST, formatMoney } from '../utils/currency';
import { DEMO_PRESETS, EVENT_TYPE_PRESETS } from '../data/globalVenues';
import {
  calculateBudgetPreFlight,
  calculateDaysUntilEvent,
  evaluateVenueCapacity,
  type FormValidationErrors,
} from '../utils/planningMath';
import { evaluateEventRiskFlags } from '../utils/riskFlags';
import { VenueSelector } from './VenueSelector';

interface EventInputPanelProps {
  eventType: string;
  eventDate: string;
  currency: CurrencyCode;
  totalBudget: number;
  guests: number;
  notes: string;
  venues: Venue[];
  selectedVenue: Venue;
  venueSelectionSyncKey: number;
  activePresetId: string | null;
  validationErrors: FormValidationErrors;
  isRunning: boolean;
  isCollapsed: boolean;
  highlightedSection?: string | null;
  onToggleCollapse: () => void;
  onChangeEventType: (val: string) => void;
  onChangeEventDate: (val: string) => void;
  onChangeCurrency: (val: CurrencyCode) => void;
  onChangeTotalBudget: (val: number) => void;
  onChangeGuests: (val: number) => void;
  onChangeNotes: (val: string) => void;
  onSelectVenue: (venue: Venue) => void;
  onAddDiscoveredVenues: (venues: Venue[]) => void;
  onOpenCustomModal: () => void;
  onApplyPreset: (preset: DemoPreset) => void;
  onRunPlan: () => void;
  onCancelRun: () => void;
}

export function EventInputPanel({
  eventType,
  eventDate,
  currency,
  totalBudget,
  guests,
  notes,
  venues,
  selectedVenue,
  venueSelectionSyncKey,
  activePresetId,
  validationErrors,
  isRunning,
  isCollapsed,
  highlightedSection = null,
  onToggleCollapse,
  onChangeEventType,
  onChangeEventDate,
  onChangeCurrency,
  onChangeTotalBudget,
  onChangeGuests,
  onChangeNotes,
  onSelectVenue,
  onAddDiscoveredVenues,
  onOpenCustomModal,
  onApplyPreset,
  onRunPlan,
  onCancelRun,
}: EventInputPanelProps) {
  const daysUntil = calculateDaysUntilEvent(eventDate);
  const capStatus = evaluateVenueCapacity(guests, selectedVenue.max_capacity);
  const preFlight = calculateBudgetPreFlight(
    totalBudget,
    guests,
    selectedVenue.estimated_rental_cost_usd,
    currency
  );
  const preFlightRiskFlags = evaluateEventRiskFlags({
    eventDate,
    venue: selectedVenue,
    daysUntilEvent: daysUntil,
  });

  return (
    <section
      id="event-brief"
      className={`no-print glass-panel scroll-mt-24 rounded-2xl transition-shadow ${
        highlightedSection === 'event-brief' ? 'section-spotlight' : ''
      }`}
    >
      {/* Presets Strip & Collapse Control */}
      <div className="flex flex-col gap-3 border-b border-[#f5efe2]/10 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-[11px] font-medium uppercase tracking-[0.14em] text-[#f5efe2]/55">
            One-Click Demo Presets:
          </span>
          {DEMO_PRESETS.map((preset) => {
            const isActive = activePresetId === preset.id;
            const isStressTest = preset.id === 'preset-stress-test';
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onApplyPreset(preset)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? isStressTest
                      ? 'border-[#f0a060]/70 bg-[#2b1d12] text-[#ffd8a8]'
                      : 'border-[#dcc8ff]/65 bg-[#231936] text-[#dcc8ff]'
                    : isStressTest
                      ? 'border-[#f0a060]/30 bg-[#1a1314] text-[#ffd8a8]/85 hover:border-[#f0a060]/60 hover:bg-[#241812]'
                      : 'border-[#f5efe2]/14 bg-[#0d0a12] text-[#f5efe2]/78 hover:border-[#f5efe2]/30 hover:text-[#f5efe2]'
                }`}
              >
                {isStressTest && (
                  <AlertTriangle className="h-3.5 w-3.5 text-[#f0a060]" aria-hidden="true" />
                )}
                <span>{preset.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          aria-expanded={!isCollapsed}
          onClick={onToggleCollapse}
          className="inline-flex items-center gap-1.5 self-start rounded-full border border-[#f5efe2]/16 bg-[#0d0a12] px-3.5 py-1.5 text-xs font-medium text-[#f5efe2]/80 hover:border-[#f5efe2]/32 hover:text-[#f5efe2] transition-colors whitespace-nowrap shrink-0 cursor-pointer lg:self-auto"
        >
          {isCollapsed ? (
            <>
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              Edit Event Inputs
            </>
          ) : (
            <>
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              Collapse Inputs
            </>
          )}
        </button>
      </div>

      <div className="smooth-accordion" data-open={isCollapsed ? 'true' : 'false'}>
        <div className="smooth-accordion-inner">
          <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 text-xs text-[#f5efe2]/72">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-[#f5efe2]">{eventType}</span>
              <span aria-hidden="true" className="text-[#f5efe2]/35">
                ·
              </span>
              <span className="font-mono tabular-nums">{eventDate}</span>
              <span aria-hidden="true" className="text-[#f5efe2]/35">
                ·
              </span>
              <span className="font-mono tabular-nums">
                {formatMoney(totalBudget, currency)} ({currency})
              </span>
              <span aria-hidden="true" className="text-[#f5efe2]/35">
                ·
              </span>
              <span className="font-mono tabular-nums">{guests} guests</span>
              <span aria-hidden="true" className="text-[#f5efe2]/35">
                ·
              </span>
              <span>
                {selectedVenue.name} ({selectedVenue.city})
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {capStatus.isOverCapacity && (
                <span className="inline-flex items-center gap-1 font-semibold text-[#ff7fb0]">
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                  Over venue capacity (+{capStatus.excessGuests})
                </span>
              )}
              {preFlightRiskFlags.length > 0 && (
                <span className="inline-flex items-center gap-1 font-semibold text-[#ffd8a8]">
                  <CloudRain className="h-3.5 w-3.5" aria-hidden="true" />
                  {preFlightRiskFlags.length} Weather / Lead-Time Flag
                  {preFlightRiskFlags.length === 1 ? '' : 's'}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="smooth-accordion" data-open={!isCollapsed ? 'true' : 'false'}>
        <div className="smooth-accordion-inner">
          <div className="space-y-6 p-5 sm:p-6">
          {/* Core Parameters Grid */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-12">
            {/* Event Type + Quick-Select Buttons */}
            <div className="xl:col-span-4">
              <label
                htmlFor="event-type-input"
                className="block text-[11px] font-medium uppercase tracking-[0.14em] text-[#f5efe2]/68"
              >
                Event Type
              </label>
              <input
                id="event-type-input"
                type="text"
                value={eventType}
                onChange={(e) => onChangeEventType(e.target.value)}
                placeholder="e.g., College Tech Fest, Global Summit"
                className={`mt-1.5 w-full rounded-xl border glass-input px-3.5 py-2.5 text-sm text-[#f5efe2] placeholder:text-[#f5efe2]/35 focus:outline-none focus:ring-2 ${
                  validationErrors.eventType
                    ? 'border-[#d8466e] focus:border-[#ff7fb0] focus:ring-[#d8466e]/25'
                    : 'border-[#f5efe2]/18 focus:border-[#dcc8ff]/70 focus:ring-[#9c7be0]/20'
                }`}
              />
              {validationErrors.eventType && (
                <p role="alert" className="mt-1 text-xs text-[#ff7fb0]">
                  {validationErrors.eventType}
                </p>
              )}
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {EVENT_TYPE_PRESETS.map((typeOption) => {
                  const selected = eventType.toLowerCase() === typeOption.toLowerCase();
                  return (
                    <button
                      key={typeOption}
                      type="button"
                      onClick={() => onChangeEventType(typeOption)}
                      className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        selected
                          ? 'border-[#dcc8ff]/65 bg-[#231936] text-[#dcc8ff]'
                          : 'border-[#f5efe2]/12 bg-[#0d0a12] text-[#f5efe2]/65 hover:border-[#f5efe2]/28 hover:text-[#f5efe2]'
                      }`}
                    >
                      {typeOption}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Event Date */}
            <div className="xl:col-span-2">
              <label
                htmlFor="event-date-input"
                className="block text-[11px] font-medium uppercase tracking-[0.14em] text-[#f5efe2]/68"
              >
                Event Date
              </label>
              <input
                id="event-date-input"
                type="date"
                value={eventDate}
                onChange={(e) => onChangeEventDate(e.target.value)}
                className={`mt-1.5 w-full rounded-xl border glass-input px-3.5 py-2.5 font-mono text-sm tabular-nums text-[#f5efe2] focus:outline-none focus:ring-2 ${
                  validationErrors.eventDate
                    ? 'border-[#d8466e] focus:border-[#ff7fb0] focus:ring-[#d8466e]/25'
                    : 'border-[#f5efe2]/18 focus:border-[#dcc8ff]/70 focus:ring-[#9c7be0]/20'
                }`}
              />
              {validationErrors.eventDate ? (
                <p role="alert" className="mt-1 text-xs text-[#ff7fb0]">
                  {validationErrors.eventDate}
                </p>
              ) : (
                <p
                  className={`mt-1.5 font-mono text-[11px] tabular-nums ${
                    daysUntil < 0 || daysUntil <= 7
                      ? 'font-semibold text-[#ff7fb0]'
                      : daysUntil < 14
                        ? 'font-semibold text-[#ffd8a8]'
                        : 'text-[#f5efe2]/52'
                  }`}
                >
                  {daysUntil >= 0
                    ? `${daysUntil} days from today${daysUntil < 14 ? ' · Tight lead time' : ''}`
                    : `${Math.abs(daysUntil)} days ago`}
                </p>
              )}
            </div>

            {/* Currency + Total Budget */}
            <div className="xl:col-span-3">
              <label
                htmlFor="total-budget-input"
                className="block text-[11px] font-medium uppercase tracking-[0.14em] text-[#f5efe2]/68"
              >
                Currency & Total Budget
              </label>
              <div className="mt-1.5 flex gap-2">
                <select
                  aria-label="Currency"
                  value={currency}
                  onChange={(e) => onChangeCurrency(e.target.value as CurrencyCode)}
                  className="w-24 shrink-0 rounded-xl border border-[#f5efe2]/18 glass-input px-2.5 py-2.5 text-xs font-semibold text-[#f5efe2] focus:border-[#dcc8ff]/70 focus:outline-none focus:ring-2 focus:ring-[#9c7be0]/20"
                >
                  {CURRENCY_LIST.map((curr) => (
                    <option key={curr.code} value={curr.code} className="bg-[#13101a] text-[#f5efe2]">
                      {curr.label}
                    </option>
                  ))}
                </select>
                <input
                  id="total-budget-input"
                  type="number"
                  min={1}
                  step="any"
                  value={Number.isFinite(totalBudget) && totalBudget > 0 ? totalBudget : ''}
                  onChange={(e) => onChangeTotalBudget(Number(e.target.value))}
                  placeholder="185000"
                  className={`w-full rounded-xl border glass-input px-3.5 py-2.5 font-mono text-sm tabular-nums text-[#f5efe2] placeholder:text-[#f5efe2]/35 focus:outline-none focus:ring-2 ${
                    validationErrors.totalBudget
                      ? 'border-[#d8466e] focus:border-[#ff7fb0] focus:ring-[#d8466e]/25'
                      : 'border-[#f5efe2]/18 focus:border-[#dcc8ff]/70 focus:ring-[#9c7be0]/20'
                  }`}
                />
              </div>
              {validationErrors.totalBudget ? (
                <p role="alert" className="mt-1 text-xs text-[#ff7fb0]">
                  {validationErrors.totalBudget}
                </p>
              ) : (
                <p
                  className={`mt-1.5 font-mono text-[11px] tabular-nums ${
                    preFlight.venueExceedsTotalBudget ? 'font-semibold text-[#ff7fb0]' : 'text-[#f5efe2]/52'
                  }`}
                >
                  {preFlight.venueExceedsTotalBudget
                    ? `Venue rental (${formatMoney(preFlight.convertedVenueCost, currency)}) exceeds budget`
                    : `${formatMoney(preFlight.perGuestBudget, currency)}/guest · ${formatMoney(preFlight.remainingNetBudget, currency)} net after venue`}
                </p>
              )}
            </div>

            {/* Number of Guests */}
            <div className="xl:col-span-3">
              <label
                htmlFor="guest-count-input"
                className="block text-[11px] font-medium uppercase tracking-[0.14em] text-[#f5efe2]/68"
              >
                Number of Guests
              </label>
              <input
                id="guest-count-input"
                type="number"
                min={1}
                step={1}
                value={Number.isFinite(guests) && guests > 0 ? guests : ''}
                onChange={(e) => onChangeGuests(Number(e.target.value))}
                placeholder="320"
                className={`mt-1.5 w-full rounded-xl border glass-input px-3.5 py-2.5 font-mono text-sm tabular-nums text-[#f5efe2] placeholder:text-[#f5efe2]/35 focus:outline-none focus:ring-2 ${
                  validationErrors.guests
                    ? 'border-[#d8466e] focus:border-[#ff7fb0] focus:ring-[#d8466e]/25'
                    : capStatus.isOverCapacity
                      ? 'border-[#d8466e]/70 bg-[#24101a]/70 focus:border-[#ff7fb0] focus:ring-[#d8466e]/25'
                      : 'border-[#f5efe2]/18 focus:border-[#dcc8ff]/70 focus:ring-[#9c7be0]/20'
                }`}
              />
              {validationErrors.guests ? (
                <p role="alert" className="mt-1 text-xs text-[#ff7fb0]">
                  {validationErrors.guests}
                </p>
              ) : capStatus.isOverCapacity ? (
                <p className="mt-1.5 flex items-center gap-1 text-[11px] font-semibold text-[#ff7fb0]">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Exceeds {selectedVenue.name} max ({selectedVenue.max_capacity}) by +{capStatus.excessGuests}
                </p>
              ) : (
                <p className="mt-1.5 font-mono text-[11px] tabular-nums text-[#f5efe2]/52">
                  {capStatus.utilizationPct}% of {selectedVenue.max_capacity.toLocaleString()} max capacity
                </p>
              )}
            </div>
          </div>

          {/* Automatic Pre-Flight Weather & Lead-Time Risk Flags (checked by Mastermind) */}
          {preFlightRiskFlags.length > 0 && (
            <div
              data-testid="preflight-risk-flags"
              role="region"
              aria-label="Mastermind Weather and Lead-Time Risk Flags"
              className={
                preFlightRiskFlags.length === 1
                  ? 'grid grid-cols-1 gap-3'
                  : 'grid grid-cols-1 gap-3 md:grid-cols-2'
              }
            >
              {preFlightRiskFlags.map((flag) => {
                const isCritical = flag.severity === 'Critical';
                const isWeather = flag.type === 'weather';
                const isWinter = isWeather && /winter|freeze|snow|chill/i.test(`${flag.title} ${flag.season ?? ''}`);
                return (
                  <div
                    key={flag.id}
                    className={`rounded-xl border p-3.5 text-xs ${
                      isCritical
                        ? 'border-[#d8466e]/55 bg-[#2a1120]/72 text-[#ffdce9]'
                        : 'border-[#f0a060]/45 bg-[#281b12]/72 text-[#ffe5c6]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 font-semibold">
                        {isWeather ? (
                          isWinter ? (
                            <Snowflake
                              className={`h-3.5 w-3.5 shrink-0 ${isCritical ? 'text-[#ff7fb0]' : 'text-[#f0a060]'}`}
                              aria-hidden="true"
                            />
                          ) : (
                            <CloudRain
                              className={`h-3.5 w-3.5 shrink-0 ${isCritical ? 'text-[#ff7fb0]' : 'text-[#f0a060]'}`}
                              aria-hidden="true"
                            />
                          )
                        ) : (
                          <Clock
                            className={`h-3.5 w-3.5 shrink-0 ${isCritical ? 'text-[#ff7fb0]' : 'text-[#f0a060]'}`}
                            aria-hidden="true"
                          />
                        )}
                        <span>{flag.title}</span>
                      </div>
                      <span
                        className={`font-mono text-[10px] uppercase tracking-[0.12em] shrink-0 ${
                          isCritical ? 'text-[#ff7fb0]' : 'text-[#ffd8a8]'
                        }`}
                      >
                        {flag.severity} · {isWeather ? 'Weather' : 'Lead Time'}
                      </span>
                    </div>
                    <p className="mt-1.5 leading-relaxed opacity-90">{flag.detail}</p>
                    <p className="mt-1 text-[11px] opacity-80">
                      <span className="font-semibold">Mastermind Mitigation:</span> {flag.mitigation}
                    </p>
                  </div>
                );
              })}
            </div>
          )}

          {/* Global Scrollable Venue Selector */}
          <VenueSelector
            venues={venues}
            selectedVenueId={selectedVenue.id}
            selectionSyncKey={venueSelectionSyncKey}
            currency={currency}
            guests={guests}
            isHighlighted={highlightedSection === 'venue-catalog'}
            onSelectVenue={onSelectVenue}
            onAddDiscoveredVenues={onAddDiscoveredVenues}
            onOpenCustomModal={onOpenCustomModal}
          />

          {/* Constraints / Notes + Execute Footer */}
          <div className="flex flex-col gap-4 border-t border-[#f5efe2]/10 pt-5 lg:flex-row lg:items-end">
            <div className="flex-1">
              <label
                htmlFor="event-notes-input"
                className="block text-[11px] font-medium uppercase tracking-[0.14em] text-[#f5efe2]/68"
              >
                Optional Constraints & Special Notes
              </label>
              <textarea
                id="event-notes-input"
                rows={2}
                value={notes}
                onChange={(e) => onChangeNotes(e.target.value)}
                placeholder="e.g., Vegetarian catering only, Need multi-camera live streaming, International travel speakers..."
                className="mt-1.5 w-full rounded-xl border border-[#f5efe2]/18 glass-input px-3.5 py-2.5 text-sm text-[#f5efe2] placeholder:text-[#f5efe2]/35 focus:border-[#dcc8ff]/70 focus:outline-none focus:ring-2 focus:ring-[#9c7be0]/20"
              />
            </div>

            <div className="flex flex-col items-stretch gap-2.5 sm:flex-row sm:items-center lg:shrink-0">
              <div className="glass-subcard rounded-xl px-4 py-2.5 text-xs">
                <div className="text-[10px] uppercase tracking-[0.14em] text-[#f5efe2]/48">
                  Selected Venue
                </div>
                <div className="mt-0.5 max-w-[260px] truncate font-medium text-[#f5efe2]">
                  {selectedVenue.name}
                </div>
              </div>

              {isRunning ? (
                <button
                  type="button"
                  onClick={onCancelRun}
                  className="inline-flex items-center justify-center gap-2 rounded-full border border-[#d8466e]/55 bg-[#29111d] px-6 py-3 text-xs font-semibold uppercase tracking-[0.14em] text-[#ff7fb0] hover:bg-[#381627] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  Stop Pipeline
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onRunPlan}
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-[#f5efe2] px-6 py-3 text-xs font-semibold uppercase tracking-[0.14em] text-[#151510] hover:bg-[#fffbf2] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  Run Multi-Agent Plan
                </button>
              )}
            </div>
          </div>
          </div>
        </div>
      </div>
    </section>
  );
}
