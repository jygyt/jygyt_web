import { forwardRef, useImperativeHandle, useRef } from 'react';
import { Code2, Compass, Download } from 'lucide-react';
import { STUDIO_CALLOUT_PINS, type PanelZone, type ProjectedCallout, type TimePhase } from '../types';

export interface StudioCalloutsHandle {
  updatePositions: (callouts: ProjectedCallout[]) => void;
}

interface StudioCalloutsProps {
  phase: TimePhase;
  softwareCount: number;
  visible: boolean;
  onSelect: (zone: PanelZone) => void;
}

export const StudioCallouts = forwardRef<StudioCalloutsHandle, StudioCalloutsProps>(
  function StudioCallouts({ phase, softwareCount, visible, onSelect }, ref) {
    const lineRefs = useRef<Array<SVGLineElement | null>>([]);
    const glowRefs = useRef<Array<SVGCircleElement | null>>([]);
    const dotRefs = useRef<Array<SVGCircleElement | null>>([]);
    const pillWrapRefs = useRef<Array<HTMLDivElement | null>>([]);

    // Synchronous frame-locked DOM updates (0ms lag, zero React re-renders during drag/orbit!)
    useImperativeHandle(ref, () => ({
      updatePositions(callouts: ProjectedCallout[]) {
        for (let i = 0; i < callouts.length; i++) {
          const c = callouts[i];
          const ax = c.anchorX.toFixed(2);
          const ay = c.anchorY.toFixed(2);
          const px = c.pillX.toFixed(2);
          const py = c.pillY.toFixed(2);
          const pyBottom = (c.pillY + 14).toFixed(2);

          const line = lineRefs.current[i];
          if (line) {
            line.setAttribute('x1', px);
            line.setAttribute('y1', pyBottom);
            line.setAttribute('x2', ax);
            line.setAttribute('y2', ay);
          }
          const glow = glowRefs.current[i];
          if (glow) {
            glow.setAttribute('cx', ax);
            glow.setAttribute('cy', ay);
          }
          const dot = dotRefs.current[i];
          if (dot) {
            dot.setAttribute('cx', ax);
            dot.setAttribute('cy', ay);
          }
          const wrap = pillWrapRefs.current[i];
          if (wrap) {
            wrap.style.transform = `translate3d(${px}px, ${py}px, 0) translate(-50%, -50%)`;
            wrap.style.opacity = '1';
          }
        }
      },
    }));

    const isNight = phase === 'night';

    return (
      <div
        className={`pointer-events-none fixed inset-0 z-10 overflow-hidden transition-opacity duration-200 ${
          visible ? 'opacity-100' : 'opacity-0'
        }`}
        aria-hidden={!visible}
      >
        <svg className="h-full w-full" aria-hidden="true">
          <defs>
            <radialGradient id="studio-pin-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#e5fad0" stopOpacity="1" />
              <stop offset="45%" stopColor="#a7dc84" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#8ed46b" stopOpacity="0" />
            </radialGradient>
          </defs>
          {STUDIO_CALLOUT_PINS.map((pin, idx) => (
            <g key={pin.id}>
              <line
                ref={(el) => {
                  lineRefs.current[idx] = el;
                }}
                x1="-100"
                y1="-100"
                x2="-100"
                y2="-100"
                stroke={isNight ? 'rgba(255,248,232,0.58)' : 'rgba(255,255,255,0.88)'}
                strokeWidth="1.5"
                strokeLinecap="round"
              />
              <circle
                ref={(el) => {
                  glowRefs.current[idx] = el;
                }}
                cx="-100"
                cy="-100"
                r="13"
                fill="url(#studio-pin-glow)"
              />
              <circle
                ref={(el) => {
                  dotRefs.current[idx] = el;
                }}
                cx="-100"
                cy="-100"
                r="4.2"
                fill="#e9fcdc"
                stroke="#97cf74"
                strokeWidth="1.2"
              />
            </g>
          ))}
        </svg>

        {STUDIO_CALLOUT_PINS.map((pin, idx) => {
          const Icon = pin.icon === 'code' ? Code2 : pin.icon === 'download' ? Download : Compass;
          return (
            <div
              key={pin.id}
              ref={(el) => {
                pillWrapRefs.current[idx] = el;
              }}
              style={{
                left: 0,
                top: 0,
                opacity: 0,
                willChange: 'transform',
              }}
              className="pointer-events-none absolute"
            >
              <button
                type="button"
                tabIndex={visible ? 0 : -1}
                onClick={() => onSelect(pin.id)}
                className={`pointer-events-auto inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold shadow-lg backdrop-blur-md transition-transform duration-150 hover:scale-105 sm:px-4 sm:py-2 sm:text-[13px] ${
                  isNight
                    ? 'border-white/20 bg-slate-900/82 text-amber-50 shadow-black/35 hover:bg-slate-800/95'
                    : 'border-white/90 bg-white/92 text-[#3f372e] shadow-[#8b5b3e]/15 hover:bg-white'
                }`}
              >
                <Icon
                  className={`size-3.5 shrink-0 sm:size-4 ${isNight ? 'text-emerald-300' : 'text-[#5b6643]'}`}
                />
                <span className="whitespace-nowrap">{pin.label}</span>
                {pin.id === 'laptop' && softwareCount > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums leading-none ${
                      isNight
                        ? 'bg-emerald-500/25 text-emerald-200'
                        : 'bg-[#67724d]/15 text-[#4f5939]'
                    }`}
                  >
                    {softwareCount}
                  </span>
                )}
              </button>
            </div>
          );
        })}
      </div>
    );
  },
);
