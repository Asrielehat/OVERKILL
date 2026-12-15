/**
 * Endless wave structure.
 * Waves come one after another; there are no bosses and no floors.
 * Each later wave spawns enemies a bit more often and contains a few more enemies,
 * so the difficulty ramps gradually. Enemy speed also grows slowly per wave.
 * The roguelike item choice appears after every 3 cleared waves.
 * The run is endless and ends only when the core is destroyed.
 */

export type WaveWeights = Record<'NORMAL' | 'RUSHER' | 'ARMORED' | 'BOMBER', number>;

export const WAVES = {
    /** Seconds of break before each wave. */
    breakTime: 1.4,
    /** A 3-choice item pick after this many cleared waves. */
    choiceEvery: 3,
    /** Enemies in wave 1. */
    baseCount: 5,
    /** Extra enemies per later wave. */
    countPerWave: 1,
    /** Cap on enemies in one wave. */
    maxCount: 30,
    /** Seconds between spawns inside wave 1. */
    startInterval: 0.9,
    /** Spawn interval shrinks by this factor for each later wave. */
    intervalDecay: 0.94,
    /** Fastest spawn interval inside a wave. */
    minInterval: 0.3,
    /** Enemy speed grows by this fraction per later wave. */
    speedPerWave: 0.01,
    /** Cap on the per-wave speed bonus. */
    maxSpeedBonus: 0.3,
    /** Armored enemies first appear in this wave. */
    armoredFrom: 4,
    /** Bomber enemies first appear in this wave. */
    bomberFrom: 7,
} as const;

/** Enemies in wave \`wave\` (1-based): 5, 6, 7, ... up to 30. */
export function waveCount(wave: number): number {
    const w = Math.max(1, Math.floor(wave));
    return Math.min(WAVES.maxCount, WAVES.baseCount + (w - 1) * WAVES.countPerWave);
}

/** Seconds between spawns inside wave \`wave\` (1-based): 0.90, 0.85, 0.80, ... down to 0.30. */
export function waveSpawnInterval(wave: number): number {
    const w = Math.max(1, Math.floor(wave));
    return Math.max(WAVES.minInterval, WAVES.startInterval * Math.pow(WAVES.intervalDecay, w - 1));
}

/** Enemy speed multiplier for wave \`wave\` (1-based): +1% per wave, capped at +30%. */
export function waveSpeedMultiplier(wave: number): number {
    const w = Math.max(1, Math.floor(wave));
    return 1 + Math.min(WAVES.maxSpeedBonus, WAVES.speedPerWave * (w - 1));
}

/**
 * Type weights for a wave. Waves 1-3: normal + rusher. Armored from wave 4,
 * bombers from wave 7. Shares move gradually toward the tougher types.
 */
export function waveWeights(wave: number): WaveWeights {
    const w = Math.max(1, Math.floor(wave));
    return {
        NORMAL: Math.max(0.32, 0.85 - 0.04 * (w - 1)),
        RUSHER: Math.min(0.26, 0.15 + 0.008 * (w - 1)),
        ARMORED: w >= WAVES.armoredFrom ? Math.min(0.24, 0.06 + 0.015 * (w - WAVES.armoredFrom)) : 0,
        BOMBER: w >= WAVES.bomberFrom ? Math.min(0.2, 0.05 + 0.012 * (w - WAVES.bomberFrom)) : 0,
    };
}
