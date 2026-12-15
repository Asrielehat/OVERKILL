import { EnemyType, GameConfig } from '../core/GameConfig';
import { DifficultySystem } from "../systems/DifficultySystem";
import { createEnemy, Enemy, resetEnemy } from './Enemy';

export type RandomFn = () => number;

const TYPES: EnemyType[] = ['NORMAL', 'RUSHER', 'ARMORED', 'BOMBER', 'DASHER', 'WEAVER', 'BRUTE'];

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

    /**
     * Pace patterns (speed multipliers and phase lengths, seconds).
     * surge: slow phase then fast phase, repeating. creep: long crawl then a short fast dash.
     */
    static readonly SURGE_SLOW = 0.6;
    static readonly SURGE_FAST = 1.75;
    static readonly SURGE_SLOW_TIME = 1.0;
    static readonly SURGE_FAST_TIME = 0.55;
    static readonly CREEP_SLOW = 0.45;
    static readonly CREEP_FAST = 3.1;
    static readonly CREEP_SLOW_TIME = 1.5;
    static readonly CREEP_FAST_TIME = 0.5;
    /** WEAVER sideways speed as a multiple of its approach speed. */
    static readonly WEAVE_SIDE = 1.1;

    /** Gives a freshly spawned enemy a pace pattern and a random phase offset. */
    assignPace(enemy: Enemy, pace: number): void {
        if (enemy.type === 'DASHER') {
            pace = 2;
        }
        enemy.pace = pace;
        enemy.paceFast = false;
        const slowTime = pace === 1 ? EnemyManager.SURGE_SLOW_TIME : EnemyManager.CREEP_SLOW_TIME;
        enemy.paceTimer = pace === 0 ? 0 : slowTime * (0.4 + 0.6 * this.random());
        enemy.weavePhase = this.random() * Math.PI * 2;
    }

    private paceFactor(enemy: Enemy, dt: number): number {
        if (enemy.pace === 0) {
            return 1;
        }
        enemy.paceTimer -= dt;
        if (enemy.paceTimer <= 0) {
            enemy.paceFast = !enemy.paceFast;
            if (enemy.pace === 1) {
                enemy.paceTimer += enemy.paceFast ? EnemyManager.SURGE_FAST_TIME : EnemyManager.SURGE_SLOW_TIME;
            } else {
                enemy.paceTimer += enemy.paceFast ? EnemyManager.CREEP_FAST_TIME : EnemyManager.CREEP_SLOW_TIME;
            }
            if (enemy.paceTimer <= 0) {
                enemy.paceTimer = 0.1;
            }
        }
        if (enemy.pace === 1) {
            return enemy.paceFast ? EnemyManager.SURGE_FAST : EnemyManager.SURGE_SLOW;
        }
        return enemy.paceFast ? EnemyManager.CREEP_FAST : EnemyManager.CREEP_SLOW;
    }

    /** Moves every alive enemy toward the core, applying pace patterns and weaving. */
    /** Optional extra speed multiplier from items. */
    speedFactor: ((enemy: Enemy, distToCore: number) => number) | null = null;
    /** WEAVER stops weaving inside this distance from the core, so it still reaches it. */
    weaveStopDistance = 90;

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
            if (factor > 0) {
                factor *= this.paceFactor(enemy, dt);
            }
            const step = Math.min(dist, enemy.speed * factor * dt);
            enemy.x += (dx / dist) * step;
            enemy.y += (dy / dist) * step;
            if (enemy.type === 'WEAVER' && factor > 0 && dist > this.weaveStopDistance) {
                enemy.weavePhase += dt * 3.4;
                const side = Math.sin(enemy.weavePhase) * enemy.speed * factor * EnemyManager.WEAVE_SIDE * dt;
                enemy.x += (-dy / dist) * side;
                enemy.y += (dx / dist) * side;
            }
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
