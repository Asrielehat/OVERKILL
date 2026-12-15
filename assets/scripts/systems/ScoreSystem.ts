import { EnemyType, GameConfig } from '../core/GameConfig';

/** Score for the current round. Best score is kept in memory only (saving is stage 3). */
export class ScoreSystem {
    score = 0;
    survivalBonus = 0;

    reset(): void {
        this.score = 0;
        this.survivalBonus = 0;
    }

    /** Adds score for one kill. Returns the points added. */
    addKill(type: EnemyType, fromChain: boolean, comboMultiplier: number): number {
        const base = GameConfig.enemies[type].score + (fromChain ? GameConfig.score.chainBonus : 0);
        const points = Math.round(base * comboMultiplier);
        this.score += points;
        return points;
    }

    /** Adds a fixed score (bosses and elite enemies). Returns the points added. */
    addFixed(base: number, comboMultiplier: number): number {
        const points = Math.round(base * comboMultiplier);
        this.score += points;
        return points;
    }

    addSurvivalBonus(survivalTime: number): number {
        this.survivalBonus = Math.floor(Math.max(0, survivalTime)) * GameConfig.score.survivalPerSecond;
        this.score += this.survivalBonus;
        return this.survivalBonus;
    }
}
