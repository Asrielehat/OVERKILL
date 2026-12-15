import { GameConfig } from '../core/GameConfig';

/**
 * One expanding shockwave centered on the core.
 * The visual ring radius and the hit radius are the same value.
 * Each enemy can be damaged at most once by one shockwave.
 */
export class Shockwave {
    age = 0;
    radius = 0;
    active = true;
    private readonly hitIds = new Set<number>();

    get maxRadius(): number {
        return GameConfig.shockwave.maxRadius;
    }

    /** True while the ring is still expanding and can hit enemies. */
    get expanding(): boolean {
        return this.age < GameConfig.shockwave.expandTime;
    }

    /** 1 at release, 0 when the fade ends. */
    get alpha(): number {
        const { expandTime, fadeTime } = GameConfig.shockwave;
        if (this.age <= expandTime) {
            return 1;
        }
        return Math.max(0, 1 - (this.age - expandTime) / fadeTime);
    }

    update(dt: number): void {
        this.age += dt;
        const { expandTime, fadeTime, maxRadius } = GameConfig.shockwave;
        const t = Math.min(1, this.age / expandTime);
        this.radius = maxRadius * t;
        if (this.age >= expandTime + fadeTime) {
            this.active = false;
        }
    }

    hasHit(enemyId: number): boolean {
        return this.hitIds.has(enemyId);
    }

    markHit(enemyId: number): void {
        this.hitIds.add(enemyId);
    }
}
