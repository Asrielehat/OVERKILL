/**
 * Browser preview renderer for stages 1-2.
 * Drives the same GameSimulation and Screens layout as the Cocos project.
 * Control: press and hold to charge, release to fire.
 * Built into preview/overkill-preview.js by tools/build-preview.mjs.
 */
import { EnemyType, GameConfig } from '../assets/scripts/core/GameConfig';
import { ComboSystem } from '../assets/scripts/gameplay/ComboSystem';
import { GameSimulation } from '../assets/scripts/gameplay/GameSimulation';
import { ToneSynth } from '../assets/scripts/systems/ToneSynth';
import { ButtonId, Screens } from '../assets/scripts/ui/Screens';
import { ChargeVisuals } from '../assets/scripts/ui/ChargeVisuals';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const sim = new GameSimulation();
const screens = new Screens();
const audio = new ToneSynth();

const C = GameConfig.colors;
const ENEMY_COLORS: Record<EnemyType, string> = {
    NORMAL: C.danger,
    ARMORED: C.armored,
    BOMBER: C.bomber,
    RUSHER: C.danger,
};

let scale = 1;
let viewW: number = GameConfig.design.width;
let viewH: number = GameConfig.design.height;
let time = 0;
let pointerTarget: ButtonId | 'play' | null = null;
let activePointer: number | null = null;
let comboText = '';
let comboTextTime = 0;
let phaseText = '';
let phaseTextTime = 0;

function resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const availW = window.innerWidth;
    const availH = window.innerHeight;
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

/** Screen pixel -> design units, origin center, y up. */
function toLocal(e: PointerEvent): { x: number; y: number } {
    const rect = canvas.getBoundingClientRect();
    return {
        x: (e.clientX - rect.left) / scale - viewW / 2,
        y: viewH / 2 - (e.clientY - rect.top) / scale,
    };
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

function roundRect(x: number, y: number, w: number, h: number, r: number): void {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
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
    const pulseSpeed = sim.charging ? 3 + 10 * sim.chargeRatio : 3;
    const pulse = 1 + Math.sin(time * pulseSpeed) * (sim.charging ? 0.05 + 0.05 * sim.chargeRatio : 0.05);
    const dead = sim.state === 'RESULT';
    const base = core.hurtTime > 0 ? C.danger : C.energy;
    const ringRadius = core.radius + 22;
    const running = sim.state === 'RUNNING' || sim.state === 'PAUSED';
    const ratio = sim.chargeRatio;

    drawChargeField();

    ctx.lineWidth = 5;
    circle(0, 0, ringRadius);
    ctx.strokeStyle = rgba(C.energy, 0.2);
    ctx.stroke();
    if (running) {
        if (sim.charging) {
            ctx.beginPath();
            ctx.arc(0, 0, ringRadius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.001, sim.chargeRatio), false);
            ctx.lineWidth = 7;
            ctx.strokeStyle = sim.chargeRatio >= 1 ? '#FFFFFF' : C.energy;
            ctx.stroke();
            ctx.lineWidth = 2;
            circle(0, 0, sim.chargeRadius);
            ctx.strokeStyle = rgba(C.energy, 0.43);
            ctx.stroke();
        } else {
            const ready = 1 - sim.cooldownRatio;
            if (ready > 0) {
                ctx.beginPath();
                ctx.arc(0, 0, ringRadius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ready, false);
                ctx.lineWidth = 5;
                ctx.strokeStyle = sim.rejectFlash > 0 ? C.danger : rgba(C.energy, sim.cooldownLeft > 0 ? 0.6 : 1);
                ctx.stroke();
            }
        }
    }

    // Charge tremor moves only the core body; rings, beams and the preview stay fixed.
    const tremor = ChargeVisuals.coreTremor(sim.charging, ratio, sim.chargeTime);
    const scale = pulse * ChargeVisuals.coreScale(sim.charging, ratio, sim.chargeTime);
    const tx = tremor.x;
    const ty = -tremor.y;

    if (sim.charging) {
        const halo = ChargeVisuals.haloRadius(ratio, core.radius);
        for (let i = 3; i >= 1; i--) {
            circle(tx, ty, halo * (0.6 + i * 0.22));
            ctx.fillStyle = rgba(C.energy, ((14 + 22 * ratio) * (4 - i) / 1.5) / 255);
            ctx.fill();
        }
        ctx.lineWidth = 2;
        circle(-tx * 0.8, -ty * 0.8, core.radius * scale);
        ctx.strokeStyle = rgba(C.energy, 0.27);
        ctx.stroke();
    }

    ctx.lineWidth = 2;
    circle(tx, ty, (core.radius + 10) * scale);
    ctx.strokeStyle = rgba(base, 0.47);
    ctx.stroke();

    circle(tx, ty, core.radius * scale);
    ctx.fillStyle = rgba(base, dead ? 0.16 : sim.charging ? (110 + Math.round(80 * ratio)) / 255 : 0.35);
    ctx.fill();

    if (sim.charging) {
        circle(tx, ty, core.radius * scale * (0.3 + 0.65 * ratio));
        ctx.fillStyle = rgba(C.energy, 0.78);
        ctx.fill();
        if (ratio > 0.5) {
            circle(tx, ty, core.radius * scale * (0.2 + 0.45 * ratio));
            ctx.fillStyle = rgba('#FFFFFF', (220 * (ratio - 0.5) * 2) / 255);
            ctx.fill();
        }
    }

    ctx.lineWidth = sim.charging ? 4 + 2 * ratio : 4;
    circle(tx, ty, core.radius * scale);
    ctx.strokeStyle = dead ? rgba(C.danger, 0.63) : sim.charging && ratio >= 1 ? '#FFFFFF' : base;
    ctx.stroke();
    if (!sim.charging) {
        circle(0, 0, core.radius * 0.35);
        ctx.fillStyle = dead ? C.danger : '#FFFFFF';
        ctx.fill();
    }
}

function drawChargeField(): void {
    if (!sim.charging) return;
    const ratio = sim.chargeRatio;
    const coreR = sim.core.radius;
    for (const ring of ChargeVisuals.collapsingRings(sim.chargeTime, ratio, coreR)) {
        ctx.lineWidth = ring.width;
        circle(0, 0, ring.radius);
        ctx.strokeStyle = rgba(C.energy, ring.alpha);
        ctx.stroke();
    }
    ctx.beginPath();
    for (const b of ChargeVisuals.beams(sim.chargeTime, ratio, coreR)) {
        const cx = Math.cos(b.angle);
        const cy = Math.sin(b.angle);
        ctx.moveTo(cx * b.outer, -cy * b.outer);
        ctx.lineTo(cx * b.inner, -cy * b.inner);
    }
    ctx.lineWidth = 2 + 2 * ratio;
    ctx.strokeStyle = rgba(C.energy, 0.35 + 0.55 * ratio);
    ctx.stroke();
}

function drawEnergyParticles(): void {
    for (const p of sim.particles) {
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
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(tailX, -tailY);
            ctx.lineTo(midX, -midY);
            ctx.lineWidth = p.size * 0.5;
            ctx.strokeStyle = rgba(C.energy, 0.25 + 0.2 * near);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(midX, -midY);
            ctx.lineTo(p.x, -p.y);
            ctx.lineWidth = p.size * (0.9 + near * 0.7);
            ctx.strokeStyle = rgba(C.energy, 0.6 + 0.35 * near);
            ctx.stroke();
            circle(p.x, -p.y, p.size * (0.7 + near * 0.7));
            ctx.fillStyle = near > 0.45 ? '#FFFFFF' : C.energy;
            ctx.fill();
        } else {
            const t = 1 - p.age / p.life;
            const len = Math.min(40, 10 + speed * 0.05);
            ctx.lineWidth = p.size * t + 0.5;
            ctx.beginPath();
            ctx.moveTo(p.x - dx * len, -(p.y - dy * len));
            ctx.lineTo(p.x, -p.y);
            ctx.strokeStyle = rgba(p.color, 0.94 * t);
            ctx.stroke();
        }
    }
}

function drawReleaseFx(): void {
    const fx = sim.releaseFx;
    if (!fx) return;
    const look = ChargeVisuals.releaseLook(fx.age, fx.life, fx.charge, fx.radius);
    if (!look) return;
    const spikes = 12;
    ctx.lineWidth = 3 + 3 * fx.charge;
    ctx.beginPath();
    for (let i = 0; i < spikes; i++) {
        const a = (i / spikes) * Math.PI * 2 + fx.charge;
        const r0 = 30 + look.spikeLength * 0.35;
        const r1 = r0 + look.spikeLength * (i % 2 === 0 ? 1 : 0.6);
        ctx.moveTo(Math.cos(a) * r0, -Math.sin(a) * r0);
        ctx.lineTo(Math.cos(a) * r1, -Math.sin(a) * r1);
    }
    ctx.strokeStyle = rgba('#FFFFFF', look.spikeAlpha);
    ctx.stroke();
    ctx.lineWidth = 6 + 6 * fx.charge;
    circle(0, 0, look.burstRadius);
    ctx.strokeStyle = rgba('#FFFFFF', look.burstAlpha);
    ctx.stroke();
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    circle(0, 0, look.flashRadius * 1.5);
    ctx.fillStyle = rgba(C.energy, 0.63 * look.flashAlpha);
    ctx.fill();
    circle(0, 0, look.flashRadius);
    ctx.fillStyle = rgba('#FFFFFF', look.flashAlpha);
    ctx.fill();
    ctx.restore();
}

function text(value: string, x: number, y: number, size: number, color: string): void {
    if (!value) return;
    ctx.fillStyle = color;
    ctx.font = size + 'px system-ui, "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(value, x, -y);
}

function drawButtons(): void {
    for (const b of screens.buttons(sim.state, audio.enabled)) {
        roundRect(b.x - b.w / 2, -b.y - b.h / 2, b.w, b.h, 16);
        ctx.fillStyle = b.id === 'start' || b.id === 'again' || b.id === 'resume' ? rgba(C.energy, 0.2) : 'rgba(20, 30, 52, 0.86)';
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = b.id === 'restart' && screens.confirmRestart ? C.danger : C.energy;
        ctx.stroke();
        text(b.label, b.x, b.y, b.icon ? 30 : 34, C.text);
    }
}

function draw(): void {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#05070f';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();

    const top = viewH / 2;
    ctx.save();
    ctx.translate(viewW / 2, viewH / 2);
    ctx.fillStyle = C.background;
    ctx.fillRect(-viewW / 2, -viewH / 2, viewW, viewH);

    const shakeX = sim.shake > 0 ? (Math.random() * 2 - 1) * sim.shake : 0;
    const shakeY = sim.shake > 0 ? (Math.random() * 2 - 1) * sim.shake : 0;
    ctx.save();
    ctx.translate(shakeX, shakeY);

    if (sim.state !== 'HOME') {
        ctx.lineWidth = 1;
        circle(0, 0, GameConfig.shockwave.maxRadius);
        ctx.strokeStyle = rgba(C.energy, 0.11);
        ctx.stroke();

        for (const p of sim.particles) {
            if (!p.active || p.kind !== 'burst') continue;
            const t = 1 - p.age / p.life;
            circle(p.x, -p.y, p.size * t + 0.5);
            ctx.fillStyle = rgba(p.color, 0.9 * t);
            ctx.fill();
        }
        drawEnergyParticles();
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
        drawReleaseFx();
        for (const wave of sim.shockwaves) {
            const alpha = wave.alpha;
            circle(0, 0, wave.radius);
            ctx.lineWidth = 16 + 14 * wave.charge;
            ctx.strokeStyle = rgba(C.energy, alpha * 0.18);
            ctx.stroke();
            ctx.lineWidth = 10 + 6 * wave.charge;
            ctx.strokeStyle = rgba(C.energy, alpha * 0.25);
            ctx.stroke();
            ctx.lineWidth = 4 + 2 * wave.charge;
            ctx.strokeStyle = rgba(C.energy, alpha);
            ctx.stroke();
            ctx.lineWidth = 2 + 2 * wave.charge;
            ctx.strokeStyle = rgba('#FFFFFF', alpha * (0.45 + 0.5 * wave.charge));
            ctx.stroke();
        }
    }
    drawCore();
    ctx.restore();

    if (sim.flash > 0) {
        ctx.fillStyle = rgba(sim.flashColor, 0.27 * (sim.flash / GameConfig.feedback.flashTime));
        ctx.fillRect(-viewW / 2, -viewH / 2, viewW, viewH);
    }

    if (sim.state === 'HOME') {
        text('OVERKILL', 0, 250, 84, C.energy);
        text('过载', 0, 165, 40, C.text);
        text('最高分 ' + sim.bestScore, 0, 60, 30, C.text);
        text('按住蓄力 · 松手发射冲击波', 0, -60, 26, C.text);
    } else {
        text(String(sim.score), 0, top - 70, 56, C.text);
        text('HP ' + sim.core.hp + ' / ' + sim.core.maxHp, -280, top - 70, 30, sim.core.hp <= 1 ? C.danger : C.text);
        if (sim.combo.count >= 2) text(sim.combo.count + ' 连击', 0, top - 130, 32, C.combo);
        if (sim.state === 'RUNNING' && sim.survivalTime < 5) {
            text(sim.cooldownLeft > 0 ? '冷却中…' : '按住蓄力 · 松手发射', 0, -120, 26, C.text);
        }
        if (sim.charging) {
            text(sim.chargeRatio >= 1 ? '满蓄力' : '蓄力 ' + Math.round(sim.chargeRatio * 100) + '%', 0, 120, 26, C.energy);
        }
        if (comboTextTime > 0) text(comboText, 0, 230, 52, C.combo);
        if (phaseTextTime > 0) text(phaseText, 0, -230, 36, sim.difficulty.overload ? C.danger : C.energy);
    }

    if (sim.state === 'PAUSED' || sim.state === 'RESULT') {
        ctx.fillStyle = 'rgba(5, 7, 15, 0.67)';
        ctx.fillRect(-viewW / 2, -viewH / 2, viewW, viewH);
        const panelTop = sim.state === 'RESULT' ? 340 : 300;
        const panelH = sim.state === 'RESULT' ? 760 : 700;
        roundRect(-300, -panelTop, 600, panelH, 24);
        ctx.fillStyle = 'rgba(16, 24, 44, 0.92)';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = rgba(C.energy, 0.47);
        ctx.stroke();
    }
    if (sim.state === 'PAUSED') {
        text(screens.confirmRestart ? '重新开始本局？' : '已暂停', 0, screens.confirmRestart ? 80 : 150, 48, C.text);
    }
    if (sim.state === 'RESULT' && sim.lastResult) {
        const r = sim.lastResult;
        text('核心被摧毁', 0, 260, 52, C.danger);
        text(String(r.score), 0, 160, 80, C.text);
        text((r.isNewBest ? '新纪录！ ' : '') + '最高分 ' + r.bestScore, 0, 90, 30, r.isNewBest ? C.coin : C.text);
        text('生存时间 ' + r.survivalTime.toFixed(1) + ' 秒', 0, 20, 30, C.text);
        text('最高连击 ' + r.maxCombo, 0, -30, 30, C.combo);
        text('含生存奖励 ' + r.survivalBonus, 0, -80, 24, C.text);
    }
    drawButtons();
    ctx.restore();
}

function activate(id: ButtonId): void {
    audio.play('button');
    switch (id) {
        case 'start':
        case 'again':
            screens.confirmRestart = false;
            sim.startRound();
            break;
        case 'sound':
            audio.enabled = !audio.enabled;
            break;
        case 'pause':
            sim.pause();
            break;
        case 'resume':
            screens.confirmRestart = false;
            sim.resume();
            break;
        case 'restart':
            if (screens.confirmRestart) {
                screens.confirmRestart = false;
                sim.startRound();
            } else {
                screens.confirmRestart = true;
            }
            break;
        case 'home':
            screens.confirmRestart = false;
            sim.goHome();
            break;
    }
}

canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (activePointer !== null) return;
    activePointer = e.pointerId;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    audio.unlock();
    const p = toLocal(e);
    const button = screens.hit(sim.state, audio.enabled, p.x, p.y);
    if (button) {
        pointerTarget = button;
    } else if (sim.state === 'RUNNING') {
        pointerTarget = 'play';
        sim.press();
    } else {
        pointerTarget = null;
    }
});
canvas.addEventListener('pointerup', (e) => {
    if (activePointer !== null && e.pointerId !== activePointer) return;
    activePointer = null;
    const target = pointerTarget;
    pointerTarget = null;
    if (target === 'play') {
        sim.release();
    } else if (target) {
        const p = toLocal(e);
        if (screens.hit(sim.state, audio.enabled, p.x, p.y) === target) activate(target);
    }
});
canvas.addEventListener('pointercancel', () => {
    activePointer = null;
    pointerTarget = null;
    sim.cancelCharge();
});
window.addEventListener('blur', () => {
    activePointer = null;
    pointerTarget = null;
    sim.onBackground();
});
document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        activePointer = null;
        pointerTarget = null;
        sim.onBackground();
    }
});

sim.events.on('chargeStart', () => audio.play('charge'));
sim.events.on('shockwave', (p) => audio.play('fire', 0.8 + p.charge * 0.5));
sim.events.on('enemyKilled', (p) => audio.play(p.type === 'ARMORED' ? 'armor' : 'kill'));
sim.events.on('explosion', () => audio.play('explosion'));
sim.events.on('comboThreshold', (p) => {
    audio.play('combo', 1 + p.combo / 50);
    comboText = p.label;
    comboTextTime = GameConfig.feedback.comboTextTime;
});
sim.events.on('coreHit', () => audio.play('hurt'));
sim.events.on('gameOver', () => audio.play('gameover'));
sim.events.on('phaseChange', (p) => {
    if (p.name) {
        phaseText = p.name;
        phaseTextTime = 1.6;
    }
});

let last = performance.now();
function frame(now: number): void {
    const dt = (now - last) / 1000;
    last = now;
    time += dt;
    sim.update(dt);
    if (comboTextTime > 0) comboTextTime -= dt;
    if (phaseTextTime > 0) phaseTextTime -= dt;
    draw();
    requestAnimationFrame(frame);
}
window.addEventListener('resize', resize);
resize();
requestAnimationFrame(frame);

(window as unknown as { __overkill: GameSimulation; __screens: Screens; __audio: ToneSynth }).__overkill = sim;
(window as unknown as { __screens: Screens }).__screens = screens;
(window as unknown as { __audio: ToneSynth }).__audio = audio;
void ComboSystem;
