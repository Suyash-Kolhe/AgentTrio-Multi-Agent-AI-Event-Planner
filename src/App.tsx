import { useCallback, useEffect, useRef, useState } from 'react';
import { CURATED_GLOBAL_VENUES, DEMO_PRESETS } from './data/globalVenues';
import type {
  ChecklistItem,
  CurrencyCode,
  DemoPreset,
  Venue,
  VerifiedEventPlan,
  WarRoomStep,
  WorkhorseDraft,
} from './types/planner';
import { getFutureDateIso, validateEventForm, type FormValidationErrors } from './utils/planningMath';
import { runMultiAgentPipeline } from './services/agentOrchestrator';
import { WisteriaCanopyHero } from './components/WisteriaCanopyHero';
import { TopBar, type PlannerSectionId } from './components/TopBar';
import { EventInputPanel } from './components/EventInputPanel';
import { AgentWarRoom } from './components/AgentWarRoom';
import { DeliverablesWorkspace } from './components/DeliverablesWorkspace';
import { CustomVenueModal } from './components/CustomVenueModal';

const STORAGE_KEY_PLAN = 'agenttrio_last_plan_v1';
const PLANNER_HASHES = new Set([
  '#planner',
  '#event-brief',
  '#venue-catalog',
  '#war-room',
  '#deliverables',
]);

function getInitialViewFromHash(): 'hero' | 'planner' {
  if (typeof window === 'undefined') return 'hero';
  return PLANNER_HASHES.has(window.location.hash) ? 'planner' : 'hero';
}

function getInitialSectionFromHash(): PlannerSectionId {
  if (typeof window === 'undefined') return 'event-brief';
  const hash = window.location.hash.slice(1);
  if (
    hash === 'event-brief' ||
    hash === 'venue-catalog' ||
    hash === 'war-room' ||
    hash === 'deliverables'
  ) {
    return hash;
  }
  return 'event-brief';
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export default function App() {
  const defaultPreset = DEMO_PRESETS[0];

  const [activeView, setActiveView] = useState<'hero' | 'planner'>(getInitialViewFromHash);
  const [viewTransition, setViewTransition] = useState<'idle' | 'exiting-hero' | 'exiting-planner'>('idle');
  const [hasEnteredPlanner, setHasEnteredPlanner] = useState<boolean>(
    () => getInitialViewFromHash() === 'planner'
  );
  const [activeSection, setActiveSection] = useState<PlannerSectionId>(getInitialSectionFromHash);
  const [highlightedSection, setHighlightedSection] = useState<PlannerSectionId | null>(null);
  const pendingSectionRef = useRef<PlannerSectionId | null>(null);
  const scrollAnimRef = useRef<number | null>(null);
  const scrollSpyLockUntilRef = useRef<number>(0);
  const spotlightTimerRef = useRef<number | null>(null);
  const viewSwitchTimerRef = useRef<number | null>(null);
  const [venues, setVenues] = useState<Venue[]>(CURATED_GLOBAL_VENUES);
  const [eventType, setEventType] = useState<string>(defaultPreset.eventType);
  const [eventDate, setEventDate] = useState<string>(() =>
    getFutureDateIso(defaultPreset.daysFromNow)
  );
  const [currency, setCurrency] = useState<CurrencyCode>(defaultPreset.currency);
  const [totalBudget, setTotalBudget] = useState<number>(defaultPreset.totalBudget);
  const [guests, setGuests] = useState<number>(defaultPreset.guests);
  const [notes, setNotes] = useState<string>(defaultPreset.notes);
  const [selectedVenue, setSelectedVenue] = useState<Venue>(
    () => CURATED_GLOBAL_VENUES.find((v) => v.id === defaultPreset.venueId) ?? CURATED_GLOBAL_VENUES[0]
  );
  const [activePresetId, setActivePresetId] = useState<string | null>(defaultPreset.id);
  const [venueSelectionSyncKey, setVenueSelectionSyncKey] = useState<number>(0);

  const [validationErrors, setValidationErrors] = useState<FormValidationErrors>({});
  const [isInputCollapsed, setIsInputCollapsed] = useState(false);
  const [isCustomVenueOpen, setIsCustomVenueOpen] = useState(false);

  const [isRunning, setIsRunning] = useState(false);
  const [warRoomSteps, setWarRoomSteps] = useState<WarRoomStep[]>([]);
  const [pipelineError, setPipelineError] = useState<string | null>(null);
  const [liveDraft, setLiveDraft] = useState<WorkhorseDraft | null>(null);
  const [verifiedPlan, setVerifiedPlan] = useState<VerifiedEventPlan | null>(null);
  const [checklist, setChecklist] = useState<ChecklistItem[]>([]);

  const abortControllerRef = useRef<AbortController | null>(null);

  const triggerSectionSpotlight = useCallback((sectionId: PlannerSectionId) => {
    if (spotlightTimerRef.current !== null) {
      window.clearTimeout(spotlightTimerRef.current);
    }
    setHighlightedSection(null);
    requestAnimationFrame(() => {
      setHighlightedSection(sectionId);
      spotlightTimerRef.current = window.setTimeout(() => {
        setHighlightedSection(null);
        spotlightTimerRef.current = null;
      }, 1200);
    });
  }, []);

  const smoothScrollToSection = useCallback(
    (sectionId: PlannerSectionId, durationMs = 640) => {
      if (scrollAnimRef.current !== null) {
        cancelAnimationFrame(scrollAnimRef.current);
        scrollAnimRef.current = null;
      }

      const targetEl = document.getElementById(sectionId);
      if (!targetEl) return;

      const headerOffset = 84;
      const startY = window.scrollY;
      const targetY =
        sectionId === 'event-brief'
          ? 0
          : Math.max(0, targetEl.getBoundingClientRect().top + window.scrollY - headerOffset);
      const distance = targetY - startY;

      const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      scrollSpyLockUntilRef.current = performance.now() + (prefersReducedMotion ? 200 : durationMs + 350);

      if (prefersReducedMotion || Math.abs(distance) < 4) {
        window.scrollTo({ top: targetY, behavior: 'auto' });
        triggerSectionSpotlight(sectionId);
        return;
      }

      const startTime = performance.now();
      const step = (now: number) => {
        const elapsed = now - startTime;
        const progress = Math.min(1, elapsed / durationMs);
        const eased = easeInOutCubic(progress);
        window.scrollTo({ top: startY + distance * eased, behavior: 'auto' });
        if (progress < 1) {
          scrollAnimRef.current = requestAnimationFrame(step);
        } else {
          scrollAnimRef.current = null;
          triggerSectionSpotlight(sectionId);
        }
      };

      scrollAnimRef.current = requestAnimationFrame(step);
    },
    [triggerSectionSpotlight]
  );

  // Sync browser Back/Forward hash navigation between the scrollable hero and the agent planner
  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash;
      if (viewSwitchTimerRef.current !== null) {
        window.clearTimeout(viewSwitchTimerRef.current);
        viewSwitchTimerRef.current = null;
      }
      if (PLANNER_HASHES.has(hash)) {
        const targetId: PlannerSectionId =
          hash === '#venue-catalog' || hash === '#war-room' || hash === '#deliverables'
            ? (hash.slice(1) as PlannerSectionId)
            : 'event-brief';
        setActiveSection(targetId);
        setHasEnteredPlanner(true);
        if (activeView === 'planner') {
          smoothScrollToSection(targetId);
        } else {
          setViewTransition('exiting-hero');
          viewSwitchTimerRef.current = window.setTimeout(() => {
            viewSwitchTimerRef.current = null;
            setActiveView('planner');
            setViewTransition('idle');
            requestAnimationFrame(() => {
              if (targetId === 'event-brief') {
                window.scrollTo({ top: 0, behavior: 'auto' });
                window.setTimeout(() => triggerSectionSpotlight('event-brief'), 360);
              } else {
                window.setTimeout(() => smoothScrollToSection(targetId, 680), 220);
              }
            });
          }, 400);
        }
      } else if (activeView === 'planner') {
        pendingSectionRef.current = null;
        setViewTransition('exiting-planner');
        viewSwitchTimerRef.current = window.setTimeout(() => {
          viewSwitchTimerRef.current = null;
          setActiveView('hero');
          setViewTransition('idle');
        }, 320);
      }
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [activeView, smoothScrollToSection, triggerSectionSpotlight]);

  // Update active nav highlight smoothly as user scrolls through planner sections
  useEffect(() => {
    if (activeView !== 'planner') return;
    const sectionIds: PlannerSectionId[] = [
      'event-brief',
      'venue-catalog',
      'war-room',
      'deliverables',
    ];
    let rafId = 0;
    const updateActiveOnScroll = () => {
      if (scrollAnimRef.current !== null || performance.now() < scrollSpyLockUntilRef.current) {
        return;
      }
      const probeY = 180;
      let current: PlannerSectionId = 'event-brief';
      for (const id of sectionIds) {
        const el = document.getElementById(id);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.top <= probeY) {
          current = id;
        }
      }
      setActiveSection(current);
    };

    const handleScroll = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(updateActiveOnScroll);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', handleScroll);
    };
  }, [activeView]);

  // Cleanup active timers/animations on unmount
  useEffect(() => {
    return () => {
      if (scrollAnimRef.current !== null) cancelAnimationFrame(scrollAnimRef.current);
      if (spotlightTimerRef.current !== null) window.clearTimeout(spotlightTimerRef.current);
      if (viewSwitchTimerRef.current !== null) window.clearTimeout(viewSwitchTimerRef.current);
    };
  }, []);

  // Lock page scroll while immersed in the virtually-scrollable 3D wisteria hero
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    if (activeView === 'hero') {
      html.style.overflow = 'hidden';
      body.style.overflow = 'hidden';
      window.scrollTo({ top: 0, behavior: 'auto' });
    } else {
      html.style.overflow = '';
      body.style.overflow = '';
    }
    return () => {
      html.style.overflow = '';
      body.style.overflow = '';
    };
  }, [activeView]);

  // Restore last verified plan from localStorage if available
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_PLAN);
      if (saved) {
        const parsed = JSON.parse(saved) as {
          plan: VerifiedEventPlan;
          checklist: ChecklistItem[];
          steps: WarRoomStep[];
        };
        if (parsed?.plan?.finalDraft && Array.isArray(parsed.checklist)) {
          setVerifiedPlan(parsed.plan);
          setChecklist(parsed.checklist);
          if (Array.isArray(parsed.steps)) {
            setWarRoomSteps(parsed.steps);
          }
        }
      }
    } catch {
      // Ignore malformed local storage
    }
  }, []);

  // Persist checklist changes alongside verified plan
  useEffect(() => {
    if (!verifiedPlan) return;
    try {
      localStorage.setItem(
        STORAGE_KEY_PLAN,
        JSON.stringify({
          plan: verifiedPlan,
          checklist,
          steps: warRoomSteps,
        })
      );
    } catch {
      // Ignore storage quota issues
    }
  }, [verifiedPlan, checklist, warRoomSteps]);

  const commitSwitchToPlanner = useCallback(
    (resolvedSection: PlannerSectionId) => {
      setActiveSection(resolvedSection);
      setHasEnteredPlanner(true);
      pendingSectionRef.current = resolvedSection;
      setActiveView('planner');
      setViewTransition('idle');

      // Wait for planner entrance to start, then glide smoothly to target section
      requestAnimationFrame(() => {
        if (resolvedSection === 'event-brief') {
          window.scrollTo({ top: 0, behavior: 'auto' });
          window.setTimeout(() => triggerSectionSpotlight('event-brief'), 380);
        } else {
          window.setTimeout(() => smoothScrollToSection(resolvedSection, 680), 220);
        }
      });
    },
    [smoothScrollToSection, triggerSectionSpotlight]
  );

  const handleEnterPlanner = (sectionId = 'event-brief') => {
    const resolvedSection: PlannerSectionId =
      sectionId === 'venue-catalog' || sectionId === 'war-room' || sectionId === 'deliverables'
        ? sectionId
        : 'event-brief';

    const targetHash = `#${resolvedSection}`;
    if (window.location.hash !== targetHash) {
      window.history.pushState(null, '', `${window.location.pathname}${window.location.search}${targetHash}`);
    }
    if (resolvedSection === 'event-brief' || resolvedSection === 'venue-catalog') {
      setIsInputCollapsed(false);
    }

    if (viewSwitchTimerRef.current !== null) {
      window.clearTimeout(viewSwitchTimerRef.current);
      viewSwitchTimerRef.current = null;
    }

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) {
      commitSwitchToPlanner(resolvedSection);
      return;
    }

    setViewTransition('exiting-hero');
    viewSwitchTimerRef.current = window.setTimeout(() => {
      viewSwitchTimerRef.current = null;
      commitSwitchToPlanner(resolvedSection);
    }, 440);
  };

  const handleBackToHero = () => {
    if (scrollAnimRef.current !== null) {
      cancelAnimationFrame(scrollAnimRef.current);
      scrollAnimRef.current = null;
    }
    if (viewSwitchTimerRef.current !== null) {
      window.clearTimeout(viewSwitchTimerRef.current);
      viewSwitchTimerRef.current = null;
    }
    if (window.location.hash) {
      window.history.pushState(null, '', `${window.location.pathname}${window.location.search}`);
    }
    pendingSectionRef.current = null;

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) {
      setActiveView('hero');
      setViewTransition('idle');
      return;
    }

    setViewTransition('exiting-planner');
    viewSwitchTimerRef.current = window.setTimeout(() => {
      viewSwitchTimerRef.current = null;
      setActiveView('hero');
      setViewTransition('idle');
    }, 340);
  };

  const handleApplyPreset = (preset: DemoPreset) => {
    setEventType(preset.eventType);
    setEventDate(getFutureDateIso(preset.daysFromNow));
    setCurrency(preset.currency);
    setTotalBudget(preset.totalBudget);
    setGuests(preset.guests);
    setNotes(preset.notes);
    setActivePresetId(preset.id);
    setValidationErrors({});
    setIsInputCollapsed(false);

    const matchedVenue = venues.find((v) => v.id === preset.venueId);
    if (matchedVenue) {
      setSelectedVenue(matchedVenue);
      setVenueSelectionSyncKey((k) => k + 1);
    }
  };

  const handleAddDiscoveredVenues = (discovered: Venue[]) => {
    setVenues((prev) => {
      const existingNames = new Set(prev.map((v) => `${v.name.toLowerCase()}::${v.city.toLowerCase()}`));
      const uniqueNew = discovered.filter(
        (v) => !existingNames.has(`${v.name.toLowerCase()}::${v.city.toLowerCase()}`)
      );
      return [...uniqueNew, ...prev];
    });
    if (discovered.length > 0) {
      setSelectedVenue(discovered[0]);
      setActivePresetId(null);
      setVenueSelectionSyncKey((k) => k + 1);
    }
  };

  const handleSaveCustomVenue = (customVenue: Venue) => {
    setVenues((prev) => [customVenue, ...prev]);
    setSelectedVenue(customVenue);
    setActivePresetId(null);
    setVenueSelectionSyncKey((k) => k + 1);
  };

  const handleToggleChecklistItem = (id: string) => {
    setChecklist((prev) =>
      prev.map((item) => (item.id === id ? { ...item, completed: !item.completed } : item))
    );
  };

  const handleNavigate = (sectionId: PlannerSectionId) => {
    const targetHash = `#${sectionId}`;
    if (window.location.hash !== targetHash) {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${targetHash}`);
    }
    setActiveSection(sectionId);
    const needsExpand =
      isInputCollapsed && (sectionId === 'event-brief' || sectionId === 'venue-catalog');
    if (needsExpand) {
      setIsInputCollapsed(false);
    }
    window.setTimeout(
      () => {
        smoothScrollToSection(sectionId);
      },
      needsExpand ? 220 : 20
    );
  };

  const handleCancelRun = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsRunning(false);
    setPipelineError('Run stopped by user.');
  };

  const handleRunPlan = async () => {
    const errors = validateEventForm({
      eventType,
      eventDate,
      totalBudget,
      guests,
      selectedVenue,
    });

    if (Object.keys(errors).length > 0) {
      setValidationErrors(errors);
      setIsInputCollapsed(false);
      document.getElementById('event-brief')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }

    setValidationErrors({});
    setPipelineError(null);
    setWarRoomSteps([]);
    setLiveDraft(null);
    setVerifiedPlan(null);
    setChecklist([]);
    setIsRunning(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    // Smoothly bring the War Room into view on start
    requestAnimationFrame(() => {
      document.getElementById('war-room')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });

    try {
      const result = await runMultiAgentPipeline(
        {
          eventType: eventType.trim(),
          eventDate,
          currency,
          totalBudget,
          guests,
          notes: notes.trim(),
          selectedVenue,
        },
        {
          onStepUpdate: (updatedSteps) => {
            setWarRoomSteps(updatedSteps);
          },
          onDraftReady: (draft) => {
            setLiveDraft(draft);
            setChecklist(draft.checklist);
          },
        },
        controller.signal
      );

      setVerifiedPlan(result);
      setChecklist(result.finalDraft.checklist);
      setLiveDraft(result.finalDraft);
    } catch (error) {
      if (controller.signal.aborted) {
        setPipelineError('Multi-agent pipeline was cancelled.');
      } else {
        setPipelineError(
          error instanceof Error
            ? error.message
            : 'An unexpected error occurred during multi-agent execution.'
        );
      }
    } finally {
      setIsRunning(false);
      abortControllerRef.current = null;
    }
  };

  return (
    <div className="relative min-h-screen text-[#f5efe2]">
      {/* Persistent Living Hanging Wisteria Canopy (Hero interactive mode -> Glassy Backdrop in Planner) */}
      <WisteriaCanopyHero
        mode={activeView === 'hero' ? 'hero' : 'backdrop'}
        isExitingHero={viewTransition === 'exiting-hero'}
        onEnterPlanner={handleEnterPlanner}
      />

      {activeView === 'planner' && (
        <div
          key="planner-view"
          id="planner"
          data-testid="agent-planner-view"
          className={`view-planner-stage relative z-10 min-h-screen bg-transparent text-[#f5efe2] ${
            viewTransition === 'exiting-planner' ? 'view-planner-exit' : 'view-planner-enter'
          }`}
        >
          <TopBar
            isRunning={isRunning}
            activeSection={activeSection}
            onRunPlan={() => void handleRunPlan()}
            onCancelRun={handleCancelRun}
            onNavigate={handleNavigate}
            onBackToHero={handleBackToHero}
          />

          <main className="mx-auto max-w-[1440px] space-y-6 px-4 py-8 sm:px-6 lg:px-8">
            {/* Top Control Deck: Event Inputs + Global Scrollable Venue Selector */}
            <EventInputPanel
              eventType={eventType}
              eventDate={eventDate}
              currency={currency}
              totalBudget={totalBudget}
              guests={guests}
              notes={notes}
              venues={venues}
              selectedVenue={selectedVenue}
              venueSelectionSyncKey={venueSelectionSyncKey}
              activePresetId={activePresetId}
              validationErrors={validationErrors}
              isRunning={isRunning}
              isCollapsed={isInputCollapsed}
              highlightedSection={highlightedSection}
              onToggleCollapse={() => setIsInputCollapsed((prev) => !prev)}
              onChangeEventType={(val) => {
                setEventType(val);
                setActivePresetId(null);
                if (validationErrors.eventType) {
                  setValidationErrors((prev) => ({ ...prev, eventType: undefined }));
                }
              }}
              onChangeEventDate={(val) => {
                setEventDate(val);
                setActivePresetId(null);
                if (validationErrors.eventDate) {
                  setValidationErrors((prev) => ({ ...prev, eventDate: undefined }));
                }
              }}
              onChangeCurrency={(val) => {
                setCurrency(val);
                setActivePresetId(null);
              }}
              onChangeTotalBudget={(val) => {
                setTotalBudget(val);
                setActivePresetId(null);
                if (validationErrors.totalBudget) {
                  setValidationErrors((prev) => ({ ...prev, totalBudget: undefined }));
                }
              }}
              onChangeGuests={(val) => {
                setGuests(val);
                setActivePresetId(null);
                if (validationErrors.guests) {
                  setValidationErrors((prev) => ({ ...prev, guests: undefined }));
                }
              }}
              onChangeNotes={(val) => {
                setNotes(val);
                setActivePresetId(null);
              }}
              onSelectVenue={(venue) => {
                setSelectedVenue(venue);
                setActivePresetId(null);
              }}
              onAddDiscoveredVenues={handleAddDiscoveredVenues}
              onOpenCustomModal={() => setIsCustomVenueOpen(true)}
              onApplyPreset={handleApplyPreset}
              onRunPlan={() => void handleRunPlan()}
              onCancelRun={handleCancelRun}
            />

            {/* Command-Center Split Workspace: Live Agent War Room + Deliverables Tabs */}
            <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
              <div className="lg:col-span-4 xl:col-span-4">
                <AgentWarRoom
                  steps={warRoomSteps}
                  isRunning={isRunning}
                  pipelineError={pipelineError}
                  isHighlighted={highlightedSection === 'war-room'}
                />
              </div>

              <div className="lg:col-span-8 xl:col-span-8">
                <DeliverablesWorkspace
                  plan={verifiedPlan}
                  liveDraft={liveDraft}
                  checklist={checklist}
                  isRunning={isRunning}
                  isHighlighted={highlightedSection === 'deliverables'}
                  onToggleChecklistItem={handleToggleChecklistItem}
                  onRunPlan={() => void handleRunPlan()}
                  onLoadStressPreset={() => {
                    const stress = DEMO_PRESETS.find((p) => p.id === 'preset-stress-test');
                    if (stress) handleApplyPreset(stress);
                    handleNavigate('event-brief');
                  }}
                />
              </div>
            </div>
          </main>

          <CustomVenueModal
            isOpen={isCustomVenueOpen}
            onClose={() => setIsCustomVenueOpen(false)}
            onSave={handleSaveCustomVenue}
          />
        </div>
      )}
    </div>
  );
}
