/**
 * OVERKILL tuning values. No engine imports, so the same file can be compiled
 * for the browser preview in preview/.
 *
 * Shockwave, explosion and core values are the initial debug numbers from the
 * task book (section 2.4). The rest are stage 1 debug values, not balance.
 */

export type EnemyType = 'NORMAL' | 'ARMORED' | 'BOMBER' | 'RUSHER';

export interface EnemyStats {
    /** Hit points. One point of damage removes one. */
    hp: number;
    /** Movement speed toward the core, design units per second. */
    speed: number;
    /** Collision radius in design units. */
    radius: number;
    /** Contact damage dealt to the core when the enemy reaches it. */
    contactDamage: number;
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
        /** Maximum shockwave radius, design units. */
        maxRadius: 360,
        /** Time to expand from the core to maxRadius, seconds. */
        expandTime: 0.45,
        /** Seconds before the next tap can release a shockwave. */
        tapCooldown: 1.2,
        /** Base damage per hit. */
        baseDamage: 1,
        /** How long the ring stays visible while fading after reaching maxRadius. */
        fadeTime: 0.12,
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
         * Leftover events continue on the next frame. This bounds the work per
         * frame even if content changes later create longer chains.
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
        NORMAL: { hp: 1, speed: 85, radius: 22, contactDamage: 1 },
        ARMORED: { hp: 2, speed: 55, radius: 30, contactDamage: 1 },
        BOMBER: { hp: 1, speed: 70, radius: 24, contactDamage: 1 },
        RUSHER: { hp: 1, speed: 190, radius: 14, contactDamage: 1 },
    } as Record<EnemyType, EnemyStats>,

    /**
     * Stage 1 spawn: fixed interval and fixed mix, capped. No difficulty ramp
     * (that is stage 2).
     */
    spawn: {
        interval: 1.1,
        /** Delay before the first enemy of a round. */
        firstDelay: 0.6,
        maxAlive: 24,
        /** Extra distance outside the visible edge where enemies appear. */
        margin: 40,
        weights: {
            NORMAL: 0.5,
            RUSHER: 0.2,
            ARMORED: 0.15,
            BOMBER: 0.15,
        } as Record<EnemyType, number>,
    },

    feedback: {
        /** Hit flash duration, seconds. */
        hitFlashTime: 0.12,
        /** Core hurt flash duration, seconds. */
        coreHurtTime: 0.35,
        /** Rejected-tap (cooling down) flash duration, seconds. */
        rejectTime: 0.18,
        /** Death burst lifetime, seconds. */
        deathFxTime: 0.28,
    },

    /** Frame delta is clamped so a hitch cannot teleport enemies through the core. */
    maxDeltaTime: 0.05,

    colors: {
        background: '#0B1020',
        energy: '#54E6FF',
        danger: '#FF4F69',
        text: '#EAF2FF',
        armored: '#B58AFF',
        bomber: '#FFC857',
    },
} as const;
