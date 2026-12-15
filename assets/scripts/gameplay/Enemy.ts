import { EnemyType, GameConfig } from '../core/GameConfig';

/** One enemy. Plain data; rendering reads it and never writes it. */
export interface Enemy {
    id: number;
    type: EnemyType;
    x: number;
    y: number;
    hp: number;
    maxHp: number;
    speed: number;
    radius: number;
    alive: boolean;
    /** Seconds of hit flash left. */
    hitFlash: number;
    /** True when this enemy was created by an armored split. */
    fromSplit: boolean;
}

export function createEnemy(id: number, type: EnemyType, x: number, y: number, fromSplit = false): Enemy {
    const stats = GameConfig.enemies[type];
    return {
        id,
        type,
        x,
        y,
        hp: stats.hp,
        maxHp: stats.hp,
        speed: stats.speed,
        radius: stats.radius,
        alive: true,
        hitFlash: 0,
        fromSplit,
    };
}

/** Resets a pooled enemy for reuse. */
export function resetEnemy(enemy: Enemy, id: number, type: EnemyType, x: number, y: number, fromSplit = false): Enemy {
    const stats = GameConfig.enemies[type];
    enemy.id = id;
    enemy.type = type;
    enemy.x = x;
    enemy.y = y;
    enemy.hp = stats.hp;
    enemy.maxHp = stats.hp;
    enemy.speed = stats.speed;
    enemy.radius = stats.radius;
    enemy.alive = true;
    enemy.hitFlash = 0;
    enemy.fromSplit = fromSplit;
    return enemy;
}
