// Original Cart effects, synthesized locally with Web Audio; MIT project license.
// No samples, downloads, timers, or phone playback. Snapshot transitions are used
// only after a live baseline, so reconnecting cannot replay old celebrations.
export class CartSound {
  constructor({ volume = .25, context = () => new AudioContext() } = {}) {
    this.makeContext = context;
    this.volume = Math.min(1, Math.max(0, Number(volume) || 0));
    this.enabled = false;
    this.context = null;
    this.voices = new Set();
    this.motors = new Map();
    this.seen = new Map();
    this.played = {};
    this.lastContact = -Infinity;
    this.baseline = null;
    this.live = false;
  }
  async enable() {
    this.context ??= this.makeContext();
    this.master ??= this.context.createGain();
    if (!this.connected) {
      this.master.connect(this.context.destination);
      this.connected = true;
    }
    await this.context.resume();
    this.enabled = true;
    this.setVolume(this.volume);
  }
  setVolume(value) {
    this.volume = Math.min(1, Math.max(0, Number(value) || 0));
    if (this.master)
      this.master.gain.setTargetAtTime(this.enabled ? this.volume : 0, this.context.currentTime, .015);
  }
  mute() {
    this.enabled = false;
    this.setVolume(this.volume);
    this.stopLoops();
    for (const voice of this.voices) {
      try { voice.stop(); } catch {}
    }
  }
  stopLoops() {
    for (const motor of this.motors.values()) {
      try { motor.osc.stop(); } catch {}
      motor.osc.disconnect();
      motor.gain.disconnect();
    }
    this.motors.clear();
  }
  disconnect() {
    this.live = false;
    this.baseline = null;
    this.stopLoops();
  }
  tone(frequency, endFrequency, duration, level = .12, type = 'triangle', delay = 0) {
    if (!this.enabled || !this.context || this.voices.size >= 12) return;
    const t = this.context.currentTime + delay,
      osc = this.context.createOscillator(), gain = this.context.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFrequency), t + duration);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(level, t + Math.min(.015, duration / 4));
    gain.gain.exponentialRampToValueAtTime(.0001, t + duration);
    osc.connect(gain); gain.connect(this.master);
    this.voices.add(osc);
    osc.onended = () => { this.voices.delete(osc); osc.disconnect(); gain.disconnect(); };
    osc.start(t); osc.stop(t + duration + .02);
  }
  cue(type, durationMs = 300) {
    if (!this.enabled || !this.live) return;
    this.played[type] = (this.played[type] ?? 0) + 1;
    if(type==='grab'){this.tone(1150,360,.07,.06,'square');this.tone(420,520,.09,.05,'triangle',.07);return}
    if(type==='release'){this.tone(480,160,.12,.06,'triangle');this.tone(160,80,.09,.04,'sine',.08);return}
    if(type==='splash'){this.tone(140,40,.45,.12,'sawtooth');return}
    if(type==='settled'){this.tone(600,800,.13,.06);return}
    if(type==='shipHorn'){const duration=Math.min(1,durationMs/1000);this.tone(110,110,duration,.1,'triangle');this.tone(147,147,duration,.07,'sine');return}
    if (type === 'honk') {
      this.tone(330, 330, Math.min(1, durationMs / 1000), .09);
      this.tone(415, 415, Math.min(1, durationMs / 1000), .08);
    } else if (type === 'contact' || type === 'blocked') {
      this.tone(120, 40, .12, .16, 'sine');
      this.tone(1050, 450, .09, .035, 'triangle', .025);
    } else if (type === 'fall') this.tone(950, 100, .7, .12, 'sine');
    else if (type === 'respawn' || type === 'recharge') {
      this.tone(220, 440, .18, .09); this.tone(440, 660, .18, .08, 'triangle', .14);
    } else if (type === 'finish' || type === 'win' || type==='shipWin') {
      if(type==='shipWin'){this.tone(110,110,.55,.1,'triangle');this.tone(147,147,.5,.07,'sine');}
      [392, 494, 587, 784].forEach((f, i) => this.tone(f, f, .24, .08, 'triangle', i * .11));
      // Filtered noise provides a brief original applause texture.
      if (this.voices.size < 12) this.applause();
    } else if (type === 'draw') {
      this.tone(330, 330, .25, .08); this.tone(294, 294, .35, .08, 'triangle', .23);
    } else if (type === 'goose' || type === 'gooseSpawn') {
      this.tone(540, 310, .2, .11, 'sawtooth'); this.tone(480, 290, .25, .08, 'triangle', .2);
    } else if (type === 'depleted') this.tone(220, 70, .45, .09);
    else if (type === 'batteryLow') {
      this.tone(440, 440, .12, .07); this.tone(440, 440, .12, .07, 'triangle', .18);
    } else if (type === 'countdown') this.tone(660, 660, .13, .1, 'sine');
    else if (type === 'lights') this.tone(1400, 500, .035, .035);
  }
  applause() {
    const ctx = this.context, source = ctx.createBufferSource(),
      buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * .65), ctx.sampleRate),
      data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      const t = i / ctx.sampleRate;
      data[i] = (Math.random() * 2 - 1) * Math.exp(-t * 6) * (.4 + .6 * Math.sin(t * 91) ** 2);
    }
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    filter.type = 'bandpass'; filter.frequency.value = 1300; filter.Q.value = .7;
    gain.gain.value = .09;
    source.connect(filter); filter.connect(gain); gain.connect(this.master);
    this.voices.add(source);
    source.onended = () => { this.voices.delete(source); source.disconnect(); filter.disconnect(); gain.disconnect(); };
    source.start();
  }
  event(e, state) {
    if (e.type === 'result' && e.command) {
      if (state?.mode === 'vs'||state?.mode==='crane') return; // VS already publishes authoritative effect IDs.
      if (e.command.status === 'blocked') e = { type: 'contact', id: `${e.command.id}:blocked`, at: state?.serverTime };
      else if (e.command.command === 'lights' && e.command.status === 'completed') e = { type: 'lights', id: `${e.command.id}:lights`, at: state?.serverTime };
      else return;
    }
    if (!['effect','honk','contact','blocked','fall','respawn','recharge','finish','win','draw','goose','gooseSpawn','depleted','batteryLow','countdown','lights','result','grab','release','splash','settled'].includes(e.type)) return;
    const match = state?.competition ?? state;
    // Events can reach a websocket just before its next snapshot. Defer a new
    // context until that snapshot instead of discarding its first countdown cue.
    if (e.matchId && match?.matchId && e.matchId !== match.matchId) return;
    if (e.roundId && match?.roundId && e.roundId !== match.roundId) return;
    const eventCart = state?.carts?.find(c => c.id === e.cartId);
    if (e.attemptId && eventCart && e.attemptId !== eventCart.attemptId) return;
    const at = e.at ?? state?.serverTime ?? 0,
      id = e.id ?? `${e.type}:${e.cartId ?? ''}:${e.attemptId ?? ''}:${at}`;
    if (this.seen.has(id)) return;
    this.seen.set(id, at);
    if (this.seen.size > 512) this.seen.delete(this.seen.keys().next().value);
    if (!this.live || !this.enabled || (state?.serverTime && state.serverTime - at > 1500)) return;
    let type = e.type === 'effect' ? e.effect : e.type;
    if (type === 'result') type = e.winner ? 'win' : 'draw';
    if(state?.mode==='crane'&&type==='win')type='shipWin';
    if(state?.mode==='crane'&&type==='honk')type='shipHorn';
    if (type === 'contact' || type === 'blocked') {
      if (at - this.lastContact < 180) return;
      this.lastContact = at;
    }
    this.cue(type, e.durationMs);
  }
  update(state, connected = true, visible = true) {
    if(state?.mode==='crane'){this.updateCrane(state,connected,visible);return}
    const current = state?.competition ?? state;
    if (!state || !connected || !visible) { this.disconnect(); return; }
    const carts = state.mode === 'vs' ? (state.carts ?? current.carts ?? []) : [{ ...state, id: 'coop' }],
      before = this.baseline,
      paused = current.phase === 'PAUSED' || state.phase === 'PAUSED';
    if (!before) {
      // Seed event history and poses before processing anything audible.
      for (const e of current.events ?? state.events ?? []) this.event(e, state);
      this.live = true;
    }
    const elapsed = before ? Math.max(.001, (state.serverTime - before.at) / 1000) : .1,
      poses = new Map();
    for (const c of carts) {
      const id = c.id ?? c.teamId, prev = before?.poses.get(id),
        pose = c.cart ?? c.pose ?? c;
      poses.set(id, { ...c, cart: { ...pose } });
      if (before && prev && !current.events?.length && !state.events?.length) {
        const key = `${id}:${c.attemptId ?? ''}`;
        if (prev.phase !== c.phase && c.phase === 'FALLING') this.event({ id: `${key}:fall`, type: 'fall', at: state.serverTime }, state);
        if (prev.attemptId !== c.attemptId) this.event({ id: `${key}:respawn`, type: 'respawn', at: state.serverTime }, state);
        if (prev.phase !== c.phase && c.phase === 'RECHARGING') this.event({ id: `${key}:depleted`, type: 'depleted', at: state.serverTime }, state);
        if (prev.phase !== c.phase && c.phase === 'SUCCESS') this.event({ id: `${key}:finish`, type: 'finish', at: state.serverTime }, state);
        if (prev.goose?.stage === 'idle' && c.goose?.stage === 'walking') this.event({ id: `${key}:goose:${c.goose.since}`, type: 'goose', at: state.serverTime }, state);
        if (prev.battery?.remainingMs > (c.battery?.capacityMs ?? 420000) * .2 && c.battery?.remainingMs <= (c.battery?.capacityMs ?? 420000) * .2)
          this.event({ id: `${key}:batteryLow`, type: 'batteryLow', at: state.serverTime }, state);
      }
      let speed = !paused && prev && c.attemptId === prev.attemptId && c.phase !== 'FALLING'
        ? Math.hypot(pose.x - prev.cart.x, pose.z - prev.cart.z) / elapsed : 0;
      if (!Number.isFinite(speed) || speed > 40) speed = 0;
      this.motor(id, speed, pose, prev?.cart, paused);
    }
    for (const id of this.motors.keys()) if (!poses.has(id)) this.motor(id, 0);
    for (const e of current.events ?? state.events ?? []) this.event(e, state);
    if (paused || !this.enabled) this.stopLoops();
    this.baseline = { at: state.serverTime, poses };
  }
  updateCrane(state,connected,visible){
    if(!connected||!visible){this.disconnect();return}
    if(this.craneEpoch!==state.modeEpoch){this.disconnect();this.craneEpoch=state.modeEpoch}
    if(!this.baseline){for(const e of state.events)this.event(e,state);this.live=true}
    for(const e of state.events)this.event(e,state);
    const before=this.baseline, h=state.crane, elapsed=before?Math.max(.001,(state.serverTime-before.at)/1000):1;
    const speed=before&&h.moving?Math.min(12,Math.hypot(h.x-before.pose.x,h.y-before.pose.y,h.z-before.pose.z,(h.yaw-before.pose.yaw)*3)/elapsed):0;
    const kind=['raise','lower'].includes(h.activeCommand)?'hoist':h.activeCommand?.startsWith('rotate')?'yaw':'travel';
    this.motor('crane',speed,{...h,heading:0},before?.pose,state.phase!=='LOADING',kind);
    const count=Math.ceil(state.countdownMs/1000);if(before&&state.phase==='COUNTDOWN'&&(before.phase!=='COUNTDOWN'||count!==before.count))this.event({id:`${state.roundId}:count:${count}`,type:'countdown',at:state.serverTime},state);
    if(before&&before.remaining>30000&&state.remainingMs<=30000)this.cue('batteryLow');
    this.baseline={at:state.serverTime,pose:{...h},count,phase:state.phase,remaining:state.remainingMs};
  }
  motor(id, speed, pose, previous, paused = false, kind = null) {
    const old = this.motors.get(id);
    if (!this.enabled || !this.context || paused || speed < .1) {
      if (old) {
        old.gain.gain.setTargetAtTime(0, this.context.currentTime, .02);
        old.osc.stop(this.context.currentTime + .1);
        old.osc.onended = () => { old.osc.disconnect(); old.gain.disconnect(); };
        this.motors.delete(id);
      }
      return;
    }
    let m = old;
    if (!m && this.motors.size < 2) {
      const osc = this.context.createOscillator(), gain = this.context.createGain();
      osc.type = 'triangle'; gain.gain.value = 0;
      osc.connect(gain); gain.connect(this.master); osc.start();
      m = { osc, gain }; this.motors.set(id, m);
    }
    if (!m) return;
    const reverse = previous && (pose.x - previous.x) * Math.cos(pose.heading) + (pose.z - previous.z) * Math.sin(pose.heading) < 0;
    m.reverse = !!reverse; m.speed = speed; m.kind=kind;
    if(kind){
      const profile={hoist:{type:'sine',base:145,gain:.032},yaw:{type:'triangle',base:220,gain:.024},travel:{type:'triangle',base:65,gain:.04}}[kind];
      m.osc.type=profile.type;m.osc.frequency.setTargetAtTime(profile.base+Math.min(25,speed)*3,this.context.currentTime,.04);
      m.gain.gain.setTargetAtTime(Math.min(profile.gain,speed/400),this.context.currentTime,.025);return;
    }
    m.osc.frequency.setTargetAtTime((reverse ? 100 : 60) + Math.min(25, speed) * 2, this.context.currentTime, .04);
    m.gain.gain.setTargetAtTime(Math.min(.045, speed / 500), this.context.currentTime, .025);
  }
  diagnostics() {
    return { enabled: this.enabled, live: this.live, volume: this.volume,
      contextState: this.context?.state ?? null,
      motorStates: [...this.motors].map(([id, motor]) => ({ id, reverse: motor.reverse, speed: motor.speed, kind:motor.kind })),
      voices: this.voices.size, motors: this.motors.size, seen: this.seen.size, played: { ...this.played } };
  }
}
