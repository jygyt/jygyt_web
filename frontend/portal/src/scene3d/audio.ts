import type { WeatherKind } from './types';

export class StudioAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseFilter: BiquadFilterNode | null = null;
  private noiseGain: GainNode | null = null;
  private chordTimer: number | null = null;
  private chordStep = 0;
  private enabled = false;
  private weather: WeatherKind = 'clear';

  isEnabled(): boolean {
    return this.enabled;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.0001;
      this.master.connect(this.ctx.destination);
      this.setupAmbience(this.ctx, this.master);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private setupAmbience(ctx: AudioContext, dest: GainNode) {
    // Seamless 2-second filtered pink-ish noise buffer for rain/snow/room air
    const length = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.015) * 0.5;
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 520;
    filter.Q.value = 0.7;

    const gain = ctx.createGain();
    gain.gain.value = 0.05;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start();

    this.noiseFilter = filter;
    this.noiseGain = gain;
    this.applyWeatherTone();
  }

  private applyWeatherTone() {
    if (!this.ctx || !this.noiseFilter || !this.noiseGain) return;
    const now = this.ctx.currentTime;
    if (this.weather === 'rain') {
      this.noiseFilter.type = 'bandpass';
      this.noiseFilter.frequency.setTargetAtTime(1150, now, 0.35);
      this.noiseFilter.Q.setTargetAtTime(0.55, now, 0.35);
      this.noiseGain.gain.setTargetAtTime(0.22, now, 0.35);
    } else if (this.weather === 'snow') {
      this.noiseFilter.type = 'lowpass';
      this.noiseFilter.frequency.setTargetAtTime(360, now, 0.35);
      this.noiseGain.gain.setTargetAtTime(0.11, now, 0.35);
    } else {
      this.noiseFilter.type = 'lowpass';
      this.noiseFilter.frequency.setTargetAtTime(480, now, 0.35);
      this.noiseGain.gain.setTargetAtTime(0.045, now, 0.35);
    }
  }

  private playWarmChord() {
    if (!this.enabled || !this.ctx || !this.master) return;
    // Cozy warm pentatonic lo-fi progression (Cmaj7 -> Am7 -> Fmaj7 -> G6)
    const chords = [
      [261.63, 329.63, 392.0, 493.88],
      [220.0, 261.63, 329.63, 392.0],
      [174.61, 220.0, 261.63, 329.63],
      [196.0, 246.94, 293.66, 329.63],
    ];
    const notes = chords[this.chordStep % chords.length];
    this.chordStep += 1;

    const now = this.ctx.currentTime;
    for (const freq of notes) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 820;

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.022, now + 0.65);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 3.6);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.master);

      osc.start(now);
      osc.stop(now + 3.7);
    }
  }

  setEnabled(next: boolean): boolean {
    this.enabled = next;
    if (next) {
      const ctx = this.ensureContext();
      if (!ctx || !this.master) {
        this.enabled = false;
        return false;
      }
      const now = ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(0.45, now, 0.25);
      this.applyWeatherTone();
      this.playWarmChord();
      if (this.chordTimer === null) {
        this.chordTimer = window.setInterval(() => this.playWarmChord(), 3800);
      }
    } else {
      if (this.chordTimer !== null) {
        window.clearInterval(this.chordTimer);
        this.chordTimer = null;
      }
      if (this.ctx && this.master) {
        const now = this.ctx.currentTime;
        this.master.gain.cancelScheduledValues(now);
        this.master.gain.setTargetAtTime(0.0001, now, 0.18);
      }
    }
    return this.enabled;
  }

  setWeather(weather: WeatherKind) {
    this.weather = weather;
    this.applyWeatherTone();
  }

  playClick() {
    if (!this.enabled || !this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.065);

    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);

    osc.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  playFocus() {
    if (!this.enabled || !this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    const freqs = [440, 587.33];
    freqs.forEach((f, idx) => {
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = 'sine';
      osc.frequency.value = f;
      const t = now + idx * 0.06;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.045, t + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
      osc.connect(gain);
      gain.connect(this.master!);
      osc.start(t);
      osc.stop(t + 0.26);
    });
  }

  playPurr() {
    if (!this.enabled || !this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const amp = this.ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.value = 118;

    lfo.type = 'sine';
    lfo.frequency.value = 24;
    lfoGain.gain.value = 0.03;

    amp.gain.setValueAtTime(0.001, now);
    amp.gain.linearRampToValueAtTime(0.055, now + 0.15);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + 0.85);

    lfo.connect(lfoGain);
    lfoGain.connect(amp.gain);
    osc.connect(amp);
    amp.connect(this.master);

    lfo.start(now);
    osc.start(now);
    lfo.stop(now + 0.9);
    osc.stop(now + 0.9);
  }

  playPuppyChime() {
    if (!this.enabled || !this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    // Playful happy two-note puppy yip/chime
    [
      [523.25, 0],
      [659.25, 0.085],
    ].forEach(([freq, offset]) => {
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = 'sine';
      const t = now + offset;
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.16, t + 0.075);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.055, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      osc.connect(gain);
      gain.connect(this.master!);
      osc.start(t);
      osc.stop(t + 0.18);
    });
  }

  dispose() {
    if (this.chordTimer !== null) {
      window.clearInterval(this.chordTimer);
      this.chordTimer = null;
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
      this.master = null;
    }
  }
}
