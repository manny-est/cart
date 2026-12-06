import test from 'node:test';
import assert from 'node:assert/strict';
import { CartMusic } from '../src/music.mjs';
function context() {
  return { currentTime: 0, sampleRate: 8000, destination: {}, resume: async () => {},
    createGain: () => ({ connect() {}, gain: { setTargetAtTime(v) { this.value = v; } } }),
    createBufferSource: () => ({ connect() {}, disconnect() {}, start() {}, stop() { this.stopped = true; } }),
    createBuffer: (_, n, rate) => { const data = new Float32Array(n); return { duration: n / rate, getChannelData: () => data }; } };
}
const state = (phase = 'RACING') => ({ mode: 'vs', competition: { phase } });
test('arcade loop is quiet, finite, non-silent and independent of effects', async () => {
  const music = new CartMusic({ context });
  music.update(state()); assert.equal(music.source, undefined);
  await music.enable();
  assert.equal(music.volume, .1); assert.equal(music.source.loop, true);
  assert.ok(music.buffer.duration > 16 && music.buffer.duration < 20);
  const samples = music.buffer.getChannelData(0);
  const peak = samples.reduce((m, n) => Math.max(m, Math.abs(n)), 0);
  assert.ok(peak > .1 && peak < .6); assert.ok(peak * music.volume < .06);
  const buffer = music.buffer, source = music.source;
  for (let i = 0; i < 500; i++) music.update(state());
  assert.equal(music.source, source); assert.equal(music.starts, 1);
  music.setVolume(.3); assert.equal(music.master.gain.value, .3);
  music.mute(); assert.equal(music.source, null); assert.ok(source.stopped);
  await music.enable(); assert.equal(music.buffer, buffer);
});
test('pause, hidden, disconnect, zero volume and mute stop the single loop', async () => {
  const music = new CartMusic({ context }); music.update(state()); await music.enable();
  music.update(state('PAUSED')); assert.equal(music.source, null);
  music.update(state()); assert.ok(music.source);
  music.update(state(), true, false); assert.equal(music.source, null);
  music.update(state()); music.disconnect(); assert.equal(music.source, null);
  music.update(state()); music.setVolume(0); assert.equal(music.source, null);
  music.setVolume(.2); assert.ok(music.source);
  music.mute(); music.update(state()); assert.equal(music.source, null);
});
