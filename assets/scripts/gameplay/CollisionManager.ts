import { Enemy } from './Enemy';

/** Circle checks shared by shockwave hits, explosions and core contact. */
export class CollisionManager {
    static distance(ax: number, ay: number, bx: number, by: number): number {
        return Math.hypot(ax - bx, ay - by);
    }

    /**
     * The shockwave is a ring expanding from the core. It has reached an enemy
     * once its radius touches the enemy's near edge.
     */
    static shockwaveReached(enemy: Enemy, coreX: number, coreY: number, waveRadius: number): boolean {
        const dist = CollisionManager.distance(enemy.x, enemy.y, coreX, coreY);
        return dist - enemy.radius <= waveRadius;
    }

    /** The shockwave can only ever reach enemies inside maxRadius plus their radius. */
    static shockwaveCanReach(enemy: Enemy, coreX: number, coreY: number, maxRadius: number): boolean {
        const dist = CollisionManager.distance(enemy.x, enemy.y, coreX, coreY);
        return dist - enemy.radius <= maxRadius;
    }

    /** Explosion hits enemies whose body overlaps the explosion circle. */
    static inExplosion(enemy: Enemy, x: number, y: number, radius: number): boolean {
        return CollisionManager.distance(enemy.x, enemy.y, x, y) <= radius + enemy.radius;
    }

    static touchesCore(enemy: Enemy, coreX: number, coreY: number, coreRadius: number): boolean {
        return CollisionManager.distance(enemy.x, enemy.y, coreX, coreY) <= coreRadius + enemy.radius;
    }
}
