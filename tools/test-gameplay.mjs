// Headless checks for the gameplay rules in assets/scripts (engine-independent).
// Covers the hold-to-charge / release-to-fire control, stage 1 rules, and
// stage 2 systems (screens, pause, score, combo, difficulty, 5+ round loop).
// Usage: cd tools && npm run test:gameplay
import { execFileSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const tools = dirname(fileURLToPath(import.meta.url));
const root = join(tools, '..');
const out = join(tools, '.test-build');
rmSync(out, { recursive: true, force: true });

const tsc = join(tools, 'node_modules', 'typescript', 'bin', 'tsc');
execFileSync(process.execPath, [
    tsc,
    '--target', 'ES2017',
    '--module', 'commonjs',
    '--moduleResolution', 'node',
    '--strict',
    '--skipLibCheck',
    '--useDefineForClassFields', 'false',
    '--rootDir', join(root, 'assets', 'scripts'),
    '--outDir', out,
    join(root, 'assets', 'scripts', 'gameplay', 'GameSimulation.ts'),
    join(root, 'assets', 'scripts', 'ui', 'Screens.ts'),
], { stdio: 'inherit' });
writeFileSync(join(out, 'package.json'), '{"type":"commonjs"}');

const require = createRequire(import.meta.url);
const { GameSimulation } = require(join(out, 'gameplay', 'GameSimulation.js'));
const { GameConfig } = require(join(out, 'core', 'GameConfig.js'));
const { DifficultySystem } = require(join(out, 'systems', 'DifficultySystem.js'));
const { Screens } = require(join(out, 'ui', 'Screens.js'));

let passed = 0;
let failed = 0;
function check(name, condition, detail = '') {
    if (condition) {
        passed++;
        console.log('PASS ' + name);
    } else {
        failed++;
        console.error('FAIL ' + name + (detail ? ' :: ' + detail : ''));
    }
}

const STEP = 1 / 60;
function run(sim, seconds) {
    const frames = Math.round(seconds / STEP);
    for (let i = 0; i < frames; i++) sim.update(STEP);
}
function runUntil(sim, predicate, maxSeconds = 10) {
    const frames = Math.round(maxSeconds / STEP);
    for (let i = 0; i < frames; i++) {
        sim.update(STEP);
        if (predicate()) return true;
    }
    return predicate();
}
/** Press, hold for `hold` seconds, release. Returns the release result. */
function shoot(sim, hold = 1.0) {
    sim.press();
    run(sim, hold);
    return sim.release();
}
function arena() {
    const sim = new GameSimulation(() => 0.5);
    sim.startRound();
    sim.enemyManager.updateSpawning = () => [];
    return sim;
}
const alive = (sim, type) => sim.enemies.filter((e) => e.alive && (!type || e.type === type));

// Config.
check('config: shockwave max radius 360', GameConfig.shockwave.maxRadius === 360);
check('config: expand time 0.45s', GameConfig.shockwave.expandTime === 0.45);
check('config: cooldown 1.2s', GameConfig.shockwave.cooldown === 1.2);
check('config: base damage 1', GameConfig.shockwave.baseDamage === 1);
check('config: explosion chain radius 100', GameConfig.explosion.chainRadius === 100);
check('config: core HP 3', GameConfig.core.hp === 3);

// Screens: start on HOME.
{
    const sim = new GameSimulation(() => 0.5);
    check('starts on HOME', sim.state === 'HOME');
    run(sim, 2);
    check('no enemies on HOME', sim.enemies.length === 0);
    check('press on HOME does nothing', sim.press() === 'ignored' && sim.release() === 'ignored' && sim.state === 'HOME');
    sim.startRound();
    check('start button starts a round', sim.state === 'RUNNING' && sim.round === 1);
}

// Hold to charge, release to fire.
{
    const sim = arena();
    check('press starts charging', sim.press() === 'charging' && sim.charging);
    run(sim, 0.5);
    check('pressing and holding does not fire', sim.shockwaves.length === 0 && sim.charging);
    check('charge grows while held', sim.chargeRatio > 0.4 && sim.chargeRatio < 0.7, 'ratio ' + sim.chargeRatio);
    const r = sim.release();
    check('release fires a shockwave', r === 'shockwave' && sim.shockwaves.length === 1 && !sim.charging);
    check('release without press does nothing', sim.release() === 'ignored' && sim.shockwaves.length === 1);
}

// Charge scales radius.
{
    const radii = [];
    for (const hold of [0.06, 0.3, 0.6, 1.2]) {
        const sim = arena();
        shoot(sim, hold);
        radii.push(sim.shockwaves[0] ? sim.shockwaves[0].targetRadius : -1);
    }
    check('quick release gives about the minimum radius', Math.abs(radii[0] - GameConfig.charge.minRadius) < 20, 'r ' + radii[0]);
    check('longer charge gives a larger shockwave', radii[0] < radii[1] && radii[1] < radii[2] && radii[2] < radii[3], radii.join(','));
    check('full charge reaches max radius 360', Math.abs(radii[3] - 360) < 0.001, 'r ' + radii[3]);
    console.log('   radii for holds 0.06/0.3/0.6/1.2s: ' + radii.map((r) => r.toFixed(1)).join(' / '));
}

// A quick-release wave does not reach far enemies; full charge does.
{
    const sim = arena();
    const far = sim.debugSpawn('NORMAL', 0, 260);
    far.speed = 0;
    shoot(sim, 0.06);
    run(sim, 0.6);
    check('quick shot (small radius) does not reach a far enemy', far.alive);
    run(sim, 1.0);
    shoot(sim, 1.0);
    run(sim, 0.6);
    check('full charge reaches the far enemy', !far.alive);
}

// Cancel does not fire.
{
    const sim = arena();
    sim.press();
    run(sim, 0.5);
    sim.cancelCharge();
    check('cancel drops the charge', !sim.charging && sim.shockwaves.length === 0);
    check('release after cancel does not fire', sim.release() === 'ignored' && sim.shockwaves.length === 0 && sim.cooldownLeft === 0);
}
{
    const sim = arena();
    sim.press();
    run(sim, 0.5);
    sim.pause();
    check('pausing while charging cancels the charge', sim.state === 'PAUSED' && !sim.charging);
    sim.resume();
    check('release after pause-cancel does not fire', sim.release() === 'ignored' && sim.shockwaves.length === 0);
}
{
    const sim = arena();
    sim.press();
    run(sim, 0.5);
    sim.onBackground();
    check('background while charging pauses and cancels without firing', sim.state === 'PAUSED' && !sim.charging && sim.shockwaves.length === 0);
}

// Cooldown.
{
    const sim = arena();
    shoot(sim, 0.5);
    check('shot starts cooldown', sim.cooldownLeft > 1);
    check('press during cooldown is rejected', sim.press() === 'cooldown' && !sim.charging);
    check('release during cooldown does not fire', sim.release() === 'ignored' && sim.shockwaves.length === 1);
    run(sim, 1.25);
    check('can charge again after cooldown', sim.press() === 'charging');
    run(sim, 0.3);
    sim.release();
    check('second shot fired', sim.shockwaves.length >= 1);
}
{
    const sim = arena();
    shoot(sim, 0.2);
    sim.press(); // during cooldown, keep holding
    run(sim, 1.3);
    check('holding through cooldown starts charging when cooldown ends', sim.charging);
    sim.release();
    check('release after cooldown fires', sim.shockwaves.length >= 1 && sim.cooldownLeft > 1);
}

// Spawning, movement, cap.
{
    const sim = new GameSimulation(() => 0.3);
    sim.startRound();
    run(sim, 6);
    check('enemies spawn during a round', sim.enemies.length > 0, 'count ' + sim.enemies.length);
    const e = sim.enemies[0];
    const before = Math.hypot(e.x, e.y);
    run(sim, 0.5);
    check('enemies move toward the core', Math.hypot(e.x, e.y) < before);
}
{
    let ok = true;
    const sim = new GameSimulation(() => 0.3);
    sim.startRound();
    for (let i = 0; i < 60 * 80 && sim.state === 'RUNNING'; i++) {
        sim.update(STEP);
        if (sim.cooldownLeft <= 0 && !sim.charging) sim.press();
        if (sim.charging && sim.chargeRatio >= 1) sim.release();
        if (sim.enemyManager.aliveCount > GameConfig.spawn.hardMaxAlive + 4) ok = false;
    }
    check('alive enemies respect the hard cap', ok);
}
{
    const sim = new GameSimulation();
    sim.startRound();
    const seen = new Set();
    for (let i = 0; i < 60 * 150; i++) {
        if (sim.state !== 'RUNNING') sim.startRound(); // keep playing so late phases are reached
        sim.update(STEP);
        for (const e of sim.enemies) seen.add(e.type);
        if (sim.cooldownLeft <= 0 && !sim.charging) sim.press();
        if (sim.charging && sim.chargeRatio >= 0.8) sim.release();
    }
    check('all four enemy types appear over a round', ['NORMAL', 'ARMORED', 'BOMBER', 'RUSHER'].every((t) => seen.has(t)), [...seen].join(','));
}

// NORMAL / hit timing / range.
{
    const sim = arena();
    const n = sim.debugSpawn('NORMAL', 0, 200);
    shoot(sim, 1);
    check('NORMAL dies to one shockwave hit', runUntil(sim, () => !n.alive, 1));
}
{
    const sim = arena();
    const n = sim.debugSpawn('NORMAL', 0, 300);
    n.speed = 0;
    shoot(sim, 1);
    run(sim, 0.1);
    check('shockwave does not hit before the ring reaches the enemy', n.alive);
    run(sim, 0.4);
    check('shockwave hits once the ring reaches the enemy', !n.alive);
}

// ARMORED.
{
    const sim = arena();
    const a = sim.debugSpawn('ARMORED', 0, 200);
    a.speed = 0;
    shoot(sim, 1);
    run(sim, 0.6);
    check('ARMORED survives one hit with 1 HP', a.alive && a.hp === 1, 'hp ' + a.hp);
    run(sim, 0.8);
    shoot(sim, 1);
    run(sim, 0.6);
    const normals = alive(sim, 'NORMAL');
    check('ARMORED dies to two hits', !a.alive);
    check('ARMORED splits into two NORMAL', normals.length === 2 && normals.every((e) => e.fromSplit), 'normals ' + normals.length);
}
{
    const sim = arena();
    const a = sim.debugSpawn('ARMORED', 0, 150);
    a.speed = 0;
    a.hp = 1;
    shoot(sim, 1);
    run(sim, 0.6);
    const kids = alive(sim, 'NORMAL');
    check('split children survive the shockwave that killed their armored parent', !a.alive && kids.length === 2, 'kids ' + kids.length);
}
{
    const sim = arena();
    const a = sim.debugSpawn('ARMORED', 0, 120);
    a.speed = 0;
    let hits = 0;
    sim.events.on('enemyHit', (p) => { if (p.enemy === a) hits++; });
    shoot(sim, 1);
    run(sim, 0.8);
    check('one shockwave hits an enemy at most once', hits === 1 && a.hp === 1, 'hits ' + hits);
}

// BOMBER chain.
{
    const sim = arena();
    const b = sim.debugSpawn('BOMBER', 0, 200);
    b.speed = 0;
    const near = sim.debugSpawn('NORMAL', 60, 200);
    near.speed = 0;
    const nearBomber = sim.debugSpawn('BOMBER', -60, 200);
    nearBomber.speed = 0;
    const chainTarget = sim.debugSpawn('NORMAL', -130, 200);
    chainTarget.speed = 0;
    shoot(sim, 1);
    run(sim, 0.8);
    check('BOMBER dies to one hit', !b.alive);
    check('BOMBER explosion kills a nearby NORMAL', !near.alive);
    check('BOMBER explosion kills a nearby BOMBER', !nearBomber.alive);
    check('chain: second BOMBER explosion kills its own neighbour', !chainTarget.alive);
}

// RUSHER.
{
    const e = GameConfig.enemies;
    check('RUSHER is smaller and faster than NORMAL', e.RUSHER.radius < e.NORMAL.radius && e.RUSHER.speed > e.NORMAL.speed);
}

// Core contact and result.
{
    const sim = arena();
    sim.debugSpawn('NORMAL', 0, 40);
    check('enemy touching the core damages it', runUntil(sim, () => sim.core.hp < 3, 2) && sim.core.hp === 2);
    sim.debugSpawn('RUSHER', 30, 0);
    runUntil(sim, () => sim.core.hp < 2, 2);
    sim.debugSpawn('ARMORED', -30, 0);
    runUntil(sim, () => sim.state === 'RESULT', 2);
    check('core HP reaching 0 ends the round on RESULT', sim.state === 'RESULT' && sim.core.hp === 0, sim.state);
    check('result has survival time and score', sim.lastResult && sim.lastResult.survivalTime > 0);
    sim.startRound();
    check('play again starts a new round', sim.state === 'RUNNING' && sim.core.hp === 3 && sim.round === 2);
}

// Score and combo.
{
    const sim = arena();
    for (let i = 0; i < 5; i++) {
        const n = sim.debugSpawn('NORMAL', Math.cos(i) * 150, Math.sin(i) * 150);
        n.speed = 0;
    }
    let threshold = null;
    sim.events.on('comboThreshold', (p) => { threshold = p.label; });
    shoot(sim, 1);
    run(sim, 0.8);
    check('kills add score', sim.score >= 50, 'score ' + sim.score);
    check('combo counts kills', sim.combo.count === 5, 'combo ' + sim.combo.count);
    check('combo threshold COMBO at 5', threshold === 'COMBO', String(threshold));
    run(sim, GameConfig.combo.window + 0.1);
    check('combo resets after the window', sim.combo.count === 0, 'combo ' + sim.combo.count);
    check('max combo remembered', sim.combo.maxCount === 5);
}
{
    const sim = arena();
    sim.debugSpawn('NORMAL', 0, 150).speed = 0;
    shoot(sim, 1);
    run(sim, 0.8);
    const before = sim.score;
    sim.startRound();
    check('score resets on a new round', before > 0 && sim.score === 0);
}

// Difficulty timeline.
{
    const d0 = DifficultySystem.at(5);
    const d20 = DifficultySystem.at(20);
    const d35 = DifficultySystem.at(35);
    const d50 = DifficultySystem.at(50);
    const d70 = DifficultySystem.at(70);
    const d200 = DifficultySystem.at(200);
    check('difficulty: early phase has no armored or bomber', d0.weights.ARMORED === 0 && d0.weights.BOMBER === 0);
    check('difficulty: spawn interval decreases over time', d0.interval > d20.interval && d20.interval > d50.interval && d50.interval > d70.interval);
    check('difficulty: armored from 30s, bomber from 45s', d35.weights.ARMORED > 0 && d35.weights.BOMBER === 0 && d50.weights.BOMBER > 0);
    check('difficulty: overload after 90s is capped', d200.overload && d200.interval >= GameConfig.difficulty.minInterval && d200.maxAlive <= GameConfig.spawn.hardMaxAlive && d200.speedMultiplier <= GameConfig.difficulty.maxSpeedMultiplier,
        JSON.stringify({ i: d200.interval, m: d200.maxAlive, s: d200.speedMultiplier }));
}

// Pause freezes everything.
{
    const sim = new GameSimulation(() => 0.3);
    sim.startRound();
    run(sim, 5);
    sim.pause();
    const snap = JSON.stringify({ t: sim.survivalTime, e: sim.enemies.map((e) => [e.x, e.y]), n: sim.enemies.length, cd: sim.cooldownLeft, hp: sim.core.hp, combo: sim.combo.timeLeft });
    run(sim, 3);
    const after = JSON.stringify({ t: sim.survivalTime, e: sim.enemies.map((e) => [e.x, e.y]), n: sim.enemies.length, cd: sim.cooldownLeft, hp: sim.core.hp, combo: sim.combo.timeLeft });
    check('pause stops timer, spawning, movement, collisions', sim.state === 'PAUSED' && snap === after);
    check('press while paused does nothing', sim.press() === 'ignored' && sim.release() === 'ignored');
    sim.resume();
    run(sim, 0.5);
    check('resume continues the round', sim.state === 'RUNNING' && sim.survivalTime > 5);
}

// Screen button layout: buttons do not cover the central play area.
{
    const screens = new Screens();
    let ok = true;
    for (const state of ['RUNNING']) {
        for (const b of screens.buttons(state, true)) {
            const nearest = Math.hypot(Math.max(0, Math.abs(b.x) - b.w / 2), Math.max(0, Math.abs(b.y) - b.h / 2));
            if (nearest < GameConfig.shockwave.maxRadius) ok = false;
        }
    }
    check('battle pause button is outside the shockwave area', ok);
    check('pause button hit test', screens.hit('RUNNING', true, 296, 556) === 'pause' && screens.hit('RUNNING', true, 0, 0) === null);
    check('home start button hit test', screens.hit('HOME', true, 0, -190) === 'start');
}

// Full loop repeated for 6 rounds.
{
    const sim = new GameSimulation();
    let rounds = 0;
    let errors = 0;
    sim.startRound();
    for (let r = 0; r < 6; r++) {
        let frames = 0;
        while (sim.state !== 'RESULT' && frames < 60 * 400) {
            frames++;
            if (frames % 40 === 0 && sim.cooldownLeft <= 0 && !sim.charging) sim.press();
            if (sim.charging && sim.chargeRatio >= 0.5 + 0.5 * ((r % 2))) sim.release();
            if (frames === 600) {
                sim.pause();
                sim.update(STEP);
                sim.resume();
            }
            sim.update(STEP);
            if (!Number.isFinite(sim.score) || sim.enemies.length > 200) errors++;
        }
        if (sim.state === 'RESULT' && sim.lastResult) rounds++;
        if (r < 5) sim.startRound();
        else sim.goHome();
    }
    check('full loop: 6 consecutive rounds reach RESULT', rounds === 6, 'rounds ' + rounds);
    check('full loop: no invalid state', errors === 0);
    check('full loop: returns HOME', sim.state === 'HOME');
    check('best score tracked in session', sim.bestScore > 0, 'best ' + sim.bestScore);
}

// Stress chains.
{
    const sim = arena();
    for (let i = 0; i < 120; i++) {
        const angle = (Math.PI * 2 * i) / 120;
        sim.debugSpawn('BOMBER', Math.cos(angle) * 120, Math.sin(angle) * 120).speed = 0;
    }
    shoot(sim, 1);
    let frames = 0;
    let worst = 0;
    while (alive(sim).length > 0 && frames < 600) {
        sim.update(STEP);
        worst = Math.max(worst, sim.lastFrameChainEvents);
        frames++;
    }
    check('stress: 120 clustered bombers all resolve through the queue', alive(sim).length === 0);
    check('stress: per-frame budget respected', worst <= GameConfig.chain.maxEventsPerFrame, 'worst ' + worst);
}

rmSync(out, { recursive: true, force: true });
console.log(passed + ' passed, ' + failed + ' failed');
if (failed) process.exitCode = 1;
