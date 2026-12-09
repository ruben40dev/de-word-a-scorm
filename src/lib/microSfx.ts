const MUTE_KEY = 'dwas_sfx_muted'

class MicroSfxEngine {
  private ctx: AudioContext | null = null
  private muted = false

  constructor() {
    try {
      this.muted = localStorage.getItem(MUTE_KEY) === '1'
    } catch {
      this.muted = false
    }
  }

  isMuted(): boolean {
    return this.muted
  }

  setMuted(next: boolean): void {
    this.muted = next
    try {
      localStorage.setItem(MUTE_KEY, next ? '1' : '0')
    } catch {
      // Ignore storage failures in restricted contexts
    }
  }

  private getContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null
    if (!this.ctx) {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext
      if (!AudioCtor) return null
      this.ctx = new AudioCtor()
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {})
    }
    return this.ctx
  }

  private tone(
    freq: number,
    duration: number,
    type: OscillatorType,
    gainLevel: number,
    delay = 0,
    endFreq?: number,
  ): void {
    const ctx = this.getContext()
    if (!ctx) return

    const now = ctx.currentTime + delay
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()

    osc.type = type
    osc.frequency.setValueAtTime(freq, now)
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration)
    }

    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(gainLevel, now + 0.012)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration)

    osc.connect(gain)
    gain.connect(ctx.destination)

    osc.start(now)
    osc.stop(now + duration + 0.02)
  }

  playTick(): void {
    this.tone(620, 0.045, 'sine', 0.028, 0, 520)
  }

  playSlice(): void {
    this.tone(860, 0.065, 'triangle', 0.04, 0, 1180)
    this.tone(1320, 0.055, 'sine', 0.024, 0.035, 980)
  }

  playMerge(): void {
    this.tone(420, 0.09, 'sine', 0.035, 0, 620)
  }

  playUndo(): void {
    this.tone(540, 0.08, 'sine', 0.032, 0, 390)
  }

  playSuccess(): void {
    this.tone(523.25, 0.14, 'sine', 0.04, 0)
    this.tone(659.25, 0.14, 'sine', 0.04, 0.07)
    this.tone(783.99, 0.22, 'sine', 0.045, 0.14)
  }

  playError(): void {
    this.tone(240, 0.12, 'triangle', 0.04, 0, 170)
  }
}

export const microSfx = new MicroSfxEngine()
