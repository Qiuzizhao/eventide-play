const hz = note => 440 * 2 ** ((note - 69) / 12);
const mix = (a, b, x) => a + (b - a) * x;
const level = (values, phase) => {
  const n = Math.min(3, Math.floor(phase));
  return mix(values[n], values[n + 1], phase - n);
};

// Sparse bell phrases accompany sustained movement only.
const motifs = [
  [69, 76, 74, 62, 65, 69, 72, 64],
  [74, 77, 69, 70, 65, 74, 81, 77],
  [62, 63, 57, 65, 74, 75, 62, 51],
  [81, 74, 69, 76, 74, 88, 81, 69],
  [66, 69, 76, 74, 81, 78, 73, 74]
];

function noise(ctx, seconds, impulse = false) {
  const buffer = ctx.createBuffer(2, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let low = 0;
    for (let i = 0; i < data.length; i++) {
      low += ((Math.random() * 2 - 1) - low) * (impulse ? 0.36 : 0.12);
      const t = i / ctx.sampleRate;
      data[i] = impulse ? low * Math.min(1, t * 32) * Math.exp(-6 * t / seconds) : low;
    }
  }
  return buffer;
}

function gain(ctx, value, out) {
  const node = ctx.createGain();
  node.gain.value = value;
  node.connect(out);
  return node;
}

function filter(ctx, type, frequency, q, out) {
  const node = ctx.createBiquadFilter();
  node.type = type;
  node.frequency.value = frequency;
  node.Q.value = q;
  node.connect(out);
  return node;
}

function pan(ctx, x, out) {
  const node = ctx.createStereoPanner();
  node.pan.value = x;
  node.connect(out);
  return node;
}

export class Score {
  enabled = true;
  phase = 0;
  active = true;
  audible = false;
  moving = false;
  until = 0;
  nextNote = 0;
  motifIndex = 0;
  foot = 1;
  lastStep = -1;
  lastCollect = -1;
  lastComplete = -5;
  lastLeap = -1;
  lastChime = -1;
  lastMix = -1;

  // Sound is selected from the outset. Defer the audio graph until a
  // user gesture so the first action can schedule its cue synchronously.
  get ready() {
    return this.enabled && this.active && !!this.ctx;
  }

  async unlock() {
    if (!this.enabled) return;
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      try {
        this.build();
      } catch (error) {
        this.ctx.close();
        this.ctx = null;
        throw error;
      }
    }
    this.lastMix = -1;
    this.nextNote = this.ctx.currentTime + 3.2;
    await this.ctx.resume();
  }

  setEnabled(on) {
    this.enabled = on;
    clearTimeout(this.sleepTimer);
    const ctx = this.ctx;
    if (on || !ctx) return;
    this.until = 0;
    this.moving = false;
    this.output(false);
    this.wind.gain.setTargetAtTime(0, ctx.currentTime, .035);
    this.sleepTimer = setTimeout(() => {
      if (!this.enabled && ctx.state === 'running') ctx.suspend();
    }, 400);
  }

  build() {
    const ctx = this.ctx;
    this.master = gain(ctx, 0, ctx.destination);
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -15;
    limit.knee.value = 8;
    limit.ratio.value = 5;
    limit.attack.value = 0.012;
    limit.release.value = 0.32;
    limit.connect(this.master);
    const sum = filter(ctx, 'highpass', 84, 0.6, limit);
    const room = ctx.createConvolver();
    room.buffer = noise(ctx, 2.65, true);
    room.connect(gain(ctx, 0.33, sum));
    const hall = filter(ctx, 'highpass', 165, 0.5, room);
    // A short dry path keeps footsteps distinct from the distant bells.
    this.foley = filter(ctx, 'lowpass', 3600, 0.63, sum);
    this.foley.connect(gain(ctx, 0.23, hall));
    this.keys = gain(ctx, 0.69, sum);
    this.keys.connect(hall);
    const delay = ctx.createDelay(1.2);
    delay.delayTime.value = 0.735;
    const echo = filter(ctx, 'lowpass', 1950, 0.6, delay);
    this.keys.connect(gain(ctx, 0.30, echo));
    delay.connect(gain(ctx, 0.23, echo));
    delay.connect(hall);
    delay.connect(gain(ctx, 0.24, sum));

    const air = ctx.createBufferSource();
    air.buffer = noise(ctx, 7.53);
    this.grit = air.buffer;
    air.loop = true;
    this.wind = gain(ctx, 0, sum);
    this.wind.connect(gain(ctx, 0.2, hall));
    this.breeze = filter(ctx, 'bandpass', 510, 0.92, this.wind);
    this.whistle = filter(ctx, 'bandpass', 1400, 2, gain(ctx, 0.11, this.wind));
    air.connect(this.breeze);
    air.connect(this.whistle);
    // Two independently breathing bands give fast flight a sense of width.
    this.slipstream = [-1, 1].map(side => {
      const amp = gain(ctx, 0, pan(ctx, side * 0.72, this.wind));
      const band = filter(ctx, 'bandpass', 340, 0.67, amp);
      air.connect(band);
      return {side, amp: amp.gain, pitch: band.frequency};
    });
    air.start();
  }

  // Each hammer strike has its own slightly stretched and independently damped partials.
  strike(note, at, volume, position, decay) {
    const ctx = this.ctx;
    const out = pan(ctx, position, this.keys);
    const fundamental = hz(note);
    for (const [ratio, amplitude, sustain] of [
      [1, 1, 1], [2.003, 0.32, 0.69], [3.01, 0.12, 0.38], [4.078, 0.045, 0.17]
    ]) {
      const osc = ctx.createOscillator();
      osc.frequency.value = fundamental * ratio;
      const env = gain(ctx, 0, out);
      const peak = at + 0.009 + 0.013 / ratio;
      const end = peak + decay * sustain;
      env.gain.setValueAtTime(0, at);
      env.gain.linearRampToValueAtTime(volume * amplitude, peak);
      env.gain.exponentialRampToValueAtTime(0.00001, end);
      osc.connect(env);
      osc.start(at);
      osc.stop(end + 0.02);
    }
  }

  chime(index = 0) {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    if (now - this.lastChime < 0.16) return;
    this.lastChime = now;
    this.cue(1.25);
    const scene = Math.max(0, Math.min(4, Math.round(index)));
    this.strike([69, 70, 63, 81, 78][scene], now + 0.01, 0.054, -0.24, 2.65);
    this.strike([76, 77, 74, 88, 81][scene], now + 0.18, 0.026, 0.34, 2.2);
    this.nextNote = now + 2.8;
  }

  // Read a different section of the same wind recording for every scuff.
  brush(at, pitch, endPitch, volume, attack, duration, side) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.grit;
    const env = gain(ctx, 0, pan(ctx, side, this.foley));
    const band = filter(ctx, 'bandpass', pitch, 0.82, env);
    band.frequency.setValueAtTime(pitch, at);
    band.frequency.exponentialRampToValueAtTime(endPitch, at + duration);
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(volume, at + attack);
    env.gain.exponentialRampToValueAtTime(0.00001, at + duration);
    src.connect(band);
    src.start(at, Math.random() * (this.grit.duration - duration - 0.1), duration);
  }

  impact(at, pitch, volume, length, side) {
    const ctx = this.ctx;
    const tone = ctx.createOscillator();
    const env = gain(ctx, 0, pan(ctx, side, this.foley));
    tone.frequency.setValueAtTime(pitch * 1.41, at);
    tone.frequency.exponentialRampToValueAtTime(pitch, at + 0.034);
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(volume, at + 0.006);
    env.gain.exponentialRampToValueAtTime(0.00001, at + length);
    tone.connect(env);
    tone.start(at);
    tone.stop(at + length + 0.01);
  }

  step(speed = 3.6, bridge = false) {
    if (!this.ready || speed < 0.08) return;
    const now = this.ctx.currentTime;
    if (now - this.lastStep < 0.105) return;
    this.lastStep = now;
    this.cue(.17);
    const pace = Math.min(1, speed / 7);
    const side = (this.foot *= -1) * 0.16;
    const pitch = 0.92 + Math.random() * 0.16;
    const weight = (0.51 + 0.49 * pace) * (0.86 + Math.random() * 0.20);
    this.impact(now, (bridge ? 142 : 88) * pitch, weight * 0.078, bridge ? 0.22 : 0.14, side);
    this.brush(now, (bridge ? 870 : 610) * pitch, 205, weight * 0.42, 0.005, 0.16, side);
    if (bridge) {
      this.impact(now + 0.018, 296 * pitch, 0.021 * weight, 0.25, side);
    } else {
      this.brush(now + 0.025, 2000 * pitch, 820, weight * 0.16, 0.018, 0.24, side);
    }
  }

  // Short sine sweeps model the rising pitch of a pinched-off air bubble
  // and the much slower pressure drop behind a passing shock front.
  sweep(at, from, to, peak, duration, side) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const env = gain(ctx, 0, pan(ctx, side, this.foley));
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(to, at + duration * 0.58);
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(peak, at + Math.min(0.009, duration * 0.12));
    env.gain.exponentialRampToValueAtTime(0.00001, at + duration);
    osc.connect(env);
    osc.start(at);
    osc.stop(at + duration + 0.01);
  }

  splash(speed, impact) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    if (!impact && t - this.lastStep < 0.09) return;
    this.lastStep = t;
    this.cue(impact ? .52 : .21);
    const pace = Math.min(1, Math.abs(speed) / (impact ? 30 : 14));
    const p = (this.foot *= -1) * 0.22;
    const power = impact ? 0.55 + 0.24 * pace : 0.24 + 0.14 * pace;
    this.brush(t, 1320 + Math.random() * 520, 340, power, 0.009, 0.26, p);
    this.brush(t + 0.033, 4200, 1180, power * 0.75, 0.033, impact ? 0.84 : 0.29, -p);
    this.impact(t, impact ? 65 : 155, power * 0.16, 0.21, p);
    if (impact) {
      this.brush(t + 0.072, 245, 2100, 0.44, 0.13, 0.81, p);
      this.brush(t + 0.23, 2410, 620, 0.36, 0.12, 1.05, -p);
    }
    const count = impact ? 9 : 2;
    for (let i = 0; i < count; i++) {
      const freq = 440 + Math.random() ** 2 * 1780;
      const delay = 0.012 + (i + Math.random()) * (impact ? 0.052 : 0.029);
      this.sweep(t + delay, freq, freq * 1.42, power * 0.032, 0.045 + Math.random() * 0.065,
        p + (Math.random() - 0.5) * (impact ? 0.93 : 0.33));
    }
  }

  jump(stage = 1) {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    if (now - this.lastLeap < 0.065 && stage !== 3) return;
    if (stage === 3 && now - this.lastLeap < 0.08 && this.lastStage === 3) return;
    this.cue(stage === 3 ? .85 : .44);
    this.lastStage = stage;
    this.lastLeap = now;
    this.lastStep = now;
    const power = stage === 0 ? 0.38 : 0.26 + stage * 0.10;
    this.brush(now, 350, 1740 + stage * 420, power, 0.065, 0.54, -0.29);
    this.brush(now + 0.075, 1650, 285, power * 0.72, 0.04, 0.62, 0.35);
    if (stage === 0) {
      this.brush(now + 0.05, 170, 1800, 0.36, 0.24, 0.94, 0);
    } else {
      this.strike([0, 69, 76, 81][stage], now + 0.024, 0.014 + stage * 0.005, 0.16 * this.foot, 1.5);
    }
    if (stage === 3) {
      this.sweep(now + 0.012, 182, 47, 0.153, 0.62, 0);
      this.brush(now + 0.035, 820, 96, 0.95, 0.009, 0.55, 0);
      this.impact(now + 0.112, 58, 0.117, 0.53, 0);
      this.brush(now + 0.15, 2410, 370, 0.41, 0.082, 1.16, -0.64);
      this.brush(now + 0.19, 1880, 285, 0.41, 0.085, 1.32, 0.64);
    }
  }

  land() {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    this.lastStep = now;
    this.cue(.23);
    this.impact(now, 67, 0.105, 0.30, 0);
    this.brush(now, 530, 106, 0.55, 0.009, 0.37, -0.06);
    this.brush(now + 0.04, 1640, 410, 0.22, 0.025, 0.44, 0.13);
  }

  collect(n = 1) {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    if (now - this.lastCollect < 0.12) return;
    this.lastCollect = now;
    this.cue(1.1);
    const note = [69, 74, 81][Math.max(0, Math.min(2, Math.round(n) - 1))];
    this.strike(note, now, 0.062, -0.21, 3.2);
    this.strike(note + 7, now + 0.14, 0.032, 0.26, 3.6);
    this.brush(now, 620, 2700, 0.09, 0.09, 0.66, 0);
    this.nextNote = now + 1.6;
  }

  complete() {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    if (now - this.lastComplete < 3) return;
    this.lastComplete = now;
    this.cue(2.35);
    this.sweep(now, 147, 38, 0.16, 1.16, 0);
    this.brush(now, 1460, 79, 0.77, 0.085, 1.18, 0);
    this.brush(now + 0.14, 218, 2890, 0.48, 0.37, 1.84, -0.69);
    this.brush(now + 0.20, 295, 3420, 0.41, 0.47, 2.05, 0.69);
    const third = this.phase > 3.5 ? 66 : 65;
    [50, 57, third, 69, 76, 86].forEach((note, i) => {
      this.strike(note, now + 0.32 + 0.19 * i, 0.065 - i * 0.007, 0.37 * Math.sin(i * 2.6), 6.1);
    });
    this.nextNote = now + 4.5;
  }

  // Hold a little space for a single cue, then fade the entire output,
  // including delay and reverb. Never leave a quiet but audible noise floor.
  cue(seconds) {
    if (!this.ready) return;
    this.until = Math.max(this.until, this.ctx.currentTime + seconds);
    this.output(true);
  }

  output(on) {
    if (!this.ctx || this.audible === on) return;
    this.audible = on;
    const now = this.ctx.currentTime;
    const volume = this.master.gain;
    if (volume.cancelAndHoldAtTime) volume.cancelAndHoldAtTime(now);
    else {
      const current = volume.value;
      volume.cancelScheduledValues(now);
      volume.setValueAtTime(current, now);
    }
    const fade = on ? .018 : this.active && this.enabled ? .38 : .065;
    volume.linearRampToValueAtTime(on ? .46 : 0, now + fade);
  }

  setActive(active) {
    if (active === this.active) return;
    this.active = active;
    this.lastMix = -1;
    if (!active) {
      this.until = 0;
      this.moving = false;
      this.output(false);
      if (this.ctx) this.wind.gain.setTargetAtTime(0, this.ctx.currentTime, .035);
    }
  }

  update(time, phase, speed) {
    this.phase = Math.max(0, Math.min(4, phase));
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    if (now - this.lastMix < .05) return;
    this.lastMix = now;

    const moving = speed > .35;
    if (moving && !this.moving) this.nextNote = Math.max(this.nextNote, now + 3.2);
    this.moving = moving;
    this.output(moving || now < this.until);

    // All three bands go through the same wind fader. Camera movement,
    // idle animation and time shifts cannot start wind or accompaniment.
    const energy = Math.max(0, Math.min(1, (speed - 6) / 43));
    this.wind.gain.setTargetAtTime(energy * .24, now, energy ? .16 : .055);
    if (!moving) return;
    for (const {side, amp, pitch} of this.slipstream) {
      const gust = Math.sin(now * 4.1 + side * 1.7) + .43 * Math.sin(now * 8.3 + side);
      amp.setTargetAtTime(.24 + gust * .055, now, .14);
      pitch.setTargetAtTime(285 + energy * (420 + gust * 96) + 55 * side, now, .15);
    }
    this.breeze.frequency.setTargetAtTime(425 + 80 * Math.sin(now * .31) + 590 * energy, now, .34);
    this.whistle.frequency.setTargetAtTime(1320 + 170 * Math.sin(time * .18) + 950 * energy, now, .46);

    if (now + .08 >= this.nextNote) {
      const at = Math.max(now + .01, this.nextNote);
      const scene = Math.round(this.phase);
      const k = this.motifIndex++ % 8;
      const note = motifs[scene][k];
      const strength = (scene === 3 ? .017 : .029) * (.84 + .23 * Math.random());
      this.strike(note < 55 ? note + 12 : note, at, strength, Math.sin(this.motifIndex * 1.7) * .4, 3.6);
      const beats = [2, 1.35, 3, 1.5, 1.25, 2.5, 1.5, 4];
      this.nextNote = at + beats[k] * level([1.72, 1.42, 1.25, 2.86, 1.68], this.phase);
    }
  }
}
