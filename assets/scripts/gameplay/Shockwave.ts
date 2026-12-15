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

    /** Seconds the ring stays at full radius after expanding (残留力场). */
    lingerTime = 0;
    /** Gold skin: after expanding, the ring shrinks back and can hit again. */
    returns = false;
    returning = false;
    /** True for the echo wave of 双重波, so it does not echo again. */
    echo = false;
    private finishedOut = false;
    private readonly returnHitIds = new Set<number>();

    constructor(targetRadius: number = GameConfig.shockwave.maxRadius, charge = 1, damage: number = GameConfig.shockwave.baseDamage, radiusCap = Infinity) {
        this.targetRadius = Math.max(1, Math.min(radiusCap, targetRadius));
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

    get lingering(): boolean {
        return this.age >= this.expandTime && this.age < this.expandTime + this.lingerTime;
    }

    /** Time from release until the outward phase (including linger) ends. */
    private get outEnd(): number {
        return this.expandTime + this.lingerTime;
    }

    /** 1 at release, 0 when the fade ends. */
    get alpha(): number {
        const fadeTime = GameConfig.shockwave.fadeTime;
        if (this.age <= this.outEnd || this.returning) {
            return 1;
        }
        return Math.max(0, 1 - (this.age - this.outEnd) / fadeTime);
    }

    update(dt: number): void {
        this.age += dt;
        if (this.age < this.expandTime) {
            this.radius = this.targetRadius * (this.age / this.expandTime);
            return;
        }
        if (this.age < this.outEnd) {
            this.radius = this.targetRadius;
            return;
        }
        if (this.returns) {
            const back = this.age - this.outEnd;
            if (back < this.expandTime) {
                this.returning = true;
                this.radius = this.targetRadius * (1 - back / this.expandTime);
                return;
            }
            this.returning = false;
            this.radius = 0;
            if (back >= this.expandTime + GameConfig.shockwave.fadeTime) {
                this.active = false;
            }
            return;
        }
        this.radius = this.targetRadius;
        if (this.age >= this.outEnd + GameConfig.shockwave.fadeTime) {
            this.active = false;
        }
    }

    /** True once, when the outward phase (including linger) has just ended. */
    consumeOutwardEnd(): boolean {
        if (!this.finishedOut && this.age >= this.outEnd) {
            this.finishedOut = true;
            return true;
        }
        return false;
    }

    hasReturnHit(enemyId: number): boolean {
        return this.returnHitIds.has(enemyId);
    }

    markReturnHit(enemyId: number): void {
        this.returnHitIds.add(enemyId);
    }

    hasHit(enemyId: number): boolean {
        return this.hitIds.has(enemyId);
    }

    markHit(enemyId: number): void {
        this.hitIds.add(enemyId);
    }
}
