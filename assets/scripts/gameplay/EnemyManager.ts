import { EnemyType, GameConfig } from '../core/GameConfig';
import { DifficultySystem } from "../systems/DifficultySystem";
import { createEnemy, Enemy, resetEnemy } from './Enemy';

export type RandomFn = () => number;

const TYPES: EnemyType[] = ['NORMAL', 'RUSHER', 'ARMORED', 'BOMBER'];

/**
 * Spawns, stores and recycles enemies.
 * Interval, alive cap and type mix come from DifficultySystem each frame.
 */
export class EnemyManager {
    readonly enemies: Enemy[] = [];
    private readonly pool: Enemy[] = [];
    private nextId = 1;
    private spawnTimer = 0;
    private random: RandomFn;

    constructor(random: RandomFn = Math.random) {
        this.random = random;
    }

    setRandom(random: RandomFn): void {
        this.random = random;
    }

    get aliveCount(): number {
        let count = 0;
        for (const enemy of this.enemies) {
            if (enemy.alive) {
                count++;
            }
        }
        return count;
    }

    reset(): void {
        for (const enemy of this.enemies) {
            this.pool.push(enemy);
        }
        this.enemies.length = 0;
        this.spawnTimer = GameConfig.spawn.firstDelay;
        this.nextId = 1;
    }

    spawn(type: EnemyType, x: number, y: number, fromSplit = false): Enemy {
        const id = this.nextId++;
        const pooled = this.pool.pop();
        const enemy = pooled ? resetEnemy(pooled, id, type, x, y, fromSplit) : createEnemy(id, type, x, y, fromSplit);
        this.enemies.push(enemy);
        return enemy;
    }

    /** Spawns one enemy just outside a random visible edge. */
    spawnAtEdge(halfWidth: number, halfHeight: number, weights?: Record<EnemyType, number>): Enemy {
        const type = this.pickType(weights);
        const radius = GameConfig.enemies[type].radius;
        const margin = GameConfig.spawn.margin + radius;
        const side = Math.floor(this.random() * 4);
        let x = 0;
        let y = 0;
        if (side === 0) {
            x = (this.random() * 2 - 1) * halfWidth;
            y = halfHeight + margin;
        } else if (side === 1) {
            x = (this.random() * 2 - 1) * halfWidth;
            y = -halfHeight - margin;
        } else if (side === 2) {
            x = -halfWidth - margin;
            y = (this.random() * 2 - 1) * halfHeight;
        } else {
            x = halfWidth + margin;
            y = (this.random() * 2 - 1) * halfHeight;
        }
        return this.spawn(type, x, y);
    }

    /** Advances the spawn timer. Returns the enemies spawned this frame. */
    updateSpawning(
        dt: number,
        halfWidth: number,
        halfHeight: number,
        interval: number,
        maxAlive: number,
        weights: Record<EnemyType, number>,
    ): Enemy[] {
        const spawned: Enemy[] = [];
        this.spawnTimer -= dt;
        let guard = 0;
        while (this.spawnTimer <= 0 && guard < 4) {
            guard++;
            this.spawnTimer += interval;
            if (this.aliveCount < maxAlive) {
                spawned.push(this.spawnAtEdge(halfWidth, halfHeight, weights));
            }
        }
        if (this.spawnTimer <= 0) {
            this.spawnTimer = interval;
        }
        return spawned;
    }

    /** Moves every alive enemy straight toward the core. */
    /** Optional extra speed multiplier from items. */
    speedFactor: ((enemy: Enemy, distToCore: number) => number) | null = null;

    move(dt: number, coreX: number, coreY: number, speedMultiplier = 1): void {
        for (const enemy of this.enemies) {
            if (!enemy.alive) {
                continue;
            }
            const dx = coreX - enemy.x;
            const dy = coreY - enemy.y;
            const dist = Math.hypot(dx, dy);
            if (dist <= 0.0001) {
                continue;
            }
            let factor = speedMultiplier;
            if (enemy.stunTime > 0) {
                enemy.stunTime = Math.max(0, enemy.stunTime - dt);
                factor = 0;
            } else if (enemy.slowTime > 0) {
                enemy.slowTime = Math.max(0, enemy.slowTime - dt);
                factor *= enemy.slowFactor;
            }
            if (this.speedFactor) {
                factor *= this.speedFactor(enemy, dist);
            }
            const step = Math.min(dist, enemy.speed * factor * dt);
            enemy.x += (dx / dist) * step;
            enemy.y += (dy / dist) * step;
            if (enemy.hitFlash > 0) {
                enemy.hitFlash = Math.max(0, enemy.hitFlash - dt);
            }
        }
    }

    findById(id: number): Enemy | undefined {
        for (const enemy of this.enemies) {
            if (enemy.id === id) {
                return enemy;
            }
        }
        return undefined;
    }

    /** Removes dead enemies and returns them to the pool. */
    collectDead(): void {
        let write = 0;
        for (let read = 0; read < this.enemies.length; read++) {
            const enemy = this.enemies[read];
            if (enemy.alive) {
                this.enemies[write++] = enemy;
            } else {
                this.pool.push(enemy);
            }
        }
        this.enemies.length = write;
    }

    private pickType(override?: Record<EnemyType, number>): EnemyType {
        const weights = override ?? DifficultySystem.at(0).weights;
        let total = 0;
        for (const type of TYPES) {
            total += weights[type];
        }
        let roll = this.random() * total;
        for (const type of TYPES) {
            roll -= weights[type];
            if (roll < 0) {
                return type;
            }
        }
        return 'NORMAL';
    }
}
