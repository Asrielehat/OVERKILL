import { EnemyType, GameConfig } from '../core/GameConfig';
import { EventManager } from '../core/EventManager';
import { GameState } from '../core/GameState';
import { ComboSystem } from './ComboSystem';
import { CollisionManager } from './CollisionManager';
import { Enemy } from './Enemy';
import { EnemyManager, RandomFn } from './EnemyManager';
import { ChainQueue, DeathFx, ExplosionFx } from './Explosion';
import { PlayerCore } from './PlayerCore';
import { Shockwave } from './Shockwave';
import { DifficultySystem, DifficultySnapshot } from '../systems/DifficultySystem';
import { ScoreSystem } from '../systems/ScoreSystem';

export type DamageSource = 'shockwave' | 'explosion';

export interface GameEvents extends Record<string, unknown> {
    roundStart: { round: number };
    chargeStart: Record<string, never>;
    chargeCancel: Record<string, never>;
    shockwave: { radius: number; charge: number };
    pressRejected: { cooldownLeft: number };
    enemyHit: { enemy: Enemy; source: DamageSource; damage: number };
    enemyKilled: { type: EnemyType; x: number; y: number; source: DamageSource; combo: number; points: number };
    explosion: { x: number; y: number; radius: number };
    split: { x: number; y: number; children: Enemy[] };
    comboThreshold: { combo: number; label: string };
    coreHit: { hp: number; enemyType: EnemyType };
    phaseChange: { phaseIndex: number; name: string };
    pause: Record<string, never>;
    resume: Record<string, never>;
    gameOver: { round: number; survivalTime: number; score: number; maxCombo: number };
    stateChange: { state: GameState };
}

export type PressResult = 'charging' | 'cooldown' | 'ignored';
export type ReleaseResult = 'shockwave' | 'cancelled' | 'ignored';

export interface Particle {
    x: number;
    y: number;
    vx: number;
    vy: number;
    age: number;
    life: number;
    size: number;
    color: string;
    active: boolean;
    /** 'burst' flies outward and slows down; 'gather' flows inward and merges into the core; 'spark' is a release spark. */
    kind: 'burst' | 'gather' | 'spark';
}

export interface RoundResult {
    score: number;
    bestScore: number;
    isNewBest: boolean;
    survivalTime: number;
    maxCombo: number;
    survivalBonus: number;
}

/**
 * Engine-independent rules: core, enemies, hold-to-charge / release-to-fire
 * shockwave, explosions, splits, chain queue, HP, score, combo, difficulty,
 * pause and screens. The Cocos view (boot/Boot.ts) and the browser preview
 * (preview/) both drive this class and only draw its state.
 */
export class GameSimulation {
    readonly events = new EventManager<GameEvents>();
    readonly core = new PlayerCore();
    readonly enemyManager: EnemyManager;
    readonly combo = new ComboSystem();
    readonly scoring = new ScoreSystem();
    readonly shockwaves: Shockwave[] = [];
    readonly explosionFx: ExplosionFx[] = [];
    readonly deathFx: DeathFx[] = [];
    readonly particles: Particle[] = [];
    /** Visual-only release burst. Null when nothing is showing. */
    releaseFx: { age: number; life: number; charge: number; radius: number } | null = null;
    private chargeSpawnAcc = 0;

    state: GameState = 'HOME';
    round = 0;
    survivalTime = 0;
    cooldownLeft = 0;
    rejectFlash = 0;
    halfWidth = GameConfig.design.width / 2;
    halfHeight = GameConfig.design.height / 2;

    /** True while the pointer is held and charging. */
    charging = false;
    /** Seconds the current charge has been held. */
    chargeTime = 0;
    /** Pointer is down but charging is blocked (e.g. pressed during cooldown). */
    private pointerDown = false;
    private pressBlocked = false;

    /** Best score this session. Not saved (saving is stage 3). */
    bestScore = 0;
    lastResult: RoundResult | null = null;
    phaseIndex = 0;

    shake = 0;
    flash = 0;
    flashColor = GameConfig.colors.energy as string;

    lastFrameChainEvents = 0;
    maxFrameChainEvents = 0;

    private readonly chain = new ChainQueue();
    private random: RandomFn;

    constructor(random: RandomFn = Math.random) {
        this.random = random;
        this.enemyManager = new EnemyManager(random);
    }

    get enemies(): readonly Enemy[] {
        return this.enemyManager.enemies;
    }

    get score(): number {
        return this.scoring.score;
    }

    get difficulty(): DifficultySnapshot {
        return DifficultySystem.at(this.survivalTime);
    }

    /** 0..1 charge progress. */
    get chargeRatio(): number {
        if (!this.charging) {
            return 0;
        }
        return Math.max(0, Math.min(1, this.chargeTime / GameConfig.charge.fullTime));
    }

    /** Radius the shockwave would reach if released now. */
    get chargeRadius(): number {
        const { minRadius } = GameConfig.charge;
        return minRadius + (GameConfig.shockwave.maxRadius - minRadius) * this.chargeRatio;
    }

    /** 0 when ready, 1 right after firing. */
    get cooldownRatio(): number {
        return Math.max(0, Math.min(1, this.cooldownLeft / GameConfig.shockwave.cooldown));
    }

    setBounds(halfWidth: number, halfHeight: number): void {
        if (halfWidth > 0) {
            this.halfWidth = halfWidth;
        }
        if (halfHeight > 0) {
            this.halfHeight = halfHeight;
        }
    }

    private setState(state: GameState): void {
        if (this.state !== state) {
            this.state = state;
            this.events.emit('stateChange', { state });
        }
    }

    startRound(): void {
        this.round++;
        this.survivalTime = 0;
        this.cooldownLeft = 0;
        this.rejectFlash = 0;
        this.charging = false;
        this.chargeTime = 0;
        this.pointerDown = false;
        this.pressBlocked = false;
        this.core.reset();
        this.enemyManager.reset();
        this.combo.reset();
        this.scoring.reset();
        this.shockwaves.length = 0;
        this.explosionFx.length = 0;
        this.deathFx.length = 0;
        this.chain.clear();
        for (const p of this.particles) {
            p.active = false;
        }
        this.shake = 0;
        this.flash = 0;
        this.releaseFx = null;
        this.chargeSpawnAcc = 0;
        this.phaseIndex = 0;
        this.lastFrameChainEvents = 0;
        this.maxFrameChainEvents = 0;
        this.lastResult = null;
        this.setState('RUNNING');
        this.events.emit('roundStart', { round: this.round });
    }

    openSkins(): void {
        if (this.state === 'HOME') {
            this.setState('SKINS');
        }
    }

    closeSkins(): void {
        if (this.state === 'SKINS') {
            this.setState('HOME');
        }
    }

    goHome(): void {
        this.cancelCharge();
        this.setState('HOME');
    }

    pause(): void {
        if (this.state !== 'RUNNING') {
            return;
        }
        this.cancelCharge();
        this.setState('PAUSED');
        this.events.emit('pause', {});
    }

    resume(): void {
        if (this.state !== 'PAUSED') {
            return;
        }
        this.setState('RUNNING');
        this.events.emit('resume', {});
    }

    /** App went to background: pause a running round, drop any charge. */
    onBackground(): void {
        this.cancelCharge();
        if (this.state === 'RUNNING') {
            this.pause();
        }
    }

    /** Pointer pressed on the play area. Starts charging; never fires. */
    press(): PressResult {
        if (this.state !== 'RUNNING') {
            return 'ignored';
        }
        this.pointerDown = true;
        if (this.cooldownLeft > 0) {
            this.pressBlocked = true;
            this.rejectFlash = GameConfig.feedback.rejectTime;
            this.events.emit('pressRejected', { cooldownLeft: this.cooldownLeft });
            return 'cooldown';
        }
        this.pressBlocked = false;
        this.charging = true;
        this.chargeTime = 0;
        this.events.emit('chargeStart', {});
        return 'charging';
    }

    /** Pointer released on the play area. Fires with the current charge. */
    release(): ReleaseResult {
        const wasDown = this.pointerDown;
        this.pointerDown = false;
        if (!wasDown || this.state !== 'RUNNING' || !this.charging) {
            this.charging = false;
            this.chargeTime = 0;
            this.pressBlocked = false;
            return 'ignored';
        }
        if (this.chargeTime < GameConfig.charge.minHoldTime) {
            this.charging = false;
            this.chargeTime = 0;
            return 'ignored';
        }
        const charge = this.chargeRatio;
        const radius = this.chargeRadius;
        this.charging = false;
        this.chargeTime = 0;
        this.shockwaves.push(new Shockwave(radius, charge, GameConfig.shockwave.baseDamage));
        this.startReleaseFx(charge, radius);
        this.cooldownLeft = GameConfig.shockwave.cooldown;
        this.events.emit('shockwave', { radius, charge });
        return 'shockwave';
    }

    /** Pointer cancelled (touchcancel, lost focus). Drops the charge without firing. */
    cancelCharge(): void {
        const wasCharging = this.charging;
        if (wasCharging) {
            this.scatterGatherParticles();
        }
        this.charging = false;
        this.chargeTime = 0;
        this.pointerDown = false;
        this.pressBlocked = false;
        if (wasCharging) {
            this.events.emit('chargeCancel', {});
        }
    }

    update(deltaTime: number): void {
        const dt = Math.max(0, Math.min(deltaTime, GameConfig.maxDeltaTime));
        this.updateEffects(dt);
        if (this.state !== 'RUNNING') {
            return;
        }

        this.survivalTime += dt;
        const diff = this.difficulty;
        if (diff.phaseIndex !== this.phaseIndex) {
            this.phaseIndex = diff.phaseIndex;
            this.events.emit('phaseChange', { phaseIndex: diff.phaseIndex, name: diff.name });
        }

        const cooldownBefore = this.cooldownLeft;
        this.cooldownLeft = Math.max(0, this.cooldownLeft - dt);
        // A press during cooldown starts charging once the cooldown ends, if still held.
        if (this.pointerDown && this.pressBlocked && cooldownBefore > 0 && this.cooldownLeft === 0) {
            this.pressBlocked = false;
            this.charging = true;
            this.chargeTime = 0;
            this.events.emit('chargeStart', {});
        }
        if (this.charging) {
            this.chargeTime += dt;
            this.spawnGatherParticles(dt);
        }

        this.core.update(dt);
        this.combo.update(dt);

        this.enemyManager.updateSpawning(dt, this.halfWidth, this.halfHeight, diff.interval, diff.maxAlive, diff.weights);
        this.enemyManager.move(dt, this.core.x, this.core.y, diff.speedMultiplier);
        this.checkCoreContacts();

        this.updateShockwaves(dt);
        this.resolveChain();
        this.enemyManager.collectDead();

        if (this.core.dead) {
            this.finishRound();
        }
    }

    private finishRound(): void {
        this.cancelCharge();
        this.chain.clear();
        const bonus = this.scoring.addSurvivalBonus(this.survivalTime);
        const isNewBest = this.scoring.score > this.bestScore;
        if (isNewBest) {
            this.bestScore = this.scoring.score;
        }
        this.lastResult = {
            score: this.scoring.score,
            bestScore: this.bestScore,
            isNewBest,
            survivalTime: this.survivalTime,
            maxCombo: this.combo.maxCount,
            survivalBonus: bonus,
        };
        this.setState('RESULT');
        this.events.emit('gameOver', {
            round: this.round,
            survivalTime: this.survivalTime,
            score: this.scoring.score,
            maxCombo: this.combo.maxCount,
        });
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
                    this.damageEnemy(enemy, wave.damage, 'shockwave');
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
                enemy.alive = false;
                this.core.takeDamage(GameConfig.enemies[enemy.type].contactDamage);
                this.addShake(GameConfig.feedback.shakeCoreHit);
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
            const label = this.combo.addKill();
            const points = this.scoring.addKill(enemy.type, source === 'explosion', this.combo.multiplier);
            this.spawnParticles(enemy.x, enemy.y, GameConfig.feedback.particlesPerDeath, colorFor(enemy.type));
            this.addShake(GameConfig.feedback.shakeKill);
            this.events.emit('enemyKilled', { type: enemy.type, x: enemy.x, y: enemy.y, source, combo: this.combo.count, points });
            if (label) {
                this.flash = GameConfig.feedback.flashTime;
                this.flashColor = GameConfig.colors.combo;
                this.events.emit('comboThreshold', { combo: this.combo.count, label });
            }
        }
    }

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
                this.spawnParticles(event.x, event.y, GameConfig.feedback.particlesPerExplosion, GameConfig.colors.bomber);
                this.addShake(GameConfig.feedback.shakeExplosion);
                this.events.emit('explosion', { x: event.x, y: event.y, radius: event.radius });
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


    private activeGatherCount(): number {
        let n = 0;
        for (const p of this.particles) {
            if (p.active && p.kind === 'gather') {
                n++;
            }
        }
        return n;
    }

    private takeParticle(): Particle | null {
        let p = this.particles.find((q) => !q.active);
        if (!p) {
            if (this.particles.length >= GameConfig.feedback.maxParticles) {
                return null;
            }
            p = { x: 0, y: 0, vx: 0, vy: 0, age: 0, life: 1, size: 3, color: '#FFFFFF', active: false, kind: 'burst' };
            this.particles.push(p);
        }
        return p;
    }

    /** Visual only: spawn particles on a ring around the core that flow inward. */
    private spawnGatherParticles(dt: number): void {
        const f = GameConfig.feedback;
        const ratio = this.chargeRatio;
        this.chargeSpawnAcc += dt * (f.chargeParticleRateMin + (f.chargeParticleRateMax - f.chargeParticleRateMin) * ratio);
        while (this.chargeSpawnAcc >= 1) {
            this.chargeSpawnAcc -= 1;
            if (this.activeGatherCount() >= f.chargeParticleMax) {
                this.chargeSpawnAcc = 0;
                return;
            }
            const p = this.takeParticle();
            if (!p) {
                return;
            }
            const angle = this.random() * Math.PI * 2;
            const dist = f.chargeParticleSpawnMin + this.random() * (f.chargeParticleSpawnMax - f.chargeParticleSpawnMin);
            p.x = this.core.x + Math.cos(angle) * dist;
            p.y = this.core.y + Math.sin(angle) * dist;
            // Start with a small tangential drift so the paths curve slightly.
            const drift = (this.random() - 0.5) * 120;
            p.vx = -Math.sin(angle) * drift;
            p.vy = Math.cos(angle) * drift;
            p.age = 0;
            p.life = 1.4;
            p.size = 2 + this.random() * 2.5;
            p.color = GameConfig.colors.energy;
            p.kind = 'gather';
            p.active = true;
        }
    }

    private updateGatherParticle(p: Particle, dt: number): void {
        if (!this.charging) {
            // Not charging any more: let leftovers fade out quickly.
            p.age += dt * 4;
            if (p.age >= p.life) {
                p.active = false;
                return;
            }
        }
        const dx = this.core.x - p.x;
        const dy = this.core.y - p.y;
        const dist = Math.hypot(dx, dy);
        if (dist <= this.core.radius * 0.7) {
            p.active = false;
            return;
        }
        const ratio = this.chargeRatio;
        const pull = 520 + 900 * ratio + (300 - Math.min(300, dist)) * 2;
        const swirl = 140 + 120 * ratio;
        p.vx += (dx / dist) * pull * dt + (-dy / dist) * swirl * dt;
        p.vy += (dy / dist) * pull * dt + (dx / dist) * swirl * dt;
        // Limit speed so particles do not jump past the core in one frame.
        const speed = Math.hypot(p.vx, p.vy);
        const maxSpeed = Math.max(160, dist / Math.max(dt, 1 / 120) * 0.5);
        if (speed > maxSpeed) {
            p.vx *= maxSpeed / speed;
            p.vy *= maxSpeed / speed;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
    }

    private scatterGatherParticles(): void {
        for (const p of this.particles) {
            if (p.active && p.kind === 'gather') {
                p.active = false;
            }
        }
    }

    /** Visual only: release burst, outward sparks, and inward particles absorbed into the shot. */
    private startReleaseFx(charge: number, radius: number): void {
        const f = GameConfig.feedback;
        this.releaseFx = { age: 0, life: f.releaseFxTime, charge, radius };
        this.scatterGatherParticles();
        const count = Math.round(f.releaseSparksMin + (f.releaseSparksMax - f.releaseSparksMin) * charge);
        for (let i = 0; i < count; i++) {
            const p = this.takeParticle();
            if (!p) {
                return;
            }
            const angle = (i / count) * Math.PI * 2 + this.random() * 0.3;
            const speed = (260 + 260 * charge) * (0.7 + this.random() * 0.6);
            p.x = this.core.x + Math.cos(angle) * this.core.radius;
            p.y = this.core.y + Math.sin(angle) * this.core.radius;
            p.vx = Math.cos(angle) * speed;
            p.vy = Math.sin(angle) * speed;
            p.age = 0;
            p.life = 0.3 + 0.2 * charge + this.random() * 0.1;
            p.size = 2.5 + this.random() * 2.5;
            p.color = i % 3 === 0 ? '#FFFFFF' : GameConfig.colors.energy;
            p.kind = 'spark';
            p.active = true;
        }
    }

    private addShake(amount: number): void {
        this.shake = Math.min(GameConfig.feedback.shakeMax, this.shake + amount);
    }

    private spawnParticles(x: number, y: number, count: number, color: string): void {
        let spawned = 0;
        for (let i = 0; i < count; i++) {
            let p = this.particles.find((q) => !q.active);
            if (!p) {
                if (this.particles.length >= GameConfig.feedback.maxParticles) {
                    return;
                }
                p = { x: 0, y: 0, vx: 0, vy: 0, age: 0, life: 1, size: 3, color, active: false, kind: 'burst' };
                this.particles.push(p);
            }
            const angle = this.random() * Math.PI * 2;
            const speed = 90 + this.random() * 160;
            p.x = x;
            p.y = y;
            p.vx = Math.cos(angle) * speed;
            p.vy = Math.sin(angle) * speed;
            p.age = 0;
            p.life = GameConfig.feedback.particleLife * (0.7 + this.random() * 0.6);
            p.size = 2.5 + this.random() * 3;
            p.color = color;
            p.kind = 'burst';
            p.active = true;
            spawned++;
        }
        void spawned;
    }

    private updateEffects(dt: number): void {
        if (this.rejectFlash > 0) {
            this.rejectFlash = Math.max(0, this.rejectFlash - dt);
        }
        if (this.flash > 0) {
            this.flash = Math.max(0, this.flash - dt);
        }
        if (this.shake > 0) {
            this.shake = Math.max(0, this.shake - GameConfig.feedback.shakeDecay * dt * Math.max(1, this.shake * 0.2));
        }
        // Particles keep animating only while running, so pause freezes them too.
        if (this.state === 'RUNNING' || this.state === 'RESULT' || this.state === 'HOME') {
            for (const p of this.particles) {
                if (!p.active) {
                    continue;
                }
                p.age += dt;
                if (p.age >= p.life) {
                    p.active = false;
                    continue;
                }
                if (p.kind === 'gather') {
                    this.updateGatherParticle(p, dt);
                    continue;
                }
                p.x += p.vx * dt;
                p.y += p.vy * dt;
                const drag = p.kind === 'spark' ? 0.95 : 0.92;
                p.vx *= drag;
                p.vy *= drag;
            }
        }
        if (this.releaseFx && this.state !== 'PAUSED') {
            this.releaseFx.age += dt;
            if (this.releaseFx.age >= this.releaseFx.life) {
                this.releaseFx = null;
            }
        }
        for (let i = this.explosionFx.length - 1; i >= 0; i--) {
            if (this.state !== 'PAUSED') {
                this.explosionFx[i].age += dt;
            }
            if (this.explosionFx[i].age >= this.explosionFx[i].life) {
                this.explosionFx.splice(i, 1);
            }
        }
        for (let i = this.deathFx.length - 1; i >= 0; i--) {
            if (this.state !== 'PAUSED') {
                this.deathFx[i].age += dt;
            }
            if (this.deathFx[i].age >= this.deathFx[i].life) {
                this.deathFx.splice(i, 1);
            }
        }
        if (this.state !== 'RUNNING' && this.state !== 'PAUSED') {
            for (const wave of this.shockwaves) {
                wave.update(dt);
            }
        } else if (this.state === 'PAUSED') {
            // frozen
        }
    }
}

function colorFor(type: EnemyType): string {
    switch (type) {
        case 'ARMORED': return GameConfig.colors.armored;
        case 'BOMBER': return GameConfig.colors.bomber;
        default: return GameConfig.colors.danger;
    }
}
