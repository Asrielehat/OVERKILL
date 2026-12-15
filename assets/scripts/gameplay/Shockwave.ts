import { GameConfig } from '../core/GameConfig';

/**
 * One expanding shockwave centered on the core.
 * The visual ring radius and the hit radius are the same value.
 * Each enemy can be damaged at most once by one shockwave.
 * targetRadius depends on the charge when the shot was released.
 */
export class Shockwave {
    age = 0;
    radius = 0;
    active = true;
    readonly targetRadius: number;
    readonly damage: number;
    /** Charge 0..1 used for visuals. */
    readonly charge: number;
    private expandTime: number;
    private readonly hitIds = new Set<number>();

    constructor(targetRadius: number = GameConfig.shockwave.maxRadius, charge = 1, damage: number = GameConfig.shockwave.baseDamage) {
        this.targetRadius = Math.max(1, Math.min(GameConfig.shockwave.maxRadius, targetRadius));
        this.charge = charge;
        this.damage = damage;
        // Constant expansion speed: smaller waves finish sooner.
        this.expandTime = GameConfig.shockwave.expandTime * (this.targetRadius / GameConfig.shockwave.maxRadius);
    }

    get maxRadius(): number {
        return this.targetRadius;
    }

    /** True while the ring is still expanding and can hit enemies. */
    get expanding(): boolean {
        return this.age < this.expandTime;
    }

    /** 1 at release, 0 when the fade ends. */
    get alpha(): number {
        const fadeTime = GameConfig.shockwave.fadeTime;
        if (this.age <= this.expandTime) {
            return 1;
        }
        return Math.max(0, 1 - (this.age - this.expandTime) / fadeTime);
    }

    update(dt: number): void {
        this.age += dt;
        const t = Math.min(1, this.age / this.expandTime);
        this.radius = this.targetRadius * t;
        if (this.age >= this.expandTime + GameConfig.shockwave.fadeTime) {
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
