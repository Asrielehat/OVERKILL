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
import { HIDDEN, WAVES, hiddenSpawnInterval, hiddenTimeLimit, isHiddenCheckpoint, paceChance, waveCount, waveSpawnInterval, waveSpeedMultiplier, waveWeights } from './Waves';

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
    waveStart: { wave: number };
    waveCleared: { wave: number };
    hiddenRoomStart: { wave: number };
    hiddenRoomEnd: { wave: number };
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
    /** Wave the run reached when it ended. */
    waveReached: number;
    /** Waves fully cleared before the run ended. */
    wavesCleared: number;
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

    // Endless wave progression (no bosses, no floors).
    /** Current wave, 1-based. */
    wave = 1;
    /** Waves fully cleared this run. */
    wavesCleared = 0;
    stage: 'break' | 'wave' | 'hidden' = 'break';
    /** Hidden room: seconds of spawning left. */
    hiddenTimeLeft = 0;
    private hiddenSpawnTimer = 0;
    /** Wave whose checkpoint opened the current hidden room. */
    hiddenFromWave = 0;
    /** Set when a checkpoint is passed in time; the room opens after any pending item choice. */
    private hiddenPending = false;
    /** Hidden rooms entered this run. */
    hiddenRoomsEntered = 0;
    /** Hidden rooms survived (finished while the core was alive) this run. */
    hiddenRoomsCleared = 0;
    private breakTimer = 0;
    private waveToSpawn = 0;
    private waveSpawnTimer = 0;
    /** Banner text for wave announcements. */
    banner = '';
    bannerTime = 0;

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
        this.wave = 1;
        this.wavesCleared = 0;
        this.stage = 'break';
        this.breakTimer = WAVES.breakTime;
        this.hiddenTimeLeft = 0;
        this.hiddenSpawnTimer = 0;
        this.hiddenFromWave = 0;
        this.hiddenPending = false;
        this.hiddenRoomsEntered = 0;
        this.hiddenRoomsCleared = 0;
        this.waveToSpawn = 0;
        this.waveSpawnTimer = 0;
        this.banner = '第 1 波';
        this.bannerTime = 1.8;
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

        this.updateWaveDirector(dt);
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
        this.enemyManager.move(dt, this.core.x, this.core.y, diff.speedMultiplier * waveSpeedMultiplier(this.wave));
        this.updateRunEffects(dt);
        this.checkCoreContacts();

        this.updateShockwaves(dt);
        this.resolveChain();
        this.applyEchoDamage();
        this.resolveChain();
        this.enemyManager.collectDead();
        this.checkStageClear();
        this.maybeOfferChoice();

        if (this.core.dead) {
            this.finishRound();
        }
    }

    // ---------------- Wave director ----------------

    private announce(text: string, time = 1.8): void {
        this.banner = text;
        this.bannerTime = time;
    }

    /** Short HUD label, e.g. "第 3 波". */
    get stageLabel(): string {
        if (this.stage === 'hidden') {
            return '隐藏房 · 剩余 ' + Math.ceil(this.hiddenTimeLeft) + ' 秒';
        }
        return '第 ' + this.wave + ' 波';
    }

    get inHiddenRoom(): boolean {
        return this.stage === 'hidden';
    }

    /** Enemies still to spawn in the current wave. */
    get enemiesLeftToSpawn(): number {
        return this.waveToSpawn;
    }

    private updateWaveDirector(dt: number): void {
        if (this.bannerTime > 0) {
            this.bannerTime = Math.max(0, this.bannerTime - dt);
        }
        if (this.stage === 'hidden') {
            this.hiddenTimeLeft = Math.max(0, this.hiddenTimeLeft - dt);
            if (this.hiddenTimeLeft <= 0) {
                this.endHiddenRoom();
            }
            return;
        }
        if (this.stage !== 'break') {
            return;
        }
        if (this.hiddenPending) {
            this.startHiddenRoom();
            return;
        }
        this.breakTimer -= dt;
        if (this.breakTimer > 0) {
            return;
        }
        this.stage = 'wave';
        this.waveToSpawn = waveCount(this.wave);
        this.waveSpawnTimer = 0.2;
        this.announce('第 ' + this.wave + ' 波', 1.4);
        this.events.emit('waveStart', { wave: this.wave });
    }

    private updateStageSpawning(dt: number): void {
        if (this.stage === 'hidden') {
            this.updateHiddenSpawning(dt);
            return;
        }
        if (this.stage !== 'wave' || this.waveToSpawn <= 0) {
            return;
        }
        const sparse = Math.pow(1.15, this.items.count('sparse_assault'));
        const interval = waveSpawnInterval(this.wave) * sparse;
        this.waveSpawnTimer -= dt;
        let guard = 0;
        while (this.waveSpawnTimer <= 0 && this.waveToSpawn > 0 && guard < 4) {
            guard++;
            this.waveSpawnTimer += interval;
            const spawned = this.enemyManager.spawnAtEdge(this.halfWidth, this.halfHeight, waveWeights(this.wave));
            this.assignWavePace(spawned);
            this.waveToSpawn--;
        }
        if (this.waveSpawnTimer <= 0) {
            this.waveSpawnTimer = interval;
        }
    }

    /** Mixed paces inside a wave: some enemies surge, some creep and then burst. */
    private assignWavePace(enemy: Enemy): void {
        if (enemy.type === 'DASHER') {
            this.enemyManager.assignPace(enemy, 2);
            return;
        }
        if (this.random() < paceChance(this.wave)) {
            this.enemyManager.assignPace(enemy, this.random() < 0.5 ? 1 : 2);
        } else {
            this.enemyManager.assignPace(enemy, 0);
        }
    }

    /** A wave is cleared when all its enemies have spawned and none are alive. */
    private checkStageClear(): void {
        if (this.state !== 'RUNNING' || this.core.dead) {
            return;
        }
        if (this.stage === 'wave' && this.waveToSpawn === 0 && this.enemyManager.aliveCount === 0 && this.chain.length === 0) {
            const cleared = this.wave;
            this.wavesCleared++;
            this.events.emit('waveCleared', { wave: cleared });
            this.wave++;
            this.stage = 'break';
            this.breakTimer = WAVES.breakTime;
            if (isHiddenCheckpoint(cleared) && this.survivalTime <= hiddenTimeLimit(cleared)) {
                this.hiddenPending = true;
            }
            if (this.wavesCleared % WAVES.choiceEvery === 0) {
                this.pendingChoices++;
                this.announce('第 ' + cleared + ' 波通过 · 选择道具', 1.2);
            } else {
                this.announce('第 ' + cleared + ' 波通过', 1.0);
            }
        }
    }

    private startHiddenRoom(): void {
        this.hiddenPending = false;
        this.hiddenFromWave = this.wavesCleared;
        this.stage = 'hidden';
        this.hiddenTimeLeft = HIDDEN.duration;
        this.hiddenSpawnTimer = 0.3;
        this.hiddenRoomsEntered++;
        this.announce('隐藏房开启！', 2.0);
        this.events.emit('hiddenRoomStart', { wave: this.hiddenFromWave });
    }

    /** Continuous, faster spawns while the hidden room timer runs. No enemy count limit. */
    private updateHiddenSpawning(dt: number): void {
        if (this.hiddenTimeLeft <= 0) {
            return;
        }
        const sparse = Math.pow(1.15, this.items.count('sparse_assault'));
        const interval = hiddenSpawnInterval(this.hiddenFromWave) * sparse;
        this.hiddenSpawnTimer -= dt;
        let guard = 0;
        while (this.hiddenSpawnTimer <= 0 && guard < 4) {
            guard++;
            this.hiddenSpawnTimer += interval;
            const spawned = this.enemyManager.spawnAtEdge(this.halfWidth, this.halfHeight, waveWeights(this.hiddenFromWave));
            this.assignWavePace(spawned);
        }
        if (this.hiddenSpawnTimer <= 0) {
            this.hiddenSpawnTimer = interval;
        }
    }

    /** The room ends: remaining enemies stay, the player gets one bonus item choice, then normal waves continue. */
    private endHiddenRoom(): void {
        this.hiddenRoomsCleared++;
        this.pendingChoices++;
        this.stage = 'break';
        this.breakTimer = WAVES.breakTime;
        this.announce('隐藏房结束 · 奖励道具选择', 1.8);
        this.events.emit('hiddenRoomEnd', { wave: this.hiddenFromWave });
    }

    /** Debug/test helper: open the hidden room as if the checkpoint after cleared wave was passed in time. */
    debugStartHiddenRoom(clearedWave = 6): void {
        if (this.state !== 'RUNNING' && this.state !== 'CHOICE') {
            this.startRound();
        }
        this.choiceOffers = [];
        this.pendingChoices = 0;
        for (const e of this.enemyManager.enemies) {
            e.alive = false;
        }
        this.enemyManager.collectDead();
        const c = Math.max(HIDDEN.every, Math.floor(clearedWave / HIDDEN.every) * HIDDEN.every);
        this.wavesCleared = c;
        this.wave = c + 1;
        this.waveToSpawn = 0;
        this.setState('RUNNING');
        this.startHiddenRoom();
    }

    /** Debug/test helper: jump to the start of a wave. */
    debugStartWave(wave: number): void {
        if (this.state !== 'RUNNING' && this.state !== 'CHOICE') {
            this.startRound();
        }
        this.choiceOffers = [];
        this.pendingChoices = 0;
        for (const e of this.enemyManager.enemies) {
            e.alive = false;
        }
        this.enemyManager.collectDead();
        this.wave = Math.max(1, Math.floor(wave));
        this.wavesCleared = this.wave - 1;
        this.stage = 'break';
        this.breakTimer = 0.05;
        this.waveToSpawn = 0;
        this.setState('RUNNING');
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
            waveReached: this.wave,
            wavesCleared: this.wavesCleared,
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
        this.damageEnemy(enemy, damage, 'shockwave');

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
                source,
            });
            const label = this.combo.addKill();
            if (this.items.has('combo_extend')) {
                this.combo.timeLeft += 0.8 * this.items.count('combo_extend');
            }
            let points = this.scoring.addKill(enemy.type, source === 'explosion', this.combo.multiplier);
            const extraScore = Math.round(points * 0.25 * this.items.count('score_boost')) + (source === 'explosion' ? 8 * this.items.count('chain_bounty') : 0);
            if (extraScore > 0) {
                this.scoring.score += extraScore;
                points += extraScore;
            }
            this.onKillEffects(enemy, source);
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
        const martyrChance = Math.min(0.2, 0.1 * it.count('martyr'));
        if (martyrChance > 0 && (source !== 'explosion' || it.has('chain_kindling')) && this.random() < martyrChance) {
            this.chain.push({
                kind: 'explosion',
                x: enemy.x,
                y: enemy.y,
                radius: 60 + 40 * this.items.count('blast_radius'),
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
        case 'DASHER': return '#7CFF6B';
        case 'WEAVER': return '#4FD1FF';
        case 'BRUTE': return '#FF8A3D';
        default: return GameConfig.colors.danger;
    }
}
