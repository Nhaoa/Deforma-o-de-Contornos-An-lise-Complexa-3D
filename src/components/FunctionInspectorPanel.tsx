import React, { useState, useEffect } from 'react';
import { AlertTriangle, Check, SlidersHorizontal, Sparkles } from 'lucide-react';
import {
  ActiveFunctionModel,
  ContourAnalysis,
  PRESET_FUNCTIONS,
  PresetFunction,
} from '../math/complexEngine';
import { ContourConfig } from '../math/contours';
import { formatComplex, formatIntegralLatex } from '../math/complex';
import { MathFormula } from './MathFormula';

interface FunctionInspectorPanelProps {
  activeModel: ActiveFunctionModel;
  analysis: ContourAnalysis;
  contourConfig: ContourConfig;
  progressT: number;
  customExpression: string;
  customError: string | null;
  onSelectPreset: (preset: PresetFunction) => void;
  onApplyCustomExpression: (expr: string) => void;
  onContourConfigChange: (patch: Partial<ContourConfig>) => void;
  focusCustomSection?: boolean;
}

const CUSTOM_EXAMPLES = [
  { label: '2/(z−1) − 1/(z+1)', expr: '2/(z - 1) - 1/(z + 1)' },
  { label: '1/(z² − 1)', expr: '1/(z^2 - 1)' },
  { label: 'exp(z)/z', expr: 'exp(z)/z' },
  { label: '1/(z² + 1)', expr: '1/(z^2 + 1)' },
  { label: 'sin(z)/z²', expr: 'sin(z)/z^2' },
];

export function FunctionInspectorPanel({
  activeModel,
  analysis,
  contourConfig,
  progressT,
  customExpression,
  customError,
  onSelectPreset,
  onApplyCustomExpression,
  onContourConfigChange,
  focusCustomSection = false,
}: FunctionInspectorPanelProps) {
  const [draftExpr, setDraftExpr] = useState(customExpression);
  const [showGeometry, setShowGeometry] = useState(false);

  useEffect(() => {
    setDraftExpr(customExpression);
  }, [customExpression]);

  const integralLatex = formatIntegralLatex(analysis.totalIntegral);
  const showBridgeCard =
    activeModel.supportsBridge &&
    contourConfig.mode === 'bridge' &&
    contourConfig.deformation >= 0.6;

  // Live partial integral at progress t
  const idx = Math.min(
    analysis.cumulativeF.length - 1,
    Math.floor(progressT * (analysis.cumulativeF.length - 1))
  );
  const partialF = analysis.cumulativeF[idx] ?? { re: 0, im: 0 };

  // Build crisp bridge equation from exact closed-loop residue contributions
  const enclosedActive = analysis.enclosedPoles.filter((p) => p.windingNumber !== 0);
  const loop1Latex =
    enclosedActive.length >= 2
      ? formatIntegralLatex(enclosedActive[0].contribution)
      : formatIntegralLatex(analysis.loop1Integral);
  const loop2Latex =
    enclosedActive.length >= 2
      ? formatIntegralLatex(enclosedActive[1].contribution)
      : formatIntegralLatex(analysis.loop2Integral);
  const loop2StartsNeg = loop2Latex.startsWith('-');
  const bridgeSumLatex = loop2StartsNeg
    ? `${loop1Latex} - ${loop2Latex.slice(1)} = ${integralLatex}`
    : `${loop1Latex} + ${loop2Latex} = ${integralLatex}`;

  const handleSubmitCustom = (e: React.FormEvent) => {
    e.preventDefault();
    onApplyCustomExpression(draftExpr);
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Pole crossing warning (explicit icon + text, never hue-only) */}
      {analysis.nearPoleWarning && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-amber-500/60 bg-amber-950/50 px-4 py-3.5 text-amber-100"
        >
          <AlertTriangle className="w-6 h-6 shrink-0 text-amber-400 mt-0.5" aria-hidden="true" />
          <div className="text-base leading-snug">
            <strong className="font-semibold">Atenção: contorno muito próximo de um polo.</strong>{' '}
            Afaste C ou ajuste o raio para manter f(z) holomorfa sobre o caminho.
          </div>
        </div>
      )}

      {/* Primary Large Mathematical Formula Card (Video centerpiece style) */}
      <div
        className="rounded-xl border border-slate-700/80 bg-[#0B101E] px-5 py-5"
        data-testid="integral-readout"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-slate-800">
          <h2 className="font-display text-xl font-bold text-white">
            {showBridgeCard ? 'Dois laços e a ponte' : activeModel.title}
          </h2>
          <span className="text-base text-slate-300">
            {activeModel.subtitle}
          </span>
        </div>

        {/* Function f(z) */}
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="text-base font-medium text-slate-400">Função:</span>
          <MathFormula
            latex={`f(z) = ${activeModel.latex}`}
            size="lg"
            ariaLabel={`f de z igual a ${activeModel.expression}`}
          />
        </div>

        {/* Main Contour Integral Equation — BIG & BOLD */}
        <div className="mt-4 rounded-lg bg-[#070A12] border border-slate-800/90 px-4 py-4 text-center overflow-x-auto">
          {showBridgeCard ? (
            <div className="flex flex-col items-center gap-2">
              <MathFormula
                latex={bridgeSumLatex}
                display
                size="xl"
                ariaLabel={`Integral total igual a ${integralLatex}`}
              />
              <p className="text-base font-semibold text-sky-300">
                A ponte se cancela (ida + volta ≈ {formatComplex(analysis.bridgeNetIntegral, 2)})
              </p>
            </div>
          ) : (
            <MathFormula
              latex={`\\oint_{C} f(z)\\,dz = ${integralLatex}`}
              display
              size="xl"
              ariaLabel={`Integral de contorno de f de z igual a ${integralLatex}`}
            />
          )}
        </div>

        {/* Clean tabular live metrics (zero pill clutter) */}
        <div className="mt-4 grid grid-cols-2 gap-4 pt-3 border-t border-slate-800/90 text-base">
          <div>
            <div className="text-sm text-slate-400">Integral acumulada F(t)</div>
            <div className="mt-0.5 font-mono-tabular text-lg font-semibold text-pink-300">
              {formatComplex(partialF, 2)}
            </div>
          </div>
          <div>
            <div className="text-sm text-slate-400">Valor numérico total</div>
            <div className="mt-0.5 font-mono-tabular text-lg font-semibold text-sky-300">
              {formatComplex(analysis.totalIntegral, 2)}
            </div>
          </div>
        </div>

        {/* Detected Poles & Residues table */}
        {analysis.enclosedPoles.length > 0 && (
          <div className="mt-4 pt-3 border-t border-slate-800/90">
            <div className="text-sm font-semibold text-slate-300 mb-2">
              Polos e Resíduos no domínio
            </div>
            <div className="flex flex-col divide-y divide-slate-800/70">
              {analysis.enclosedPoles.map((pole, idx) => (
                <div
                  key={`res-row-${idx}`}
                  className="py-1.5 flex items-center justify-between gap-2 text-base font-mono-tabular"
                >
                  <span className="text-slate-200">
                    z = {formatComplex(pole.z, 2)}
                  </span>
                  <span className="text-slate-300">
                    Res = {formatComplex(pole.residue, 2)}
                  </span>
                  <span
                    className={`font-semibold ${
                      pole.windingNumber !== 0 ? 'text-amber-300' : 'text-slate-500'
                    }`}
                  >
                    {pole.windingNumber !== 0
                      ? `n = ${pole.windingNumber > 0 ? `+${pole.windingNumber}` : pole.windingNumber}`
                      : 'fora de C'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Contextual explanation */}
        <p className="mt-4 pt-3 border-t border-slate-800/90 text-base leading-relaxed text-slate-200">
          {activeModel.explanation}
        </p>
      </div>

      {/* Preset Functions Library ("Funções Prontas") */}
      <div className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-display text-xl font-bold text-white">
            Funções Prontas
          </h2>
          <span className="text-sm text-slate-400">
            7 exemplos interativos
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-2 gap-2.5">
          {PRESET_FUNCTIONS.map((preset) => {
            const isSelected = !activeModel.isCustom && activeModel.id === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onSelectPreset(preset)}
                aria-pressed={isSelected}
                className={`text-left rounded-xl px-3.5 py-3 border transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-sky-500/18 border-sky-400 text-white'
                    : 'bg-[#0B101E] border-slate-800 text-slate-200 hover:border-slate-600 hover:bg-[#10182C]'
                }`}
              >
                <div className="font-display text-base font-bold leading-tight">
                  {preset.shortName}
                </div>
                <div className="mt-1 font-mono-tabular text-sm text-slate-400 truncate">
                  {preset.expression}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Custom Function Studio ("Função Personalizada") */}
      <form
        onSubmit={handleSubmitCustom}
        className={`rounded-xl border px-4 py-4 flex flex-col gap-3.5 transition-colors ${
          focusCustomSection || activeModel.isCustom
            ? 'border-sky-500/70 bg-[#0B1224]'
            : 'border-slate-800 bg-[#0B101E]'
        }`}
        aria-label="Editor de função complexa personalizada"
      >
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="custom-fn-input" className="font-display text-xl font-bold text-white">
            Função Personalizada f(z)
          </label>
          <span className="text-sm text-slate-400">
            z, i, sin, exp, log, ^
          </span>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            id="custom-fn-input"
            type="text"
            value={draftExpr}
            onChange={(e) => setDraftExpr(e.target.value)}
            placeholder="Ex.: 2/(z - 1) - 1/(z + 1)"
            spellCheck={false}
            autoComplete="off"
            className="flex-1 min-w-0 rounded-lg bg-[#070A12] border border-slate-700 px-4 py-3 font-mono-tabular text-lg text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-500/40"
          />
          <button
            type="submit"
            className="shrink-0 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-sky-400 text-slate-950 font-bold text-base hover:bg-sky-300 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Check className="w-5 h-5" aria-hidden="true" />
            Aplicar
          </button>
        </div>

        {customError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-lg bg-rose-950/60 border border-rose-500/60 px-3.5 py-2.5 text-base text-rose-200"
          >
            <AlertTriangle className="w-5 h-5 shrink-0 text-rose-400 mt-0.5" aria-hidden="true" />
            <span>{customError}</span>
          </div>
        )}

        {/* One-click custom examples */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-slate-400 inline-flex items-center gap-1">
            <Sparkles className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
            Testar:
          </span>
          {CUSTOM_EXAMPLES.map((ex) => (
            <button
              key={ex.expr}
              type="button"
              onClick={() => {
                setDraftExpr(ex.expr);
                onApplyCustomExpression(ex.expr);
              }}
              className="px-3 py-1.5 rounded-lg bg-[#070A12] border border-slate-700/90 text-sm font-mono-tabular text-slate-200 hover:border-sky-400 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              {ex.label}
            </button>
          ))}
        </div>
      </form>

      {/* Contour Geometry Controls (Expandable for Radius, Orientation, Bridge Mode) */}
      <div className="rounded-xl border border-slate-800 bg-[#0B101E] overflow-hidden">
        <button
          type="button"
          onClick={() => setShowGeometry((v) => !v)}
          aria-expanded={showGeometry}
          className="w-full flex items-center justify-between px-4 py-3.5 text-left font-display text-lg font-semibold text-slate-100 hover:bg-[#10182C] transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-2.5">
            <SlidersHorizontal className="w-5 h-5 text-amber-400" aria-hidden="true" />
            Ajustes do Contorno C (Raio, Ponte e Sentido)
          </span>
          <span className="text-sm font-sans text-slate-400">
            {showGeometry ? 'Recolher' : 'Expandir'}
          </span>
        </button>

        {showGeometry && (
          <div className="px-4 pb-4 pt-2 border-t border-slate-800/80 flex flex-col gap-4">
            {/* Contour Mode toggle (when 2+ poles exist) */}
            {activeModel.supportsBridge && (
              <div className="flex flex-col gap-1.5">
                <span className="text-base font-medium text-slate-300">Tipo de deformação</span>
                <div className="grid grid-cols-2 gap-2 p-1 rounded-lg bg-[#070A12] border border-slate-800">
                  <button
                    type="button"
                    onClick={() => onContourConfigChange({ mode: 'deform' })}
                    aria-pressed={contourConfig.mode === 'deform'}
                    className={`py-2 px-3 rounded-md text-base font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      contourConfig.mode === 'deform'
                        ? 'bg-amber-400 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Laço Livre
                  </button>
                  <button
                    type="button"
                    onClick={() => onContourConfigChange({ mode: 'bridge', centerX: 0, centerY: 0 })}
                    aria-pressed={contourConfig.mode === 'bridge'}
                    className={`py-2 px-3 rounded-md text-base font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      contourConfig.mode === 'bridge'
                        ? 'bg-amber-400 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Ponte (2 Laços)
                  </button>
                </div>
              </div>
            )}

            {/* Radius Slider */}
            <div>
              <div className="flex items-center justify-between text-base text-slate-200 mb-1.5">
                <label htmlFor="slider-radius" className="font-medium">
                  Raio do contorno
                </label>
                <span className="font-mono-tabular text-sky-300 font-semibold">
                  r = {contourConfig.radius.toFixed(2)}
                </span>
              </div>
              <input
                id="slider-radius"
                type="range"
                min={0.5}
                max={2.2}
                step={0.05}
                value={contourConfig.radius}
                onChange={(e) => onContourConfigChange({ radius: parseFloat(e.target.value) })}
                className="math-slider math-slider-sky"
              />
            </div>

            {/* Orientation toggle */}
            <div className="flex items-center justify-between gap-3">
              <span className="text-base font-medium text-slate-300">Sentido de percurso</span>
              <div className="inline-flex rounded-lg bg-[#070A12] p-1 border border-slate-800">
                <button
                  type="button"
                  onClick={() => onContourConfigChange({ orientation: 1 })}
                  aria-pressed={contourConfig.orientation === 1}
                  className={`px-3.5 py-1.5 rounded-md text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    contourConfig.orientation === 1
                      ? 'bg-sky-400 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Anti-horário (+)
                </button>
                <button
                  type="button"
                  onClick={() => onContourConfigChange({ orientation: -1 })}
                  aria-pressed={contourConfig.orientation === -1}
                  className={`px-3.5 py-1.5 rounded-md text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    contourConfig.orientation === -1
                      ? 'bg-sky-400 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Horário (−)
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
