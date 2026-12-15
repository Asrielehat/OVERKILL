import { GameConfig } from '../core/GameConfig';

/** Combo count with a time window. */
export class ComboSystem {
    count = 0;
    maxCount = 0;
    timeLeft = 0;

    reset(): void {
        this.count = 0;
        this.maxCount = 0;
        this.timeLeft = 0;
    }

    /** Registers one kill. Returns the threshold label if this kill reached a new threshold. */
    addKill(): string | null {
        const before = ComboSystem.labelFor(this.count);
        this.count++;
        this.timeLeft = GameConfig.combo.window;
        if (this.count > this.maxCount) {
            this.maxCount = this.count;
        }
        const after = ComboSystem.labelFor(this.count);
        return after !== before ? after : null;
    }

    update(dt: number): void {
        if (this.count > 0) {
            this.timeLeft -= dt;
            if (this.timeLeft <= 0) {
                this.count = 0;
                this.timeLeft = 0;
            }
        }
    }

    /** Highest threshold label reached by this combo count, or '' below the first. */
    static labelFor(count: number): string {
        let label = '';
        for (const t of GameConfig.combo.thresholds) {
            if (count >= t.count) {
                label = t.label;
            }
        }
        return label;
    }

    get multiplier(): number {
        const s = GameConfig.score;
        return Math.min(s.maxComboMultiplier, 1 + Math.floor(this.count / s.comboMultiplierEvery) * s.comboMultiplierStep);
    }
}
