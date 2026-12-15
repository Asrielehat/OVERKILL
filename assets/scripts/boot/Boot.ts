import {
    _decorator,
    Color,
    Component,
    EventTouch,
    Game,
    Graphics,
    HorizontalTextAlignment,
    Input,
    Label,
    Node,
    UITransform,
    Vec3,
    VerticalTextAlignment,
    game,
    input,
    sys,
    view,
} from 'cc';
import { EnemyType, GameConfig } from '../core/GameConfig';
import { GameSimulation } from '../gameplay/GameSimulation';
import { ComboSystem } from '../gameplay/ComboSystem';
import { ToneSynth } from '../systems/ToneSynth';
import { ButtonId, Screens, skinCardRect, choiceCardRect } from '../ui/Screens';
import { SaveSystem } from '../systems/SaveSystem';
import { KeyValueStorage, SafeStorage } from '../platform/Storage';
import { SKINS, SkinDef, SkinSystem } from '../systems/SkinSystem';
import { CoinSystem } from '../systems/CoinSystem';
import { ChargeVisuals } from '../ui/ChargeVisuals';
import { bossFor } from '../gameplay/Bosses';
import { Enemy } from '../gameplay/Enemy';

const { ccclass } = _decorator;

function hex(value: string, alpha = 255): Color {
    const n = parseInt(value.slice(1), 16);
    return new Color((n >> 16) & 255, (n >> 8) & 255, n & 255, alpha);
}

const C = GameConfig.colors;
const BACKGROUND = hex(C.background);
const ENERGY = hex(C.energy);
const DANGER = hex(C.danger);
const TEXT = hex(C.text);
const COMBO = hex(C.combo);
const WHITE = new Color(255, 255, 255, 255);

const ENEMY_COLORS: Record<EnemyType, Color> = {
    NORMAL: DANGER,
    ARMORED: hex(C.armored),
    BOMBER: hex(C.bomber),
    RUSHER: DANGER,
};

/**
 * Cocos view for stages 1-2. Rules live in gameplay/GameSimulation.ts.
 * Control: press and hold to charge, release to fire. Buttons use the shared
 * layout in ui/Screens.ts. Attached to the Boot node in Main.scene.
 */
@ccclass('Boot')
export class Boot extends Component {
    private readonly sim = new GameSimulation();
    private readonly screens = new Screens();
    private readonly audio = new ToneSynth();
    private background!: Graphics;
    private world!: Graphics;
    private overlay!: Graphics;
    private labels = new Map<string, Label>();
    private time = 0;
    private drawnWidth = 0;
    private drawnHeight = 0;
    private halfHeight = GameConfig.design.height / 2;
    private pointerTarget: ButtonId | 'play' | null = null;
    private activeTouchId: number | null = null;
    private comboText = '';
    private comboTextTime = 0;
    private phaseText = '';
    private phaseTextTime = 0;
    private readonly save: SaveSystem = Boot.createSave();
    private skinNotice = '';
    private lastCoinsEarned = 0;
    private rewardRecorded = false;

    private static createSave(): SaveSystem {
        let inner: KeyValueStorage | null = null;
        try {
            inner = sys.localStorage as unknown as KeyValueStorage;
        } catch {
            inner = null;
        }
        return new SaveSystem(new SafeStorage(inner));
    }

    onLoad(): void {
        const ui = this.getComponent(UITransform);
        if (!ui) {
            throw new Error('Boot requires a UITransform sized to the design resolution.');
        }
        this.background = this.makeLayer('Background');
        this.world = this.makeLayer('World');
        this.overlay = this.makeLayer('Overlay');
        this.refreshBounds();
        this.sim.bestScore = this.save.data.bestScore;
        this.audio.enabled = this.save.data.soundEnabled;
        this.bindSounds();
        console.log('[OVERKILL] stage 2 ready ' + this.drawnWidth + 'x' + this.drawnHeight);
    }

    onEnable(): void {
        input.on(Input.EventType.TOUCH_START, this.onPress, this);
        input.on(Input.EventType.TOUCH_END, this.onRelease, this);
        input.on(Input.EventType.TOUCH_CANCEL, this.onCancel, this);
        game.on(Game.EVENT_HIDE, this.onHide, this);
    }

    onDisable(): void {
        input.off(Input.EventType.TOUCH_START, this.onPress, this);
        input.off(Input.EventType.TOUCH_END, this.onRelease, this);
        input.off(Input.EventType.TOUCH_CANCEL, this.onCancel, this);
        game.off(Game.EVENT_HIDE, this.onHide, this);
    }

    update(dt: number): void {
        this.time += dt;
        this.refreshBounds();
        this.sim.update(dt);
        if (this.comboTextTime > 0) this.comboTextTime -= dt;
        if (this.phaseTextTime > 0) this.phaseTextTime -= dt;
        this.draw();
        this.updateLabels();
    }

    private bindSounds(): void {
        const e = this.sim.events;
        e.on('chargeStart', () => this.audio.play('charge'));
        e.on('shockwave', (p) => this.audio.play('fire', 0.8 + p.charge * 0.5));
        e.on('enemyKilled', (p) => this.audio.play(p.type === 'ARMORED' ? 'armor' : 'kill'));
        e.on('explosion', () => this.audio.play('explosion'));
        e.on('comboThreshold', (p) => this.audio.play('combo', 1 + p.combo / 50));
        e.on('coreHit', () => this.audio.play('hurt'));
        e.on('gameOver', () => {
            this.audio.play('gameover');
            const sim = this.sim;
            if (!this.rewardRecorded && sim.lastResult) {
                this.rewardRecorded = true;
                const rec = this.save.recordRound(sim.lastResult.score, sim.lastResult.survivalTime, sim.lastResult.coinMultiplier);
                this.lastCoinsEarned = rec.coinsEarned;
                sim.bestScore = this.save.data.bestScore;
                sim.lastResult.bestScore = this.save.data.bestScore;
                sim.lastResult.isNewBest = rec.isNewBest;
            }
        });
        e.on('comboThreshold', (p) => {
            this.comboText = p.label;
            this.comboTextTime = GameConfig.feedback.comboTextTime;
        });
        e.on('phaseChange', (p) => {
            if (p.name) {
                this.phaseText = p.name;
                this.phaseTextTime = 1.6;
            }
        });
    }

    private onHide(): void {
        this.pointerTarget = null;
        this.activeTouchId = null;
        this.sim.onBackground();
    }

    private toLocal(event: EventTouch): { x: number; y: number } {
        const ui = event.getUILocation();
        const transform = this.node.getComponent(UITransform);
        if (!transform) {
            return { x: 0, y: 0 };
        }
        const p = transform.convertToNodeSpaceAR(new Vec3(ui.x, ui.y, 0));
        return { x: p.x, y: p.y };
    }

    private onPress(event: EventTouch): void {
        if (this.activeTouchId !== null) {
            return; // ignore extra fingers
        }
        this.activeTouchId = event.getID();
        this.audio.unlock();
        const p = this.toLocal(event);
        const button = this.screens.hit(this.sim.state, this.audio.enabled, p.x, p.y);
        if (button) {
            this.pointerTarget = button;
            return;
        }
        if (this.sim.state === 'RUNNING') {
            this.pointerTarget = 'play';
            this.sim.press();
            return;
        }
        this.pointerTarget = null;
    }

    private onRelease(event: EventTouch): void {
        if (this.activeTouchId !== null && event.getID() !== this.activeTouchId) {
            return;
        }
        this.activeTouchId = null;
        const target = this.pointerTarget;
        this.pointerTarget = null;
        if (target === 'play') {
            this.sim.release();
            return;
        }
        if (target) {
            const p = this.toLocal(event);
            if (this.screens.hit(this.sim.state, this.audio.enabled, p.x, p.y) === target) {
                this.activate(target);
            }
        }
    }

    private onCancel(event: EventTouch): void {
        if (this.activeTouchId !== null && event.getID() !== this.activeTouchId) {
            return;
        }
        this.activeTouchId = null;
        this.pointerTarget = null;
        this.sim.cancelCharge();
    }

    private activate(id: ButtonId): void {
        this.audio.play('button');
        const sim = this.sim;
        switch (id) {
            case 'start':
            case 'again':
                this.screens.confirmRestart = false;
                this.rewardRecorded = false;
                sim.skin = this.save.selectedSkin;
                sim.startRound();
                break;
            case 'sound':
                this.audio.enabled = !this.audio.enabled;
                this.save.setSoundEnabled(this.audio.enabled);
                break;
            case 'pause':
                sim.pause();
                break;
            case 'resume':
                this.screens.confirmRestart = false;
                sim.resume();
                break;
            case 'restart':
                if (this.screens.confirmRestart) {
                    this.screens.confirmRestart = false;
                    this.rewardRecorded = false;
                    sim.skin = this.save.selectedSkin;
                sim.startRound();
                } else {
                    this.screens.confirmRestart = true;
                }
                break;
            case 'home':
                this.screens.confirmRestart = false;
                sim.goHome();
                break;
            case 'skins':
                this.skinNotice = '';
                sim.openSkins();
                break;
            case 'pick0':
            case 'pick1':
            case 'pick2':
                sim.chooseItem(Number(id.slice(4)));
                break;
            case 'skinBack':
                sim.closeSkins();
                break;
            case 'skin0':
            case 'skin1':
            case 'skin2':
            case 'skin3':
            case 'skin4':
            case 'skin5':
            case 'skin6':
            case 'skin7':
                this.onSkinCard(Number(id.slice(4)));
                break;
        }
    }

    private refreshBounds(): void {
        const visible = view.getVisibleSize();
        const width = Math.max(GameConfig.design.width, visible.width || 0);
        const height = Math.max(GameConfig.design.height, visible.height || 0);
        this.halfHeight = height / 2;
        if (width === this.drawnWidth && height === this.drawnHeight) {
            return;
        }
        this.drawnWidth = width;
        this.drawnHeight = height;
        this.sim.setBounds(width / 2, height / 2);
        this.background.clear();
        this.background.fillColor = BACKGROUND;
        this.background.rect(-width / 2, -height / 2, width, height);
        this.background.fill();
    }

    private draw(): void {
        const g = this.world;
        const sim = this.sim;
        g.clear();
        this.overlay.clear();

        const shakeX = sim.shake > 0 ? (Math.random() * 2 - 1) * sim.shake : 0;
        const shakeY = sim.shake > 0 ? (Math.random() * 2 - 1) * sim.shake : 0;
        this.world.node.setPosition(shakeX, shakeY, 0);

        if (sim.state !== 'HOME' && sim.state !== 'SKINS') {
            this.drawPlayfield(g);
        } else if (sim.state === 'HOME') {
            this.drawCore(g);
        }
        if (sim.state === 'SKINS') {
            this.drawSkinScreen(this.overlay);
        }
        this.drawStageHud(this.overlay);

        if (sim.flash > 0) {
            this.overlay.fillColor = hex(sim.flashColor, Math.round(70 * (sim.flash / GameConfig.feedback.flashTime)));
            this.overlay.rect(-this.drawnWidth / 2, -this.drawnHeight / 2, this.drawnWidth, this.drawnHeight);
            this.overlay.fill();
        }

        if (sim.state === 'PAUSED' || sim.state === 'RESULT' || sim.state === 'CHOICE') {
            this.overlay.fillColor = new Color(5, 7, 15, 170);
            this.overlay.rect(-this.drawnWidth / 2, -this.drawnHeight / 2, this.drawnWidth, this.drawnHeight);
            this.overlay.fill();
        }
        if (sim.state === 'RESULT' || sim.state === 'PAUSED') {
            this.overlay.fillColor = new Color(16, 24, 44, 235);
            this.roundRect(this.overlay, -300, sim.state === 'RESULT' ? -420 : -400, 600, sim.state === 'RESULT' ? 760 : 700, 24);
            this.overlay.fill();
            this.overlay.lineWidth = 2;
            this.overlay.strokeColor = hex(C.energy, 120);
            this.roundRect(this.overlay, -300, sim.state === 'RESULT' ? -420 : -400, 600, sim.state === 'RESULT' ? 760 : 700, 24);
            this.overlay.stroke();
        }

        if (sim.state === 'CHOICE') {
            const o = this.overlay;
            sim.choiceOffers.forEach((item, i) => {
                const r = choiceCardRect(i);
                const rc = item.rarity === '史诗' ? C.coin : item.rarity === '稀有' ? C.combo : C.energy;
                o.fillColor = new Color(20, 30, 52, 240);
                this.roundRect(o, r.x - r.w / 2, r.y - r.h / 2, r.w, r.h, 20);
                o.fill();
                o.lineWidth = 3;
                o.strokeColor = hex(rc);
                this.roundRect(o, r.x - r.w / 2, r.y - r.h / 2, r.w, r.h, 20);
                o.stroke();
            });
        }

        for (const b of this.screens.buttons(sim.state, this.audio.enabled)) {
            if (b.skinIndex !== undefined || b.pickIndex !== undefined) {
                continue;
            }
            const o = this.overlay;
            o.fillColor = b.id === 'start' || b.id === 'again' || b.id === 'resume' ? hex(C.energy, 50) : new Color(20, 30, 52, 220);
            this.roundRect(o, b.x - b.w / 2, b.y - b.h / 2, b.w, b.h, 16);
            o.fill();
            o.lineWidth = 3;
            o.strokeColor = b.id === 'restart' && this.screens.confirmRestart ? DANGER : ENERGY;
            this.roundRect(o, b.x - b.w / 2, b.y - b.h / 2, b.w, b.h, 16);
            o.stroke();
        }
    }

    private drawPlayfield(g: Graphics): void {
        const sim = this.sim;
        g.lineWidth = 1;
        g.strokeColor = hex(C.energy, 28);
        g.circle(0, 0, GameConfig.shockwave.maxRadius);
        g.stroke();

        for (const p of sim.particles) {
            if (!p.active || p.kind !== 'burst') continue;
            const t = 1 - p.age / p.life;
            g.fillColor = hex(p.color, Math.round(230 * t));
            g.circle(p.x, p.y, p.size * t + 0.5);
            g.fill();
        }
        for (const pool of sim.poisonPools) {
            const t = 1 - pool.age / pool.life;
            g.fillColor = hex('#7CFF4F', Math.round(255 * (0.18 * t + 0.05)));
            g.circle(pool.x, pool.y, pool.radius);
            g.fill();
            g.lineWidth = 2;
            g.strokeColor = hex('#7CFF4F', Math.round(255 * (0.6 * t + 0.1)));
            g.circle(pool.x, pool.y, pool.radius);
            g.stroke();
        }
        for (const a of sim.arcs) {
            g.lineWidth = 3;
            g.strokeColor = hex('#F0D6FF', Math.round(255 * (1 - a.age / a.life)));
            g.moveTo(a.x1, a.y1);
            g.lineTo((a.x1 + a.x2) / 2 - (a.y2 - a.y1) * 0.15, (a.y1 + a.y2) / 2 + (a.x2 - a.x1) * 0.15);
            g.lineTo(a.x2, a.y2);
            g.stroke();
        }
        this.drawEnergyParticles(g);

        for (const fx of sim.deathFx) {
            const t = fx.age / fx.life;
            g.lineWidth = 3;
            g.strokeColor = this.withAlpha(ENEMY_COLORS[fx.type], Math.round(220 * (1 - t)));
            g.circle(fx.x, fx.y, fx.radius * (1 + t * 1.2));
            g.stroke();
        }

        for (const fx of sim.explosionFx) {
            const t = fx.age / fx.life;
            const radius = fx.radius * (0.35 + 0.65 * t);
            g.fillColor = hex(C.bomber, Math.round(70 * (1 - t)));
            g.circle(fx.x, fx.y, radius);
            g.fill();
            g.lineWidth = 4;
            g.strokeColor = hex(C.bomber, Math.round(255 * (1 - t)));
            g.circle(fx.x, fx.y, radius);
            g.stroke();
        }

        for (const enemy of sim.enemies) {
            if (enemy.alive) {
                if (enemy.boss > 0) {
                    this.drawBoss(g, enemy);
                    continue;
                }
                this.drawEnemy(g, enemy.type, enemy.x, enemy.y, enemy.radius, enemy.hp, enemy.maxHp, enemy.hitFlash > 0);
                if (enemy.elite) {
                    g.lineWidth = 2.5;
                    g.strokeColor = hex('#FFC857', 230);
                    g.circle(enemy.x, enemy.y, enemy.radius + 6);
                    g.stroke();
                }
            }
        }

        this.drawReleaseFx(g);

        for (const wave of sim.shockwaves) {
            const alpha = Math.round(255 * wave.alpha);
            // White-hot leading edge on top of the cyan ring, stronger with charge.
            g.lineWidth = 16 + 14 * wave.charge;
            g.strokeColor = hex(C.energy, Math.round(alpha * 0.18));
            g.circle(0, 0, wave.radius);
            g.stroke();
            g.lineWidth = 10 + 6 * wave.charge;
            g.strokeColor = hex(C.energy, Math.round(alpha * 0.25));
            g.circle(0, 0, wave.radius);
            g.stroke();
            g.lineWidth = 4 + 2 * wave.charge;
            g.strokeColor = hex(C.energy, alpha);
            g.circle(0, 0, wave.radius);
            g.stroke();
            g.lineWidth = 2 + 2 * wave.charge;
            g.strokeColor = hex('#FFFFFF', Math.round(alpha * (0.45 + 0.5 * wave.charge)));
            g.circle(0, 0, wave.radius);
            g.stroke();
        }

        this.drawCore(g);
    }

    private drawEnemy(
        g: Graphics,
        type: EnemyType,
        x: number,
        y: number,
        radius: number,
        hp: number,
        maxHp: number,
        flashing: boolean,
    ): void {
        const color = ENEMY_COLORS[type];
        if (type === 'ARMORED') {
            this.polygon(g, x, y, radius, 6, Math.PI / 6);
            g.fillColor = flashing ? WHITE : hex(C.armored, 90);
            g.fill();
            g.lineWidth = 4;
            g.strokeColor = flashing ? WHITE : color;
            this.polygon(g, x, y, radius, 6, Math.PI / 6);
            g.stroke();
            if (hp < maxHp) {
                g.lineWidth = 2;
                g.strokeColor = hex(C.text, 160);
                this.polygon(g, x, y, radius * 0.5, 6, Math.PI / 6);
                g.stroke();
            }
            return;
        }
        if (type === 'BOMBER') {
            this.polygon(g, x, y, radius, 4, Math.PI / 4);
            g.fillColor = flashing ? WHITE : hex(C.bomber, 110);
            g.fill();
            g.lineWidth = 3;
            g.strokeColor = flashing ? WHITE : color;
            this.polygon(g, x, y, radius, 4, Math.PI / 4);
            g.stroke();
            g.fillColor = flashing ? WHITE : color;
            g.circle(x, y, radius * 0.28);
            g.fill();
            return;
        }
        if (type === 'RUSHER') {
            this.polygon(g, x, y, radius * 1.25, 3, Math.atan2(-y, -x));
            g.fillColor = flashing ? WHITE : color;
            g.fill();
            return;
        }
        g.fillColor = flashing ? WHITE : hex(C.danger, 120);
        g.circle(x, y, radius);
        g.fill();
        g.lineWidth = 3;
        g.strokeColor = flashing ? WHITE : color;
        g.circle(x, y, radius);
        g.stroke();
    }


    /** Inward charge particles and outward release sparks, drawn as streaks along their motion. */
    private drawEnergyParticles(g: Graphics): void {
        for (const p of this.sim.particles) {
            if (!p.active || p.kind === 'burst') continue;
            const speed = Math.hypot(p.vx, p.vy) || 1;
            const dx = p.vx / speed;
            const dy = p.vy / speed;
            if (p.kind === 'gather') {
                // Streak points from the particle toward the core, so the flow reads as inward.
                const dist = Math.hypot(p.x, p.y) || 1;
                const ix = -p.x / dist;
                const iy = -p.y / dist;
                const near = Math.max(0, Math.min(1, 1 - (dist - 40) / 260));
                const len = Math.min(64, 14 + speed * 0.09);
                const tailX = p.x - ix * len;
                const tailY = p.y - iy * len;
                const midX = p.x - ix * len * 0.45;
                const midY = p.y - iy * len * 0.45;
                g.lineWidth = p.size * 0.5;
                g.strokeColor = hex(C.energy, Math.round(64 + 50 * near));
                g.moveTo(tailX, tailY);
                g.lineTo(midX, midY);
                g.stroke();
                g.lineWidth = p.size * (0.9 + near * 0.7);
                g.strokeColor = hex(C.energy, Math.round(153 + 90 * near));
                g.moveTo(midX, midY);
                g.lineTo(p.x, p.y);
                g.stroke();
                g.fillColor = near > 0.45 ? WHITE : ENERGY;
                g.circle(p.x, p.y, p.size * (0.7 + near * 0.7));
                g.fill();
            } else {
                const t = 1 - p.age / p.life;
                const len = Math.min(40, 10 + speed * 0.05);
                g.lineWidth = p.size * t + 0.5;
                g.strokeColor = hex(p.color, Math.round(240 * t));
                g.moveTo(p.x - dx * len, p.y - dy * len);
                g.lineTo(p.x, p.y);
                g.stroke();
            }
        }
    }

    /** Release payoff: core flash, expanding burst ring and radial spikes. */
    private drawReleaseFx(g: Graphics): void {
        const fx = this.sim.releaseFx;
        if (!fx) return;
        const look = ChargeVisuals.releaseLook(fx.age, fx.life, fx.charge, fx.radius);
        if (!look) return;
        const spikes = 12;
        g.lineWidth = 3 + 3 * fx.charge;
        g.strokeColor = hex('#FFFFFF', Math.round(255 * look.spikeAlpha));
        for (let i = 0; i < spikes; i++) {
            const a = (i / spikes) * Math.PI * 2 + fx.charge;
            const r0 = 30 + look.spikeLength * 0.35;
            const r1 = r0 + look.spikeLength * (i % 2 === 0 ? 1 : 0.6);
            g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
            g.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
        }
        g.stroke();
        g.lineWidth = 6 + 6 * fx.charge;
        g.strokeColor = hex('#FFFFFF', Math.round(255 * look.burstAlpha));
        g.circle(0, 0, look.burstRadius);
        g.stroke();
        g.fillColor = hex('#FFFFFF', Math.round(255 * look.flashAlpha));
        g.circle(0, 0, look.flashRadius);
        g.fill();
        g.fillColor = hex(C.energy, Math.round(160 * look.flashAlpha));
        g.circle(0, 0, look.flashRadius * 1.5);
        g.fill();
    }

    /** Condensing energy while charging: collapsing rings and inward beams, fixed at the core center. */
    private drawChargeField(g: Graphics): void {
        const sim = this.sim;
        if (!sim.charging) return;
        const ratio = sim.chargeRatio;
        const coreR = sim.core.radius;
        for (const ring of ChargeVisuals.collapsingRings(sim.chargeTime, ratio, coreR)) {
            g.lineWidth = ring.width;
            g.strokeColor = hex(C.energy, Math.round(255 * ring.alpha));
            g.circle(0, 0, ring.radius);
            g.stroke();
        }
        g.lineWidth = 2 + 2 * ratio;
        for (const b of ChargeVisuals.beams(sim.chargeTime, ratio, coreR)) {
            const cx = Math.cos(b.angle);
            const cy = Math.sin(b.angle);
            g.strokeColor = hex(C.energy, Math.round(255 * b.alpha));
            g.moveTo(cx * b.outer, cy * b.outer);
            g.lineTo(cx * b.inner, cy * b.inner);
        }
        g.stroke();
    }

    private skinDef(): SkinDef {
        return SkinSystem.get(this.save.selectedSkin) || SKINS[0];
    }

    private skinColor(): Color {
        const skin = this.skinDef();
        return hex(skin.style === 'rainbow' ? SkinSystem.rainbowColor(this.time) : skin.color);
    }

    /** Small decorations that make each skin recognizable. Drawn on the core body. */
    private drawSkinDetail(g: Graphics, x: number, y: number, r: number, skin: SkinDef): void {
        if (skin.style === 'lava') {
            g.lineWidth = Math.max(1.5, r * 0.08);
            g.strokeColor = hex(skin.accent, 217);
            g.moveTo(x - r * 0.7, y - r * 0.2);
            g.lineTo(x - r * 0.2, y + r * 0.15);
            g.lineTo(x + r * 0.1, y - r * 0.25);
            g.lineTo(x + r * 0.65, y + r * 0.3);
            g.moveTo(x - r * 0.3, y + r * 0.6);
            g.lineTo(x + r * 0.15, y + r * 0.25);
            g.stroke();
        } else if (skin.style === 'venom') {
            g.fillColor = hex(skin.accent, 178);
            const dots = [[-0.4, 0.3, 0.16], [0.35, 0.4, 0.12], [0.3, -0.4, 0.18], [-0.35, -0.35, 0.1]];
            for (const d of dots) {
                g.circle(x + d[0] * r, y + d[1] * r, d[2] * r);
                g.fill();
            }
        } else if (skin.style === 'plasma') {
            g.lineWidth = Math.max(1.5, r * 0.07);
            g.strokeColor = hex(skin.accent, 204);
            g.arc(x, y, r * 0.62, this.time * 2, this.time * 2 + Math.PI * 1.2, false);
            g.stroke();
            g.arc(x, y, r * 0.62, this.time * 2 + Math.PI, this.time * 2 + Math.PI * 1.8, false);
            g.stroke();
        } else if (skin.style === 'gold') {
            g.lineWidth = Math.max(1.5, r * 0.08);
            g.strokeColor = hex(skin.accent, 230);
            g.circle(x, y, r * 0.7);
            g.stroke();
        } else if (skin.style === 'frost') {
            g.lineWidth = Math.max(1.2, r * 0.06);
            g.strokeColor = hex('#FFFFFF', 217);
            for (let i = 0; i < 6; i++) {
                const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
                g.moveTo(x, y);
                g.lineTo(x + Math.cos(a) * r * 0.75, y + Math.sin(a) * r * 0.75);
            }
            g.stroke();
        } else if (skin.style === 'blackhole') {
            g.fillColor = hex('#05030C');
            g.circle(x, y, r * 0.62);
            g.fill();
            g.lineWidth = Math.max(1.5, r * 0.08);
            g.strokeColor = hex(skin.color, 230);
            g.circle(x, y, r * 0.62);
            g.stroke();
        } else if (skin.style === 'rainbow') {
            for (let i = 0; i < 3; i++) {
                g.lineWidth = Math.max(1.5, r * 0.1);
                g.strokeColor = hex(SkinSystem.rainbowColor(this.time, i / 3), 217);
                g.circle(x, y, r * (0.35 + i * 0.2));
                g.stroke();
            }
        }
    }

    private drawSkinPreview(g: Graphics, skin: SkinDef, x: number, y: number, r: number, locked: boolean): void {
        const main = hex(skin.style === 'rainbow' ? SkinSystem.rainbowColor(this.time) : skin.color);
        g.fillColor = this.withAlpha(main, locked ? 20 : 40);
        g.circle(x, y, r * 1.35);
        g.fill();
        g.fillColor = skin.style === 'blackhole' ? hex('#0A0714') : this.withAlpha(main, locked ? 64 : 115);
        g.circle(x, y, r);
        g.fill();
        g.lineWidth = 3;
        g.strokeColor = locked ? this.withAlpha(main, 140) : main;
        g.circle(x, y, r);
        g.stroke();
        if (skin.style !== 'plain') {
            this.drawSkinDetail(g, x, y, r, skin);
        }
        if (skin.style !== 'blackhole') {
            g.fillColor = locked ? hex('#FFFFFF', 150) : WHITE;
            g.circle(x, y, r * 0.32);
            g.fill();
        }
    }

    private drawSkinScreen(g: Graphics): void {
        SKINS.forEach((skin, i) => {
            const r = skinCardRect(i);
            const unlocked = this.save.isUnlocked(skin.id);
            const selected = this.save.selectedSkin === skin.id;
            g.fillColor = selected ? hex(C.energy, 40) : new Color(20, 30, 52, 220);
            this.roundRect(g, r.x - r.w / 2, r.y - r.h / 2, r.w, r.h, 18);
            g.fill();
            g.lineWidth = selected ? 4 : 2;
            g.strokeColor = selected ? ENERGY : hex(C.text, 70);
            this.roundRect(g, r.x - r.w / 2, r.y - r.h / 2, r.w, r.h, 18);
            g.stroke();
            this.drawSkinPreview(g, skin, r.x - 92, r.y + 18, 34, !unlocked);
        });
    }

    private onSkinCard(index: number): void {
        const skin = SKINS[index];
        if (!skin) {
            return;
        }
        if (this.save.isUnlocked(skin.id)) {
            this.save.select(skin.id);
            this.skinNotice = '已选择 ' + skin.name;
            return;
        }
        const result = this.save.buy(skin.id);
        if (result === 'bought') {
            this.skinNotice = '已解锁并选择 ' + skin.name;
        } else if (result === 'not-enough-coins') {
            this.skinNotice = '金币不足，需要 ' + skin.price + ' 金币';
        }
    }

    private drawCore(g: Graphics): void {
        const sim = this.sim;
        const core = sim.core;
        const pulseSpeed = sim.charging ? 3 + 10 * sim.chargeRatio : 3;
        const pulse = 1 + Math.sin(this.time * pulseSpeed) * (sim.charging ? 0.05 + 0.05 * sim.chargeRatio : 0.05);
        const hurt = core.hurtTime > 0;
        const skinMain = this.skinColor();
        const base = hurt ? DANGER : skinMain;
        const dead = sim.state === 'RESULT';
        const ringRadius = core.radius + 22;
        const running = sim.state === 'RUNNING' || sim.state === 'PAUSED' || sim.state === 'CHOICE';
        const ratio = sim.chargeRatio;

        this.drawChargeField(g);

        // Outer ring: cooldown recharge, or charge progress while held.
        g.lineWidth = 5;
        g.strokeColor = hex(C.energy, 50);
        g.circle(0, 0, ringRadius);
        g.stroke();
        if (running) {
            if (sim.charging) {
                g.lineWidth = 7;
                g.strokeColor = sim.chargeRatio >= 1 ? WHITE : ENERGY;
                g.arc(0, 0, ringRadius, Math.PI / 2, Math.PI / 2 - Math.PI * 2 * Math.max(0.001, sim.chargeRatio), true);
                g.stroke();
                // Preview of the radius this shot will reach.
                g.lineWidth = 2;
                g.strokeColor = hex(C.energy, 110);
                g.circle(0, 0, sim.chargeRadius);
                g.stroke();
            } else {
                const ready = 1 - sim.cooldownRatio;
                if (ready > 0) {
                    g.lineWidth = 5;
                    g.strokeColor = sim.rejectFlash > 0 ? DANGER : hex(C.energy, sim.cooldownLeft > 0 ? 150 : 255);
                    g.arc(0, 0, ringRadius, Math.PI / 2, Math.PI / 2 - Math.PI * 2 * ready, true);
                    g.stroke();
                }
            }
        }

        // Charge tremor moves only the core body; rings, beams and the preview stay fixed.
        const tremor = ChargeVisuals.coreTremor(sim.charging, ratio, sim.chargeTime);
        const scale = pulse * ChargeVisuals.coreScale(sim.charging, ratio, sim.chargeTime);

        if (sim.charging) {
            // Halo grows and brightens with charge.
            const halo = ChargeVisuals.haloRadius(ratio, core.radius);
            for (let i = 3; i >= 1; i--) {
                g.fillColor = hex(C.energy, Math.round((14 + 22 * ratio) * (4 - i) / 1.5));
                g.circle(tremor.x, tremor.y, halo * (0.6 + i * 0.22));
                g.fill();
            }
            // Ghost trail of the tremor, so the vibration reads even in a still frame.
            g.lineWidth = 2;
            g.strokeColor = hex(C.energy, 70);
            g.circle(-tremor.x * 0.8, -tremor.y * 0.8, core.radius * scale);
            g.stroke();
        }

        g.lineWidth = 2;
        g.strokeColor = this.withAlpha(base, 120);
        g.circle(tremor.x, tremor.y, (core.radius + 10) * scale);
        g.stroke();

        g.fillColor = this.withAlpha(base, dead ? 40 : sim.charging ? 110 + Math.round(80 * ratio) : 90);
        g.circle(tremor.x, tremor.y, core.radius * scale);
        g.fill();

        // Energy gathered inside the core grows and turns white-hot toward full charge.
        if (sim.charging) {
            g.fillColor = hex(C.energy, 200);
            g.circle(tremor.x, tremor.y, core.radius * scale * (0.3 + 0.65 * ratio));
            g.fill();
            if (ratio > 0.5) {
                g.fillColor = hex('#FFFFFF', Math.round(220 * (ratio - 0.5) * 2));
                g.circle(tremor.x, tremor.y, core.radius * scale * (0.2 + 0.45 * ratio));
                g.fill();
            }
        }

        g.lineWidth = sim.charging ? 4 + 2 * ratio : 4;
        g.strokeColor = dead ? hex(C.danger, 160) : sim.charging && ratio >= 1 ? WHITE : base;
        g.circle(tremor.x, tremor.y, core.radius * scale);
        g.stroke();
        if (!sim.charging) {
            const skin = this.skinDef();
            if (!dead && skin.style !== 'plain') {
                this.drawSkinDetail(g, 0, 0, core.radius * scale, skin);
            }
            if (skin.style !== 'blackhole' || dead) {
                g.fillColor = dead ? DANGER : WHITE;
                g.circle(0, 0, core.radius * 0.35);
                g.fill();
            }
        }
    }

    private drawBoss(g: Graphics, e: Enemy): void {
        const def = bossFor(e.boss);
        const x = e.x;
        const y = e.y;
        const r = e.radius;
        const flash = e.hitFlash > 0;
        const main = flash ? WHITE : hex(def.color);
        const t = this.time;
        const body = flash ? WHITE : hex(def.color, 150);
        g.lineWidth = 4;
        switch (e.boss) {
            case 1:
                g.strokeColor = hex(def.accent, 180);
                this.polygon(g, x, y, r * 1.18, 6, t * 0.3);
                g.stroke();
                g.fillColor = flash ? WHITE : hex(def.color, 200);
                g.strokeColor = main;
                this.polygon(g, x, y, r, 6, Math.PI / 6);
                g.fill();
                this.polygon(g, x, y, r, 6, Math.PI / 6);
                g.stroke();
                if (e.bossMode === 1) {
                    g.strokeColor = DANGER;
                    g.circle(x, y, r * (1.3 + 0.1 * Math.sin(t * 30)));
                    g.stroke();
                }
                break;
            case 2:
                g.strokeColor = hex(def.color, 80);
                this.polygon(g, x - Math.cos(e.bossAngle) * 14, y, r * 1.2, 4, Math.PI / 4);
                g.stroke();
                g.fillColor = body;
                g.strokeColor = main;
                this.scaledDiamond(g, x, y, r, 0.7, 1.35);
                g.fill();
                this.scaledDiamond(g, x, y, r, 0.7, 1.35);
                g.stroke();
                break;
            case 3:
                g.fillColor = body;
                g.strokeColor = main;
                g.circle(x, y, r);
                g.fill();
                g.circle(x, y, r);
                g.stroke();
                g.fillColor = hex(def.accent);
                for (let i = 0; i < 5; i++) {
                    const a = t * 0.8 + (i * Math.PI * 2) / 5;
                    g.circle(x + Math.cos(a) * r * 0.62, y + Math.sin(a) * r * 0.62, r * 0.17);
                    g.fill();
                }
                g.fillColor = DANGER;
                g.circle(x, y, r * 0.3 + Math.sin(t * 5) * 3);
                g.fill();
                break;
            case 4:
                g.fillColor = body;
                g.strokeColor = main;
                this.polygon(g, x, y, r, 4, Math.PI / 4);
                g.fill();
                this.polygon(g, x, y, r, 4, Math.PI / 4);
                g.stroke();
                g.strokeColor = hex(def.accent);
                this.polygon(g, x, y, r * 0.5, 4, Math.PI / 4 + t);
                g.stroke();
                g.lineWidth = 9;
                g.strokeColor = hex('#BFE0FF', 230);
                g.arc(x, y, r + 14, e.shieldAngle - Math.PI / 3, e.shieldAngle + Math.PI / 3, false);
                g.stroke();
                break;
            case 5:
                g.fillColor = body;
                g.strokeColor = main;
                this.polygon(g, x, y, r, 3, -Math.PI / 2 + Math.sin(t) * 0.1);
                g.fill();
                this.polygon(g, x, y, r, 3, -Math.PI / 2 + Math.sin(t) * 0.1);
                g.stroke();
                g.lineWidth = 2;
                g.strokeColor = hex(def.accent, 150);
                g.circle(x, y, r * 1.35);
                g.stroke();
                g.fillColor = hex(def.accent);
                for (let i = 0; i < 3; i++) {
                    const a = t * 1.6 + (i * Math.PI * 2) / 3;
                    g.circle(x + Math.cos(a) * r * 1.35, y + Math.sin(a) * r * 1.35, 7);
                    g.fill();
                }
                break;
            case 6:
                for (const s of [-1, 1]) {
                    g.fillColor = flash ? WHITE : hex(def.color, 140);
                    g.strokeColor = main;
                    g.circle(x + s * r * 0.42, y, r * 0.72);
                    g.fill();
                    g.circle(x + s * r * 0.42, y, r * 0.72);
                    g.stroke();
                }
                break;
            case 7:
                g.strokeColor = hex(def.color, 80);
                g.circle(x + 16, y + 10, r);
                g.stroke();
                g.fillColor = flash ? WHITE : hex(def.color, 80);
                g.strokeColor = main;
                g.circle(x, y, r);
                g.fill();
                g.circle(x, y, r);
                g.stroke();
                g.fillColor = hex(def.accent);
                g.circle(x, y, r * 0.45);
                g.fill();
                break;
            case 8:
                g.fillColor = body;
                g.strokeColor = main;
                this.polygon(g, x, y, r, 8, Math.PI / 8);
                g.fill();
                this.polygon(g, x, y, r, 8, Math.PI / 8);
                g.stroke();
                if (e.frostArmor) {
                    g.fillColor = hex('#FFFFFF', 215);
                    for (let i = 0; i < 8; i++) {
                        const a = (i * Math.PI) / 4;
                        this.polygon(g, x + Math.cos(a) * r * 1.05, y + Math.sin(a) * r * 1.05, r * 0.22, 3, a);
                        g.fill();
                    }
                }
                g.strokeColor = hex(def.accent);
                this.polygon(g, x, y, r * 0.45, 6, t * 0.5);
                g.stroke();
                break;
            default:
                for (let i = 0; i < 3; i++) {
                    g.lineWidth = 3;
                    g.strokeColor = hex(i % 2 ? def.accent : def.color, 180);
                    const a0 = t * (i % 2 ? -1.2 : 1.5) + i;
                    g.arc(x, y, r + 10 + i * 9, a0, a0 + Math.PI * 1.3, false);
                    g.stroke();
                }
                g.fillColor = flash ? WHITE : hex(def.color, 160);
                g.strokeColor = main;
                g.lineWidth = 4;
                g.circle(x, y, r);
                g.fill();
                g.circle(x, y, r);
                g.stroke();
                g.fillColor = hex(def.accent);
                g.circle(x, y, r * 0.4);
                g.fill();
                break;
        }
    }

    private scaledDiamond(g: Graphics, x: number, y: number, r: number, sx: number, sy: number): void {
        g.moveTo(x, y + r * sy);
        g.lineTo(x + r * sx, y);
        g.lineTo(x, y - r * sy);
        g.lineTo(x - r * sx, y);
        g.close();
    }

    private drawStageHud(g: Graphics): void {
        const sim = this.sim;
        if (sim.state !== 'RUNNING' && sim.state !== 'PAUSED' && sim.state !== 'CHOICE') {
            return;
        }
        const bosses = sim.bosses;
        if (sim.stage === 'boss' && bosses.length > 0) {
            const def = bossFor(sim.floor);
            const hp = bosses.reduce((a, b) => a + b.hp, 0);
            const max = bosses.reduce((a, b) => a + b.maxHp, 0);
            const w = 420;
            const y = this.halfHeight - 205;
            g.fillColor = new Color(20, 30, 52, 230);
            this.roundRect(g, -w / 2, y - 9, w, 18, 9);
            g.fill();
            g.fillColor = hex(def.color);
            this.roundRect(g, -w / 2, y - 9, Math.max(18, w * (hp / max)), 18, 9);
            g.fill();
        }
        if (sim.frostPulseFlash > 0) {
            g.fillColor = hex('#BDEEFF', Math.round(46 * (sim.frostPulseFlash / 0.6)));
            g.rect(-this.drawnWidth / 2, -this.drawnHeight / 2, this.drawnWidth, this.drawnHeight);
            g.fill();
        }
    }

    private polygon(g: Graphics, x: number, y: number, radius: number, sides: number, rotation: number): void {
        for (let i = 0; i < sides; i++) {
            const a = rotation + (Math.PI * 2 * i) / sides;
            const px = x + Math.cos(a) * radius;
            const py = y + Math.sin(a) * radius;
            if (i === 0) g.moveTo(px, py);
            else g.lineTo(px, py);
        }
        g.close();
    }

    private roundRect(g: Graphics, x: number, y: number, w: number, h: number, r: number): void {
        g.roundRect(x, y, w, h, r);
    }

    private withAlpha(color: Color, alpha: number): Color {
        return new Color(color.r, color.g, color.b, alpha);
    }

    private label(key: string, x: number, y: number, size: number, color: Color): Label {
        let l = this.labels.get(key);
        if (!l) {
            l = this.makeLabel(key, x, y, size, color);
            this.labels.set(key, l);
        }
        l.node.setPosition(x, y, 0);
        l.fontSize = size;
        l.lineHeight = size + 8;
        l.color = color;
        return l;
    }

    private setText(key: string, text: string, x: number, y: number, size: number, color: Color): void {
        const l = this.label(key, x, y, size, color);
        if (l.string !== text) {
            l.string = text;
        }
    }

    private updateLabels(): void {
        const sim = this.sim;
        const top = this.halfHeight;
        const texts: Record<string, string> = {};
        const put = (k: string, t: string, x: number, y: number, size: number, color: Color) => {
            texts[k] = t;
            this.setText(k, t, x, y, size, color);
        };

        if (sim.state === 'HOME') {
            put('title', 'OVERKILL', 0, 250, 84, ENERGY);
            put('subtitle', '过载', 0, 165, 40, TEXT);
            put('best', '最高分 ' + this.save.data.bestScore, 0, 118, 30, TEXT);
            put('coins', '金币 ' + this.save.data.totalCoins, 0, 78, 30, hex(C.coin));
        } else {
            put('title', '', 0, 250, 84, ENERGY);
            put('subtitle', '', 0, 165, 40, TEXT);
            put('best', '', 0, 60, 30, TEXT);
            put('coins', '', 0, 78, 30, TEXT);
        }

        if (sim.state === 'RUNNING' || sim.state === 'PAUSED' || sim.state === 'CHOICE') {
            put('score', String(sim.score), 0, top - 70, 56, TEXT);
            put('hp', 'HP ' + sim.core.hp + ' / ' + sim.core.maxHp, -280, top - 70, 30, sim.core.hp <= 1 ? DANGER : TEXT);
            const combo = sim.combo.count;
            put('combo', combo >= 2 ? combo + ' 连击' : '', 0, top - 130, 32, COMBO);
            const label = ComboSystem.labelFor(combo);
            void label;
            put('comboText', this.comboTextTime > 0 ? this.comboText : '', 0, 230, 52, COMBO);
            put('stage', sim.stageLabel, 0, top - 170, 24, sim.stage === 'boss' ? DANGER : hex(C.text, 215));
            const bosses = sim.bosses;
            const showBar = sim.stage === 'boss' && bosses.length > 0;
            const bhp = bosses.reduce((a, b) => a + b.hp, 0);
            const bmax = bosses.reduce((a, b) => a + b.maxHp, 0);
            put('bossHp', showBar ? bhp + ' / ' + bmax : '', 0, top - 205, 16, hex('#0B1020'));
            const bannerOn = sim.bannerTime > 0 && sim.state !== 'CHOICE';
            put('banner', bannerOn ? sim.banner : '', 0, 300, 44, sim.banner.indexOf('BOSS') >= 0 ? DANGER : ENERGY);
        } else {
            for (const k of ['score', 'hp', 'combo', 'playHint', 'charge', 'comboText', 'phase', 'stage', 'bossHp', 'banner']) {
                put(k, '', 0, 0, 26, TEXT);
            }
        }

        if (sim.state === 'PAUSED') {
            put('panelTitle', this.screens.confirmRestart ? '重新开始本局？' : '已暂停', 0, this.screens.confirmRestart ? 80 : 150, 48, TEXT);
        } else if (sim.state === 'RESULT' && sim.lastResult) {
            const r = sim.lastResult;
            put('panelTitle', r.victory ? '通关！九层全部击破' : '核心被摧毁', 0, 260, r.victory ? 46 : 52, r.victory ? hex(C.coin) : DANGER);
            put('resultScore', String(r.score), 0, 160, 80, TEXT);
            put('resultBest', (r.isNewBest ? '新纪录！ ' : '') + '最高分 ' + r.bestScore, 0, 90, 30, r.isNewBest ? hex(C.coin) : TEXT);
            put('resultTime', '生存时间 ' + r.survivalTime.toFixed(1) + ' 秒', 0, 20, 30, TEXT);
            put('resultCombo', '最高连击 ' + r.maxCombo, 0, -30, 30, COMBO);
            put('resultBonus', '到达第 ' + r.floorReached + ' 层 · 击败 BOSS ' + sim.bossesDefeated + ' 个', 0, 210, 24, TEXT);
            put('resultSurvival', '含生存奖励 ' + r.survivalBonus, 0, -72, 24, TEXT);
            const reward = CoinSystem.reward(r.score, r.survivalTime);
            put('resultCoins', '金币 +' + this.lastCoinsEarned + '（基础 ' + reward.base + ' + 分数 ' + reward.scorePart + ' + 生存 ' + reward.survivalPart + '）', 0, -110, 24, hex(C.coin));
            put('resultCoinTotal', '金币 ' + this.save.data.totalCoins, 0, -146, 26, hex(C.coin));
        } else {
            put('panelTitle', '', 0, 150, 48, TEXT);
        }
        if (sim.state !== 'RESULT') {
            for (const k of ['resultScore', 'resultBest', 'resultTime', 'resultCombo', 'resultBonus', 'resultSurvival', 'resultCoins', 'resultCoinTotal']) {
                put(k, '', 0, 0, 26, TEXT);
            }
        }


        if (sim.state === 'SKINS') {
            put('skinTitle', '皮肤', 0, 520, 56, TEXT);
            put('skinCoins', '金币 ' + this.save.data.totalCoins, 0, 455, 32, hex(C.coin));
            put('skinNotice', this.skinNotice, 0, -440, 24, hex(C.coin));
            SKINS.forEach((skin, i) => {
                const r = skinCardRect(i);
                const unlocked = this.save.isUnlocked(skin.id);
                const selected = this.save.selectedSkin === skin.id;
                put('skinName' + i, skin.name, r.x + 40, r.y + 46, 26, unlocked ? TEXT : hex(C.text, 180));
                if (selected) {
                    put('skinState' + i, '使用中', r.x + 40, r.y + 8, 22, ENERGY);
                    put('skinSub' + i, '', 0, 0, 20, TEXT);
                } else if (unlocked) {
                    put('skinState' + i, '点击选择', r.x + 40, r.y + 8, 22, TEXT);
                    put('skinSub' + i, '', 0, 0, 20, TEXT);
                } else {
                    const afford = this.save.coins >= skin.price;
                    put('skinState' + i, skin.price + ' 金币', r.x + 40, r.y + 10, 22, afford ? hex(C.coin) : DANGER);
                    put('skinSub' + i, afford ? '点击解锁' : '金币不足', r.x + 40, r.y - 16, 18, afford ? TEXT : hex(C.danger, 215));
                }
                put('skinMech' + i, skin.mechanicShort, r.x, r.y - 58, 16, unlocked ? ENERGY : hex(C.energy, 150));
            });
        } else {
            put('skinTitle', '', 0, 0, 56, TEXT);
            put('skinCoins', '', 0, 0, 32, TEXT);
            put('skinNotice', '', 0, 0, 24, TEXT);
            for (let i = 0; i < 8; i++) {
                put('skinName' + i, '', 0, 0, 26, TEXT);
                put('skinState' + i, '', 0, 0, 24, TEXT);
                put('skinSub' + i, '', 0, 0, 20, TEXT);
                put('skinMech' + i, '', 0, 0, 16, TEXT);
            }
        }

        if (sim.state === 'CHOICE') {
            put('choiceTitle', '选择一个道具', 0, 400, 48, TEXT);
            put('choiceSub', '本局有效 · 战斗已暂停', 0, 345, 24, hex(C.text, 190));
            for (let i = 0; i < 3; i++) {
                const item = sim.choiceOffers[i];
                const r = choiceCardRect(i);
                if (!item) {
                    put('itemName' + i, '', 0, 0, 36, TEXT);
                    put('itemRarity' + i, '', 0, 0, 24, TEXT);
                    put('itemDesc' + i, '', 0, 0, 22, TEXT);
                    put('itemStack' + i, '', 0, 0, 20, TEXT);
                    continue;
                }
                const rc = item.rarity === '史诗' ? hex(C.coin) : item.rarity === '稀有' ? COMBO : ENERGY;
                const owned = sim.items.count(item.id);
                put('itemName' + i, item.name, r.x - 60, r.y + 40, 36, rc);
                put('itemRarity' + i, item.rarity, r.x + 210, r.y + 42, 24, rc);
                put('itemDesc' + i, item.desc, r.x, r.y - 8, 22, TEXT);
                put('itemStack' + i, owned > 0 ? '已拥有 ' + owned + ' / ' + item.maxStacks : '最多 ' + item.maxStacks + ' 层', r.x, r.y - 52, 20, hex(C.text, 180));
            }
        } else {
            put('choiceTitle', '', 0, 0, 48, TEXT);
            put('choiceSub', '', 0, 0, 24, TEXT);
            for (let i = 0; i < 3; i++) {
                put('itemName' + i, '', 0, 0, 36, TEXT);
                put('itemRarity' + i, '', 0, 0, 24, TEXT);
                put('itemDesc' + i, '', 0, 0, 22, TEXT);
                put('itemStack' + i, '', 0, 0, 20, TEXT);
            }
        }

        for (const b of this.screens.buttons(sim.state, this.audio.enabled)) {
            put('btn_' + b.id, b.label, b.x, b.y, b.icon ? 30 : 34, TEXT);
        }
        for (const id of ['start', 'sound', 'pause', 'resume', 'restart', 'home', 'again', 'skins', 'skinBack']) {
            if (!this.screens.buttons(sim.state, this.audio.enabled).some((b) => b.id === id)) {
                put('btn_' + id, '', 0, 0, 30, TEXT);
            }
        }
    }

    private makeLayer(name: string): Graphics {
        const node = new Node(name);
        node.layer = this.node.layer;
        this.node.addChild(node);
        node.addComponent(UITransform);
        return node.addComponent(Graphics);
    }

    private makeLabel(name: string, x: number, y: number, fontSize: number, color: Color): Label {
        const node = new Node(name);
        node.layer = this.node.layer;
        node.setPosition(x, y, 0);
        this.node.addChild(node);
        const ui = node.addComponent(UITransform);
        ui.setContentSize(680, fontSize + 20);
        const label = node.addComponent(Label);
        label.string = '';
        label.fontSize = fontSize;
        label.lineHeight = fontSize + 8;
        label.color = color;
        label.horizontalAlign = HorizontalTextAlignment.CENTER;
        label.verticalAlign = VerticalTextAlignment.CENTER;
        label.useSystemFont = true;
        return label;
    }
}
