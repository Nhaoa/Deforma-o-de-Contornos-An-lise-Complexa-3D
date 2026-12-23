import React, { useRef, useState } from 'react';
import { ContourAnalysis, PoleInfo } from '../math/complexEngine';
import { ContourConfig, sampleContourAt } from '../math/contours';
import { formatComplex } from '../math/complex';

interface ComplexPlane2DProps {
  analysis: ContourAnalysis;
  poles: PoleInfo[];
  contourConfig: ContourConfig;
  progressT: number;
  onMoveCenter: (cx: number, cy: number) => void;
}

const VIEW_SIZE = 320;
const EXTENT = 2.8;

function toSvgX(re: number): number {
  return ((re + EXTENT) / (2 * EXTENT)) * VIEW_SIZE;
}

function toSvgY(im: number): number {
  return ((EXTENT - im) / (2 * EXTENT)) * VIEW_SIZE;
}

function fromSvgCoords(
  clientX: number,
  clientY: number,
  rect: DOMRect
): { re: number; im: number } {
  const normX = (clientX - rect.left) / Math.max(1, rect.width);
  const normY = (clientY - rect.top) / Math.max(1, rect.height);
  const re = Math.max(-2.2, Math.min(2.2, normX * 2 * EXTENT - EXTENT));
  const im = Math.max(-2.2, Math.min(2.2, EXTENT - normY * 2 * EXTENT));
  return { re, im };
}

export function ComplexPlane2D({
  analysis,
  poles,
  contourConfig,
  progressT,
  onMoveCenter,
}: ComplexPlane2DProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return;
    svg.setPointerCapture(e.pointerId);
    setDragging(true);
    const { re, im } = fromSvgCoords(e.clientX, e.clientY, svg.getBoundingClientRect());
    onMoveCenter(Math.round(re * 20) / 20, Math.round(im * 20) / 20);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragging || !svgRef.current) return;
    const { re, im } = fromSvgCoords(e.clientX, e.clientY, svgRef.current.getBoundingClientRect());
    onMoveCenter(Math.round(re * 20) / 20, Math.round(im * 20) / 20);
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragging) return;
    setDragging(false);
    svgRef.current?.releasePointerCapture(e.pointerId);
  };

  const samples = analysis.samples;
  const showBridgeHighlight = contourConfig.mode === 'bridge' && contourConfig.deformation > 0.52;

  // Build path runs by kind so bridge segments highlight in cyan (forward) and coral (backward)
  const pathRuns: Array<{ kind: string; d: string; color: string; width: number }> = [];
  if (!showBridgeHighlight) {
    const d = samples
      .map((s, idx) => `${idx === 0 ? 'M' : 'L'} ${toSvgX(s.z.re).toFixed(1)} ${toSvgY(s.z.im).toFixed(1)}`)
      .join(' ');
    pathRuns.push({ kind: 'main', d: `${d} Z`, color: '#FACC15', width: 3.4 });
  } else {
    let currKind = '';
    let cmds: string[] = [];
    const flush = (kind: string, segments: string[]) => {
      if (segments.length < 2) return;
      const color =
        kind === 'bridgeForward' ? '#38BDF8' : kind === 'bridgeBackward' ? '#FB7185' : '#FACC15';
      const width = kind === 'bridgeForward' || kind === 'bridgeBackward' ? 3.8 : 3.2;
      pathRuns.push({ kind, d: segments.join(' '), color, width });
    };

    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      const pt = `${toSvgX(s.z.re).toFixed(1)} ${toSvgY(s.z.im).toFixed(1)}`;
      if (s.kind !== currKind) {
        if (cmds.length > 0) flush(currKind, cmds);
        currKind = s.kind;
        if (i > 0) {
          const prev = samples[i - 1];
          cmds = [
            `M ${toSvgX(prev.z.re).toFixed(1)} ${toSvgY(prev.z.im).toFixed(1)}`,
            `L ${pt}`,
          ];
        } else {
          cmds = [`M ${pt}`];
        }
      } else {
        cmds.push(`L ${pt}`);
      }
    }
    if (cmds.length > 0) flush(currKind, cmds);
  }

  // Current animated tracer point & tangent arrow
  const current = sampleContourAt(samples, progressT);
  const nextSample = sampleContourAt(samples, (progressT + 0.015) % 1);
  const curX = toSvgX(current.z.re);
  const curY = toSvgY(current.z.im);
  const dx = toSvgX(nextSample.z.re) - curX;
  const dy = toSvgY(nextSample.z.im) - curY;
  const arrowAngle = (Math.atan2(dy, dx) * 180) / Math.PI;

  // Compute orientation arrow along the contour at t=0.22 for static readability
  const arrowBase = sampleContourAt(samples, 0.22);
  const arrowNext = sampleContourAt(samples, 0.235);
  const aX = toSvgX(arrowBase.z.re);
  const aY = toSvgY(arrowBase.z.im);
  const aAng =
    (Math.atan2(toSvgY(arrowNext.z.im) - aY, toSvgX(arrowNext.z.re) - aX) * 180) / Math.PI;

  const gridLines = [-2, -1, 1, 2];

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-display text-lg font-semibold text-slate-100">
          Plano Complexo z
        </h2>
        <span className="text-sm text-slate-400">
          Arraste para mover C
        </span>
      </div>

      <div className="relative rounded-xl border border-slate-800 bg-[#0A0F1C] overflow-hidden">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${VIEW_SIZE} ${VIEW_SIZE}`}
          role="img"
          aria-label="Plano complexo interativo mostrando o contorno C e os polos de f(z). Clique ou arraste para mover o centro do contorno."
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className={`w-full aspect-square max-h-[270px] mx-auto block touch-none ${
            dragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
          data-testid="complex-plane-2d"
        >
          {/* Subtle grid */}
          {gridLines.map((v) => (
            <g key={`grid-${v}`}>
              <line
                x1={toSvgX(v)}
                y1={0}
                x2={toSvgX(v)}
                y2={VIEW_SIZE}
                stroke="rgba(148,163,184,0.14)"
                strokeWidth={1}
              />
              <line
                x1={0}
                y1={toSvgY(v)}
                x2={VIEW_SIZE}
                y2={toSvgY(v)}
                stroke="rgba(148,163,184,0.14)"
                strokeWidth={1}
              />
            </g>
          ))}

          {/* Principal Real & Imaginary axes */}
          <line
            x1={0}
            y1={VIEW_SIZE / 2}
            x2={VIEW_SIZE}
            y2={VIEW_SIZE / 2}
            stroke="rgba(226,232,240,0.42)"
            strokeWidth={1.5}
          />
          <line
            x1={VIEW_SIZE / 2}
            y1={0}
            x2={VIEW_SIZE / 2}
            y2={VIEW_SIZE}
            stroke="rgba(226,232,240,0.42)"
            strokeWidth={1.5}
          />

          {/* Axis tick labels (skip tick if a pole sits directly on it) */}
          {[-2, -1, 1, 2]
            .filter(
              (v) =>
                !analysis.enclosedPoles.some(
                  (p) => Math.abs(p.z.re - v) < 0.18 && Math.abs(p.z.im) < 0.22
                )
            )
            .map((v) => (
              <text
                key={`tx-${v}`}
                x={toSvgX(v)}
                y={VIEW_SIZE / 2 + 17}
                textAnchor="middle"
                fill="#94A3B8"
                fontSize="13"
                fontFamily="JetBrains Mono, monospace"
              >
                {v}
              </text>
            ))}
          {[-2, -1, 1, 2]
            .filter(
              (v) =>
                !analysis.enclosedPoles.some(
                  (p) => Math.abs(p.z.re) < 0.22 && Math.abs(p.z.im - v) < 0.18
                )
            )
            .map((v) => (
              <text
                key={`ty-${v}`}
                x={VIEW_SIZE / 2 + 8}
                y={toSvgY(v) + 4}
                textAnchor="start"
                fill="#94A3B8"
                fontSize="13"
                fontFamily="JetBrains Mono, monospace"
              >
                {v === 1 ? 'i' : v === -1 ? '−i' : `${v}i`}
              </text>
            ))}
          <text
            x={VIEW_SIZE - 10}
            y={VIEW_SIZE / 2 - 8}
            textAnchor="end"
            fill="#E2E8F0"
            fontSize="14"
            fontWeight="600"
          >
            Re
          </text>
          <text
            x={VIEW_SIZE / 2 + 10}
            y={18}
            textAnchor="start"
            fill="#E2E8F0"
            fontSize="14"
            fontWeight="600"
          >
            Im
          </text>

          {/* Contour C paths */}
          {pathRuns.map((run, idx) => (
            <path
              key={`${run.kind}-${idx}`}
              d={run.d}
              fill="none"
              stroke={run.color}
              strokeWidth={run.width}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}

          {/* Directional arrowhead on C */}
          <g transform={`translate(${aX.toFixed(1)}, ${aY.toFixed(1)}) rotate(${aAng.toFixed(1)})`}>
            <polygon points="7,0 -5,-5 -3,0 -5,5" fill="#FDE047" />
          </g>

          {/* Poles with winding-state ring & crisp cross */}
          {analysis.enclosedPoles.map((pole, idx) => {
            const px = toSvgX(pole.z.re);
            const py = toSvgY(pole.z.im);
            const enclosed = pole.windingNumber !== 0;
            return (
              <g key={`pole-${idx}`}>
                <circle
                  cx={px}
                  cy={py}
                  r={enclosed ? 10 : 7.5}
                  fill={enclosed ? 'rgba(244,63,94,0.22)' : 'rgba(148,163,184,0.12)'}
                  stroke={enclosed ? '#FB7185' : '#94A3B8'}
                  strokeWidth={2}
                />
                <line x1={px - 4.5} y1={py - 4.5} x2={px + 4.5} y2={py + 4.5} stroke="#FFF1F2" strokeWidth={2} />
                <line x1={px + 4.5} y1={py - 4.5} x2={px - 4.5} y2={py + 4.5} stroke="#FFF1F2" strokeWidth={2} />
                <text
                  x={px}
                  y={py - 14}
                  textAnchor="middle"
                  fill={enclosed ? '#FDA4AF' : '#CBD5E1'}
                  fontSize="12.5"
                  fontWeight="600"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {formatComplex(pole.z, 1)}
                </text>
              </g>
            );
          })}

          {/* Synchronized moving point z(t) */}
          <g transform={`translate(${curX.toFixed(1)}, ${curY.toFixed(1)})`}>
            <circle r={7} fill="#FACC15" stroke="#070A12" strokeWidth={2} />
            <g transform={`rotate(${arrowAngle.toFixed(1)})`}>
              <polygon points="12,0 6,-3.5 6,3.5" fill="#FEF08A" />
            </g>
          </g>
        </svg>

        <div className="flex items-center justify-between px-3.5 py-2 border-t border-slate-800/80 text-sm text-slate-300 font-mono-tabular bg-[#070B15]">
          <span>z(t) = {formatComplex(current.z, 2)}</span>
          <span>
            {poles.length === 0
              ? 'Sem polos'
              : `${analysis.enclosedPoles.filter((p) => p.windingNumber !== 0).length} de ${poles.length} polos em C`}
          </span>
        </div>
      </div>
    </div>
  );
}
