/**
 * Shared visual numbers for the charge / release polish.
 * No engine imports: the Cocos view (boot/Boot.ts) and the browser preview
 * (preview/preview-main.ts) both use these helpers, so both draw the same
 * condensing rings, energy beams, core tremor and release burst.
 * Visual only: nothing here changes gameplay rules.
 */

export interface RingLook {
    radius: number;
    /** 0..1 */
    alpha: number;
    width: number;
}

export interface BeamLook {
    angle: number;
    /** Outer end of the beam. */
    outer: number;
    /** Inner end of the beam, close to the core. */
    inner: number;
    alpha: number;
}

const TAU = Math.PI * 2;

function clamp01(v: number): number {
    return Math.max(0, Math.min(1, v));
}

export const ChargeVisuals = {
    /** Rings that shrink toward the core while charging. */
    collapsingRings(chargeTime: number, ratio: number, coreRadius: number): RingLook[] {
        const rings: RingLook[] = [];
        const count = 3;
        const outer = 305 + 48 * ratio;
        const inner = coreRadius + 6;
        const speed = 0.75 + 0.55 * ratio;
        for (let i = 0; i < count; i++) {
            const phase = (chargeTime * speed + i / count) % 1;
            // Ease-in: rings speed up as they approach the core.
            const eased = phase * phase;
            const radius = outer + (inner - outer) * eased;
            const fadeIn = clamp01(phase / 0.15);
            const fadeOut = clamp01((1 - phase) / 0.18);
            rings.push({
                radius,
                alpha: fadeIn * fadeOut * (0.25 + 0.45 * ratio),
                width: 1.5 + 2.5 * ratio,
            });
        }
        return rings;
    },

    /** Short beams flowing inward, rotating slowly around the core. */
    beams(chargeTime: number, ratio: number, coreRadius: number): BeamLook[] {
        const beams: BeamLook[] = [];
        const count = 8;
        const outer = 262 + 42 * ratio;
        for (let i = 0; i < count; i++) {
            const phase = (chargeTime * (0.9 + 0.6 * ratio) + i / count) % 1;
            const eased = phase * phase;
            const head = outer + (coreRadius + 4 - outer) * eased;
            const len = 26 + 34 * ratio;
            beams.push({
                angle: (i / count) * TAU + chargeTime * 0.6 + (i % 2) * 0.17,
                outer: head + len,
                inner: head,
                alpha: clamp01(phase / 0.12) * clamp01((1 - phase) / 0.2) * (0.35 + 0.55 * ratio),
            });
        }
        return beams;
    },

    /**
     * Charge tremor: a small, fast, regular vibration of the core body only.
     * Deterministic (two sine waves), grows with charge. Unlike the kill shake,
     * which is a random jolt of the whole playfield that decays quickly.
     */
    coreTremor(charging: boolean, ratio: number, chargeTime: number): { x: number; y: number } {
        if (!charging) {
            return { x: 0, y: 0 };
        }
        const amp = 3.0 + 8.0 * ratio * ratio;
        const freq = 13 + 15 * ratio;
        return {
            x: Math.sin(chargeTime * freq * TAU) * amp + Math.sin(chargeTime * freq * 2.3 * TAU) * amp * 0.25,
            y: Math.cos(chargeTime * freq * 0.83 * TAU + 0.7) * amp * 0.85,
        };
    },

    /** Breathing scale of the core while charging; compresses slightly at full charge. */
    coreScale(charging: boolean, ratio: number, chargeTime: number): number {
        if (!charging) {
            return 1;
        }
        return 1 + 0.1 * ratio + Math.sin(chargeTime * (9 + 12 * ratio)) * (0.03 + 0.05 * ratio);
    },

    /** Halo radius around the core while charging. */
    haloRadius(ratio: number, coreRadius: number): number {
        return coreRadius * (1.25 + 0.55 * ratio);
    },

    /** Release burst: 0..1 progress mapped to look. Returns null when no release is showing. */
    releaseLook(age: number, life: number, charge: number, targetRadius: number): {
        flashRadius: number;
        flashAlpha: number;
        burstRadius: number;
        burstAlpha: number;
        spikeLength: number;
        spikeAlpha: number;
    } | null {
        if (life <= 0 || age >= life) {
            return null;
        }
        const t = clamp01(age / life);
        const ease = 1 - (1 - t) * (1 - t);
        return {
            flashRadius: (50 + 70 * charge) * (1 - t * 0.55),
            flashAlpha: (1 - t) * (1 - t) * (0.55 + 0.4 * charge),
            burstRadius: 30 + targetRadius * 0.55 * ease,
            burstAlpha: (1 - t) * 0.8,
            spikeLength: (60 + 150 * charge) * ease,
            spikeAlpha: (1 - t) * (0.5 + 0.45 * charge),
        };
    },
};
