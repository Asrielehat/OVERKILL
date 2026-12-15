import { EnemyType, GameConfig } from '../core/GameConfig';

export interface DifficultySnapshot {
    phaseIndex: number;
    name: string;
    interval: number;
    maxAlive: number;
    speedMultiplier: number;
    weights: Record<EnemyType, number>;
    overload: boolean;
}

/** Difficulty by survival time, following task book 2.6, with caps. */
export class DifficultySystem {
    static at(time: number): DifficultySnapshot {
        const phases = GameConfig.difficulty.phases;
        let index = 0;
        for (let i = 0; i < phases.length; i++) {
            if (time >= phases[i].from) {
                index = i;
            }
        }
        const phase = phases[index];
        const overloadStart = phases[phases.length - 1].from;
        const over = Math.max(0, time - overloadStart);
        const d = GameConfig.difficulty;
        const interval = Math.max(d.minInterval, phase.interval * (1 - d.overloadIntervalDecayPerSecond * over));
        const maxAlive = Math.min(GameConfig.spawn.hardMaxAlive, Math.floor(phase.maxAlive + d.overloadMaxAlivePerSecond * over));
        const speedMultiplier = Math.min(d.maxSpeedMultiplier, 1 + d.overloadSpeedPerSecond * over);
        return {
            phaseIndex: index,
            name: phase.name,
            interval,
            maxAlive,
            speedMultiplier,
            weights: phase.weights as unknown as Record<EnemyType, number>,
            overload: index === phases.length - 1,
        };
    }
}
