import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Play, Square } from 'lucide-react';

export type PlannerSectionId = 'event-brief' | 'venue-catalog' | 'war-room' | 'deliverables';

interface TopBarProps {
  isRunning: boolean;
  activeSection: PlannerSectionId;
  onRunPlan: () => void;
  onCancelRun: () => void;
  onNavigate: (sectionId: PlannerSectionId) => void;
  onBackToHero: () => void;
}

const NAV_ITEMS: { id: PlannerSectionId; label: string }[] = [
  { id: 'event-brief', label: 'Event Brief' },
  { id: 'venue-catalog', label: 'Global Venues' },
  { id: 'war-room', label: 'War Room' },
  { id: 'deliverables', label: 'Deliverables' },
];

export function TopBar({
  isRunning,
  activeSection,
  onRunPlan,
  onCancelRun,
  onNavigate,
  onBackToHero,
}: TopBarProps) {
  const navRef = useRef<HTMLElement | null>(null);
  const buttonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [indicator, setIndicator] = useState<{ left: number; width: number }>({
    left: 0,
    width: 0,
  });

  useEffect(() => {
    const updateIndicator = () => {
      const navEl = navRef.current;
      const activeBtn = buttonRefs.current[activeSection];
      if (!navEl || !activeBtn) return;
      const navRect = navEl.getBoundingClientRect();
      const btnRect = activeBtn.getBoundingClientRect();
      setIndicator({
        left: btnRect.left - navRect.left,
        width: btnRect.width,
      });
    };

    updateIndicator();
    window.addEventListener('resize', updateIndicator);
    return () => window.removeEventListener('resize', updateIndicator);
  }, [activeSection]);

  return (
    <header className="no-print glass-topbar sticky top-0 z-30">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-6 px-4 py-3.5 sm:px-6 lg:px-8">
        {/* Zone 1: Brand Wordmark + Subtle Return to Hero Canopy */}
        <div className="flex items-center gap-4 shrink-0">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              onBackToHero();
            }}
            className="font-sans text-lg font-medium tracking-[-0.02em] text-[#f5efe2] hover:text-[#dcc8ff] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#dcc8ff] rounded-sm"
          >
            AgentTrio
          </a>
          <button
            type="button"
            onClick={onBackToHero}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#f5efe2]/18 bg-[#161124]/55 px-3 py-1 text-[11px] font-medium uppercase tracking-[0.12em] text-[#f5efe2]/80 hover:border-[#f5efe2]/38 hover:bg-[#201833]/70 hover:text-[#f5efe2] transition-all duration-200 active:scale-95 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="h-3 w-3" aria-hidden="true" />
            Canopy
          </button>
        </div>

        {/* Zone 2: Clean single-line uppercase editorial navigation links with smooth sliding indicator */}
        <nav
          ref={navRef}
          aria-label="Primary sections"
          className="relative hidden md:flex items-center gap-8 text-[12px] font-medium uppercase tracking-[0.16em] text-[#f5efe2]/72"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                ref={(el) => {
                  buttonRefs.current[item.id] = el;
                }}
                type="button"
                aria-current={isActive ? 'location' : undefined}
                onClick={() => onNavigate(item.id)}
                className={`relative py-1 transition-colors duration-200 whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive ? 'text-[#f5efe2]' : 'text-[#f5efe2]/68 hover:text-[#f5efe2]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
          {indicator.width > 0 && (
            <span
              aria-hidden="true"
              style={{
                transform: `translateX(${indicator.left}px)`,
                width: `${indicator.width}px`,
              }}
              className="pointer-events-none absolute left-0 -bottom-[15px] h-[2px] rounded-full bg-[#dcc8ff] transition-[transform,width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
            />
          )}
        </nav>

        {/* Zone 3: Single Primary Action Pill */}
        <div className="flex items-center shrink-0">
          {isRunning ? (
            <button
              type="button"
              onClick={onCancelRun}
              className="inline-flex items-center gap-2 rounded-full border border-[#d8466e]/55 bg-[#29111d] px-5 py-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#ff7fb0] hover:bg-[#381627] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Square className="h-3 w-3 fill-current" aria-hidden="true" />
              Stop Run
            </button>
          ) : (
            <button
              type="button"
              onClick={onRunPlan}
              className="inline-flex items-center gap-2 rounded-full bg-[#f5efe2] px-5 py-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#151510] hover:bg-[#fffbf2] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="h-3 w-3 fill-current" aria-hidden="true" />
              Run Agent Pipeline
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
