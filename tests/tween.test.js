import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalizePoints, cubicBezier, cssTimingFunction, cocosTweenCode, cssAnimationCode, bezierCoordinate, easingPresets } from '../src/tween-curve.js'

test('cubic timing inverts X before sampling Y and preserves endpoints', () => {
  const points = [0.42, 0, 0.58, 1]
  for (const t of [0.01, 0.15, 0.35, 0.8, 0.99]) {
    const elapsed = bezierCoordinate(t, points[0], points[2])
    const expected = bezierCoordinate(t, points[1], points[3])
    assert.ok(Math.abs(cubicBezier(elapsed, points) - expected) < 1e-9)
  }
  assert.equal(cubicBezier(0, points), 0)
  assert.equal(cubicBezier(1, points), 1)
  assert.equal(cubicBezier(-1, points), 0)
  assert.equal(cubicBezier(2, points), 1)
  assert.ok(cubicBezier(0.25, [0, 0, 0.58, 1]) > 0.25)
})

test('linear and zero-derivative timing curves remain accurate', () => {
  for (const progress of [0.0001, 0.01, 0.2, 0.5, 0.8, 0.99, 0.9999]) {
    assert.ok(Math.abs(cubicBezier(progress, [0, 0, 1, 1]) - progress) < 1e-9)
    assert.ok(Math.abs(cubicBezier(progress, [0, 0, 0, 0]) - progress) < 1e-9)
    assert.ok(Math.abs(cubicBezier(progress, [1, 1, 1, 1]) - progress) < 1e-9)
  }
})

test('back presets preserve anticipation and overshoot', () => {
  const find = name => easingPresets.find(preset => preset.name === name).points
  assert.ok(cubicBezier(0.15, find('Back In')) < 0)
  assert.ok(cubicBezier(0.75, find('Back Out')) > 1)
  assert.ok(cubicBezier(0.1, find('Back In Out')) < 0)
  assert.ok(cubicBezier(0.9, find('Back In Out')) > 1)
  assert.deepEqual(normalizePoints([-2, -0.55, 3, 1.55]), [0, -0.55, 1, 1.55])
})

test('invalid curves and durations fail explicitly', () => {
  for (const points of [[], [1, 2, 3], [NaN, 0, 0, 1], [0, Infinity, 0, 1]]) {
    assert.throws(() => cubicBezier(0.5, points))
  }
  assert.throws(() => cubicBezier(NaN, [0, 0, 1, 1]))
  assert.throws(() => cocosTweenCode([0, 0, 1, 1], 0))
  assert.throws(() => cssAnimationCode([0, 0, 1, 1], Infinity))
  assert.throws(() => cocosTweenCode([0, 0, 1, 1], 1, 'unknown'))
})

test('generated Cocos custom easing matches the editor evaluator', () => {
  const points = [0.175, 0.885, 0.32, 1.275]
  const code = cocosTweenCode(points, 2.5, 'move')
  const declaration = code.slice(code.indexOf('const ease ='), code.indexOf('\n\nexport function'))
  const javascript = declaration.replace(/: number/g, '')
  const ease = new Function(`${javascript}\nreturn ease;`)()
  for (let i = 0; i <= 100; i++) {
    assert.ok(Math.abs(ease(i / 100) - cubicBezier(i / 100, points)) < 1e-9)
  }
  assert.match(code, /import \{ Node, tween, Vec3 \} from 'cc'/)
  assert.match(code, /\.to\(2\.5, \{ position: new Vec3\(start\.x \+ 300, start\.y, start\.z\) \}, \{ easing: ease \}\)/)
  for (const mode of ['scale', 'rotate', 'fade']) {
    assert.match(cocosTweenCode(points, 1, mode), /easing: ease/)
  }
  assert.match(cocosTweenCode(points, 1, 'fade'), /tween\(opacity\)/)
})

test('CSS export uses matching timing, duration and selected animation property', () => {
  const points = [0.175, 0.885, 0.32, 1.275]
  assert.equal(cssTimingFunction(points), 'cubic-bezier(0.175, 0.885, 0.32, 1.275)')
  const rotation = cssAnimationCode(points, 1.25, 'rotate')
  assert.match(rotation, /starkit-tween 1\.25s cubic-bezier\(0\.175, 0\.885, 0\.32, 1\.275\) both/)
  assert.match(rotation, /rotate\(360deg\)/)
  assert.match(cssAnimationCode(points, 1, 'fade'), /from \{ opacity: 0; \}/)
})

test('exports preserve coordinate and duration precision', () => {
  const points = [0.123456789, -0.123456789, 0.654321098, 1.23456789]
  assert.equal(cssTimingFunction(points), 'cubic-bezier(0.123456789, -0.123456789, 0.654321098, 1.23456789)')
  const code = cocosTweenCode(points, 0.123456789, 'scale')
  assert.match(code, /\[0\.123456789, -0\.123456789, 0\.654321098, 1\.23456789\]/)
  assert.match(code, /\.to\(0\.123456789,/)
})
