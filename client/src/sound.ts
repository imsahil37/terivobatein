/**
 * Original Web Audio API sound synthesizer for Terivobatein.
 * Zero external audio files — works offline and respects global mute toggle.
 */

export type SoundEffect =
  | 'tick'
  | 'correct'
  | 'turnStart'
  | 'join'
  | 'leave'
  | 'gameOver';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  unlock(): void {
    if (typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
      } catch {
        return;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  play(effect: SoundEffect): void {
    if (this.muted || typeof window === 'undefined') return;
    if (!this.ctx) this.unlock();
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;

    const now = ctx.currentTime;

    switch (effect) {
      case 'tick':
        this.tone(ctx, 880, 'triangle', now, 0.045, 0.08);
        break;
      case 'correct':
        this.tone(ctx, 523.25, 'sine', now, 0.11, 0.14);
        this.tone(ctx, 659.25, 'sine', now + 0.08, 0.13, 0.15);
        this.tone(ctx, 783.99, 'sine', now + 0.16, 0.22, 0.16);
        break;
      case 'turnStart':
        this.tone(ctx, 392.0, 'triangle', now, 0.1, 0.11);
        this.tone(ctx, 523.25, 'triangle', now + 0.09, 0.1, 0.11);
        this.tone(ctx, 659.25, 'triangle', now + 0.18, 0.16, 0.12);
        break;
      case 'join':
        this.sweep(ctx, 420, 620, 'sine', now, 0.11, 0.09);
        break;
      case 'leave':
        this.sweep(ctx, 520, 300, 'sine', now, 0.13, 0.08);
        break;
      case 'gameOver':
        this.tone(ctx, 523.25, 'triangle', now, 0.12, 0.14);
        this.tone(ctx, 659.25, 'triangle', now + 0.11, 0.12, 0.14);
        this.tone(ctx, 783.99, 'triangle', now + 0.22, 0.12, 0.14);
        this.tone(ctx, 1046.5, 'triangle', now + 0.34, 0.36, 0.16);
        break;
    }
  }

  private tone(
    ctx: AudioContext,
    freq: number,
    type: OscillatorType,
    startTime: number,
    duration: number,
    peakGain: number,
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.exponentialRampToValueAtTime(peakGain, startTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  private sweep(
    ctx: AudioContext,
    startFreq: number,
    endFreq: number,
    type: OscillatorType,
    startTime: number,
    duration: number,
    peakGain: number,
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, startTime);
    osc.frequency.exponentialRampToValueAtTime(endFreq, startTime + duration);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.exponentialRampToValueAtTime(peakGain, startTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }
}

export const soundEngine = new SoundEngine();
