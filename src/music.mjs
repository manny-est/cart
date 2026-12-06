// Original, local arcade composition (MIT). One reusable PCM loop and one source;
// no downloads, scheduling timers, or per-note nodes during playback.
export class CartMusic {
  constructor({ volume = .1, context = () => new AudioContext() } = {}) {
    this.makeContext = context;
    this.volume = Math.min(1, Math.max(0, Number(volume) || 0));
    this.enabled = false;
    this.available = false;
    this.starts = 0;
  }
  async enable() {
    this.context ??= this.makeContext();
    if (!this.master) {
      this.master = this.context.createGain();
      this.master.connect(this.context.destination);
    }
    await this.context.resume();
    this.enabled = true;
    this.setVolume(this.volume);
  }
  compose() {
    const rate = this.context.sampleRate, step = 60 / 108 / 2;
    const buffer = this.context.createBuffer(1, Math.ceil(rate * step * 64), rate);
    const data = buffer.getChannelData(0);
    const note = (midi, at, duration, level, bright = false) => {
      const hz = 440 * 2 ** ((midi - 69) / 12), first = Math.round(at * rate);
      for (let i = 0; i < duration * rate && first + i < data.length; i++) {
        const t = i / rate, envelope = Math.min(1, t / .008) * Math.max(0, 1 - t / duration) ** 2;
        const wave = Math.sin(2 * Math.PI * hz * t) + (bright ? .22 * Math.sin(6 * Math.PI * hz * t) : 0);
        data[first + i] += wave * envelope * level;
      }
    };
    const chords = [[48, 52, 55], [45, 48, 52], [41, 45, 48], [43, 47, 50]];
    const melody = [72, 76, 79, 76, 74, 72, 67, 71, 69, 72, 76, 72, 67, 71, 74, 71];
    for (let i = 0; i < 64; i++) {
      const chord = chords[Math.floor(i / 8) % 4];
      note(chord[i % 3] + 12, i * step, step * .8, .1, true);
      if (i % 2 === 0) note(chord[0] - 12, i * step, step * 1.5, .16);
      if (i % 4 === 0) note(melody[Math.floor(i / 4)], i * step, step * 2.6, .13, true);
    }
    return buffer;
  }
  setVolume(value) {
    this.volume = Math.min(1, Math.max(0, Number(value) || 0));
    if (this.master) this.master.gain.setTargetAtTime(this.enabled ? this.volume : 0, this.context.currentTime, .04);
    this.sync();
  }
  mute() { this.enabled = false; this.setVolume(this.volume); }
  stop() {
    if (!this.source) return;
    this.source.stop(); this.source.disconnect(); this.source = null;
  }
  sync() {
    if (!this.enabled || !this.available || !this.volume) { this.stop(); return; }
    if (this.source) return;
    this.buffer ??= this.compose();
    this.source = this.context.createBufferSource();
    this.source.buffer = this.buffer; this.source.loop = true;
    this.source.connect(this.master); this.source.start(); this.starts++;
  }
  update(state, connected = true, visible = true) {
    this.available = !!state && connected && visible && (state.competition ?? state).phase !== 'PAUSED';
    this.sync();
  }
  disconnect() { this.available = false; this.stop(); }
  diagnostics() {
    return { enabled: this.enabled, volume: this.volume, playing: !!this.source,
      sources: this.source ? 1 : 0, starts: this.starts, duration: this.buffer?.duration ?? 0,
      contextState: this.context?.state ?? null };
  }
}
