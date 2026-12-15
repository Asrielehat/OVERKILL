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
import { ItemDef, ItemId, RunItems } from './Items';
import { SkinId } from '../systems/SkinSystem';
import { BossDef, FLOORS, bossFor, waveSize, waveWeights } from './Bosses';

export type DamageSource = 'shockwave' | 'explosion' | 'effect';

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
    choiceOffer: { items: ItemDef[] };
    bossAppear: { floor: number; name: string };
    bossDefeated: { floor: number };
    itemPicked: { item: ItemDef; count: number };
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
    /** Coin reward multiplier from items (赏金核心). */
    coinMultiplier: number;
    /** True when the run was won by defeating the floor 9 boss. */
    victory: boolean;
    /** Highest floor reached (1-9). */
    floorReached: number;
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

    // Roguelike items (current run only).
    readonly items = new RunItems();
    /** Items currently offered while state is CHOICE. */
    choiceOffers: ItemDef[] = [];
    private pendingChoices = 0;
    killsThisRun = 0;
    shotsFired = 0;
    shields = 0;
    private restartUsed = false;
    private orbitalTimer = 0;
    private pendingEchoes: { time: number; radius: number; charge: number; damage: number }[] = [];
    /** Poison pools left by the venom skin. */
    readonly arcs: { x1: number; y1: number; x2: number; y2: number; age: number; life: number }[] = [];
    readonly poisonPools: { x: number; y: number; radius: number; age: number; life: number; tick: number }[] = [];
    /** Skin used for this run. Set by the view before starting a round. */
    skin: SkinId = 'default';

    // Floor / wave / boss progression.
    floor = 1;
    /** 1..wavesPerFloor during waves; wavesPerFloor + 1 during the boss fight. */
    wave = 1;
    stage: 'break' | 'wave' | 'boss' | 'cleared' = 'break';
    private breakTimer = 0;
    private waveToSpawn = 0;
    private waveSpawnTimer = 0;
    private bossMinionTimer = 0;
    /** Set when a boss of floors 1-8 is defeated; the next floor starts after the choice. */
    private advanceAfterChoice = false;
    /** Banner text for floor/wave/boss announcements. */
    banner = '';
    bannerTime = 0;
    bossesDefeated = 0;
    frostPulseFlash = 0;
    private victory = false;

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

    /** Seconds of holding to reach full charge, after items. */
    get chargeFullTime(): number {
        return GameConfig.charge.fullTime * Math.pow(0.8, this.items.count('fast_condense'));
    }

    /** 0..1 charge progress. */
    get chargeRatio(): number {
        if (!this.charging) {
            return 0;
        }
        let ratio = this.chargeTime / this.chargeFullTime + 0.25 * this.items.count('pre_charge');
        if (this.items.has('early_full') && ratio >= 0.8) {
            ratio = 1;
        }
        return Math.max(0, Math.min(1, ratio));
    }

    get minShockwaveRadius(): number {
        let r = GameConfig.charge.minRadius + 40 * this.items.count('base_expand');
        r *= Math.pow(1.12, this.items.count('global_expand'));
        return r * this.growthMultiplier;
    }

    get maxShockwaveRadius(): number {
        let r = GameConfig.shockwave.maxRadius * Math.pow(1.18, this.items.count('wide_shock'));
        r *= Math.pow(1.12, this.items.count('global_expand'));
        return r * this.growthMultiplier;
    }

    private get growthMultiplier(): number {
        return this.items.has('growth_shock') ? 1 + 0.03 * this.items.picks : 1;
    }

    /** Radius the shockwave would reach if released now. */
    get chargeRadius(): number {
        const min = this.minShockwaveRadius;
        const max = Math.max(min, this.maxShockwaveRadius);
        let radius = min + (max - min) * this.chargeRatio;
        if (this.charging && this.chargeRatio >= 1) {
            if (this.items.has('overload_range')) {
                radius += 80;
            }
            if (this.items.has('long_hold')) {
                const extraTime = Math.max(0, this.chargeTime - this.chargeFullTime);
                radius += Math.min(60, Math.floor(extraTime / 0.5) * 20);
            }
        }
        return radius;
    }

    get cooldownDuration(): number {
        return GameConfig.shockwave.cooldown * Math.pow(0.85, this.items.count('quick_recharge'));
    }

    /** 0 when ready, 1 right after firing. */
    get cooldownRatio(): number {
        return Math.max(0, Math.min(1, this.cooldownLeft / this.cooldownDuration));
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
        this.items.reset();
        this.choiceOffers = [];
        this.pendingChoices = 0;
        this.floor = 1;
        this.wave = 1;
        this.stage = 'break';
        this.breakTimer = FLOORS.breakTime;
        this.waveToSpawn = 0;
        this.waveSpawnTimer = 0;
        this.bossMinionTimer = 0;
        this.advanceAfterChoice = false;
        this.bossesDefeated = 0;
        this.victory = false;
        this.banner = '第 1 层';
        this.bannerTime = 1.8;
        this.frostPulseFlash = 0;
        this.killsThisRun = 0;
        this.shotsFired = 0;
        this.shields = 0;
        this.restartUsed = false;
        this.orbitalTimer = 0;
        this.pendingEchoes = [];
        this.poisonPools.length = 0;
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
        const full = charge >= 1;
        this.charging = false;
        this.chargeTime = 0;
        this.shotsFired++;
        this.fireShockwave(radius, charge, false);
        this.startReleaseFx(charge, radius);
        let cooldown = this.cooldownDuration;
        if (full && this.items.has('full_refund')) {
            cooldown *= 0.5;
        }
        if (charge < 0.3 && this.items.has('light_rapid')) {
            cooldown *= 0.6;
        }
        if (this.items.has('triple_rhythm') && this.shotsFired % 3 === 0) {
            cooldown = 0;
        }
        this.cooldownLeft = cooldown;
        this.onReleaseEffects(charge, radius);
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

        this.updateFloorDirector(dt);
        if (this.state !== 'RUNNING') {
            return;
        }
        const spawnInterval = diff.interval * Math.pow(1.15, this.items.count('sparse_assault'));
        this.enemyManager.speedFactor = (enemy, dist) => {
            let f = Math.pow(0.88, this.items.count('time_stick'));
            if (this.items.has('weak_aura') && dist <= 180) {
                f *= 0.7;
            }
            return f;
        };
        void spawnInterval;
        this.updateStageSpawning(dt);
        this.enemyManager.move(dt, this.core.x, this.core.y, diff.speedMultiplier * (1 + 0.03 * (this.floor - 1)));
        this.updateBosses(dt);
        this.updateRunEffects(dt);
        this.checkCoreContacts();

        this.updateShockwaves(dt);
        this.resolveChain();
        this.applyEchoDamage();
        this.resolveChain();
        this.enemyManager.collectDead();
        this.maybeOfferChoice();
        this.checkStageClear();

        if (this.core.dead) {
            this.finishRound();
        }
    }

    // ---------------- Floor / wave / boss director ----------------

    private announce(text: string, time = 1.8): void {
        this.banner = text;
        this.bannerTime = time;
    }

    get bossDef(): BossDef | null {
        return this.stage === 'boss' ? bossFor(this.floor) : null;
    }

    /** Boss enemies currently alive (floor 6 can have two). */
    get bosses(): Enemy[] {
        return this.enemyManager.enemies.filter((e) => e.alive && e.boss > 0);
    }

    /** Short HUD label, e.g. "第 2 层 · 第 3 波" or "第 2 层 · BOSS 疾风猎手". */
    get stageLabel(): string {
        if (this.stage === 'boss' || this.stage === 'cleared') {
            return '第 ' + this.floor + ' 层 · BOSS ' + bossFor(this.floor).name + (this.stage === 'cleared' ? ' 击破' : '');
        }
        return '第 ' + this.floor + ' 层 · 第 ' + Math.min(this.wave, FLOORS.wavesPerFloor) + '/' + FLOORS.wavesPerFloor + ' 波';
    }

    private updateFloorDirector(dt: number): void {
        if (this.bannerTime > 0) {
            this.bannerTime = Math.max(0, this.bannerTime - dt);
        }
        if (this.frostPulseFlash > 0) {
            this.frostPulseFlash = Math.max(0, this.frostPulseFlash - dt);
        }
        if (this.stage !== 'break') {
            return;
        }
        this.breakTimer -= dt;
        if (this.breakTimer > 0) {
            return;
        }
        if (this.wave > FLOORS.wavesPerFloor) {
            this.startBossFight();
        } else {
            this.stage = 'wave';
            this.waveToSpawn = waveSize(this.floor, this.wave);
            this.waveSpawnTimer = 0.2;
            this.announce('第 ' + this.floor + ' 层 · 第 ' + this.wave + ' 波', 1.4);
        }
    }

    private updateStageSpawning(dt: number): void {
        const sparse = Math.pow(1.15, this.items.count('sparse_assault'));
        if (this.stage === 'wave' && this.waveToSpawn > 0) {
            this.waveSpawnTimer -= dt;
            let guard = 0;
            while (this.waveSpawnTimer <= 0 && this.waveToSpawn > 0 && guard < 4) {
                guard++;
                this.waveSpawnTimer += FLOORS.waveSpawnInterval * sparse;
                this.enemyManager.spawnAtEdge(this.halfWidth, this.halfHeight, waveWeights(this.floor));
                this.waveToSpawn--;
            }
        } else if (this.stage === 'boss') {
            // Boss fights add stronger minions.
            this.bossMinionTimer -= dt;
            if (this.bossMinionTimer <= 0) {
                this.bossMinionTimer += Math.max(1.1, 2.6 - 0.15 * this.floor) * sparse;
                const minions = this.enemyManager.enemies.filter((e) => e.alive && e.boss === 0).length;
                if (minions < 6 + this.floor) {
                    this.spawnElite();
                }
            }
        }
    }

    private spawnElite(type?: EnemyType, x?: number, y?: number): Enemy {
        const e = type === undefined || x === undefined || y === undefined
            ? this.enemyManager.spawnAtEdge(this.halfWidth, this.halfHeight, waveWeights(Math.min(9, this.floor + 1)))
            : this.enemyManager.spawn(type, x, y);
        this.makeElite(e);
        return e;
    }

    /** Boss-fight enemies are stronger: +1 HP, +25% speed, slightly bigger, +1 contact damage, more score. */
    private makeElite(e: Enemy): void {
        e.elite = true;
        e.hp += 1;
        e.maxHp += 1;
        e.speed *= 1.25;
        e.radius *= 1.15;
        e.contactDamage += 1;
        e.scoreValue = Math.round(GameConfig.enemies[e.type].score * 1.5);
    }

    private startBossFight(): void {
        this.stage = 'boss';
        const def = bossFor(this.floor);
        const boss = this.enemyManager.spawn('NORMAL', 0, Math.min(this.halfHeight - 330, 330));
        this.initBoss(boss, def, false);
        this.bossMinionTimer = 2.5;
        this.announce('BOSS · ' + def.name, 2.2);
        this.events.emit('bossAppear', { floor: this.floor, name: def.name });
    }

    private initBoss(boss: Enemy, def: BossDef, twin: boolean): void {
        boss.boss = def.floor;
        boss.twin = twin;
        boss.hp = twin ? Math.ceil(def.hp / 2) : def.hp;
        boss.maxHp = boss.hp;
        boss.speed = 0; // bosses move themselves in updateBosses
        boss.radius = twin ? def.radius * 0.72 : def.radius;
        boss.contactDamage = def.contactDamage;
        boss.scoreValue = twin ? Math.round(def.score / 2) : def.score;
        boss.bossTimer = 2.5;
        boss.bossMode = 0;
        boss.bossAngle = Math.atan2(boss.y - this.core.y, boss.x - this.core.x);
        boss.frostArmor = def.behavior === 'frost';
    }

    private checkStageClear(): void {
        if (this.state !== 'RUNNING' || this.core.dead) {
            return;
        }
        if (this.stage === 'wave' && this.waveToSpawn === 0 && this.enemyManager.aliveCount === 0 && this.chain.length === 0) {
            this.wave++;
            this.stage = 'break';
            this.breakTimer = FLOORS.breakTime;
            if (this.wave > FLOORS.wavesPerFloor) {
                this.announce('BOSS 即将出现', 1.4);
            }
        }
    }

    private onBossDefeated(boss: Enemy): void {
        if (this.bosses.length > 0) {
            return;
        }
        this.bossesDefeated++;
        this.events.emit('bossDefeated', { floor: this.floor });
        // Clear remaining minions without counting them.
        for (const e of this.enemyManager.enemies) {
            if (e.alive && e.boss === 0) {
                e.alive = false;
            }
        }
        this.shockwaves.length = 0;
        if (this.floor >= FLOORS.count) {
            this.stage = 'cleared';
            this.victory = true;
            this.scoring.score += 500;
            this.finishRound();
            return;
        }
        this.stage = 'cleared';
        this.advanceAfterChoice = true;
        this.pendingChoices++;
        this.announce('第 ' + this.floor + ' 层 BOSS 击破', 1.6);
    }

    private startNextFloor(): void {
        this.floor++;
        this.wave = 1;
        this.stage = 'break';
        this.breakTimer = FLOORS.breakTime;
        this.announce('第 ' + this.floor + ' 层', 1.8);
    }

    /** Debug/test helper: jump straight to the boss fight of a floor. */
    debugStartBoss(floor: number): void {
        if (this.state !== 'RUNNING' && this.state !== 'CHOICE') {
            this.startRound();
        }
        this.choiceOffers = [];
        this.pendingChoices = 0;
        this.advanceAfterChoice = false;
        for (const e of this.enemyManager.enemies) {
            e.alive = false;
        }
        this.enemyManager.collectDead();
        this.floor = Math.max(1, Math.min(FLOORS.count, Math.floor(floor)));
        this.wave = FLOORS.wavesPerFloor + 1;
        this.setState('RUNNING');
        this.startBossFight();
    }

    private moveToward(e: Enemy, tx: number, ty: number, speed: number, dt: number): void {
        const dx = tx - e.x;
        const dy = ty - e.y;
        const d = Math.hypot(dx, dy);
        if (d < 0.001) {
            return;
        }
        const step = Math.min(d, speed * dt);
        e.x += (dx / d) * step;
        e.y += (dy / d) * step;
    }

    private updateBosses(dt: number): void {
        for (const b of this.enemyManager.enemies) {
            if (!b.alive || b.boss === 0) {
                continue;
            }
            if (b.intangible > 0) {
                b.intangible = Math.max(0, b.intangible - dt);
            }
            let slow = 1;
            if (b.stunTime > 0) {
                b.stunTime = Math.max(0, b.stunTime - dt);
                continue;
            }
            if (b.slowTime > 0) {
                b.slowTime = Math.max(0, b.slowTime - dt);
                slow = b.slowFactor;
            }
            const def = bossFor(b.boss);
            const dx = this.core.x - b.x;
            const dy = this.core.y - b.y;
            const dist = Math.hypot(dx, dy) || 1;
            const speed = def.speed * slow * (b.twin ? 1.35 : 1);
            b.bossTimer -= dt;
            const behavior = b.twin ? 'split' : def.behavior;
            switch (behavior) {
                case 'slam': {
                    // mode 0 walk, 1 wind-up (stopped), 2 slam dash
                    if (b.bossMode === 0) {
                        this.moveToward(b, this.core.x, this.core.y, speed, dt);
                        if (b.bossTimer <= 0) {
                            b.bossMode = 1;
                            b.bossTimer = 0.8;
                        }
                    } else if (b.bossMode === 1) {
                        if (b.bossTimer <= 0) {
                            b.bossMode = 2;
                            b.bossTimer = 0.7;
                        }
                    } else {
                        this.moveToward(b, this.core.x, this.core.y, speed * 7, dt);
                        if (b.bossTimer <= 0) {
                            b.bossMode = 0;
                            b.bossTimer = 3.2;
                        }
                    }
                    break;
                }
                case 'strafe': {
                    if (b.bossMode === 1) {
                        this.moveToward(b, this.core.x, this.core.y, speed * 5, dt);
                        if (b.bossTimer <= 0) {
                            b.bossMode = 0;
                            b.bossTimer = 2.2;
                        }
                        break;
                    }
                    // weave sideways while approaching
                    b.bossAngle += dt * 3.2;
                    const side = Math.cos(b.bossAngle) * speed * 1.6;
                    const ux = dx / dist;
                    const uy = dy / dist;
                    b.x += (ux * speed - uy * side) * dt;
                    b.y += (uy * speed + ux * side) * dt;
                    if (b.bossTimer <= 0) {
                        b.bossMode = 1;
                        b.bossTimer = 0.45;
                    }
                    break;
                }
                case 'brood': {
                    this.moveToward(b, this.core.x, this.core.y, speed, dt);
                    if (b.bossTimer <= 0) {
                        b.bossTimer = 3.6;
                        for (let i = 0; i < 2; i++) {
                            const a = this.random() * Math.PI * 2;
                            const child = this.enemyManager.spawn('BOMBER', b.x + Math.cos(a) * (b.radius + 20), b.y + Math.sin(a) * (b.radius + 20));
                            this.makeElite(child);
                        }
                    }
                    break;
                }
                case 'shield': {
                    this.moveToward(b, this.core.x, this.core.y, speed, dt);
                    b.shieldAngle += dt * 1.3;
                    break;
                }
                case 'summon': {
                    // Keep about 330 away from the core and circle around it.
                    const want = 330;
                    const radial = dist > want + 20 ? speed : dist < want - 20 ? -speed * 0.8 : 0;
                    const ux = dx / dist;
                    const uy = dy / dist;
                    b.bossAngle += dt;
                    const tangent = speed * 1.1 * (b.bossMode === 1 ? -1 : 1);
                    b.x += (ux * radial - uy * tangent) * dt;
                    b.y += (uy * radial + ux * tangent) * dt;
                    if (b.bossTimer <= 0) {
                        b.bossTimer = 3.2;
                        b.bossMode = b.bossMode === 1 ? 0 : 1;
                        for (let i = 0; i < 2; i++) {
                            const a = this.random() * Math.PI * 2;
                            const m = this.enemyManager.spawn(i === 0 ? 'NORMAL' : 'RUSHER', b.x + Math.cos(a) * (b.radius + 24), b.y + Math.sin(a) * (b.radius + 24));
                            this.makeElite(m);
                        }
                    }
                    break;
                }
                case 'split': {
                    this.moveToward(b, this.core.x, this.core.y, speed, dt);
                    break;
                }
                case 'blink': {
                    this.moveToward(b, this.core.x, this.core.y, speed * 0.6, dt);
                    if (b.bossTimer <= 0) {
                        b.bossTimer = 3.4;
                        const a = this.random() * Math.PI * 2;
                        const nd = Math.max(170, dist - 110);
                        b.x = this.core.x + Math.cos(a) * nd;
                        b.y = this.core.y + Math.sin(a) * nd;
                        b.intangible = 0.7;
                        for (const wave of this.shockwaves) {
                            wave.markHit(b.id);
                        }
                    }
                    break;
                }
                case 'frost': {
                    this.moveToward(b, this.core.x, this.core.y, speed, dt);
                    if (b.bossTimer <= 0) {
                        b.bossTimer = 5;
                        // Frost pulse: adds cooldown to the player.
                        this.cooldownLeft += 0.8;
                        this.frostPulseFlash = 0.6;
                        if (!b.frostArmor && b.hp < b.maxHp) {
                            b.frostArmor = true;
                        }
                    }
                    break;
                }
                case 'overload': {
                    const ratio = b.hp / b.maxHp;
                    const phase = ratio > 0.66 ? 0 : ratio > 0.33 ? 1 : 2;
                    if (phase !== b.bossMode && b.bossMode !== 3) {
                        b.bossMode = phase;
                        this.announce('过载之核 · 第 ' + (phase + 1) + ' 阶段', 1.4);
                    }
                    const ux = dx / dist;
                    const uy = dy / dist;
                    if (b.bossMode === 3) {
                        this.moveToward(b, this.core.x, this.core.y, speed * 6, dt);
                        if (b.bossTimer <= 0) {
                            b.bossMode = phase;
                            b.bossTimer = 2.4;
                        }
                        break;
                    }
                    if (phase === 0) {
                        const want = 340;
                        const radial = dist > want + 20 ? speed : dist < want - 20 ? -speed : 0;
                        b.bossAngle += dt * 0.8;
                        const tangent = speed * 1.4;
                        b.x += (ux * radial - uy * tangent) * dt;
                        b.y += (uy * radial + ux * tangent) * dt;
                    } else if (phase === 1) {
                        b.bossAngle += dt * 2;
                        const side = Math.sin(b.bossAngle) * speed * 1.5;
                        b.x += (ux * speed * 0.8 - uy * side) * dt;
                        b.y += (uy * speed * 0.8 + ux * side) * dt;
                    } else {
                        this.moveToward(b, this.core.x, this.core.y, speed * 0.5, dt);
                    }
                    if (b.bossTimer <= 0) {
                        if (phase === 0) {
                            b.bossTimer = 3.5;
                            for (let i = 0; i < 2; i++) {
                                const a = this.random() * Math.PI * 2;
                                this.makeElite(this.enemyManager.spawn('NORMAL', b.x + Math.cos(a) * 80, b.y + Math.sin(a) * 80));
                            }
                        } else if (phase === 1) {
                            b.bossMode = 3;
                            b.bossTimer = 0.6;
                        } else {
                            b.bossTimer = 2.6;
                            const a = this.random() * Math.PI * 2;
                            const nd = 150 + this.random() * 120;
                            b.x = this.core.x + Math.cos(a) * nd;
                            b.y = this.core.y + Math.sin(a) * nd;
                            for (let i = 0; i < 3; i++) {
                                const aa = a + (i - 1) * 0.9 + Math.PI;
                                this.makeElite(this.enemyManager.spawn('BOMBER', b.x + Math.cos(aa) * 80, b.y + Math.sin(aa) * 80));
                            }
                        }
                    }
                    break;
                }
            }
        }
    }

    /** Returns damage after boss defenses. */
    private bossDamageFilter(enemy: Enemy, amount: number, source: DamageSource, fullCharge: boolean): number {
        if (enemy.boss === 0) {
            return amount;
        }
        if (enemy.intangible > 0) {
            return 0;
        }
        if (enemy.boss === 4 && source === 'shockwave') {
            // Shield faces shieldAngle; blocks hits coming from that side.
            const hitAngle = Math.atan2(this.core.y - enemy.y, this.core.x - enemy.x);
            let diff = Math.abs(((hitAngle - enemy.shieldAngle + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
            if (diff < Math.PI / 3) {
                return 0;
            }
            void diff;
        }
        if (enemy.boss === 8 && enemy.frostArmor) {
            if (source === 'shockwave' && fullCharge) {
                enemy.frostArmor = false;
                return amount;
            }
            return Math.floor(amount / 2);
        }
        return amount;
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
            coinMultiplier: Math.pow(1.3, this.items.count('bounty_core')),
            victory: this.victory,
            floorReached: this.floor,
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

    private fireShockwave(radius: number, charge: number, echo: boolean): Shockwave {
        const wave = new Shockwave(radius, charge, GameConfig.shockwave.baseDamage);
        wave.echo = echo;
        wave.lingerTime = this.items.has('lingering_field') ? 0.6 : 0;
        wave.returns = this.skin === 'gold';
        this.shockwaves.push(wave);
        return wave;
    }

    private onReleaseEffects(charge: number, radius: number): void {
        if (this.items.has('nova')) {
            this.damageArea(this.core.x, this.core.y, 100, 1);
        }
        if (charge < 0.35 && this.items.has('light_burst')) {
            this.chain.push({ kind: 'explosion', x: this.core.x, y: this.core.y, radius: 130, damage: 1 });
        }
        if (this.items.has('double_wave')) {
            this.pendingEchoes.push({ time: 0.28, radius: radius * 0.7, charge, damage: 1 });
        }
    }

    private damageArea(x: number, y: number, radius: number, damage: number): void {
        for (const e of this.enemyManager.enemies.slice()) {
            if (e.alive && CollisionManager.inExplosion(e, x, y, radius)) {
                this.damageEnemy(e, damage, 'effect');
            }
        }
    }

    private updateShockwaves(dt: number): void {
        for (const echo of this.pendingEchoes) {
            echo.time -= dt;
        }
        const ready = this.pendingEchoes.filter((e) => e.time <= 0);
        this.pendingEchoes = this.pendingEchoes.filter((e) => e.time > 0);
        for (const e of ready) {
            this.fireShockwave(e.radius, e.charge, true);
        }

        for (const wave of this.shockwaves) {
            if (!wave.active) {
                continue;
            }
            wave.update(dt);
            const outwardDone = wave.consumeOutwardEnd();
            for (const enemy of this.enemyManager.enemies) {
                if (!enemy.alive) {
                    continue;
                }
                const dist = CollisionManager.distance(enemy.x, enemy.y, this.core.x, this.core.y);
                if (wave.returning) {
                    // Gold skin: the ring shrinks back and hits again when it passes an enemy.
                    if (wave.hasReturnHit(enemy.id)) {
                        continue;
                    }
                    if (dist - enemy.radius <= wave.radius && dist + enemy.radius >= wave.radius - 40) {
                        wave.markReturnHit(enemy.id);
                        this.onShockwaveHit(enemy, wave, dist);
                    }
                    continue;
                }
                if (wave.hasHit(enemy.id)) {
                    continue;
                }
                if (!CollisionManager.shockwaveCanReach(enemy, this.core.x, this.core.y, wave.maxRadius)) {
                    continue;
                }
                if (CollisionManager.shockwaveReached(enemy, this.core.x, this.core.y, wave.radius)) {
                    wave.markHit(enemy.id);
                    this.onShockwaveHit(enemy, wave, dist);
                }
            }
            if (this.skin === 'blackhole' && wave.expanding) {
                // Black hole skin: the expanding ring drags enemies inward.
                for (const enemy of this.enemyManager.enemies) {
                    if (!enemy.alive) {
                        continue;
                    }
                    const dx = enemy.x - this.core.x;
                    const dy = enemy.y - this.core.y;
                    const dist = Math.hypot(dx, dy);
                    if (dist > this.core.radius + 4 && dist <= wave.radius + 60) {
                        const pull = Math.min(dist - this.core.radius - 2, 90 * dt);
                        enemy.x -= (dx / dist) * pull;
                        enemy.y -= (dy / dist) * pull;
                    }
                }
            }
            if (outwardDone && this.items.has('gravity_residue')) {
                for (const enemy of this.enemyManager.enemies) {
                    if (!enemy.alive) {
                        continue;
                    }
                    const dx = enemy.x - this.core.x;
                    const dy = enemy.y - this.core.y;
                    const dist = Math.hypot(dx, dy) || 1;
                    if (dist - enemy.radius <= wave.maxRadius) {
                        const pull = Math.min(50, Math.max(0, dist - this.core.radius - enemy.radius));
                        enemy.x -= (dx / dist) * pull;
                        enemy.y -= (dy / dist) * pull;
                    }
                }
            }
        }
        for (let i = this.shockwaves.length - 1; i >= 0; i--) {
            if (!this.shockwaves[i].active) {
                this.shockwaves.splice(i, 1);
            }
        }
    }

    private onShockwaveHit(enemy: Enemy, wave: Shockwave, dist: number): void {
        const it = this.items;
        let damage = wave.damage + it.count('sharp');
        if (wave.charge >= 1) {
            damage += 2 * it.count('charged_heavy');
        }
        if (enemy.type === 'ARMORED') {
            damage += it.count('armor_break');
        }
        if (enemy.type === 'RUSHER') {
            damage += it.count('rusher_hunter');
        }
        if (dist <= 150) {
            damage += it.count('close_blast');
        }
        if (dist >= 300) {
            damage += it.count('far_blast');
        }
        if (this.core.hp === 1) {
            damage += 2 * it.count('last_stand');
        }
        if (this.combo.count >= 10) {
            damage += it.count('combo_power');
        }
        if (it.has('opening_edge') && this.shotsFired <= 3 && !wave.echo) {
            damage += 1;
        }
        const critChance = Math.min(0.6, 0.2 * it.count('crit'));
        if (critChance > 0 && this.random() < critChance) {
            damage *= 2;
        }
        if (enemy.marked) {
            damage += 1;
            enemy.marked = false;
        }
        if (it.has('executioner') && enemy.hp <= 1) {
            damage = Math.max(damage, enemy.hp);
        }
        const hpBefore = enemy.hp;
        this.damageEnemy(enemy, damage, 'shockwave', wave.charge >= 1);

        if (this.skin === 'plasma') {
            this.arcToNearest(enemy);
        }
        if (!enemy.alive) {
            return;
        }
        // Survived the hit.
        if (it.has('frost_round')) {
            enemy.slowTime = 1.5;
            enemy.slowFactor = 0.6;
        }
        if (this.skin === 'frost') {
            enemy.slowTime = Math.max(enemy.slowTime, 2.5);
            enemy.slowFactor = Math.min(enemy.slowFactor, 0.45);
        }
        if (it.has('shock_knockback')) {
            this.pushEnemy(enemy, 60 * it.count('shock_knockback'));
        }
        if (this.skin === 'rainbow') {
            this.pushEnemy(enemy, 70);
        }
        if (it.has('death_mark')) {
            enemy.marked = true;
        }
        if (it.has('static_field') && this.random() < 0.15) {
            enemy.stunTime = 0.8;
        }
        if (this.skin === 'lava' && hpBefore > 0) {
            enemy.burnTime = 0.7;
        }
    }

    private pushEnemy(enemy: Enemy, amount: number): void {
        const dx = enemy.x - this.core.x;
        const dy = enemy.y - this.core.y;
        const dist = Math.hypot(dx, dy) || 1;
        enemy.x += (dx / dist) * amount;
        enemy.y += (dy / dist) * amount;
    }

    /** Plasma skin: an arc jumps from the hit enemy to the nearest other enemy. */
    private arcToNearest(from: Enemy): void {
        let best: Enemy | null = null;
        let bestDist = 180;
        for (const e of this.enemyManager.enemies) {
            if (!e.alive || e === from) {
                continue;
            }
            const d = Math.hypot(e.x - from.x, e.y - from.y);
            if (d < bestDist) {
                bestDist = d;
                best = e;
            }
        }
        if (best) {
            this.arcs.push({ x1: from.x, y1: from.y, x2: best.x, y2: best.y, age: 0, life: 0.18 });
            this.damageEnemy(best, 1, 'effect');
        }
    }

    private checkCoreContacts(): void {
        for (const enemy of this.enemyManager.enemies) {
            if (!enemy.alive) {
                continue;
            }
            if (CollisionManager.touchesCore(enemy, this.core.x, this.core.y, this.core.radius)) {
                enemy.alive = false;
                if (enemy.boss > 0) {
                }
                if (this.items.has('contact_counter')) {
                    this.chain.push({ kind: 'explosion', x: this.core.x, y: this.core.y, radius: 140, damage: 1 });
                }
                if (this.shields > 0) {
                    this.shields--;
                    this.events.emit('coreHit', { hp: this.core.hp, enemyType: enemy.type });
                    continue;
                }
                this.core.takeDamage(enemy.contactDamage);
                if (this.core.dead && this.items.has('emergency_restart') && !this.restartUsed) {
                    this.restartUsed = true;
                    this.core.hp = 1;
                }
                if (this.items.has('hurt_recharge')) {
                    this.cooldownLeft = 0;
                }
                this.addShake(GameConfig.feedback.shakeCoreHit);
                this.events.emit('coreHit', { hp: this.core.hp, enemyType: enemy.type });
                if (this.core.dead) {
                    return;
                }
                if (enemy.boss > 0) {
                    this.onBossDefeated(enemy);
                }
            }
        }
    }

    private damageEnemy(enemy: Enemy, amount: number, source: DamageSource, fullCharge = false): void {
        if (!enemy.alive || amount <= 0) {
            return;
        }
        amount = this.bossDamageFilter(enemy, amount, source, fullCharge);
        if (amount <= 0) {
            enemy.hitFlash = GameConfig.feedback.hitFlashTime * 0.5;
            return;
        }
        enemy.hp -= amount;
        enemy.hitFlash = GameConfig.feedback.hitFlashTime;
        this.events.emit('enemyHit', { enemy, source, damage: amount });
        if (enemy.boss === 6 && !enemy.twin && enemy.hp > 0 && enemy.hp <= enemy.maxHp / 2 && !enemy.splitDone) {
            enemy.splitDone = true;
            enemy.twin = true;
            enemy.radius *= 0.72;
            enemy.maxHp = enemy.hp;
            const twin = this.enemyManager.spawn('NORMAL', enemy.x + 70, enemy.y);
            this.initBoss(twin, bossFor(6), true);
            twin.hp = enemy.hp;
            twin.maxHp = enemy.hp;
            enemy.x -= 70;
            this.announce('双子魔像 分裂！', 1.4);
        }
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
                source,
                boss: enemy.boss > 0,
            });
            const label = this.combo.addKill();
            if (this.items.has('combo_extend')) {
                this.combo.timeLeft += 0.8 * this.items.count('combo_extend');
            }
            let points = enemy.boss > 0 || enemy.elite ? this.scoring.addFixed(enemy.scoreValue, this.combo.multiplier) : this.scoring.addKill(enemy.type, source === 'explosion', this.combo.multiplier);
            const extraScore = Math.round(points * 0.25 * this.items.count('score_boost')) + (source === 'explosion' ? 8 * this.items.count('chain_bounty') : 0);
            if (extraScore > 0) {
                this.scoring.score += extraScore;
                points += extraScore;
            }
            this.onKillEffects(enemy, source);
            if (enemy.boss > 0) {
                if (enemy.boss === 3) {
                    this.chain.push({ kind: 'explosion', x: enemy.x, y: enemy.y, radius: 200, damage: 2 });
                }
                this.onBossDefeated(enemy);
            }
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
            if (event.kind === 'death' && event.boss) {
                // Boss deaths do not split or explode like armored/bomber enemies.
            } else if (event.kind === 'death') {
                if (event.type === 'BOMBER') {
                    let radius = GameConfig.explosion.chainRadius + 40 * this.items.count('blast_radius');
                    if (this.items.has('bomber_expert') && event.source === 'shockwave') {
                        radius *= 2;
                    }
                    this.chain.push({
                        kind: 'explosion',
                        x: event.x,
                        y: event.y,
                        radius,
                        damage: GameConfig.explosion.damage + this.items.count('blast_core'),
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
                const fragile = this.items.has('split_fragile');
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
                    if (fragile) {
                        this.pendingEchoDamage.push(child);
                    }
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

    private onKillEffects(enemy: Enemy, source: DamageSource): void {
        const it = this.items;
        this.killsThisRun++;
        if (it.has('kill_refund')) {
            this.cooldownLeft = Math.max(0, this.cooldownLeft - 0.06 * it.count('kill_refund'));
        }
        if (it.has('periodic_repair') && this.killsThisRun % 25 === 0 && this.core.hp < this.core.maxHp) {
            this.core.hp++;
        }
        if (it.has('death_echo')) {
            let best: Enemy | null = null;
            let bestDist = Infinity;
            for (const e of this.enemyManager.enemies) {
                if (!e.alive || e === enemy) {
                    continue;
                }
                const d = Math.hypot(e.x - enemy.x, e.y - enemy.y);
                if (d < bestDist) {
                    bestDist = d;
                    best = e;
                }
            }
            if (best) {
                this.pendingEchoDamage.push(best);
            }
        }
        if (it.has('magnet_pull')) {
            for (const e of this.enemyManager.enemies) {
                if (!e.alive || e === enemy) {
                    continue;
                }
                const dx = enemy.x - e.x;
                const dy = enemy.y - e.y;
                const d = Math.hypot(dx, dy);
                if (d > 0.001 && d <= 120) {
                    const pull = Math.min(40, d);
                    e.x += (dx / d) * pull;
                    e.y += (dy / d) * pull;
                }
            }
        }
        const martyrChance = Math.min(0.75, 0.25 * it.count('martyr'));
        if (martyrChance > 0 && (source !== 'explosion' || it.has('chain_kindling')) && this.random() < martyrChance) {
            this.chain.push({
                kind: 'explosion',
                x: enemy.x,
                y: enemy.y,
                radius: 90 + 40 * this.items.count('blast_radius'),
                damage: 1 + this.items.count('blast_core'),
            });
        }
        if (this.skin === 'venom' && source === 'shockwave') {
            if (this.poisonPools.length < 24) {
                this.poisonPools.push({ x: enemy.x, y: enemy.y, radius: 70, age: 0, life: 2.5, tick: 0.6 });
            }
        }
    }

    private pendingEchoDamage: Enemy[] = [];

    private applyEchoDamage(): void {
        const list = this.pendingEchoDamage;
        this.pendingEchoDamage = [];
        for (const e of list) {
            if (e.alive) {
                this.damageEnemy(e, 1, 'effect');
            }
        }
    }

    private updateRunEffects(dt: number): void {
        // Burns (lava skin).
        for (const e of this.enemyManager.enemies) {
            if (e.alive && e.burnTime > 0) {
                e.burnTime -= dt;
                if (e.burnTime <= 0) {
                    e.burnTime = 0;
                    this.damageEnemy(e, 1, 'effect');
                }
            }
        }
        // Poison pools (venom skin).
        for (let i = this.poisonPools.length - 1; i >= 0; i--) {
            const pool = this.poisonPools[i];
            pool.age += dt;
            pool.tick -= dt;
            if (pool.tick <= 0) {
                pool.tick += 0.6;
                this.damageArea(pool.x, pool.y, pool.radius, 1);
            }
            if (pool.age >= pool.life) {
                this.poisonPools.splice(i, 1);
            }
        }
        for (let i = this.arcs.length - 1; i >= 0; i--) {
            this.arcs[i].age += dt;
            if (this.arcs[i].age >= this.arcs[i].life) {
                this.arcs.splice(i, 1);
            }
        }
        // Orbital mine.
        const mines = this.items.count('orbital_mine');
        if (mines > 0) {
            this.orbitalTimer += dt;
            const interval = 6 / mines;
            if (this.orbitalTimer >= interval) {
                this.orbitalTimer -= interval;
                let best: Enemy | null = null;
                let bestDist = Infinity;
                for (const e of this.enemyManager.enemies) {
                    if (!e.alive) {
                        continue;
                    }
                    const d = Math.hypot(e.x - this.core.x, e.y - this.core.y);
                    if (d < bestDist) {
                        bestDist = d;
                        best = e;
                    }
                }
                if (best) {
                    this.damageEnemy(best, 1, 'effect');
                }
            }
        }
    }

    private maybeOfferChoice(): void {
        if (this.pendingChoices <= 0 || this.state !== 'RUNNING' || this.core.dead) {
            return;
        }
        const offers = this.items.offer(this.random);
        if (offers.length === 0) {
            this.pendingChoices = 0;
            if (this.advanceAfterChoice) {
                this.advanceAfterChoice = false;
                this.startNextFloor();
            }
            return;
        }
        this.pendingChoices--;
        this.choiceOffers = offers;
        this.cancelCharge();
        this.setState('CHOICE');
        this.events.emit('choiceOffer', { items: offers });
    }

    /** Player picks one of the offered items. */
    chooseItem(index: number): boolean {
        if (this.state !== 'CHOICE') {
            return false;
        }
        const def = this.choiceOffers[index];
        if (!def) {
            return false;
        }
        this.items.add(def.id);
        this.applyInstantItem(def.id);
        this.choiceOffers = [];
        this.events.emit('itemPicked', { item: def, count: this.items.count(def.id) });
        this.setState('RUNNING');
        if (this.advanceAfterChoice) {
            this.advanceAfterChoice = false;
            this.startNextFloor();
        }
        return true;
    }

    private applyInstantItem(id: ItemId): void {
        if (id === 'energy_shield') {
            this.shields++;
        } else if (id === 'core_repair') {
            this.core.maxHpBonus = (this.core.maxHpBonus || 0) + 1;
            this.core.hp = Math.min(this.core.maxHp, this.core.hp + 1);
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
