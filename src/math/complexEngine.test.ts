import test from 'node:test';
import assert from 'node:assert/strict';
import { complex, cAbs, formatIntegralLatex } from './complex';
import { parseComplexExpression } from './parser';
import { generateContour } from './contours';
import {
  PRESET_FUNCTIONS,
  analyzeContour,
  buildPresetModel,
  buildCustomModel,
  detectPolesAndResidues,
} from './complexEngine';
import { buildLiftedSceneData } from './surfaceBuilder';

test('complex parser evaluates expressions with implicit multiplication and functions', () => {
  const res = parseComplexExpression('2/(z - 1) + 1/(z + 1)');
  assert.equal(res.ok, true);
  if (!res.ok) return;

  // At z = 3: 2/2 + 1/4 = 1.25
  const v1 = res.fn(complex(3, 0));
  assert.ok(Math.abs(v1.re - 1.25) < 1e-9);
  assert.ok(Math.abs(v1.im) < 1e-9);

  // Implicit multiplication: 2z + 3i at z = 1 + i => (2 + 2i) + 3i = 2 + 5i
  const res2 = parseComplexExpression('2z + 3i');
  assert.equal(res2.ok, true);
  if (!res2.ok) return;
  const v2 = res2.fn(complex(1, 1));
  assert.ok(Math.abs(v2.re - 2) < 1e-9);
  assert.ok(Math.abs(v2.im - 5) < 1e-9);

  // Invalid syntax returns clean error message
  const bad = parseComplexExpression('1/(z - ');
  assert.equal(bad.ok, false);
});

test('1-pole contour integral is invariant under deformation (2*pi*i)', () => {
  const preset = PRESET_FUNCTIONS.find((p) => p.id === 'one-pole')!;
  const model = buildPresetModel(preset);

  for (const deformation of [0, 0.35, 0.7, 1.0]) {
    const samples = generateContour({
      mode: 'deform',
      centerX: 0,
      centerY: 0,
      radius: 1.35,
      deformation,
      orientation: 1,
    });
    const analysis = analyzeContour(model.fn, samples, model.poles);
    assert.ok(Math.abs(analysis.totalIntegral.re) < 1e-4, `Re should be 0 at def=${deformation}`);
    assert.ok(
      Math.abs(analysis.totalIntegral.im - 2 * Math.PI) < 1e-3,
      `Im should be 2pi at def=${deformation}, got ${analysis.totalIntegral.im}`
    );
    assert.equal(formatIntegralLatex(analysis.totalIntegral), '2\\pi i');
  }
});

test('2-pole bridge contour maintains 4*pi*i and bridge segments cancel out', () => {
  const preset = PRESET_FUNCTIONS.find((p) => p.id === 'two-poles-bridge')!;
  const model = buildPresetModel(preset);

  for (const pinch of [0, 0.5, 0.96]) {
    const samples = generateContour({
      mode: 'bridge',
      centerX: 0,
      centerY: 0,
      radius: 1.5,
      deformation: pinch,
      orientation: 1,
      bridgePoles: [complex(-1, 0), complex(1, 0)],
    });
    const analysis = analyzeContour(model.fn, samples, model.poles);
    assert.ok(Math.abs(analysis.totalIntegral.re) < 1e-3);
    assert.ok(
      Math.abs(analysis.totalIntegral.im - 4 * Math.PI) < 2e-2,
      `Im should be 4pi at pinch=${pinch}, got ${analysis.totalIntegral.im}`
    );
    assert.equal(analysis.nearPoleWarning, false);

    if (pinch > 0.9) {
      // Bridge forward + backward cancel cleanly
      assert.ok(
        cAbs(analysis.bridgeNetIntegral) < 0.25,
        `Bridge net integral should cancel near 0, got ${cAbs(analysis.bridgeNetIntegral)}`
      );
    }
  }
});

test('dipole (opposite residues) integrates to 0 around both poles and 2*pi*i around one', () => {
  const preset = PRESET_FUNCTIONS.find((p) => p.id === 'dipole')!;
  const model = buildPresetModel(preset);

  // Enclosing both poles
  const bothSamples = generateContour({
    mode: 'bridge',
    centerX: 0,
    centerY: 0,
    radius: 1.5,
    deformation: 0.4,
    orientation: 1,
    bridgePoles: [complex(-1, 0), complex(1, 0)],
  });
  const bothAnalysis = analyzeContour(model.fn, bothSamples, model.poles);
  assert.ok(cAbs(bothAnalysis.totalIntegral) < 2e-2);
  assert.equal(formatIntegralLatex(bothAnalysis.totalIntegral), '0');

  // Enclosing only z = +1 (residue +1)
  const rightSamples = generateContour({
    mode: 'deform',
    centerX: 1,
    centerY: 0,
    radius: 0.65,
    deformation: 0.2,
    orientation: 1,
  });
  const rightAnalysis = analyzeContour(model.fn, rightSamples, model.poles);
  assert.ok(Math.abs(rightAnalysis.totalIntegral.im - 2 * Math.PI) < 2e-2);
});

test('double pole 1/z^2 has zero residue and zero contour integral', () => {
  const preset = PRESET_FUNCTIONS.find((p) => p.id === 'double-pole')!;
  const model = buildPresetModel(preset);
  const samples = generateContour(preset.defaultContour);
  const analysis = analyzeContour(model.fn, samples, model.poles);
  assert.ok(cAbs(analysis.totalIntegral) < 1e-3);
});

test('custom function automatically detects poles, residues, and builds valid 3D Riemann surface', () => {
  const built = buildCustomModel('2/(z - 1) - 1/(z + 1)');
  assert.equal(built.ok, true);
  if (!built.ok) return;

  assert.equal(built.model.poles.length, 2);
  const pLeft = built.model.poles.find((p) => Math.abs(p.z.re + 1) < 0.05);
  const pRight = built.model.poles.find((p) => Math.abs(p.z.re - 1) < 0.05);
  assert.ok(pLeft && Math.abs(pLeft.residue.re + 1) < 0.05);
  assert.ok(pRight && Math.abs(pRight.residue.re - 2) < 0.05);

  const samples = generateContour({
    mode: 'bridge',
    centerX: 0,
    centerY: 0,
    radius: 1.5,
    deformation: 0.5,
    orientation: 1,
    bridgePoles: [complex(-1, 0), complex(1, 0)],
  });
  const analysis = analyzeContour(built.model.fn, samples, built.model.poles);
  // Sum of residues = 2 - 1 = 1 => integral = 2*pi*i
  assert.ok(Math.abs(analysis.totalIntegral.im - 2 * Math.PI) < 5e-2);

  // Verify 3D Riemann surface builds with valid non-empty buffers
  const sceneData = buildLiftedSceneData(built.model.fn, built.model.poles, analysis, 'imag');
  assert.ok(sceneData.surfaceMesh.positions.length > 100);
  assert.ok(sceneData.surfaceMesh.indices.length > 100);
  assert.ok(sceneData.endY > sceneData.startY + 0.3, 'Lifted curve should climb vertically for +2pi*i');
});

test('automatic pole detector finds imaginary poles of 1/(z^2 + 1)', () => {
  const parsed = parseComplexExpression('1/(z^2 + 1)');
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;

  const poles = detectPolesAndResidues(parsed.fn);
  assert.equal(poles.length, 2);
  const hasPlusI = poles.some((p) => Math.abs(p.z.re) < 0.05 && Math.abs(p.z.im - 1) < 0.05);
  const hasMinusI = poles.some((p) => Math.abs(p.z.re) < 0.05 && Math.abs(p.z.im + 1) < 0.05);
  assert.ok(hasPlusI && hasMinusI);
});
