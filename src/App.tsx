import { useCallback, useEffect, useMemo, useState } from 'react';
import { Type } from 'lucide-react';
import {
  ActiveFunctionModel,
  PRESET_FUNCTIONS,
  PresetFunction,
  analyzeContour,
  buildCustomModel,
  buildPresetModel,
} from './math/complexEngine';
import { ContourConfig, generateContour } from './math/contours';
import { SurfaceComponent, buildLiftedSceneData } from './math/surfaceBuilder';
import { RiemannViewport3D } from './components/RiemannViewport3D';
import { ComplexPlane2D } from './components/ComplexPlane2D';
import { FunctionInspectorPanel } from './components/FunctionInspectorPanel';

type FontScaleMode = 'large' | 'xlarge' | 'compact';

const FONT_SCALE_LABELS: Record<FontScaleMode, string> = {
  large: 'Fonte: Grande',
  xlarge: 'Fonte: Extra Grande',
  compact: 'Fonte: Padrão',
};

const FONT_SCALE_ORDER: FontScaleMode[] = ['large', 'xlarge', 'compact'];

const FONT_SCALE_SHORT: Record<FontScaleMode, string> = {
  large: 'Fonte G',
  xlarge: 'Fonte XL',
  compact: 'Fonte M',
};

export default function App() {
  const initialPreset = PRESET_FUNCTIONS[0];
  const [activeModel, setActiveModel] = useState<ActiveFunctionModel>(() =>
    buildPresetModel(initialPreset)
  );
  const [contourConfig, setContourConfig] = useState<ContourConfig>(
    () => initialPreset.defaultContour
  );
  const [surfaceComponent, setSurfaceComponent] = useState<SurfaceComponent>('imag');
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [progressT, setProgressT] = useState<number>(0.18);
  const [customExpression, setCustomExpression] = useState<string>('2/(z - 1) - 1/(z + 1)');
  const [customError, setCustomError] = useState<string | null>(null);
  const [focusCustom, setFocusCustom] = useState<boolean>(false);
  const [fontScale, setFontScale] = useState<FontScaleMode>('large');

  // Apply root font-size scaling attribute cleanly
  useEffect(() => {
    document.documentElement.setAttribute('data-font-size', fontScale);
  }, [fontScale]);

  // Compute contour samples, Gauss-Legendre integral, residues, and 3D Riemann surface
  const samples = useMemo(() => generateContour(contourConfig, 220), [contourConfig]);

  const analysis = useMemo(
    () => analyzeContour(activeModel.fn, samples, activeModel.poles),
    [activeModel, samples]
  );

  const sceneData = useMemo(
    () => buildLiftedSceneData(activeModel.fn, activeModel.poles, analysis, surfaceComponent),
    [activeModel, analysis, surfaceComponent]
  );

  const handleSelectPreset = useCallback((preset: PresetFunction) => {
    setActiveModel(buildPresetModel(preset));
    setContourConfig({ ...preset.defaultContour });
    setCustomError(null);
    setFocusCustom(false);
    setProgressT(0.12);
  }, []);

  const handleApplyCustomExpression = useCallback((expr: string) => {
    setCustomExpression(expr);
    const result = buildCustomModel(expr);
    if (!result.ok) {
      setCustomError(result.error);
      return;
    }
    setCustomError(null);
    setFocusCustom(true);
    setActiveModel(result.model);
    setContourConfig({
      mode: result.model.supportsBridge ? 'bridge' : 'deform',
      centerX: 0,
      centerY: 0,
      radius: result.model.poles.length >= 2 ? 1.55 : 1.35,
      deformation: result.model.supportsBridge ? 0.2 : 0.25,
      orientation: 1,
      bridgePoles: result.model.bridgePair,
    });
    setProgressT(0.12);
  }, []);

  const handleContourPatch = useCallback((patch: Partial<ContourConfig>) => {
    setContourConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleMoveCenter = useCallback((cx: number, cy: number) => {
    setContourConfig((prev) => ({
      ...prev,
      mode: 'deform',
      centerX: cx,
      centerY: cy,
    }));
  }, []);

  const handleTogglePlay = useCallback(() => {
    setIsPlaying((prev) => !prev);
  }, []);

  const handleProgressChange = useCallback((t: number) => {
    setIsPlaying(false);
    setProgressT(t);
  }, []);

  const handleDeformationChange = useCallback((val: number) => {
    setContourConfig((prev) => ({ ...prev, deformation: val }));
  }, []);

  const handleResetView = useCallback(() => {
    if (!activeModel.isCustom) {
      const preset = PRESET_FUNCTIONS.find((p) => p.id === activeModel.id);
      if (preset) {
        setContourConfig({ ...preset.defaultContour });
      }
    } else {
      setContourConfig((prev) => ({
        ...prev,
        centerX: 0,
        centerY: 0,
        radius: 1.5,
        deformation: 0.25,
        orientation: 1,
      }));
    }
  }, [activeModel]);

  const handleCycleFontScale = useCallback(() => {
    setFontScale((curr) => FONT_SCALE_ORDER[(FONT_SCALE_ORDER.indexOf(curr) + 1) % FONT_SCALE_ORDER.length]);
  }, []);

  const jumpToPresetId = (id: string) => {
    const found = PRESET_FUNCTIONS.find((p) => p.id === id);
    if (found) handleSelectPreset(found);
  };

  const jumpToCustom = () => {
    setFocusCustom(true);
    const input = document.getElementById('custom-fn-input');
    if (input) {
      input.scrollIntoView({ behavior: 'smooth', block: 'center' });
      input.focus();
    }
  };

  return (
    <div
      className="min-h-screen flex flex-col bg-[#070A12] text-slate-100 overflow-x-clip"
      data-active-model={activeModel.id}
    >
      {/* Strict 3-Zone Top Bar Contract: Brand | 4 Nav Links | 1 Primary Action */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#070A12] px-3 sm:px-6 py-3">
        <div className="max-w-[1680px] mx-auto flex items-center justify-between gap-3 sm:gap-8 min-w-0">
          {/* Zone 1: Single-line Brand Title */}
          <h1 className="font-display text-lg sm:text-2xl font-bold tracking-tight text-white whitespace-nowrap truncate min-w-0">
            Deformação de Contornos
          </h1>

          {/* Zone 2: 4 Clean Single-Line Navigation Controls */}
          <nav
            aria-label="Exemplos principais"
            className="hidden md:flex items-center gap-6 text-base font-semibold shrink-0"
          >
            <button
              type="button"
              onClick={() => jumpToPresetId('one-pole')}
              className={`pb-1 border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                !activeModel.isCustom && activeModel.id === 'one-pole'
                  ? 'border-[#FACC15] text-white'
                  : 'border-transparent text-slate-300 hover:text-white'
              }`}
            >
              Um Polo
            </button>
            <button
              type="button"
              onClick={() => jumpToPresetId('two-poles')}
              className={`pb-1 border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                !activeModel.isCustom && activeModel.id === 'two-poles'
                  ? 'border-[#FACC15] text-white'
                  : 'border-transparent text-slate-300 hover:text-white'
              }`}
            >
              Dois Polos
            </button>
            <button
              type="button"
              onClick={() => jumpToPresetId('two-poles-bridge')}
              className={`pb-1 border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                !activeModel.isCustom && activeModel.id === 'two-poles-bridge'
                  ? 'border-[#FACC15] text-white'
                  : 'border-transparent text-slate-300 hover:text-white'
              }`}
            >
              Ponte
            </button>
            <button
              type="button"
              onClick={jumpToCustom}
              className={`pb-1 border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeModel.isCustom || focusCustom
                  ? 'border-sky-400 text-white'
                  : 'border-transparent text-slate-300 hover:text-white'
              }`}
            >
              Personalizada
            </button>
          </nav>

          {/* Zone 3: 1 Primary Action (Large Font Scale Control) */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={handleCycleFontScale}
              aria-label={`Alternar tamanho da fonte. Atual: ${FONT_SCALE_LABELS[fontScale]}`}
              className="inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 rounded-lg bg-slate-800 border border-slate-600/80 text-sm sm:text-base font-semibold text-white hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Type className="w-4 h-4 text-[#FACC15]" aria-hidden="true" />
              <span className="sm:hidden">{FONT_SCALE_SHORT[fontScale]}</span>
              <span className="hidden sm:inline">{FONT_SCALE_LABELS[fontScale]}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Two-Zone Educational Sandbox: Unobstructed 3D Stage + Interactive 2D/Math Board */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-[minmax(0,1.42fr)_minmax(440px,540px)] max-w-[1680px] w-full mx-auto min-w-0">
        {/* Left Zone: Full-Height 3D Riemann Surface Stage */}
        <div className="relative h-[54vh] min-h-[410px] lg:h-[calc(100vh-66px)] lg:sticky lg:top-[66px] border-b lg:border-b-0 lg:border-r border-slate-800/90 min-w-0">
          <RiemannViewport3D
            sceneData={sceneData}
            analysis={analysis}
            poles={activeModel.poles}
            contourConfig={contourConfig}
            surfaceComponent={surfaceComponent}
            isPlaying={isPlaying}
            progressT={progressT}
            supportsBridge={activeModel.supportsBridge}
            onTogglePlay={handleTogglePlay}
            onProgressChange={handleProgressChange}
            onDeformationChange={handleDeformationChange}
            onSurfaceComponentChange={setSurfaceComponent}
            onResetView={handleResetView}
            onStepProgressFromLoop={setProgressT}
          />
        </div>

        {/* Right Zone: Large-Font Concept Board, 2D Complex Plane & Function Studio */}
        <aside className="px-4 sm:px-6 py-5 sm:py-6 flex flex-col gap-6 bg-[#070A12] min-w-0">
          {/* Guided Question Lead-In (matching the video's iconic question!) */}
          <div className="pb-2 border-b border-slate-800/80">
            <p className="font-display text-2xl sm:text-3xl font-bold text-white leading-tight [text-wrap:balance]">
              E se deformarmos C sem cruzar polos?
            </p>
            <p className="mt-1.5 text-base text-slate-300 leading-relaxed">
              Acompanhe a curva <span className="text-[#FACC15] font-semibold">amarela</span> no plano e a curva{' '}
              <span className="text-[#F472B6] font-semibold">rosa</span> sobre a superfície da primitiva.
            </p>
          </div>

          {/* Interactive 2D Complex Plane */}
          <ComplexPlane2D
            analysis={analysis}
            poles={activeModel.poles}
            contourConfig={contourConfig}
            progressT={progressT}
            onMoveCenter={handleMoveCenter}
          />

          {/* Formulas, Presets, Custom Function Input & Geometry Controls */}
          <FunctionInspectorPanel
            activeModel={activeModel}
            analysis={analysis}
            contourConfig={contourConfig}
            progressT={progressT}
            customExpression={customExpression}
            customError={customError}
            onSelectPreset={handleSelectPreset}
            onApplyCustomExpression={handleApplyCustomExpression}
            onContourConfigChange={handleContourPatch}
            focusCustomSection={focusCustom}
          />
        </aside>
      </main>
    </div>
  );
}
