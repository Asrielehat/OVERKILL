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
    /** Seconds of slow left (frost effects). */
    slowTime: number;
    /** Speed multiplier while slowed. */
    slowFactor: number;
    /** Seconds of stun left (cannot move). */
    stunTime: number;
    /** Burn damage pending (lava skin). */
    burnTime: number;
    /** Marked by 死亡标记: next damage +1. */
    marked: boolean;
    contactDamage: number;
    /**
     * Movement pace pattern.
     * 0 steady approach; 1 surge: alternates slower and faster; 2 creep then burst: slow crawl, sudden dash.
     * DASHER always uses 2.
     */
    pace: number;
    /** Seconds left in the current pace phase. */
    paceTimer: number;
    /** True while a surge / burst phase is active (used for drawing). */
    paceFast: boolean;
    /** Sideways weave phase (WEAVER). */
    weavePhase: number;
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
        slowTime: 0,
        slowFactor: 1,
        stunTime: 0,
        burnTime: 0,
        marked: false,
        contactDamage: stats.contactDamage,
        pace: type === 'DASHER' ? 2 : 0,
        paceTimer: type === 'DASHER' ? 1.4 : 0,
        paceFast: false,
        weavePhase: 0,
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
    enemy.slowTime = 0;
    enemy.slowFactor = 1;
    enemy.stunTime = 0;
    enemy.burnTime = 0;
    enemy.marked = false;
    enemy.contactDamage = stats.contactDamage;
    enemy.pace = type === 'DASHER' ? 2 : 0;
    enemy.paceTimer = type === 'DASHER' ? 1.4 : 0;
    enemy.paceFast = false;
    enemy.weavePhase = 0;
    return enemy;
}
