/**
 * Procedural sound effects made with the Web Audio API. No audio files.
 * Works where AudioContext (or webkitAudioContext) exists, e.g. browsers and
 * Cocos web preview. If unavailable, all calls are silent no-ops.
 * Not tested on WeChat; WeChat may need wx.createWebAudioContext (later stage).
 */
export type SoundName = 'charge' | 'fire' | 'kill' | 'armor' | 'explosion' | 'combo' | 'hurt' | 'gameover' | 'button';

type Ctx = {
    currentTime: number;
    destination: unknown;
    state: string;
    resume?: () => Promise<void>;
    createOscillator: () => any;
    createGain: () => any;
};

export class ToneSynth {
    enabled = true;
    private ctx: Ctx | null = null;
    private tried = false;

    get available(): boolean {
        return this.context() !== null;
    }

    /** Call from a user gesture so the audio context may start. */
    unlock(): void {
        const ctx = this.context();
        if (ctx && ctx.state === 'suspended' && ctx.resume) {
            ctx.resume().catch(() => undefined);
        }
    }

    play(name: SoundName, pitch = 1): void {
        if (!this.enabled) {
            return;
        }
        const ctx = this.context();
        if (!ctx) {
            return;
        }
        try {
            switch (name) {
                case 'charge': this.tone(ctx, 'sine', 220 * pitch, 440 * pitch, 0.18, 0.05); break;
                case 'fire': this.tone(ctx, 'sawtooth', 520 * pitch, 140, 0.22, 0.08); break;
                case 'kill': this.tone(ctx, 'triangle', 880, 1320, 0.08, 0.06); break;
                case 'armor': this.tone(ctx, 'square', 300, 180, 0.14, 0.05); break;
                case 'explosion': this.tone(ctx, 'sawtooth', 160, 40, 0.32, 0.12); break;
                case 'combo': this.tone(ctx, 'sine', 660 * pitch, 990 * pitch, 0.2, 0.07); break;
                case 'hurt': this.tone(ctx, 'square', 200, 70, 0.28, 0.1); break;
                case 'gameover': this.tone(ctx, 'triangle', 400, 60, 0.8, 0.1); break;
                case 'button': this.tone(ctx, 'sine', 600, 600, 0.06, 0.05); break;
            }
        } catch {
            // Audio failures must never break the game.
        }
    }

    private tone(ctx: Ctx, type: string, from: number, to: number, duration: number, volume: number): void {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const t = ctx.currentTime;
        osc.type = type;
        osc.frequency.setValueAtTime(from, t);
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + duration);
        gain.gain.setValueAtTime(volume, t);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + duration + 0.02);
    }

    private context(): Ctx | null {
        if (this.ctx || this.tried) {
            return this.ctx;
        }
        this.tried = true;
        const g = globalThis as unknown as { AudioContext?: new () => Ctx; webkitAudioContext?: new () => Ctx };
        const Ctor = g.AudioContext || g.webkitAudioContext;
        if (Ctor) {
            try {
                this.ctx = new Ctor();
            } catch {
                this.ctx = null;
            }
        }
        return this.ctx;
    }
}
