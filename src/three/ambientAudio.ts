/**
 * Self-contained procedural Web Audio night-garden ambience.
 * Starts muted, smoothly muffles low-pass cutoff while hovering the hero dispersal button.
 */
export class NightGardenAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private oscillators: OscillatorNode[] = [];
  private isPlaying = false;
  private isMuffled = false;

  private init() {
    if (this.ctx) return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1100;
    filter.Q.value = 0.7;

    const masterGain = ctx.createGain();
    masterGain.gain.value = 0.0001;

    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    // Warm nocturnal D-minor pentatonic drone chord (D2, A2, F3, C4, E4)
    const freqs = [73.42, 110.0, 174.61, 261.63, 329.63];
    const gains = [0.09, 0.07, 0.045, 0.025, 0.015];

    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx < 2 ? 'sine' : 'triangle';
      osc.frequency.value = freq;
      osc.detune.value = (idx - 2) * 3.5;

      const oscGain = ctx.createGain();
      oscGain.gain.value = gains[idx];

      // Slow breathing LFO on each partial
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.08 + idx * 0.03;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = gains[idx] * 0.32;
      lfo.connect(lfoGain);
      lfoGain.connect(oscGain.gain);

      osc.connect(oscGain);
      oscGain.connect(filter);

      osc.start();
      lfo.start();
      this.oscillators.push(osc, lfo);
    });

    this.ctx = ctx;
    this.filter = filter;
    this.masterGain = masterGain;
  }

  public toggleMute(): boolean {
    if (!this.isPlaying) {
      this.init();
      if (this.ctx && this.masterGain) {
        if (this.ctx.state === 'suspended') {
          void this.ctx.resume();
        }
        const now = this.ctx.currentTime;
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setTargetAtTime(0.42, now, 0.55);
        this.isPlaying = true;
      }
    } else if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(0.0001, now, 0.35);
      this.isPlaying = false;
    }
    return this.isPlaying;
  }

  public setMuffled(muffled: boolean): void {
    this.isMuffled = muffled;
    if (!this.ctx || !this.filter) return;
    const now = this.ctx.currentTime;
    this.filter.frequency.cancelScheduledValues(now);
    this.filter.frequency.setTargetAtTime(muffled ? 240 : 1100, now, 0.25);
  }

  public dispose(): void {
    for (const osc of this.oscillators) {
      try {
        osc.stop();
        osc.disconnect();
      } catch {
        // Ignore already stopped oscillators
      }
    }
    this.oscillators = [];
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
