import {
    _decorator,
    Color,
    Component,
    EventTouch,
    Graphics,
    HorizontalTextAlignment,
    Input,
    input,
    Label,
    Node,
    UITransform,
    VerticalTextAlignment,
    view,
} from 'cc';
import { EnemyType, GameConfig } from '../core/GameConfig';
import { GameSimulation } from '../gameplay/GameSimulation';

const { ccclass } = _decorator;

function hex(value: string, alpha = 255): Color {
    const n = parseInt(value.slice(1), 16);
    return new Color((n >> 16) & 255, (n >> 8) & 255, n & 255, alpha);
}

const BACKGROUND = hex(GameConfig.colors.background);
const ENERGY = hex(GameConfig.colors.energy);
const DANGER = hex(GameConfig.colors.danger);
const TEXT = hex(GameConfig.colors.text);
const WHITE = new Color(255, 255, 255, 255);

const ENEMY_COLORS: Record<EnemyType, Color> = {
    NORMAL: DANGER,
    ARMORED: hex(GameConfig.colors.armored),
    BOMBER: hex(GameConfig.colors.bomber),
    RUSHER: DANGER,
};

/**
 * Stage 1 view. The rules live in gameplay/GameSimulation.ts (no engine
 * imports). This component forwards taps, advances the simulation and draws
 * its state with Graphics. It is attached to the Boot node in Main.scene.
 */
@ccclass('Boot')
export class Boot extends Component {
    private readonly sim = new GameSimulation();
    private background!: Graphics;
    private world!: Graphics;
    private hpLabel!: Label;
    private centerLabel!: Label;
    private hintLabel!: Label;
    private time = 0;
    private drawnWidth = 0;
    private drawnHeight = 0;
    private lastHpText = '';
    private lastCenterText = '';
    private lastHintText = '';

    onLoad(): void {
        const ui = this.getComponent(UITransform);
        if (!ui) {
            throw new Error('Boot requires a UITransform sized to the design resolution.');
        }
        this.background = this.makeLayer('Background');
        this.world = this.makeLayer('World');
        this.hpLabel = this.makeLabel('CoreHp', 0, 560, 34, TEXT);
        this.centerLabel = this.makeLabel('CenterMessage', 0, 150, 44, TEXT);
        this.hintLabel = this.makeLabel('Hint', 0, 80, 26, TEXT);
        this.refreshBounds();
        console.log('[OVERKILL] stage 1 ready ' + this.drawnWidth + 'x' + this.drawnHeight);
    }

    onEnable(): void {
        input.on(Input.EventType.TOUCH_END, this.onTap, this);
    }

    onDisable(): void {
        input.off(Input.EventType.TOUCH_END, this.onTap, this);
    }

    update(dt: number): void {
        this.time += dt;
        this.refreshBounds();
        this.sim.update(dt);
        this.draw();
        this.updateLabels();
    }

    private onTap(_event: EventTouch): void {
        this.sim.tap();
    }

    private refreshBounds(): void {
        const visible = view.getVisibleSize();
        const width = Math.max(GameConfig.design.width, visible.width || 0);
        const height = Math.max(GameConfig.design.height, visible.height || 0);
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

        // Range guide: the shockwave cannot go past this circle.
        g.lineWidth = 1;
        g.strokeColor = hex(GameConfig.colors.energy, 28);
        g.circle(0, 0, GameConfig.shockwave.maxRadius);
        g.stroke();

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
            g.fillColor = hex(GameConfig.colors.bomber, Math.round(70 * (1 - t)));
            g.circle(fx.x, fx.y, radius);
            g.fill();
            g.lineWidth = 4;
            g.strokeColor = hex(GameConfig.colors.bomber, Math.round(255 * (1 - t)));
            g.circle(fx.x, fx.y, radius);
            g.stroke();
        }

        for (const enemy of sim.enemies) {
            if (enemy.alive) {
                this.drawEnemy(g, enemy.type, enemy.x, enemy.y, enemy.radius, enemy.hp, enemy.maxHp, enemy.hitFlash > 0);
            }
        }

        for (const wave of sim.shockwaves) {
            const alpha = Math.round(255 * wave.alpha);
            g.lineWidth = 10;
            g.strokeColor = hex(GameConfig.colors.energy, Math.round(alpha * 0.25));
            g.circle(0, 0, wave.radius);
            g.stroke();
            g.lineWidth = 4;
            g.strokeColor = hex(GameConfig.colors.energy, alpha);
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
            g.fillColor = flashing ? WHITE : hex(GameConfig.colors.armored, 90);
            g.fill();
            g.lineWidth = 4;
            g.strokeColor = flashing ? WHITE : color;
            this.polygon(g, x, y, radius, 6, Math.PI / 6);
            g.stroke();
            // Inner plate shows remaining armor while hp is above 1.
            if (hp < maxHp) {
                g.lineWidth = 2;
                g.strokeColor = hex(GameConfig.colors.text, 160);
                this.polygon(g, x, y, radius * 0.5, 6, Math.PI / 6);
                g.stroke();
            }
            return;
        }
        if (type === 'BOMBER') {
            this.polygon(g, x, y, radius, 4, Math.PI / 4);
            g.fillColor = flashing ? WHITE : hex(GameConfig.colors.bomber, 110);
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
        g.fillColor = flashing ? WHITE : hex(GameConfig.colors.danger, 120);
        g.circle(x, y, radius);
        g.fill();
        g.lineWidth = 3;
        g.strokeColor = flashing ? WHITE : color;
        g.circle(x, y, radius);
        g.stroke();
    }

    private drawCore(g: Graphics): void {
        const sim = this.sim;
        const core = sim.core;
        const pulse = 1 + Math.sin(this.time * 3) * 0.05;
        const hurt = core.hurtTime > 0;
        const base = hurt ? DANGER : ENERGY;
        const dead = sim.state === 'GAME_OVER';

        // Cooldown ring: fills back up as the shockwave recharges.
        const ringRadius = core.radius + 22;
        g.lineWidth = 5;
        g.strokeColor = hex(GameConfig.colors.energy, 50);
        g.circle(0, 0, ringRadius);
        g.stroke();
        const ready = 1 - sim.cooldownRatio;
        if (sim.state === 'RUNNING' && ready > 0) {
            g.lineWidth = 5;
            g.strokeColor = sim.rejectFlash > 0 ? DANGER : ENERGY;
            g.arc(0, 0, ringRadius, Math.PI / 2, Math.PI / 2 - Math.PI * 2 * ready, true);
            g.stroke();
        }

        g.lineWidth = 2;
        g.strokeColor = this.withAlpha(base, 120);
        g.circle(0, 0, (core.radius + 10) * pulse);
        g.stroke();

        g.fillColor = this.withAlpha(base, dead ? 40 : 90);
        g.circle(0, 0, core.radius * pulse);
        g.fill();
        g.lineWidth = 4;
        g.strokeColor = dead ? hex(GameConfig.colors.danger, 160) : base;
        g.circle(0, 0, core.radius * pulse);
        g.stroke();
        g.fillColor = dead ? DANGER : WHITE;
        g.circle(0, 0, core.radius * 0.35);
        g.fill();
    }

    private polygon(g: Graphics, x: number, y: number, radius: number, sides: number, rotation: number): void {
        for (let i = 0; i < sides; i++) {
            const a = rotation + (Math.PI * 2 * i) / sides;
            const px = x + Math.cos(a) * radius;
            const py = y + Math.sin(a) * radius;
            if (i === 0) {
                g.moveTo(px, py);
            } else {
                g.lineTo(px, py);
            }
        }
        g.close();
    }

    private withAlpha(color: Color, alpha: number): Color {
        return new Color(color.r, color.g, color.b, alpha);
    }

    private updateLabels(): void {
        const sim = this.sim;
        let hp = '';
        let center = '';
        let hint = '';
        if (sim.state === 'READY') {
            center = 'OVERKILL 过载';
            hint = '点击屏幕开始';
        } else {
            hp = '核心 HP ' + sim.core.hp + ' / ' + sim.core.maxHp;
            if (sim.state === 'GAME_OVER') {
                center = '核心被摧毁';
                hint = '点击屏幕重新开始';
            } else if (sim.survivalTime < 4) {
                hint = '点击任意位置释放冲击波';
            }
        }
        if (hp !== this.lastHpText) {
            this.hpLabel.string = hp;
            this.lastHpText = hp;
        }
        if (center !== this.lastCenterText) {
            this.centerLabel.string = center;
            this.lastCenterText = center;
        }
        if (hint !== this.lastHintText) {
            this.hintLabel.string = hint;
            this.lastHintText = hint;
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
        ui.setContentSize(680, fontSize + 16);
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
