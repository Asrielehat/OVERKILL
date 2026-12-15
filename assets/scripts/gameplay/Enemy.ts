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
    /** Boss id 1-9, 0 for normal enemies. */
    boss: number;
    /** Boss spawned as a split twin (floor 6). */
    twin: boolean;
    /** Stronger enemy spawned during a boss fight. */
    elite: boolean;
    contactDamage: number;
    /** Generic timers/state used by boss behaviors. */
    bossTimer: number;
    bossMode: number;
    bossAngle: number;
    /** Shield arc facing angle (floor 4) / intangible time (floor 7). */
    shieldAngle: number;
    intangible: number;
    /** Frost armor active (floor 8). */
    frostArmor: boolean;
    scoreValue: number;
    splitDone: boolean;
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
        boss: 0,
        twin: false,
        elite: false,
        contactDamage: stats.contactDamage,
        bossTimer: 0,
        bossMode: 0,
        bossAngle: 0,
        shieldAngle: 0,
        intangible: 0,
        frostArmor: false,
        scoreValue: stats.score,
        splitDone: false,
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
    enemy.boss = 0;
    enemy.twin = false;
    enemy.elite = false;
    enemy.contactDamage = stats.contactDamage;
    enemy.bossTimer = 0;
    enemy.bossMode = 0;
    enemy.bossAngle = 0;
    enemy.shieldAngle = 0;
    enemy.intangible = 0;
    enemy.frostArmor = false;
    enemy.scoreValue = stats.score;
    enemy.splitDone = false;
    return enemy;
}
