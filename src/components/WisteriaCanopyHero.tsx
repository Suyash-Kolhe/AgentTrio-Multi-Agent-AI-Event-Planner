import { useEffect, useRef, useState } from 'react';
import { WisteriaCanopyEngine } from '../three/wisteriaEngine';
import { PetalsOverlayController } from '../three/petalsCanvas';
import { NightGardenAudio } from '../three/ambientAudio';

interface WisteriaCanopyHeroProps {
  mode: 'hero' | 'backdrop';
  isExitingHero?: boolean;
  onEnterPlanner: (sectionId?: string) => void;
}

export function WisteriaCanopyHero({
  mode,
  isExitingHero = false,
  onEnterPlanner,
}: WisteriaCanopyHeroProps) {
  const heroSectionRef = useRef<HTMLElement | null>(null);
  const valleyMountRef = useRef<HTMLDivElement | null>(null);
  const petalsCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const engineRef = useRef<WisteriaCanopyEngine | null>(null);
  const petalsRef = useRef<PetalsOverlayController | null>(null);
  const audioRef = useRef<NightGardenAudio | null>(null);
  const redirectingRef = useRef(false);

  const isBackdrop = mode === 'backdrop';

  const [loaderGone, setLoaderGone] = useState(() => isBackdrop);
  const [uiShown, setUiShown] = useState(() => isBackdrop);
  const [soundOn, setSoundOn] = useState(false);

  // Mount the persistent WebGL wisteria canopy + 2D petals once
  useEffect(() => {
    const mount = valleyMountRef.current;
    const petalsCanvas = petalsCanvasRef.current;
    const heroEl = heroSectionRef.current;
    if (!mount || !petalsCanvas || !heroEl) return;

    const autostart =
      mode === 'backdrop' || new URLSearchParams(window.location.search).get('autostart') === '1';
    if (autostart) {
      setLoaderGone(true);
      setUiShown(true);
    }

    const audio = new NightGardenAudio();
    audioRef.current = audio;

    const petals = new PetalsOverlayController(petalsCanvas);
    petalsRef.current = petals;
    if (autostart) {
      petals.setUiVisible(true);
    }

    const engine = new WisteriaCanopyEngine(mount, {
      onReady: () => {
        setLoaderGone(true);
      },
      onIntroShown: () => {
        setUiShown(true);
        petals.setUiVisible(true);
      },
      onCameraMove: (camZ) => {
        heroEl.dataset.cameraZ = camZ.toFixed(2);
      },
    });
    engineRef.current = engine;

    if (mode === 'backdrop') {
      engine.setAmbientMode(true);
      petals.setAmbientMode(true);
    }

    const handleResize = () => {
      engine.resize();
      petals.resize();
    };

    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      engine.dispose();
      petals.dispose();
      audio.dispose();
    };
    // Intentionally mounted once so the WebGL canopy persists smoothly across Hero <-> Planner
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Switch seamlessly between interactive Hero mode and dreamy glassy Backdrop mode
  useEffect(() => {
    const engine = engineRef.current;
    const petals = petalsRef.current;
    const audio = audioRef.current;
    const heroEl = heroSectionRef.current;

    if (mode === 'backdrop') {
      redirectingRef.current = false;
      engine?.setAmbientMode(true);
      petals?.setAmbientMode(true);
      audio?.setMuffled(true);
      return;
    }

    // Hero mode: restore full interactive canopy & virtual scroll flight
    redirectingRef.current = false;
    engine?.setAmbientMode(false);
    petals?.setAmbientMode(false);
    petals?.setUiVisible(true);
    audio?.setMuffled(false);
    setLoaderGone(true);
    setUiShown(true);

    if (!heroEl) return;

    const handlePointerMove = (e: PointerEvent) => {
      const rect = heroEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const normX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const normY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
      engineRef.current?.setPointer(normX, normY);
      petalsRef.current?.setPointer(normX, normY);
    };

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaMode === 1 ? e.deltaY * 28 : e.deltaY;
      engineRef.current?.addScrollDelta(delta);
      petalsRef.current?.addScrollWind(delta);
    };

    let lastTouchY: number | null = null;
    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length > 0) {
        lastTouchY = e.touches[0].clientY;
      }
    };
    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length > 0 && lastTouchY !== null) {
        e.preventDefault();
        const dy = (lastTouchY - e.touches[0].clientY) * 2.6;
        lastTouchY = e.touches[0].clientY;
        engineRef.current?.addScrollDelta(dy);
        petalsRef.current?.addScrollWind(dy);
      }
    };
    const handleTouchEnd = () => {
      lastTouchY = null;
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown' || e.key === 'PageDown') {
        e.preventDefault();
        const step = e.key === 'PageDown' ? 280 : 120;
        engineRef.current?.addScrollDelta(step);
        petalsRef.current?.addScrollWind(step);
      } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault();
        const step = e.key === 'PageUp' ? -280 : -120;
        engineRef.current?.addScrollDelta(step);
        petalsRef.current?.addScrollWind(step);
      }
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('wheel', handleWheel, { passive: false });
    window.addEventListener('keydown', handleKeyDown);
    heroEl.addEventListener('touchstart', handleTouchStart, { passive: true });
    heroEl.addEventListener('touchmove', handleTouchMove, { passive: false });
    heroEl.addEventListener('touchend', handleTouchEnd, { passive: true });

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('wheel', handleWheel);
      window.removeEventListener('keydown', handleKeyDown);
      heroEl.removeEventListener('touchstart', handleTouchStart);
      heroEl.removeEventListener('touchmove', handleTouchMove);
      heroEl.removeEventListener('touchend', handleTouchEnd);
    };
  }, [mode]);

  const handleGoEnter = () => {
    if (isBackdrop || isExitingHero) return;
    engineRef.current?.setHoverDispersal(true);
    petalsRef.current?.setGust(true);
    audioRef.current?.setMuffled(true);
  };

  const handleGoLeave = () => {
    if (isBackdrop || isExitingHero) return;
    engineRef.current?.setHoverDispersal(false);
    petalsRef.current?.setGust(false);
    audioRef.current?.setMuffled(false);
  };

  const handleToggleSound = () => {
    const playing = audioRef.current?.toggleMute() ?? false;
    setSoundOn(playing);
  };

  const handleRedirect = (sectionId?: string) => {
    if (redirectingRef.current || isBackdrop) return;
    redirectingRef.current = true;
    // Gently sweep forward through the wisteria canopy while blooming into the glassy planner
    engineRef.current?.setHoverDispersal(true);
    engineRef.current?.addScrollDelta(420);
    petalsRef.current?.setGust(true);
    petalsRef.current?.addScrollWind(320);
    audioRef.current?.setMuffled(true);
    onEnterPlanner(sectionId);
  };

  return (
    <section
      ref={heroSectionRef}
      id="top"
      className={`no-print arbor-hero ${isBackdrop ? 'arbor-hero--backdrop' : ''}`}
      data-testid="wisteria-hero"
      aria-label="AgentTrio Hanging Wisteria Hero"
      aria-hidden={isBackdrop}
    >
      {/* z-0: Persistent Three.js WebGL Hanging Canopy (softened optical bokeh in Planner backdrop mode) */}
      <div
        id="valley"
        className={`arbor-valley ${isBackdrop ? 'arbor-valley--glass' : ''}`}
        aria-hidden="true"
      >
        <div ref={valleyMountRef} className="js-canvas-container" />
      </div>

      {/* z-1: Smoked translucent glass veil that eases in behind the Event Planner */}
      <div
        className={`arbor-glass-veil ${isBackdrop ? 'active' : ''}`}
        aria-hidden="true"
      />

      {/* z-2: Persistent Falling 2D Petals Canvas */}
      <canvas
        ref={petalsCanvasRef}
        id="petals"
        className={`arbor-petals ${isBackdrop ? 'arbor-petals--glass' : ''}`}
        aria-hidden="true"
      />

      {/* z-3: Floating Hero Editorial UI Overlay (visible only in Hero mode) */}
      <div
        className={`arbor-ui ${
          isBackdrop
            ? 'hidden-backdrop'
            : isExitingHero
              ? 'exiting'
              : uiShown
                ? 'on'
                : ''
        }`}
        id="ui"
      >
        <header className="arbor-header">
          <a
            className="arbor-logo"
            href="#top"
            aria-label="AgentTrio"
            tabIndex={isBackdrop ? -1 : 0}
            onClick={(e) => {
              e.preventDefault();
            }}
          >
            AgentTrio
          </a>

          <nav className="arbor-nav" aria-label="Main">
            <a
              className="arbor-nav-link"
              href="#event-brief"
              tabIndex={isBackdrop ? -1 : 0}
              onClick={(e) => {
                e.preventDefault();
                handleRedirect('event-brief');
              }}
            >
              Brief
            </a>
            <a
              className="arbor-nav-link"
              href="#venue-catalog"
              tabIndex={isBackdrop ? -1 : 0}
              onClick={(e) => {
                e.preventDefault();
                handleRedirect('venue-catalog');
              }}
            >
              Venues
            </a>
            <a
              className="arbor-nav-link"
              href="#war-room"
              tabIndex={isBackdrop ? -1 : 0}
              onClick={(e) => {
                e.preventDefault();
                handleRedirect('war-room');
              }}
            >
              War Room
            </a>
            <a
              className="arbor-nav-link"
              href="#deliverables"
              tabIndex={isBackdrop ? -1 : 0}
              onClick={(e) => {
                e.preventDefault();
                handleRedirect('deliverables');
              }}
            >
              Deliverables
            </a>
            <a
              className="arbor-pill"
              href="#planner"
              tabIndex={isBackdrop ? -1 : 0}
              onClick={(e) => {
                e.preventDefault();
                handleRedirect('event-brief');
              }}
            >
              Plan an Event
            </a>
          </nav>
        </header>

        <div className="arbor-center">
          <h1>AgentTrio</h1>
          <p className="arbor-cap">
            Three AI agents for nights that linger.
            <br />
            Global venues, live audits, and verified event plans.
          </p>
          <a
            className="arbor-go"
            href="#planner"
            id="go"
            tabIndex={isBackdrop ? -1 : 0}
            aria-label="Enter the multi-agent event planner"
            onPointerEnter={handleGoEnter}
            onPointerLeave={handleGoLeave}
            onFocus={handleGoEnter}
            onBlur={handleGoLeave}
            onClick={(e) => {
              e.preventDefault();
              handleRedirect('event-brief');
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 12h16M14 6l6 6-6 6" />
            </svg>
          </a>
        </div>

        <div className="arbor-corner">
          <span>Scroll to wander</span>
          <i aria-hidden="true" />
          <button
            type="button"
            className="arbor-sound"
            id="sound"
            tabIndex={isBackdrop ? -1 : 0}
            aria-pressed={soundOn}
            aria-label="Ambient sound"
            onClick={handleToggleSound}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 9.5v5h3.5L12 18V6L7.5 9.5Z" />
              <path className="w" d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />
              <path className="x" d="m16 10 4 4m0-4-4 4" />
            </svg>
          </button>
        </div>
      </div>

      {/* z-4: Brief intro loader curtain */}
      <div className={`arbor-loader ${loaderGone ? 'gone' : ''}`} id="loader" aria-hidden="true">
        <span />
      </div>
    </section>
  );
}
