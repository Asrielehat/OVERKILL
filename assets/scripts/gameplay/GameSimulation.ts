import { EnemyType, GameConfig } from '../core/GameConfig';
import { EventManager } from '../core/EventManager';
import { RoundState } from '../core/GameState';
import { CollisionManager } from './CollisionManager';
import { Enemy } from './Enemy';
import { EnemyManager, RandomFn } from './EnemyManager';
import { ChainQueue, DeathFx, ExplosionFx } from './Explosion';
import { PlayerCore } from './PlayerCore';
import { Shockwave } from './Shockwave';

export type DamageSource = 'shockwave' | 'explosion';

export interface GameEvents extends Record<string, unknown> {
    roundStart: { round: number };
    shockwave: { radius: number };
    tapRejected: { cooldownLeft: number };
    enemyHit: { enemy: Enemy; source: DamageSource; damage: number };
    enemyKilled: { type: EnemyType; x: number; y: number; source: DamageSource };
    explosion: { x: number; y: number; radius: number };
    split: { x: number; y: number; children: Enemy[] };
    coreHit: { hp: number; enemyType: EnemyType };
    gameOver: { round: number; survivalTime: number };
}

export type TapResult = 'started' | 'shockwave' | 'cooldown' | 'restarted' | 'ignored';

/**
 * Engine-independent stage 1 rules: core, enemies, shockwave, explosions,
 * splits, chain queue, HP and death. The Cocos view (boot/Boot.ts) and the
 * browser preview (preview/) both drive this class and only draw its state.
 */
export class GameSimulation {
    readonly events = new EventManager<GameEvents>();
    readonly core = new PlayerCore();
    readonly enemyManager: EnemyManager;
    readonly shockwaves: Shockwave[] = [];
    readonly explosionFx: ExplosionFx[] = [];
    readonly deathFx: DeathFx[] = [];

    state: RoundState = 'READY';
    round = 0;
    survivalTime = 0;
    cooldownLeft = 0;
    rejectFlash = 0;
    halfWidth = GameConfig.design.width / 2;
    halfHeight = GameConfig.design.height / 2;

    /** Chain events resolved during the last update, for diagnostics. */
    lastFrameChainEvents = 0;
    /** Largest number of chain events resolved in one frame this round. */
    maxFrameChainEvents = 0;

    private readonly chain = new ChainQueue();

    constructor(random: RandomFn = Math.random) {
        this.enemyManager = new EnemyManager(random);
    }

    get enemies(): readonly Enemy[] {
        return this.enemyManager.enemies;
    }

    /** 0 when a tap can fire, 1 right after firing. */
    get cooldownRatio(): number {
        return Math.max(0, Math.min(1, this.cooldownLeft / GameConfig.shockwave.tapCooldown));
    }

    /** Visible half extents, used to spawn enemies outside the screen. */
    setBounds(halfWidth: number, halfHeight: number): void {
        if (halfWidth > 0) {
            this.halfWidth = halfWidth;
        }
        if (halfHeight > 0) {
            this.halfHeight = halfHeight;
        }
    }

    startRound(): void {
        this.round++;
        this.state = 'RUNNING';
        this.survivalTime = 0;
        this.cooldownLeft = 0;
        this.rejectFlash = 0;
        this.core.reset();
        this.enemyManager.reset();
        this.shockwaves.length = 0;
        this.explosionFx.length = 0;
        this.deathFx.length = 0;
        this.chain.clear();
        this.lastFrameChainEvents = 0;
        this.maxFrameChainEvents = 0;
        this.events.emit('roundStart', { round: this.round });
    }

    /** A tap anywhere on screen. */
    tap(): TapResult {
        if (this.state === 'READY') {
            this.startRound();
            return 'started';
        }
        if (this.state === 'GAME_OVER') {
            this.startRound();
            return 'restarted';
        }
        if (this.cooldownLeft > 0) {
            this.rejectFlash = GameConfig.feedback.rejectTime;
            this.events.emit('tapRejected', { cooldownLeft: this.cooldownLeft });
            return 'cooldown';
        }
        this.shockwaves.push(new Shockwave());
        this.cooldownLeft = GameConfig.shockwave.tapCooldown;
        this.events.emit('shockwave', { radius: 0 });
        return 'shockwave';
    }

    update(deltaTime: number): void {
        const dt = Math.max(0, Math.min(deltaTime, GameConfig.maxDeltaTime));
        this.updateEffects(dt);
        if (this.state !== 'RUNNING') {
            return;
        }

        this.survivalTime += dt;
        this.cooldownLeft = Math.max(0, this.cooldownLeft - dt);
        this.core.update(dt);

        this.enemyManager.updateSpawning(dt, this.halfWidth, this.halfHeight);
        this.enemyManager.move(dt, this.core.x, this.core.y);
        this.checkCoreContacts();

        this.updateShockwaves(dt);
        this.resolveChain();
        this.enemyManager.collectDead();

        if (this.core.dead) {
            this.state = 'GAME_OVER';
            this.chain.clear();
            this.events.emit('gameOver', { round: this.round, survivalTime: this.survivalTime });
        }
    }

    /** Debug/test helper: place an enemy directly. */
    debugSpawn(type: EnemyType, x: number, y: number): Enemy {
        return this.enemyManager.spawn(type, x, y);
    }

    private updateShockwaves(dt: number): void {
        for (const wave of this.shockwaves) {
            if (!wave.active) {
                continue;
            }
            wave.update(dt);
            if (!wave.expanding && wave.radius < wave.maxRadius) {
                wave.radius = wave.maxRadius;
            }
            for (const enemy of this.enemyManager.enemies) {
                if (!enemy.alive || wave.hasHit(enemy.id)) {
                    continue;
                }
                if (!CollisionManager.shockwaveCanReach(enemy, this.core.x, this.core.y, wave.maxRadius)) {
                    continue;
                }
                if (CollisionManager.shockwaveReached(enemy, this.core.x, this.core.y, wave.radius)) {
                    wave.markHit(enemy.id);
                    this.damageEnemy(enemy, GameConfig.shockwave.baseDamage, 'shockwave');
                }
            }
        }
        for (let i = this.shockwaves.length - 1; i >= 0; i--) {
            if (!this.shockwaves[i].active) {
                this.shockwaves.splice(i, 1);
            }
        }
    }

    private checkCoreContacts(): void {
        for (const enemy of this.enemyManager.enemies) {
            if (!enemy.alive) {
                continue;
            }
            if (CollisionManager.touchesCore(enemy, this.core.x, this.core.y, this.core.radius)) {
                // Contact consumes the enemy without triggering its death effect.
                enemy.alive = false;
                this.core.takeDamage(GameConfig.enemies[enemy.type].contactDamage);
                this.events.emit('coreHit', { hp: this.core.hp, enemyType: enemy.type });
                if (this.core.dead) {
                    return;
                }
            }
        }
    }

    private damageEnemy(enemy: Enemy, amount: number, source: DamageSource): void {
        if (!enemy.alive || amount <= 0) {
            return;
        }
        enemy.hp -= amount;
        enemy.hitFlash = GameConfig.feedback.hitFlashTime;
        this.events.emit('enemyHit', { enemy, source, damage: amount });
        if (enemy.hp <= 0) {
            enemy.alive = false;
            this.deathFx.push({
                x: enemy.x,
                y: enemy.y,
                radius: enemy.radius,
                type: enemy.type,
                age: 0,
                life: GameConfig.feedback.deathFxTime,
            });
            const dx = enemy.x - this.core.x;
            const dy = enemy.y - this.core.y;
            const len = Math.hypot(dx, dy) || 1;
            this.chain.push({
                kind: 'death',
                type: enemy.type,
                x: enemy.x,
                y: enemy.y,
                dirX: dx / len,
                dirY: dy / len,
            });
            this.events.emit('enemyKilled', { type: enemy.type, x: enemy.x, y: enemy.y, source });
        }
    }

    /**
     * Drains death effects iteratively. At most maxEventsPerFrame events run per
     * frame; the rest wait for the next frame. hardEventCapPerFrame is a final
     * guard against an unbounded queue.
     */
    private resolveChain(): void {
        let processed = 0;
        const budget = GameConfig.chain.maxEventsPerFrame;
        while (this.chain.length > 0 && processed < budget && processed < GameConfig.chain.hardEventCapPerFrame) {
            const event = this.chain.shift();
            if (!event) {
                break;
            }
            processed++;
            if (event.kind === 'death') {
                if (event.type === 'BOMBER') {
                    this.chain.push({
                        kind: 'explosion',
                        x: event.x,
                        y: event.y,
                        radius: GameConfig.explosion.chainRadius,
                        damage: GameConfig.explosion.damage,
                    });
                } else if (event.type === 'ARMORED') {
                    this.chain.push({ kind: 'split', x: event.x, y: event.y, dirX: event.dirX, dirY: event.dirY });
                }
            } else if (event.kind === 'explosion') {
                this.explosionFx.push({
                    x: event.x,
                    y: event.y,
                    radius: event.radius,
                    age: 0,
                    life: GameConfig.explosion.visualTime,
                });
                this.events.emit('explosion', { x: event.x, y: event.y, radius: event.radius });
                // Snapshot the list: newly spawned children are handled by later events.
                const targets = this.enemyManager.enemies.slice();
                for (const target of targets) {
                    if (target.alive && CollisionManager.inExplosion(target, event.x, event.y, event.radius)) {
                        this.damageEnemy(target, event.damage, 'explosion');
                    }
                }
            } else if (event.kind === 'split') {
                const children: Enemy[] = [];
                const perpX = -event.dirY;
                const perpY = event.dirX;
                const count: number = GameConfig.split.count;
                for (let i = 0; i < count; i++) {
                    const side = count === 1 ? 0 : (i / (count - 1)) * 2 - 1;
                    const x = event.x + perpX * side * GameConfig.split.offset;
                    const y = event.y + perpY * side * GameConfig.split.offset;
                    const child = this.enemyManager.spawn('NORMAL', x, y, true);
                    // The wave that killed the parent has already passed this spot;
                    // do not let it erase the children on the same expansion.
                    for (const wave of this.shockwaves) {
                        wave.markHit(child.id);
                    }
                    children.push(child);
                }
                this.events.emit('split', { x: event.x, y: event.y, children });
            }
        }
        this.lastFrameChainEvents = processed;
        if (processed > this.maxFrameChainEvents) {
            this.maxFrameChainEvents = processed;
        }
    }

    private updateEffects(dt: number): void {
        if (this.rejectFlash > 0) {
            this.rejectFlash = Math.max(0, this.rejectFlash - dt);
        }
        for (let i = this.explosionFx.length - 1; i >= 0; i--) {
            this.explosionFx[i].age += dt;
            if (this.explosionFx[i].age >= this.explosionFx[i].life) {
                this.explosionFx.splice(i, 1);
            }
        }
        for (let i = this.deathFx.length - 1; i >= 0; i--) {
            this.deathFx[i].age += dt;
            if (this.deathFx[i].age >= this.deathFx[i].life) {
                this.deathFx.splice(i, 1);
            }
        }
        if (this.state !== 'RUNNING') {
            for (const wave of this.shockwaves) {
                wave.update(dt);
            }
        }
    }
}
