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
    view,
} from 'cc';
import { EnemyType, GameConfig } from '../core/GameConfig';
import { GameSimulation } from '../gameplay/GameSimulation';
import { ComboSystem } from '../gameplay/ComboSystem';
import { ToneSynth } from '../systems/ToneSynth';
import { ButtonId, Screens } from '../ui/Screens';
import { ChargeVisuals } from '../ui/ChargeVisuals';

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

    onLoad(): void {
        const ui = this.getComponent(UITransform);
        if (!ui) {
            throw new Error('Boot requires a UITransform sized to the design resolution.');
        }
        this.background = this.makeLayer('Background');
        this.world = this.makeLayer('World');
        this.overlay = this.makeLayer('Overlay');
        this.refreshBounds();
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
        e.on('gameOver', () => this.audio.play('gameover'));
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
                sim.startRound();
                break;
            case 'sound':
                this.audio.enabled = !this.audio.enabled;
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
                    sim.startRound();
                } else {
                    this.screens.confirmRestart = true;
                }
                break;
            case 'home':
                this.screens.confirmRestart = false;
                sim.goHome();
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

        if (sim.state !== 'HOME') {
            this.drawPlayfield(g);
        } else {
            this.drawCore(g);
        }

        if (sim.flash > 0) {
            this.overlay.fillColor = hex(sim.flashColor, Math.round(70 * (sim.flash / GameConfig.feedback.flashTime)));
            this.overlay.rect(-this.drawnWidth / 2, -this.drawnHeight / 2, this.drawnWidth, this.drawnHeight);
            this.overlay.fill();
        }

        if (sim.state === 'PAUSED' || sim.state === 'RESULT') {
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

        for (const b of this.screens.buttons(sim.state, this.audio.enabled)) {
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
                this.drawEnemy(g, enemy.type, enemy.x, enemy.y, enemy.radius, enemy.hp, enemy.maxHp, enemy.hitFlash > 0);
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

    private drawCore(g: Graphics): void {
        const sim = this.sim;
        const core = sim.core;
        const pulseSpeed = sim.charging ? 3 + 10 * sim.chargeRatio : 3;
        const pulse = 1 + Math.sin(this.time * pulseSpeed) * (sim.charging ? 0.05 + 0.05 * sim.chargeRatio : 0.05);
        const hurt = core.hurtTime > 0;
        const base = hurt ? DANGER : ENERGY;
        const dead = sim.state === 'RESULT';
        const ringRadius = core.radius + 22;
        const running = sim.state === 'RUNNING' || sim.state === 'PAUSED';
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
            g.fillColor = dead ? DANGER : WHITE;
            g.circle(0, 0, core.radius * 0.35);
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
            put('best', '最高分 ' + sim.bestScore, 0, 60, 30, TEXT);
            put('hint', '按住蓄力 · 松手发射冲击波', 0, -60, 26, TEXT);
        } else {
            put('title', '', 0, 250, 84, ENERGY);
            put('subtitle', '', 0, 165, 40, TEXT);
            put('best', '', 0, 60, 30, TEXT);
            put('hint', '', 0, -60, 26, TEXT);
        }

        if (sim.state === 'RUNNING' || sim.state === 'PAUSED') {
            put('score', String(sim.score), 0, top - 70, 56, TEXT);
            put('hp', 'HP ' + sim.core.hp + ' / ' + sim.core.maxHp, -280, top - 70, 30, sim.core.hp <= 1 ? DANGER : TEXT);
            const combo = sim.combo.count;
            put('combo', combo >= 2 ? combo + ' 连击' : '', 0, top - 130, 32, COMBO);
            let hint = '';
            if (sim.state === 'RUNNING' && sim.survivalTime < 5) {
                hint = sim.cooldownLeft > 0 ? '冷却中…' : '按住蓄力 · 松手发射';
            } else if (sim.state === 'RUNNING' && sim.cooldownLeft > 0 && !sim.charging) {
                hint = '';
            }
            put('playHint', hint, 0, -120, 26, TEXT);
            put('charge', sim.charging ? (sim.chargeRatio >= 1 ? '满蓄力' : '蓄力 ' + Math.round(sim.chargeRatio * 100) + '%') : '', 0, 120, 26, ENERGY);
            const label = ComboSystem.labelFor(combo);
            void label;
            put('comboText', this.comboTextTime > 0 ? this.comboText : '', 0, 230, 52, COMBO);
            put('phase', this.phaseTextTime > 0 ? this.phaseText : '', 0, -230, 36, sim.difficulty.overload ? DANGER : ENERGY);
        } else {
            for (const k of ['score', 'hp', 'combo', 'playHint', 'charge', 'comboText', 'phase']) {
                put(k, '', 0, 0, 26, TEXT);
            }
        }

        if (sim.state === 'PAUSED') {
            put('panelTitle', this.screens.confirmRestart ? '重新开始本局？' : '已暂停', 0, this.screens.confirmRestart ? 80 : 150, 48, TEXT);
        } else if (sim.state === 'RESULT' && sim.lastResult) {
            const r = sim.lastResult;
            put('panelTitle', '核心被摧毁', 0, 260, 52, DANGER);
            put('resultScore', String(r.score), 0, 160, 80, TEXT);
            put('resultBest', (r.isNewBest ? '新纪录！ ' : '') + '最高分 ' + r.bestScore, 0, 90, 30, r.isNewBest ? hex(C.coin) : TEXT);
            put('resultTime', '生存时间 ' + r.survivalTime.toFixed(1) + ' 秒', 0, 20, 30, TEXT);
            put('resultCombo', '最高连击 ' + r.maxCombo, 0, -30, 30, COMBO);
            put('resultBonus', '含生存奖励 ' + r.survivalBonus, 0, -80, 24, TEXT);
        } else {
            put('panelTitle', '', 0, 150, 48, TEXT);
        }
        if (sim.state !== 'RESULT') {
            for (const k of ['resultScore', 'resultBest', 'resultTime', 'resultCombo', 'resultBonus']) {
                put(k, '', 0, 0, 26, TEXT);
            }
        }

        for (const b of this.screens.buttons(sim.state, this.audio.enabled)) {
            put('btn_' + b.id, b.label, b.x, b.y, b.icon ? 30 : 34, TEXT);
        }
        for (const id of ['start', 'sound', 'pause', 'resume', 'restart', 'home', 'again']) {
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
