/**
 * OVERKILL tuning values. No engine imports, so the same file can be compiled
 * for the browser preview in preview/.
 *
 * Shockwave, explosion and core values are the initial debug numbers from the
 * task book (section 2.4). Charge numbers were chosen for the hold-to-charge,
 * release-to-fire control requested by the user. Other numbers are debug values.
 */

export type EnemyType = 'NORMAL' | 'ARMORED' | 'BOMBER' | 'RUSHER' | 'DASHER' | 'WEAVER' | 'BRUTE';

export interface EnemyStats {
    /** Hit points. One point of damage removes one. */
    hp: number;
    /** Movement speed toward the core, design units per second. */
    speed: number;
    /** Collision radius in design units. */
    radius: number;
    /** Contact damage dealt to the core when the enemy reaches it. */
    contactDamage: number;
    /** Base score for killing this enemy. */
    score: number;
}

export const GameConfig = {
    design: {
        width: 720,
        height: 1280,
    },

    core: {
        /** Core initial HP. */
        hp: 3,
        /** Core body radius. Enemies deal contact damage when they touch it. */
        radius: 34,
    },

    shockwave: {
        /** Maximum shockwave radius at full charge, design units. Was 360 before the range increase. */
        maxRadius: 440,
        /** Time for a full-radius shockwave to expand, seconds. Smaller waves keep the same expansion speed. */
        expandTime: 0.45,
        /** Seconds after a shot before the next charge can start. */
        cooldown: 1.2,
        /** Base damage per hit. Unchanged by charge. */
        baseDamage: 1,
        /** How long the ring stays visible while fading after reaching its radius. */
        fadeTime: 0.12,
    },

    /**
     * Hold to charge, release to fire.
     * Charge 0..1 grows linearly while held. Shockwave radius =
     * minRadius + (maxRadius - minRadius) * charge. Damage stays 1.
     */
    charge: {
        /** Seconds of holding to reach full charge. */
        fullTime: 0.9,
        /** Radius of a quick press-and-release shot. Was 140 before the range increase. */
        minRadius: 170,
        /** A press shorter than this is ignored (no shot, no cooldown). */
        minHoldTime: 0.04,
    },

    explosion: {
        /** Chain explosion radius, design units. */
        chainRadius: 100,
        damage: 1,
        /** Visual ring lifetime, seconds. */
        visualTime: 0.3,
    },

    chain: {
        /**
         * Maximum chain events (deaths, explosions, splits) resolved in one frame.
         * Leftover events continue on the next frame.
         */
        maxEventsPerFrame: 64,
        /** Absolute cap per frame. Only reached if the queue grows without bound. */
        hardEventCapPerFrame: 4096,
    },

    split: {
        count: 2,
        /** Distance of each child from the parent death position. */
        offset: 26,
    },

    enemies: {
        NORMAL: { hp: 1, speed: 85, radius: 22, contactDamage: 1, score: 10 },
        ARMORED: { hp: 2, speed: 55, radius: 30, contactDamage: 1, score: 30 },
        BOMBER: { hp: 1, speed: 70, radius: 24, contactDamage: 1, score: 20 },
        RUSHER: { hp: 1, speed: 190, radius: 14, contactDamage: 1, score: 15 },
        /** 突进者: creeps slowly, then suddenly dashes toward the core. */
        DASHER: { hp: 1, speed: 62, radius: 19, contactDamage: 1, score: 22 },
        /** 游荡者: weaves sideways while approaching. */
        WEAVER: { hp: 2, speed: 92, radius: 20, contactDamage: 1, score: 28 },
        /** 重装巨兽: slow, tough, deals 2 contact damage. */
        BRUTE: { hp: 4, speed: 40, radius: 38, contactDamage: 2, score: 60 },
    } as Record<EnemyType, EnemyStats>,

    spawn: {
        /** Delay before the first enemy of a round. */
        firstDelay: 0.6,
        /** Extra distance outside the visible edge where enemies appear. */
        margin: 40,
        /** Hard cap on alive enemies regardless of difficulty. */
        hardMaxAlive: 36,
    },

    /**
     * Difficulty timeline from task book 2.6. Each phase starts at `from` seconds.
     * interval = seconds between spawns. After the last phase, the interval
     * shrinks slowly toward minInterval and maxAlive grows toward hardMaxAlive.
     */
    difficulty: {
        phases: [
            { from: 0, name: '', interval: 1.3, maxAlive: 8, weights: { NORMAL: 0.85, RUSHER: 0.15, ARMORED: 0, BOMBER: 0, DASHER: 0, WEAVER: 0, BRUTE: 0 } },
            { from: 15, name: '', interval: 1.05, maxAlive: 12, weights: { NORMAL: 0.75, RUSHER: 0.25, ARMORED: 0, BOMBER: 0, DASHER: 0, WEAVER: 0, BRUTE: 0 } },
            { from: 30, name: '装甲来袭', interval: 0.95, maxAlive: 15, weights: { NORMAL: 0.6, RUSHER: 0.2, ARMORED: 0.2, BOMBER: 0, DASHER: 0, WEAVER: 0, BRUTE: 0 } },
            { from: 45, name: '爆炸敌人出现', interval: 0.85, maxAlive: 18, weights: { NORMAL: 0.5, RUSHER: 0.2, ARMORED: 0.15, BOMBER: 0.15, DASHER: 0, WEAVER: 0, BRUTE: 0 } },
            { from: 60, name: '混合进攻', interval: 0.75, maxAlive: 22, weights: { NORMAL: 0.4, RUSHER: 0.22, ARMORED: 0.2, BOMBER: 0.18, DASHER: 0, WEAVER: 0, BRUTE: 0 } },
            { from: 90, name: 'OVERLOAD', interval: 0.65, maxAlive: 26, weights: { NORMAL: 0.34, RUSHER: 0.24, ARMORED: 0.22, BOMBER: 0.2, DASHER: 0, WEAVER: 0, BRUTE: 0 } },
        ],
        /** Overload ramp: interval multiplier change per second after 90s. */
        overloadIntervalDecayPerSecond: 0.004,
        minInterval: 0.4,
        /** Overload: extra alive cap per second after 90s. */
        overloadMaxAlivePerSecond: 0.05,
        /** Enemy speed multiplier grows slowly in overload, capped. */
        overloadSpeedPerSecond: 0.003,
        maxSpeedMultiplier: 1.35,
    },

    combo: {
        /** Seconds after a kill during which the next kill continues the combo. */
        window: 2.0,
        thresholds: [
            { count: 5, label: 'COMBO' },
            { count: 10, label: 'GREAT' },
            { count: 20, label: 'SUPER' },
            { count: 35, label: 'OVERKILL' },
            { count: 50, label: 'MASS DESTRUCTION' },
        ],
    },

    score: {
        /** Extra score for a kill caused by an explosion (chain bonus). */
        chainBonus: 5,
        /** Score multiplier grows by this per combo step. */
        comboMultiplierStep: 0.1,
        /** Combo kills per multiplier step. */
        comboMultiplierEvery: 5,
        maxComboMultiplier: 3,
        /** Survival bonus at the end of a round, per second survived. */
        survivalPerSecond: 2,
    },

    feedback: {
        /** Hit flash duration, seconds. */
        hitFlashTime: 0.12,
        /** Core hurt flash duration, seconds. */
        coreHurtTime: 0.35,
        /** Rejected press (cooling down) flash duration, seconds. */
        rejectTime: 0.18,
        /** Death burst lifetime, seconds. */
        deathFxTime: 0.28,
        /** Particles per death. */
        particlesPerDeath: 7,
        particlesPerExplosion: 12,
        maxParticles: 160,
        particleLife: 0.45,
        /** Screen shake amplitude in design units for kills / explosions / core hits. */
        shakeKill: 3,
        shakeExplosion: 8,
        shakeCoreHit: 14,
        shakeDecay: 6,
        shakeMax: 18,
        /** Visual polish: particles that flow inward and merge into the core while charging. */
        chargeParticleMax: 64,
        /** Inward particles spawned per second at charge 0 and at full charge. */
        chargeParticleRateMin: 30,
        chargeParticleRateMax: 95,
        /** Distance from the core where inward particles appear. */
        chargeParticleSpawnMin: 185,
        chargeParticleSpawnMax: 365,
        /** Outward sparks on release, at charge 0 and at full charge. */
        releaseSparksMin: 14,
        releaseSparksMax: 34,
        /** Release burst visual lifetime, seconds. */
        releaseFxTime: 0.38,
        /** Combo text and flash durations. */
        comboTextTime: 0.9,
        flashTime: 0.18,
    },


    /**
     * Stage 3 coins. Reward = base + floor(score / scorePerCoin) + floor(survivalSeconds / secondsPerCoin).
     * Rewards and balance are clamped so corrupt or huge values cannot overflow.
     */
    coins: {
        baseReward: 5,
        /** Score needed for one coin. */
        scorePerCoin: 50,
        /** Survival seconds needed for one coin. */
        secondsPerCoin: 10,
        maxRewardPerRound: 100000,
        maxBalance: 99999999,
    },

    save: {
        key: 'overkill.save',
        schemaVersion: 1,
    },

    /** Frame delta is clamped so a hitch cannot teleport enemies through the core. */
    maxDeltaTime: 0.05,

    colors: {
        background: '#0B1020',
        energy: '#54E6FF',
        danger: '#FF4F69',
        text: '#EAF2FF',
        coin: '#FFC857',
        combo: '#B58AFF',
        armored: '#B58AFF',
        bomber: '#FFC857',
    },
} as const;
