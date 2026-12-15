/**
 * Endless wave structure.
 * Waves come one after another; there are no bosses and no floors.
 * Each later wave spawns enemies more often, contains more enemies, and enemies move faster,
 * so late waves are clearly harder. The roguelike item choice appears after every 3 cleared waves.
 * The run is endless and ends only when the core is destroyed.
 *
 * Enemy types unlock across waves: NORMAL + RUSHER from wave 1, ARMORED from 3, DASHER from 5,
 * BOMBER from 6, WEAVER from 8, BRUTE from 11.
 */

import { EnemyType } from '../core/GameConfig';

export type WaveWeights = Record<EnemyType, number>;

export const WAVES = {
    /** Seconds of break before each wave. */
    breakTime: 1.2,
    /** A 3-choice item pick after this many cleared waves. */
    choiceEvery: 3,
    /** Enemies in wave 1. */
    baseCount: 6,
    /** Extra enemies per later wave. */
    countPerWave: 1.25,
    /** Cap on enemies in one wave. */
    maxCount: 40,
    /** Seconds between spawns inside wave 1. */
    startInterval: 0.8,
    /** Spawn interval shrinks by this factor for each later wave. */
    intervalDecay: 0.92,
    /** Fastest spawn interval inside a wave. */
    minInterval: 0.18,
    /** Enemy speed grows by this fraction per later wave. */
    speedPerWave: 0.02,
    /** Cap on the per-wave speed bonus. */
    maxSpeedBonus: 0.6,
    armoredFrom: 3,
    dasherFrom: 5,
    bomberFrom: 6,
    weaverFrom: 8,
    bruteFrom: 11,
    /** From this wave, some enemies vary their pace (surge / creep-then-burst). */
    paceFrom: 2,
} as const;

/** Enemies in wave \`wave\` (1-based): 6, 7, 8, ... up to 40. */
export function waveCount(wave: number): number {
    const w = Math.max(1, Math.floor(wave));
    return Math.min(WAVES.maxCount, WAVES.baseCount + Math.floor((w - 1) * WAVES.countPerWave));
}

/** Seconds between spawns inside wave \`wave\` (1-based): 0.80, 0.74, 0.68, ... down to 0.18. */
export function waveSpawnInterval(wave: number): number {
    const w = Math.max(1, Math.floor(wave));
    return Math.max(WAVES.minInterval, WAVES.startInterval * Math.pow(WAVES.intervalDecay, w - 1));
}

/** Enemy speed multiplier for wave \`wave\` (1-based): +2% per wave, capped at +60%. */
export function waveSpeedMultiplier(wave: number): number {
    const w = Math.max(1, Math.floor(wave));
    return 1 + Math.min(WAVES.maxSpeedBonus, WAVES.speedPerWave * (w - 1));
}

/** Chance that an enemy spawned in this wave gets a varying pace instead of a steady approach. */
export function paceChance(wave: number): number {
    const w = Math.max(1, Math.floor(wave));
    if (w < WAVES.paceFrom) {
        return 0;
    }
    return Math.min(0.6, 0.12 + 0.03 * (w - WAVES.paceFrom));
}

/** Type weights for a wave. Later waves mix more kinds. */
export function waveWeights(wave: number): WaveWeights {
    const w = Math.max(1, Math.floor(wave));
    return {
        NORMAL: Math.max(0.22, 0.85 - 0.04 * (w - 1)),
        RUSHER: Math.min(0.24, 0.15 + 0.007 * (w - 1)),
        ARMORED: w >= WAVES.armoredFrom ? Math.min(0.2, 0.06 + 0.012 * (w - WAVES.armoredFrom)) : 0,
        DASHER: w >= WAVES.dasherFrom ? Math.min(0.16, 0.06 + 0.01 * (w - WAVES.dasherFrom)) : 0,
        BOMBER: w >= WAVES.bomberFrom ? Math.min(0.18, 0.05 + 0.01 * (w - WAVES.bomberFrom)) : 0,
        WEAVER: w >= WAVES.weaverFrom ? Math.min(0.16, 0.06 + 0.01 * (w - WAVES.weaverFrom)) : 0,
        BRUTE: w >= WAVES.bruteFrom ? Math.min(0.12, 0.04 + 0.008 * (w - WAVES.bruteFrom)) : 0,
    };
}

/**
 * Hidden room (隐藏房).
 * Checkpoints are cleared waves 6, 12, 18, ... If a checkpoint wave is cleared within its time limit
 * (measured by run time since the round started), the hidden room opens after that wave.
 * Each checkpoint can open the room at most once; missing one does not block later ones.
 */
export const HIDDEN = {
    /** Checkpoints every this many cleared waves. */
    every: 6,
    /** Time limit for the first checkpoint (wave 6), seconds. */
    firstLimit: 90,
    /** Extra seconds of time limit per later checkpoint. */
    limitStep: 90,
    /** How long enemies keep spawning in the hidden room, seconds. */
    duration: 20,
    /** Hidden room spawn interval = normal interval of the checkpoint wave times this. */
    intervalFactor: 0.5,
    /** Fastest hidden room spawn interval, seconds. */
    minInterval: 0.12,
} as const;

/** True if clearing this wave is a hidden-room checkpoint (6, 12, 18, ...). */
export function isHiddenCheckpoint(clearedWave: number): boolean {
    return clearedWave > 0 && clearedWave % HIDDEN.every === 0;
}

/** Time limit in seconds for the checkpoint at cleared wave 6, 12, 18, ...: 90, 180, 270, ... */
export function hiddenTimeLimit(clearedWave: number): number {
    return HIDDEN.firstLimit + HIDDEN.limitStep * (clearedWave / HIDDEN.every - 1);
}

/** Seconds between spawns inside the hidden room opened after cleared wave. */
export function hiddenSpawnInterval(clearedWave: number): number {
    return Math.max(HIDDEN.minInterval, waveSpawnInterval(clearedWave) * HIDDEN.intervalFactor);
}
