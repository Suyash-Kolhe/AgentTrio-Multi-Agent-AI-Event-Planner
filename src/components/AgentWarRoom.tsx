import { useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  CloudRain,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Snowflake,
} from 'lucide-react';
import type { WarRoomStep } from '../types/planner';

interface AgentWarRoomProps {
  steps: WarRoomStep[];
  isRunning: boolean;
  pipelineError: string | null;
  isHighlighted?: boolean;
}

const PIPELINE_STAGES = [
  'Mastermind',
  'Workhorse v1',
  "Devil's Advocate",
  'Revision Loop',
  'Verified Plan',
];

export function AgentWarRoom({
  steps,
  isRunning,
  pipelineError,
  isHighlighted = false,
}: AgentWarRoomProps) {
  const [isExpanded, setIsExpanded] = useState(true);

  const getStatusIndicator = (step: WarRoomStep) => {
    switch (step.status) {
      case 'running':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#dcc8ff]">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            Running
          </span>
        );
      case 'approved':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#dcc8ff]">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Approved
          </span>
        );
      case 'rejected':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#ff7fb0]">
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
            Rejected
          </span>
        );
      case 'error':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#ff7fb0]">
            <AlertOctagon className="h-3.5 w-3.5" aria-hidden="true" />
            Error
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#f5efe2]/72">
            <CheckCircle2 className="h-3.5 w-3.5 text-[#9c7be0]" aria-hidden="true" />
            Complete
          </span>
        );
    }
  };

  return (
    <aside
      id="war-room"
      aria-label="Live Agent War Room"
      className={`no-print glass-panel scroll-mt-24 flex flex-col rounded-2xl transition-shadow ${
        isHighlighted ? 'section-spotlight' : ''
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-3 border-b border-[#f5efe2]/10 px-5 py-4">
        <div>
          <h2 className="font-display text-2xl font-normal tracking-wide text-[#f5efe2]">
            Live Agent War Room
          </h2>
          <p className="mt-0.5 text-xs text-[#f5efe2]/55">
            {isRunning
              ? 'Sequential Gemini agents executing live...'
              : steps.length > 0
                ? `${steps.length} sequential agent step${steps.length === 1 ? '' : 's'} recorded`
                : 'Sequential pipeline feed awaits run'}
          </p>
        </div>

        <button
          type="button"
          aria-expanded={isExpanded}
          onClick={() => setIsExpanded((prev) => !prev)}
          className="inline-flex items-center gap-1 rounded-full border border-[#f5efe2]/16 bg-[#0d0a12] px-3 py-1.5 text-xs font-medium text-[#f5efe2]/78 hover:border-[#f5efe2]/32 hover:text-[#f5efe2] transition-colors cursor-pointer"
        >
          {isExpanded ? (
            <>
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              Hide
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              Show
            </>
          )}
        </button>
      </div>

      <div className="smooth-accordion" data-open={isExpanded ? 'true' : 'false'}>
        <div className="smooth-accordion-inner">
          <div className="flex-1 p-5">
          {steps.length === 0 ? (
            <div className="space-y-4">
              <p className="text-xs leading-relaxed text-[#f5efe2]/65">
                When you start a run, each agent executes in a separate sequential Gemini API call
                and reports here in real time:
              </p>
              <ol className="space-y-2">
                {PIPELINE_STAGES.map((stage, idx) => (
                  <li
                    key={stage}
                    className="glass-subcard flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-xs"
                  >
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[#dcc8ff]/35 bg-[#1c152b]/70 font-mono text-[11px] font-semibold text-[#dcc8ff]">
                      {idx + 1}
                    </span>
                    <span className="font-medium text-[#f5efe2]/90">{stage}</span>
                  </li>
                ))}
              </ol>
            </div>
          ) : (
            <ol className="space-y-3" data-testid="war-room-steps">
              {steps.map((step) => {
                const isRejected = step.status === 'rejected';
                const isApproved = step.status === 'approved';
                const isError = step.status === 'error';

                const cardStyle =
                  isError || isRejected
                    ? 'border-[#d8466e]/50 bg-[#2a1120]/65'
                    : isApproved
                      ? 'border-[#9c7be0]/55 bg-[#221738]/65'
                      : step.status === 'running'
                        ? 'border-[#dcc8ff]/55 bg-[#24193b]/68'
                        : 'border-[#f5efe2]/14 bg-[#161124]/56';

                return (
                  <li
                    key={step.id}
                    className={`rounded-xl border p-3.5 transition-colors ${cardStyle}`}
                  >
                    {/* Metadata row: Agent · Timestamp · Duration · Status */}
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 text-[#f5efe2]/55 min-w-0">
                        <span className="font-semibold text-[#f5efe2]">{step.agent}</span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] tabular-nums">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          {step.timestamp}
                        </span>
                        {typeof step.durationMs === 'number' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono text-[11px] tabular-nums">
                              {(step.durationMs / 1000).toFixed(1)}s
                            </span>
                          </>
                        )}
                      </div>
                      <div className="shrink-0">{getStatusIndicator(step)}</div>
                    </div>

                    <h3 className="mt-1.5 text-sm font-semibold text-[#f5efe2]">{step.title}</h3>
                    <p className="mt-0.5 text-xs text-[#f5efe2]/65">{step.subtitle}</p>

                    {step.highlights && step.highlights.length > 0 && (
                      <ul className="mt-2.5 space-y-1 border-t border-[#f5efe2]/10 pt-2 text-xs text-[#f5efe2]/78">
                        {step.highlights.map((line, i) => (
                          <li key={i} className="leading-relaxed">
                            {line}
                          </li>
                        ))}
                      </ul>
                    )}

                    {/* Mastermind Weather & Lead-Time Risk Flags */}
                    {step.riskFlags && step.riskFlags.length > 0 && (
                      <div className="mt-3 space-y-2 border-t border-[#f5efe2]/10 pt-2.5">
                        {step.riskFlags.map((flag, rfIdx) => {
                          const isCritical = flag.severity === 'Critical';
                          const isWeather = flag.type === 'weather';
                          const isWinter =
                            isWeather &&
                            /winter|freeze|snow|chill/i.test(`${flag.title} ${flag.season ?? ''}`);
                          return (
                            <div
                              key={flag.id || rfIdx}
                              className={`rounded-lg border p-2.5 text-xs ${
                                isCritical
                                  ? 'border-[#d8466e]/50 bg-[#2d1322]/85 text-[#ffdce9]'
                                  : 'border-[#f0a060]/42 bg-[#2a1c12]/85 text-[#ffe5c6]'
                              }`}
                            >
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
                              <p className="mt-1 leading-relaxed">{flag.detail}</p>
                              {flag.mitigation && (
                                <p className="mt-1 text-[11px] opacity-85">
                                  <span className="font-semibold">Mitigation:</span> {flag.mitigation}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Devil's Advocate Findings */}
                    {step.findings && step.findings.length > 0 && (
                      <div className="mt-3 space-y-2 border-t border-[#f5efe2]/10 pt-2.5">
                        {step.findings.map((finding, fIdx) => {
                          const isCritical = finding.severity === 'Critical';
                          return (
                            <div
                              key={fIdx}
                              className={`rounded-lg border p-2.5 text-xs ${
                                isCritical
                                  ? 'border-[#d8466e]/45 bg-[#2d1322] text-[#ffdce9]'
                                  : 'border-[#f0a060]/40 bg-[#2a1c12] text-[#ffe5c6]'
                              }`}
                            >
                              <div className="flex items-center gap-1.5 font-semibold">
                                {isCritical ? (
                                  <AlertOctagon
                                    className="h-3.5 w-3.5 shrink-0 text-[#ff7fb0]"
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <AlertTriangle
                                    className="h-3.5 w-3.5 shrink-0 text-[#f0a060]"
                                    aria-hidden="true"
                                  />
                                )}
                                <span>
                                  {finding.severity} · {finding.category}
                                </span>
                              </div>
                              <p className="mt-1 leading-relaxed">{finding.issue}</p>
                              <p className="mt-1 text-[11px] opacity-85">
                                <span className="font-semibold">Fix:</span> {finding.fix_instruction}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {step.errorMessage && (
                      <p
                        role="alert"
                        className="mt-2 rounded-lg border border-[#d8466e]/45 bg-[#0d0a12] p-2.5 text-xs text-[#ff7fb0]"
                      >
                        {step.errorMessage}
                      </p>
                    )}
                  </li>
                );
              })}
            </ol>
          )}

          {pipelineError && !steps.some((s) => s.status === 'error') && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-[#d8466e]/45 bg-[#29111d] p-3 text-xs text-[#ffdce9]"
            >
              <div className="font-semibold text-[#ff7fb0]">Pipeline interrupted</div>
              <p className="mt-1 leading-relaxed">{pipelineError}</p>
            </div>
          )}
          </div>
        </div>
      </div>
    </aside>
  );
}
