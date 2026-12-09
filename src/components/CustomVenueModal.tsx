import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { Venue, VenueRegion, VenueSetting } from '../types/planner';

interface CustomVenueModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (venue: Venue) => void;
}

const REGIONS: VenueRegion[] = [
  'India & South Asia',
  'Asia-Pacific',
  'North America',
  'Europe',
  'Middle East',
  'Latin America & Africa',
  'Global Urban',
];

const SETTINGS: VenueSetting[] = ['Indoor', 'Outdoor', 'Semi-Outdoor', 'Indoor/Outdoor'];

export function CustomVenueModal({ isOpen, onClose, onSave }: CustomVenueModalProps) {
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [country, setCountry] = useState('');
  const [region, setRegion] = useState<VenueRegion>('Europe');
  const [setting, setSetting] = useState<VenueSetting>('Indoor');
  const [maxCapacity, setMaxCapacity] = useState('250');
  const [rentalCostUsd, setRentalCostUsd] = useState('1200');
  const [amenitiesText, setAmenitiesText] = useState('Stage, High-Speed Wi-Fi, Projector');
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedCity = city.trim();
    const trimmedCountry = country.trim();
    const parsedCap = Number(maxCapacity);
    const parsedCost = Number(rentalCostUsd);

    if (trimmedName.length < 2) {
      setError('Enter a venue name (at least 2 characters).');
      return;
    }
    if (trimmedCity.length < 2 || trimmedCountry.length < 2) {
      setError('Enter both city and country.');
      return;
    }
    if (!Number.isFinite(parsedCap) || parsedCap < 5) {
      setError('Enter a valid maximum capacity (at least 5).');
      return;
    }
    if (!Number.isFinite(parsedCost) || parsedCost < 0) {
      setError('Estimated rental cost cannot be negative.');
      return;
    }

    const amenities = amenitiesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const customVenue: Venue = {
      id: `custom-${Date.now()}`,
      name: trimmedName,
      city: trimmedCity,
      country: trimmedCountry,
      region,
      setting,
      max_capacity: Math.round(parsedCap),
      estimated_rental_cost_usd: Math.round(parsedCost),
      included_amenities: amenities.length > 0 ? amenities : ['Standard Hall Access'],
      source: 'custom',
    };

    onSave(customVenue);
    setName('');
    setCity('');
    setCountry('');
    setError(null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/78 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="custom-venue-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-[#f5efe2]/16 bg-[#161221] p-6 text-[#f5efe2] shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-[#f5efe2]/10 pb-4">
          <div>
            <h2
              id="custom-venue-title"
              className="font-display text-2xl font-normal tracking-wide text-[#f5efe2]"
            >
              Add Custom Venue
            </h2>
            <p className="mt-1 text-xs text-[#f5efe2]/58">
              Enter your venue specifications so all three agents tailor capacity, budget, and logistics.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close custom venue dialog"
            className="rounded-full p-1.5 text-[#f5efe2]/55 hover:bg-[#f5efe2]/10 hover:text-[#f5efe2] transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label
              htmlFor="cv-name"
              className="block text-[11px] font-medium uppercase tracking-[0.14em] text-[#f5efe2]/68"
            >
              Venue Name
            </label>
            <input
              id="cv-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Oslo Fjord Innovation Hall"
              className="mt-1.5 w-full rounded-xl border border-[#f5efe2]/15 bg-[#0d0a12] px-3.5 py-2.5 text-sm text-[#f5efe2] placeholder:text-[#f5efe2]/35 focus:border-[#dcc8ff]/70 focus:outline-none focus:ring-2 focus:ring-[#9c7be0]/20"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="cv-city"
                className="block text-[11px] font-medium uppercase tracking-[0.14em] text-[#f5efe2]/68"
              >
                City
              </label>
              <input
                id="cv-city"
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="e.g., Oslo"
                className="mt-1.5 w-full rounded-xl border border-[#f5efe2]/15 bg-[#0d0a12] px-3.5 py-2.5 text-sm text-[#f5efe2] placeholder:text-[#f5efe2]/35 focus:border-[#dcc8ff]/70 focus:outline-none focus:ring-2 focus:ring-[#9c7be0]/20"
              />
            </div>
            <div>
              <label
                htmlFor="cv-country"
                className="block text-[11px] font-medium uppercase tracking-[0.14em] text-[#f5efe2]/68"
              >
                Country
              </label>
              <input
                id="cv-country"
                type="text"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                placeholder="e.g., Norway"
                className="mt-1.5 w-full rounded-xl border border-[#f5efe2]/15 bg-[#0d0a12] px-3.5 py-2.5 text-sm text-[#f5efe2] placeholder:text-[#f5efe2]/35 focus:border-[#dcc8ff]/70 focus:outline-none focus:ring-2 focus:ring-[#9c7be0]/20"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="cv-region"
                className="block text-[11px] font-medium uppercase tracking-[0.14em] text-[#f5efe2]/68"
              >
                Region
              </label>
              <select
                id="cv-region"
                value={region}
                onChange={(e) => setRegion(e.target.value as VenueRegion)}
                className="mt-1.5 w-full rounded-xl border border-[#f5efe2]/15 bg-[#0d0a12] px-3.5 py-2.5 text-sm text-[#f5efe2] focus:border-[#dcc8ff]/70 focus:outline-none focus:ring-2 focus:ring-[#9c7be0]/20"
              >
                {REGIONS.map((r) => (
                  <option key={r} value={r} className="bg-[#161221] text-[#f5efe2]">
                    {r}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="cv-setting"
                className="block text-[11px] font-medium uppercase tracking-[0.14em] text-[#f5efe2]/68"
              >
                Setting
              </label>
              <select
                id="cv-setting"
                value={setting}
                onChange={(e) => setSetting(e.target.value as VenueSetting)}
                className="mt-1.5 w-full rounded-xl border border-[#f5efe2]/15 bg-[#0d0a12] px-3.5 py-2.5 text-sm text-[#f5efe2] focus:border-[#dcc8ff]/70 focus:outline-none focus:ring-2 focus:ring-[#9c7be0]/20"
              >
                {SETTINGS.map((s) => (
                  <option key={s} value={s} className="bg-[#161221] text-[#f5efe2]">
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="cv-capacity"
                className="block text-[11px] font-medium uppercase tracking-[0.14em] text-[#f5efe2]/68"
              >
                Max Capacity (guests)
              </label>
              <input
                id="cv-capacity"
                type="number"
                min={5}
                value={maxCapacity}
                onChange={(e) => setMaxCapacity(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-[#f5efe2]/15 bg-[#0d0a12] px-3.5 py-2.5 font-mono text-sm tabular-nums text-[#f5efe2] focus:border-[#dcc8ff]/70 focus:outline-none focus:ring-2 focus:ring-[#9c7be0]/20"
              />
            </div>
            <div>
              <label
                htmlFor="cv-cost"
                className="block text-[11px] font-medium uppercase tracking-[0.14em] text-[#f5efe2]/68"
              >
                Approx. Daily Rental (USD)
              </label>
              <input
                id="cv-cost"
                type="number"
                min={0}
                value={rentalCostUsd}
                onChange={(e) => setRentalCostUsd(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-[#f5efe2]/15 bg-[#0d0a12] px-3.5 py-2.5 font-mono text-sm tabular-nums text-[#f5efe2] focus:border-[#dcc8ff]/70 focus:outline-none focus:ring-2 focus:ring-[#9c7be0]/20"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="cv-amenities"
              className="block text-[11px] font-medium uppercase tracking-[0.14em] text-[#f5efe2]/68"
            >
              Included Amenities (comma-separated)
            </label>
            <input
              id="cv-amenities"
              type="text"
              value={amenitiesText}
              onChange={(e) => setAmenitiesText(e.target.value)}
              placeholder="Stage, PA System, Fiber Wi-Fi, Green Room"
              className="mt-1.5 w-full rounded-xl border border-[#f5efe2]/15 bg-[#0d0a12] px-3.5 py-2.5 text-sm text-[#f5efe2] placeholder:text-[#f5efe2]/35 focus:border-[#dcc8ff]/70 focus:outline-none focus:ring-2 focus:ring-[#9c7be0]/20"
            />
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-xl border border-[#d8466e]/45 bg-[#29111d] px-3.5 py-2.5 text-xs text-[#ff7fb0]"
            >
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2.5 border-t border-[#f5efe2]/10 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full border border-[#f5efe2]/18 bg-transparent px-4 py-2 text-xs font-semibold text-[#f5efe2]/80 hover:border-[#f5efe2]/35 hover:text-[#f5efe2] transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-full bg-[#f5efe2] px-5 py-2 text-xs font-semibold text-[#151510] hover:bg-[#fffbf2] transition-colors cursor-pointer"
            >
              Save & Select Venue
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
