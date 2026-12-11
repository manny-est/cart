// Viewer-only quality policy. It changes raster resolution and shadow filtering, never world geometry,
// simulation, update admission, DOM overlays, or the number of rendered frames.
export class RenderQuality {
  constructor() {
    this.mode = null;
    this.preference = "auto";
    this.level = 0;
    this.changes = 0;
    this.sinceChangeMs = 0;
    this.lastWindowFrameMs = null;
    this.resetWindow();
  }
  setPreference(value) {
    this.preference=['auto','high','balanced','low'].includes(value)?value:'auto';
    this.resetWindow();this.sinceChangeMs=0;
    if(this.mode==='crane'){this.level={auto:0,high:0,balanced:1,low:2}[this.preference];return this.changed();}
    return this.settings();
  }
  resetWindow() {
    this.windowMs = 0; this.frames = 0; this.slowWindows = 0; this.fastMs = 0;
  }
  settings() {
    return {
      qualityScale: [1, .75, .6][this.level],
      shadowSize: this.level ? 1024 : 2048,
      shadowFilter: this.level === 2 ? "basic" : "pcf-soft",
      qualityChanges: this.changes,
      qualityWindowFrameMs: this.lastWindowFrameMs,
    };
  }
  changed() {
    this.changes++;
    this.sinceChangeMs = 0;
    this.resetWindow();
    return this.settings();
  }
  sample(frameMs, mode, visible = true, connected = true) {
    if (mode !== this.mode) {
      this.mode = mode;
      this.sinceChangeMs = 0;
      this.resetWindow();
      const level=mode==='crane'?{auto:0,high:0,balanced:1,low:2}[this.preference]:0;
      if(this.level!==level){this.level=level;return this.changed();}
    }
    if ((mode !== 'vs' && mode !== 'crane') || (mode==='crane' && this.preference!=='auto') || !visible || !connected || !Number.isFinite(frameMs) || frameMs <= 0 || frameMs > 2000) {
      this.resetWindow();
      return null;
    }
    this.sinceChangeMs = Math.min(60000, this.sinceChangeMs + frameMs);
    // Ignore warmup and the first render after reallocating a drawing buffer.
    if (this.sinceChangeMs < 1000) return null;
    this.windowMs += frameMs; this.frames++;
    if (this.windowMs < 2000 || this.frames < 3) return null;
    const elapsed = this.windowMs;
    this.lastWindowFrameMs = elapsed / this.frames;
    this.windowMs = 0; this.frames = 0;
    if (this.lastWindowFrameMs > 80) {
      this.slowWindows = Math.min(2, this.slowWindows + 1);
      this.fastMs = 0;
    } else {
      this.slowWindows = 0;
      this.fastMs = this.lastWindowFrameMs < 22 ? Math.min(30000, this.fastMs + elapsed) : 0;
    }
    // Two sustained slow windows lower quality. Thirty seconds of substantial
    // headroom restore only one step, providing hysteresis instead of flicker.
    if (this.slowWindows >= 2 && this.level < 2) { this.level++; return this.changed(); }
    if (this.fastMs >= 30000 && this.sinceChangeMs >= 30000 && this.level > 0) { this.level--; return this.changed(); }
    return null;
  }
}
