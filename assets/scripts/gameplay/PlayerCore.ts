import { GameConfig } from '../core/GameConfig';

/** Central energy core: HP and hurt logic. */
export class PlayerCore {
    readonly x = 0;
    readonly y = 0;
    readonly radius = GameConfig.core.radius;
    maxHpBonus = 0;
    get maxHp(): number {
        return GameConfig.core.hp + this.maxHpBonus;
    }
    hp: number = GameConfig.core.hp;
    hurtTime = 0;

    reset(): void {
        this.maxHpBonus = 0;
        this.hp = this.maxHp;
        this.hurtTime = 0;
    }

    /** Applies damage. Returns true if the core is now dead. */
    takeDamage(amount: number): boolean {
        if (amount <= 0 || this.hp <= 0) {
            return this.hp <= 0;
        }
        this.hp = Math.max(0, this.hp - amount);
        this.hurtTime = GameConfig.feedback.coreHurtTime;
        return this.hp <= 0;
    }

    get dead(): boolean {
        return this.hp <= 0;
    }

    update(dt: number): void {
        if (this.hurtTime > 0) {
            this.hurtTime = Math.max(0, this.hurtTime - dt);
        }
    }
}
