/**
 * Browser preview renderer for stage 1.
 * It drives the same GameSimulation used by the Cocos project and only draws.
 * Built into preview/overkill-preview.js by tools/build-preview.mjs.
 */
import { EnemyType, GameConfig } from '../assets/scripts/core/GameConfig';
import { GameSimulation } from '../assets/scripts/gameplay/GameSimulation';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const sim = new GameSimulation();

const C = GameConfig.colors;
const ENEMY_COLORS: Record<EnemyType, string> = {
    NORMAL: C.danger,
    ARMORED: C.armored,
    BOMBER: C.bomber,
    RUSHER: C.danger,
};

let scale = 1;
let viewW = GameConfig.design.width;
let viewH = GameConfig.design.height;
let time = 0;

function resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const availW = window.innerWidth;
    const availH = window.innerHeight;
    // fitWidth: the design width fills the window width, unless that would
    // crop the design height; then fit the height instead (letterbox sides).
    scale = availW / GameConfig.design.width;
    if (availH / scale < GameConfig.design.height) {
        scale = availH / GameConfig.design.height;
    }
    viewW = availW / scale;
    viewH = availH / scale;
    canvas.style.width = availW + 'px';
    canvas.style.height = availH + 'px';
    canvas.width = Math.round(availW * dpr);
    canvas.height = Math.round(availH * dpr);
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
    sim.setBounds(viewW / 2, viewH / 2);
}

function rgba(hex: string, alpha: number): string {
    const n = parseInt(hex.slice(1), 16);
    return 'rgba(' + ((n >> 16) & 255) + ', ' + ((n >> 8) & 255) + ', ' + (n & 255) + ', ' + alpha + ')';
}

function polygon(x: number, y: number, radius: number, sides: number, rotation: number): void {
    ctx.beginPath();
    for (let i = 0; i < sides; i++) {
        const a = rotation + (Math.PI * 2 * i) / sides;
        const px = x + Math.cos(a) * radius;
        const py = y - Math.sin(a) * radius;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
    }
    ctx.closePath();
}

function circle(x: number, y: number, r: number): void {
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0, r), 0, Math.PI * 2);
}

function drawEnemy(type: EnemyType, x: number, y: number, radius: number, hp: number, maxHp: number, flash: boolean): void {
    const color = ENEMY_COLORS[type];
    if (type === 'ARMORED') {
        polygon(x, y, radius, 6, Math.PI / 6);
        ctx.fillStyle = flash ? '#FFFFFF' : rgba(C.armored, 0.35);
        ctx.fill();
        ctx.lineWidth = 4;
        ctx.strokeStyle = flash ? '#FFFFFF' : color;
        ctx.stroke();
        if (hp < maxHp) {
            polygon(x, y, radius * 0.5, 6, Math.PI / 6);
            ctx.lineWidth = 2;
            ctx.strokeStyle = rgba(C.text, 0.63);
            ctx.stroke();
        }
        return;
    }
    if (type === 'BOMBER') {
        polygon(x, y, radius, 4, Math.PI / 4);
        ctx.fillStyle = flash ? '#FFFFFF' : rgba(C.bomber, 0.43);
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = flash ? '#FFFFFF' : color;
        ctx.stroke();
        circle(x, y, radius * 0.28);
        ctx.fillStyle = flash ? '#FFFFFF' : color;
        ctx.fill();
        return;
    }
    if (type === 'RUSHER') {
        polygon(x, y, radius * 1.25, 3, Math.atan2(y, -x));
        ctx.fillStyle = flash ? '#FFFFFF' : color;
        ctx.fill();
        return;
    }
    circle(x, y, radius);
    ctx.fillStyle = flash ? '#FFFFFF' : rgba(C.danger, 0.47);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = flash ? '#FFFFFF' : color;
    ctx.stroke();
}

function drawCore(): void {
    const core = sim.core;
    const pulse = 1 + Math.sin(time * 3) * 0.05;
    const dead = sim.state === 'GAME_OVER';
    const base = core.hurtTime > 0 ? C.danger : C.energy;
    const ringRadius = core.radius + 22;

    ctx.lineWidth = 5;
    circle(0, 0, ringRadius);
    ctx.strokeStyle = rgba(C.energy, 0.2);
    ctx.stroke();
    const ready = 1 - sim.cooldownRatio;
    if (sim.state === 'RUNNING' && ready > 0) {
        ctx.beginPath();
        // Canvas y axis points down, so mirror the Cocos arc.
        ctx.arc(0, 0, ringRadius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ready, false);
        ctx.lineWidth = 5;
        ctx.strokeStyle = sim.rejectFlash > 0 ? C.danger : C.energy;
        ctx.stroke();
    }

    ctx.lineWidth = 2;
    circle(0, 0, (core.radius + 10) * pulse);
    ctx.strokeStyle = rgba(base, 0.47);
    ctx.stroke();

    circle(0, 0, core.radius * pulse);
    ctx.fillStyle = rgba(base, dead ? 0.16 : 0.35);
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = dead ? rgba(C.danger, 0.63) : base;
    ctx.stroke();

    circle(0, 0, core.radius * 0.35);
    ctx.fillStyle = dead ? C.danger : '#FFFFFF';
    ctx.fill();
}

function text(value: string, y: number, size: number, color: string): void {
    if (!value) return;
    ctx.fillStyle = color;
    ctx.font = size + 'px system-ui, "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(value, 0, y);
}

function draw(): void {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#05070f';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();

    ctx.save();
    ctx.translate(viewW / 2, viewH / 2);
    ctx.fillStyle = C.background;
    ctx.fillRect(-viewW / 2, -viewH / 2, viewW, viewH);

    ctx.lineWidth = 1;
    circle(0, 0, GameConfig.shockwave.maxRadius);
    ctx.strokeStyle = rgba(C.energy, 0.11);
    ctx.stroke();

    for (const fx of sim.deathFx) {
        const t = fx.age / fx.life;
        ctx.lineWidth = 3;
        circle(fx.x, -fx.y, fx.radius * (1 + t * 1.2));
        ctx.strokeStyle = rgba(ENEMY_COLORS[fx.type], 0.86 * (1 - t));
        ctx.stroke();
    }

    for (const fx of sim.explosionFx) {
        const t = fx.age / fx.life;
        const radius = fx.radius * (0.35 + 0.65 * t);
        circle(fx.x, -fx.y, radius);
        ctx.fillStyle = rgba(C.bomber, 0.27 * (1 - t));
        ctx.fill();
        ctx.lineWidth = 4;
        ctx.strokeStyle = rgba(C.bomber, 1 - t);
        ctx.stroke();
    }

    for (const e of sim.enemies) {
        if (e.alive) drawEnemy(e.type, e.x, -e.y, e.radius, e.hp, e.maxHp, e.hitFlash > 0);
    }

    for (const wave of sim.shockwaves) {
        const alpha = wave.alpha;
        circle(0, 0, wave.radius);
        ctx.lineWidth = 10;
        ctx.strokeStyle = rgba(C.energy, alpha * 0.25);
        ctx.stroke();
        ctx.lineWidth = 4;
        ctx.strokeStyle = rgba(C.energy, alpha);
        ctx.stroke();
    }

    drawCore();

    if (sim.state === 'READY') {
        text('OVERKILL 过载', -150, 44, C.text);
        text('点击屏幕开始', -80, 26, C.text);
    } else {
        text('核心 HP ' + sim.core.hp + ' / ' + sim.core.maxHp, -560, 34, C.text);
        if (sim.state === 'GAME_OVER') {
            text('核心被摧毁', -150, 44, C.text);
            text('点击屏幕重新开始', -80, 26, C.text);
        } else if (sim.survivalTime < 4) {
            text('点击任意位置释放冲击波', -80, 26, C.text);
        }
    }
    ctx.restore();
}

let last = performance.now();
function frame(now: number): void {
    const dt = (now - last) / 1000;
    last = now;
    time += dt;
    sim.update(dt);
    draw();
    requestAnimationFrame(frame);
}

canvas.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    sim.tap();
});
window.addEventListener('resize', resize);
resize();
requestAnimationFrame(frame);

// Exposed for automated checks only.
(window as unknown as { __overkill: GameSimulation }).__overkill = sim;
