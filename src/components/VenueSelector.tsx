import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  FileCheck2,
  Loader2,
  Plus,
  Search,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import type { CityDiscoveryIntel, CurrencyCode, RegionFilter, Venue } from '../types/planner';
import { REGION_FILTERS } from '../data/globalVenues';
import { convertUsdToCurrency, formatMoney, formatVenueRentalDisplay } from '../utils/currency';
import { evaluateVenueCapacity, filterVenues } from '../utils/planningMath';
import { discoverVenuesInCity } from '../services/agentOrchestrator';

interface VenueSelectorProps {
  venues: Venue[];
  selectedVenueId: string;
  selectionSyncKey: number;
  currency: CurrencyCode;
  guests: number;
  isHighlighted?: boolean;
  onSelectVenue: (venue: Venue) => void;
  onAddDiscoveredVenues: (newVenues: Venue[]) => void;
  onOpenCustomModal: () => void;
}

export function VenueSelector({
  venues,
  selectedVenueId,
  selectionSyncKey,
  currency,
  guests,
  isHighlighted = false,
  onSelectVenue,
  onAddDiscoveredVenues,
  onOpenCustomModal,
}: VenueSelectorProps) {
  const [regionFilter, setRegionFilter] = useState<RegionFilter>('All Regions');
  const [searchQuery, setSearchQuery] = useState('');
  const [cityDiscoveryInput, setCityDiscoveryInput] = useState('');
  const [isDiscovering, setIsDiscovering] = useState(false);
  const [discoveryError, setDiscoveryError] = useState<string | null>(null);
  const [discoverySuccess, setDiscoverySuccess] = useState<string | null>(null);
  const [cityIntel, setCityIntel] = useState<CityDiscoveryIntel | null>(null);

  const carouselRef = useRef<HTMLDivElement | null>(null);
  const discoveryInputRef = useRef<HTMLInputElement | null>(null);
  const cardRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => {
    if (selectionSyncKey === 0) return;
    setRegionFilter('All Regions');
    setSearchQuery('');
    requestAnimationFrame(() => {
      const targetCard = cardRefs.current[selectedVenueId];
      targetCard?.scrollIntoView({
        behavior: 'smooth',
        inline: 'center',
        block: 'nearest',
      });
    });
  }, [selectionSyncKey, selectedVenueId]);

  const filteredVenues = filterVenues(venues, regionFilter, searchQuery);

  const scrollCarousel = (direction: 'left' | 'right') => {
    const el = carouselRef.current;
    if (!el) return;
    const distance = Math.max(320, el.clientWidth * 0.72);
    el.scrollBy({
      left: direction === 'left' ? -distance : distance,
      behavior: 'smooth',
    });
  };

  const handleDiscoverCity = async () => {
    const targetCity = (cityDiscoveryInput || searchQuery).trim();
    if (targetCity.length < 2) {
      setDiscoveryError(
        'Type any city name worldwide (e.g., Tokyo, Berlin, Austin, Nairobi) to discover real venues.'
      );
      discoveryInputRef.current?.focus();
      return;
    }

    setDiscoveryError(null);
    setDiscoverySuccess(null);
    setIsDiscovering(true);

    try {
      const { venues: discovered, cityIntel: intel } = await discoverVenuesInCity(targetCity);
      if (discovered.length === 0) {
        setDiscoveryError(
          `No venues were returned for "${targetCity}". Try a larger nearby metro area.`
        );
      } else {
        onAddDiscoveredVenues(discovered);
        setCityIntel(intel);
        setRegionFilter('All Regions');
        setSearchQuery('');
        setCityDiscoveryInput('');
        setDiscoverySuccess(
          `Added ${discovered.length} real venues in ${intel?.city || targetCity} with local catering & permit estimates.`
        );
        requestAnimationFrame(() => {
          carouselRef.current?.scrollTo({ left: 0, behavior: 'smooth' });
        });
      }
    } catch (err) {
      setDiscoveryError(
        err instanceof Error ? err.message : 'Unable to discover venues right now.'
      );
    } finally {
      setIsDiscovering(false);
    }
  };

  return (
    <section
      id="venue-catalog"
      className={`scroll-mt-24 rounded-xl border-t border-[#f5efe2]/10 pt-5 transition-shadow ${
        isHighlighted ? 'section-spotlight px-3 pb-3 -mx-3' : ''
      }`}
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="font-display text-2xl font-normal tracking-wide text-[#f5efe2]">
            Global Venue Selector
          </h2>
          <p className="mt-0.5 text-xs text-[#f5efe2]/55">
            Showing {filteredVenues.length} of {venues.length} venues · Rental costs automatically converted to {currency}
          </p>
        </div>

        {/* Search + Live AI City Discovery Controls */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1 sm:w-64">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#f5efe2]/40"
              aria-hidden="true"
            />
            <input
              type="text"
              aria-label="Filter venues by name, city, or country"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter venue, city, country..."
              className="w-full rounded-xl border border-[#f5efe2]/18 glass-input py-2 pl-8 pr-8 text-xs text-[#f5efe2] placeholder:text-[#f5efe2]/35 focus:border-[#dcc8ff]/70 focus:outline-none focus:ring-2 focus:ring-[#9c7be0]/20"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear venue search"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#f5efe2]/45 hover:text-[#f5efe2] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              ref={discoveryInputRef}
              type="text"
              aria-label="City name for AI venue discovery"
              value={cityDiscoveryInput}
              onChange={(e) => {
                setCityDiscoveryInput(e.target.value);
                if (discoveryError) setDiscoveryError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleDiscoverCity();
                }
              }}
              placeholder="Any city (e.g. Nairobi, Zurich)"
              className="w-full sm:w-48 rounded-xl border border-[#f5efe2]/18 glass-input px-3 py-2 text-xs text-[#f5efe2] placeholder:text-[#f5efe2]/35 focus:border-[#dcc8ff]/70 focus:outline-none focus:ring-2 focus:ring-[#9c7be0]/20"
            />
            <button
              type="button"
              onClick={() => void handleDiscoverCity()}
              disabled={isDiscovering}
              className="inline-flex items-center justify-center gap-1.5 rounded-full border border-[#dcc8ff]/45 bg-[#231936] px-4 py-2 text-xs font-semibold text-[#dcc8ff] hover:border-[#dcc8ff]/80 hover:bg-[#2d2045] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isDiscovering ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Compass className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {isDiscovering ? 'Searching...' : 'Discover Venues in Any City'}
            </button>
          </div>
        </div>
      </div>

      {/* Discovery Feedback (Peach for warnings, Lilac for success — zero green) */}
      {discoveryError && (
        <div
          role="alert"
          className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-[#f0a060]/40 bg-[#281b12] px-3.5 py-2.5 text-xs text-[#ffd8a8]"
        >
          <span>{discoveryError}</span>
          <button
            type="button"
            onClick={() => setDiscoveryError(null)}
            aria-label="Dismiss discovery error"
            className="text-[#ffd8a8]/75 hover:text-[#ffd8a8] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {discoverySuccess && (
        <div
          role="status"
          className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-[#9c7be0]/45 bg-[#201633]/85 px-3.5 py-2.5 text-xs text-[#dcc8ff]"
        >
          <span>{discoverySuccess}</span>
          <button
            type="button"
            onClick={() => setDiscoverySuccess(null)}
            aria-label="Dismiss discovery notice"
            className="text-[#dcc8ff]/75 hover:text-[#dcc8ff] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* City Market Brief (Catering & Regional Permits) */}
      {cityIntel && (
        <div
          data-testid="city-market-intel"
          className="glass-subcard mt-3 rounded-xl p-4 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f5efe2]/10 pb-2.5">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#dcc8ff]">
              <Compass className="h-3.5 w-3.5" aria-hidden="true" />
              City Market Brief · {cityIntel.city}
            </span>
            <button
              type="button"
              onClick={() => setCityIntel(null)}
              aria-label="Close city market brief"
              className="text-[#f5efe2]/50 hover:text-[#f5efe2] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* Local Catering Per-Plate Estimate */}
            <div>
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#ffd8a8]">
                <UtensilsCrossed className="h-3.5 w-3.5" aria-hidden="true" />
                Local Catering Benchmark
              </div>
              <p className="mt-1.5 font-mono text-sm font-semibold tabular-nums text-[#f5efe2]">
                ~{formatMoney(convertUsdToCurrency(cityIntel.catering_per_plate_usd, currency), currency)} / guest
                {currency !== 'USD' && (
                  <span className="ml-1.5 text-xs font-normal text-[#f5efe2]/50">
                    (~${cityIntel.catering_per_plate_usd} USD)
                  </span>
                )}
              </p>
              <p className="mt-1 leading-relaxed text-[#f5efe2]/70">{cityIntel.catering_notes}</p>
            </div>

            {/* Regional Permit Requirements */}
            <div>
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#dcc8ff]">
                <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
                Regional Permit Requirements
              </div>
              <ul className="mt-1.5 space-y-1 text-[#f5efe2]/78">
                {cityIntel.regional_permits.map((permit, pIdx) => (
                  <li key={pIdx} className="leading-relaxed">
                    • {permit}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* Region Filter Row + Carousel Arrow Controls */}
      <div className="mt-3.5 flex items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Filter venues by region"
          className="venue-carousel-scroll flex items-center gap-1 overflow-x-auto rounded-full border border-[#f5efe2]/14 bg-[#0d0a16]/55 p-1 sm:flex-wrap"
        >
          {REGION_FILTERS.map((region) => {
            const active = regionFilter === region;
            return (
              <button
                key={region}
                type="button"
                aria-pressed={active}
                onClick={() => setRegionFilter(region)}
                className={`rounded-full px-3 py-1.5 text-xs font-medium transition-all duration-250 ease-out whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#f5efe2] text-[#151510] shadow-sm'
                    : 'text-[#f5efe2]/65 hover:text-[#f5efe2] hover:bg-[#f5efe2]/6'
                }`}
              >
                {region}
              </button>
            );
          })}
        </div>

        <div className="hidden sm:flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => scrollCarousel('left')}
            aria-label="Scroll venues left"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-[#f5efe2]/16 bg-[#0d0a12] text-[#f5efe2]/75 hover:border-[#f5efe2]/40 hover:text-[#f5efe2] transition-colors cursor-pointer"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => scrollCarousel('right')}
            aria-label="Scroll venues right"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-[#f5efe2]/16 bg-[#0d0a12] text-[#f5efe2]/75 hover:border-[#f5efe2]/40 hover:text-[#f5efe2] transition-colors cursor-pointer"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Horizontal Scrollable Venue Carousel */}
      <div
        ref={carouselRef}
        data-testid="venue-carousel"
        className="venue-carousel-scroll mt-3.5 flex gap-3 overflow-x-auto pb-2.5 snap-x snap-mandatory"
      >
        {filteredVenues.map((venue) => {
          const isSelected = venue.id === selectedVenueId;
          const cap = evaluateVenueCapacity(guests, venue.max_capacity);
          const rental = formatVenueRentalDisplay(venue.estimated_rental_cost_usd, currency);

          return (
            <button
              key={venue.id}
              ref={(el) => {
                cardRefs.current[venue.id] = el;
              }}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onSelectVenue(venue)}
              className={`group relative flex w-[285px] sm:w-[304px] shrink-0 snap-start flex-col justify-between rounded-xl border p-4 text-left transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#dcc8ff] ${
                isSelected
                  ? 'border-[#dcc8ff]/80 bg-[#271b3d]/72 ring-1 ring-[#9c7be0]/40'
                  : cap.isOverCapacity
                    ? 'border-[#d8466e]/45 bg-[#1b1222]/58 hover:border-[#ff7fb0]/65'
                    : 'border-[#f5efe2]/14 bg-[#151023]/54 hover:border-[#f5efe2]/32 hover:bg-[#1e1730]/68'
              }`}
            >
              <div>
                {/* Quiet unboxed metadata header */}
                <div className="flex items-center justify-between gap-2 text-xs text-[#f5efe2]/55">
                  <span className="truncate">
                    {venue.city}, {venue.country} · {venue.setting}
                  </span>
                  {isSelected ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-[#dcc8ff] shrink-0">
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      Selected
                    </span>
                  ) : venue.source === 'ai-discovered' ? (
                    <span className="font-medium text-[#dcc8ff] shrink-0">AI Found</span>
                  ) : venue.source === 'custom' ? (
                    <span className="font-medium text-[#ffd8a8] shrink-0">Custom</span>
                  ) : null}
                </div>

                {/* Primary Title */}
                <h3 className="mt-1.5 line-clamp-2 font-sans text-sm font-semibold leading-snug text-[#f5efe2]">
                  {venue.name}
                </h3>

                {/* Capacity & Rental Cost Row (tabular-nums) */}
                <div className="mt-3 flex items-baseline justify-between gap-2 border-y border-[#f5efe2]/10 py-2">
                  <div className="flex items-center gap-1.5">
                    {cap.isOverCapacity && (
                      <AlertTriangle
                        className="h-3.5 w-3.5 shrink-0 text-[#ff7fb0]"
                        aria-hidden="true"
                      />
                    )}
                    <span
                      className={`font-mono text-xs font-medium tabular-nums ${
                        cap.isOverCapacity
                          ? 'font-semibold text-[#ff7fb0]'
                          : cap.isNearCapacity
                            ? 'font-semibold text-[#ffd8a8]'
                            : 'text-[#f5efe2]/78'
                      }`}
                    >
                      Max {venue.max_capacity.toLocaleString()}
                      {cap.isOverCapacity
                        ? ` · Over by +${cap.excessGuests}`
                        : cap.isNearCapacity
                          ? ' · Tight'
                          : ''}
                    </span>
                  </div>

                  <div className="text-right shrink-0">
                    <span className="font-mono text-xs font-semibold tabular-nums text-[#f5efe2]">
                      {rental.primary}
                    </span>
                    {rental.secondary && (
                      <span className="ml-1 font-mono text-[11px] tabular-nums text-[#f5efe2]/45">
                        ({rental.secondary})
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Included Amenities & Grounded Catering/Permit Intel */}
              <div className="mt-2.5 space-y-1.5">
                <p className="line-clamp-2 text-xs leading-relaxed text-[#f5efe2]/55">
                  <span className="font-medium text-[#f5efe2]/78">Includes:</span>{' '}
                  {venue.included_amenities.join(' · ')}
                </p>
                {typeof venue.catering_per_plate_usd === 'number' &&
                  venue.catering_per_plate_usd > 0 && (
                    <p className="font-mono text-[11px] tabular-nums text-[#ffd8a8]/90">
                      Est. Catering ~
                      {formatMoney(
                        convertUsdToCurrency(venue.catering_per_plate_usd, currency),
                        currency
                      )}
                      /plate
                    </p>
                  )}
                {venue.permit_requirements && (
                  <p className="line-clamp-1 text-[11px] text-[#dcc8ff]/78">
                    Permit: {venue.permit_requirements}
                  </p>
                )}
              </div>
            </button>
          );
        })}

        {/* Custom Venue Card */}
        <button
          type="button"
          onClick={onOpenCustomModal}
          className="flex w-[240px] shrink-0 snap-start flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#f5efe2]/25 bg-[#0f0c1a]/46 p-4 text-center hover:border-[#dcc8ff]/65 hover:bg-[#1d1630]/62 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#dcc8ff]"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-full border border-[#f5efe2]/18 bg-[#171320] text-[#f5efe2]">
            <Plus className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="font-sans text-sm font-semibold text-[#f5efe2]">
            Custom Venue
          </span>
          <span className="text-xs text-[#f5efe2]/55">
            Add any local hall, lawn, or private space manually
          </span>
        </button>
      </div>

      {filteredVenues.length === 0 && (
        <p className="mt-2 text-xs text-[#f5efe2]/58">
          No pre-loaded venues match &quot;{searchQuery}&quot; in {regionFilter}. Use{' '}
          <span className="font-semibold text-[#dcc8ff]">Discover Venues in Any City</span> above
          or click <span className="font-semibold text-[#f5efe2]">Custom Venue</span>.
        </p>
      )}
    </section>
  );
}
