import { test } from 'node:test'
import assert from 'node:assert/strict'
import { videoGroup } from '../src/video-group.js'

function track(times, duration, item = {}) {
  const video = { currentTime:0, paused:true, seeking:false }
  return {
    item, video, duration, events:{}, frameCount:times.length, seeks:[],
    frameStart(i) { return i < 0 ? 0 : times[i] ?? duration },
    frameAt(t) { return times.findLastIndex(value => value <= t + 1e-6) },
    seek(t, start, end, ready) {
      this.seeks.push(t)
      video.currentTime = t
      ready()
    },
    play() { video.paused = false },
    pause() { video.paused = true }
  }
}
const first = item => track([0, .1, .5, .8, 1.1, 1.2, 1.5, 1.7], 1.8, item)
const second = item => track(Array.from({length:10}, (_,i) => i / 4), 2.5, item)
const noop = () => {}

test('independent picks reuse unchanged pictures and survive a reordered group', () => {
  const a = first(), b = second()
  const group = videoGroup([a,b], {})
  group.begin(.4)
  group.seek(0, noop)
  assert.deepEqual([a.video.currentTime,b.video.currentTime], [.1,.25])
  group.pick(a,.62)
  group.seek(0,noop)
  assert.deepEqual(a.seeks, [.1,.5])
  assert.deepEqual(b.seeks, [.25])
  const nextA = first(a.item), nextB = second(b.item)
  const restored = videoGroup([nextB,nextA], {}, group.snapshot())
  assert.ok(restored.picking)
  restored.seek(0,noop)
  assert.deepEqual([nextA.video.currentTime,nextB.video.currentTime], [.5,.25])
  assert.equal(restored.cancel(), .4)
  assert.ok(!restored.aligned)
  group.align()
  assert.equal(group.duration,2.25)
  assert.equal(group.step(a,0,1),.8 - .5)
  assert.equal(group.step(b,0,-1),0)
  assert.equal(group.step(a,1.5,1),1.75)
  group.begin(.5)
  group.pick(a,0)
  group.pick(b,2)
  assert.equal(group.cancel(), .5)
  assert.deepEqual([group.sourceTime(a,.5), group.sourceTime(b,.5)], [1,.75])
  group.reset()
  assert.equal(group.duration,2.5)
  assert.equal(group.firstFrame(a),0)
})

test('playback, drift correction and looping use each source offset and longest remaining track', () => {
  const a = first(), b = second(), ticks = []
  const group = videoGroup([a,b], { onFrame:t => ticks.push(t) })
  group.begin(0)
  group.pick(a,.5)
  group.pick(b,2)
  group.align()
  group.setLoop(true)
  group.seek(0,noop)
  group.play(0)
  a.video.currentTime = .75
  b.video.currentTime = 2.1
  b.events.onFrame(2,500)
  assert.equal(ticks.at(-1), .25)
  assert.equal(b.video.currentTime,2.25)
  b.events.onEnded()
  assert.equal(ticks.length,1)
  a.events.onEnded()
  assert.deepEqual(ticks,[.25,0])
  assert.deepEqual([a.video.currentTime,b.video.currentTime],[.5,2])
  assert.ok(!a.video.paused && !b.video.paused)
})
