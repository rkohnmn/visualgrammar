import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeUnivariateStats,
  computeDatasetDiagnostics,
  computeACF,
  compute2DBins,
  fitQuadraticModel,
  computeOneWayANOVA
} from '../js/math-engine.js';
import {
  parseScalarCell,
  parseDelimitedText,
  inferVariableType,
  profileDataset,
  applyTransformationStep
} from '../js/data-engine.js';
import { escapeCsvCell, exportToLatexTable } from '../js/exporters.js';
import { missingNumber } from '../js/import-safety.js';

test('missing observation values are excluded instead of coerced to zero', () => {
  const stats = computeUnivariateStats([1, null, '', ' ', false, 3]);
  assert.equal(stats.n, 2);
  assert.equal(stats.mean, 2);
  assert.equal(stats.min, 1);

  const diag = computeDatasetDiagnostics([
    { x: 1, y: 2 },
    { x: null, y: 3 },
    { x: 4, y: null },
    { x: 5, y: 6 },
    { x: 7, y: 8 }
  ]);
  assert.equal(diag.valid, true);
  assert.equal(diag.n, 3);
  assert.deepEqual(diag.points.map(p => [p.x, p.y]), [[1, 2], [5, 6], [7, 8]]);

  const bins = compute2DBins([{ x: null, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 4 }]);
  assert.equal(bins.bins.reduce((s, b) => s + b.count, 0), 2);
  assert.equal(bins.minX, 2);

  const quad = fitQuadraticModel([
    { x: 1, y: 1 }, { x: 2, y: 4 }, { x: null, y: 9 }, { x: 3, y: 9 }, { x: 4, y: 16 }
  ]);
  assert.ok(quad);
  assert.ok(Math.abs(quad.b2 - 1) < 0.2);

  const acfMissing = computeACF([1, null, 3, 4, 5, 6], 3);
  const acfDroppedZero = computeACF([1, 0, 3, 4, 5, 6], 3);
  assert.equal(acfMissing.valid, true);
  assert.equal(acfMissing.n, 5);
  assert.notEqual(acfMissing.lags[1].acf, acfDroppedZero.lags[1].acf);
});

test('complete-series ACF still reports lag-0 autocorrelation of 1', () => {
  const acf = computeACF([10, 12, 15, 19, 24, 30, 37, 45], 4);
  assert.equal(acf.valid, true);
  assert.equal(acf.lags[0].acf, 1);
  assert.equal(acf.n, 8);
});

test('cell edits preserve leading-zero identifiers', () => {
  assert.equal(parseScalarCell('02139'), '02139');
  assert.equal(parseScalarCell('215.4'), 215.4);
  assert.equal(parseScalarCell('NA'), null);
  const parsed = parseDelimitedText('zip_code,val\n02139,1\n02140,2');
  assert.equal(parsed.rows[0].zip_code, '02139');
});

test('datetime inference rejects trailing markup after a timestamp', () => {
  const values = [
    '2024-01-01T12:00<script>alert(1)</script>',
    '2024-01-02T13:00:00',
    '2024-01-03T14:00:00',
    '2024-01-04T15:00:00',
    '2024-01-05T16:00:00'
  ];
  const inferred = inferVariableType('when', values, values.length);
  assert.notEqual(inferred.inferredType, 'datetime');
  const clean = inferVariableType('when', values.slice(1), 4);
  assert.equal(clean.inferredType, 'datetime');
});

test('CSV export neutralizes formula markers after leading spaces', () => {
  assert.equal(escapeCsvCell(' =cmd'), "' =cmd");
  assert.equal(escapeCsvCell('\t=cmd'), "'\t=cmd");
  assert.equal(escapeCsvCell(-42.5), '-42.5');
});

test('LaTeX export escapes active column names and category labels', () => {
  const profile = profileDataset(
    [{ name: 'a&b', x: 1 }, { name: 'a&b', x: 2 }],
    ['name', 'x']
  );
  const latex = exportToLatexTable(profile, 'Title & 100%');
  assert.match(latex, /Title \\& 100\\%/);
  assert.match(latex, /a\\&b/);
  assert.doesNotMatch(latex, /a&b/);
});

test('date extraction leaves invalid months missing', () => {
  const result = applyTransformationStep(
    { headers: ['d'], rows: [{ d: '2024-13-01' }, { d: '2024-00-01' }, { d: '2024-02-01' }] },
    { type: 'date_extract', column: 'd', part: 'month' }
  );
  assert.equal(result.rows[0].d_month, null);
  assert.equal(result.rows[1].d_month, null);
  assert.equal(result.rows[2].d_month, 'Feb');
});

test('unknown filter operators leave the dataset unchanged', () => {
  const state = { headers: ['x'], rows: [{ x: 1 }, { x: 2 }] };
  const result = applyTransformationStep(state, { type: 'filter', column: 'x', operator: 'bogus', value: 1 });
  assert.deepEqual(result.rows, state.rows);
});

test('ANOVA includes groups stored on a null-prototype map', () => {
  const groups = Object.create(null);
  groups.__proto__ = [1, 2, 3, 4];
  groups.control = [5, 6, 7, 8];
  const anova = computeOneWayANOVA(groups);
  assert.equal(anova.valid, true);
  assert.equal(anova.k, 2);
  assert.equal(anova.N, 8);
});

test('missingNumber remains the shared missing-value contract', () => {
  for (const x of [null, undefined, '', ' ', 'NA', false]) {
    assert.ok(Number.isNaN(missingNumber(x)));
  }
});
