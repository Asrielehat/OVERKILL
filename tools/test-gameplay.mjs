// Headless checks for the stage 1 rules in assets/scripts (engine-independent).
// Compiles the TypeScript to CommonJS with the local tsc, then runs scenarios.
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
], { stdio: 'inherit' });
writeFileSync(join(out, 'package.json'), '{"type":"commonjs"}');

const require = createRequire(import.meta.url);
const { GameSimulation } = require(join(out, 'gameplay', 'GameSimulation.js'));
const { GameConfig } = require(join(out, 'core', 'GameConfig.js'));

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
/** Simulation with automatic edge spawning disabled, for controlled scenarios. */
function arena() {
    const sim = new GameSimulation(() => 0.5);
    sim.startRound();
    sim.enemyManager.updateSpawning = () => [];
    return sim;
}
const alive = (sim, type) => sim.enemies.filter((e) => e.alive && (!type || e.type === type));

// Config values from the task book, section 2.4.
check('config: shockwave max radius 360', GameConfig.shockwave.maxRadius === 360);
check('config: expand time 0.45s', GameConfig.shockwave.expandTime === 0.45);
check('config: tap cooldown 1.2s', GameConfig.shockwave.tapCooldown === 1.2);
check('config: base damage 1', GameConfig.shockwave.baseDamage === 1);
check('config: explosion chain radius 100', GameConfig.explosion.chainRadius === 100);
check('config: core HP 3', GameConfig.core.hp === 3);

// Start: READY until first tap.
{
    const sim = new GameSimulation(() => 0.5);
    check('starts in READY', sim.state === 'READY');
    run(sim, 2);
    check('no enemies before the round starts', sim.enemies.length === 0);
    const result = sim.tap();
    check('first tap starts the round', result === 'started' && sim.state === 'RUNNING');
}

// Spawning and movement.
{
    const sim = new GameSimulation(() => 0.3);
    sim.startRound();
    run(sim, 6);
    check('enemies spawn during a round', sim.enemies.length > 0, 'count ' + sim.enemies.length);
    const e = sim.enemies[0];
    const before = Math.hypot(e.x, e.y);
    run(sim, 0.5);
    const after = Math.hypot(e.x, e.y);
    check('enemies move toward the core', after < before, before + ' -> ' + after);
}
{
    const sim = new GameSimulation(() => 0.3);
    sim.startRound();
    run(sim, 120);
    check('alive enemies stay capped at maxAlive', sim.enemyManager.aliveCount <= GameConfig.spawn.maxAlive || sim.state === 'GAME_OVER',
        'alive ' + sim.enemyManager.aliveCount + ' state ' + sim.state);
}

// All four types appear with the default random mix.
{
    const sim = new GameSimulation();
    sim.startRound();
    const seen = new Set();
    for (let i = 0; i < 60 * 90 && sim.state === 'RUNNING'; i++) {
        sim.update(STEP);
        for (const e of sim.enemies) seen.add(e.type);
        if (sim.cooldownLeft <= 0) sim.tap();
    }
    check('spawn mix includes all four types', ['NORMAL', 'ARMORED', 'BOMBER', 'RUSHER'].every((t) => seen.has(t)), [...seen].join(','));
}

// NORMAL: one hit kills.
{
    const sim = arena();
    const n = sim.debugSpawn('NORMAL', 0, 200);
    sim.tap();
    const killed = runUntil(sim, () => !n.alive, 1);
    check('NORMAL dies to one shockwave hit', killed);
}

// Hit happens when the ring reaches the enemy, not instantly.
{
    const sim = arena();
    const n = sim.debugSpawn('NORMAL', 0, 300);
    sim.tap();
    run(sim, 0.1);
    check('shockwave does not hit before the ring reaches the enemy', n.alive, 'radius ' + (sim.shockwaves[0] && sim.shockwaves[0].radius));
    run(sim, 0.4);
    check('shockwave hits once the ring reaches the enemy', !n.alive);
}

// Enemies beyond max radius are not hit.
{
    const sim = arena();
    sim.setBounds(360, 640);
    const far = sim.debugSpawn('NORMAL', 0, 520);
    far.speed = 0;
    sim.tap();
    run(sim, 0.6);
    check('enemy outside max radius is not hit', far.alive, 'dist ' + Math.hypot(far.x, far.y));
}

// Cooldown.
{
    const sim = arena();
    check('tap releases a shockwave', sim.tap() === 'shockwave');
    check('tap during cooldown is rejected', sim.tap() === 'cooldown' && sim.shockwaves.length === 1);
    run(sim, 1.25);
    check('tap after cooldown releases again', sim.tap() === 'shockwave');
}

// ARMORED: two damage, then splits into two NORMAL.
{
    const sim = arena();
    const a = sim.debugSpawn('ARMORED', 0, 200);
    a.speed = 0;
    sim.tap();
    run(sim, 0.6);
    check('ARMORED survives one hit with 1 HP', a.alive && a.hp === 1, 'hp ' + a.hp);
    run(sim, 0.7);
    sim.tap();
    run(sim, 0.6);
    const normals = alive(sim, 'NORMAL');
    check('ARMORED dies to two hits', !a.alive);
    check('ARMORED splits into two NORMAL', normals.length === 2 && normals.every((e) => e.fromSplit), 'normals ' + normals.length);
}

// Split children survive the shockwave that killed the armored parent, but a later wave kills them.
{
    const sim = arena();
    const a = sim.debugSpawn('ARMORED', 0, 150);
    a.speed = 0;
    a.hp = 1;
    sim.tap();
    run(sim, 0.6);
    const kids = alive(sim, 'NORMAL');
    check('split children survive the shockwave that killed their armored parent', !a.alive && kids.length === 2, 'kids ' + kids.length);
    for (const k of kids) k.speed = 0;
    run(sim, 0.8);
    sim.tap();
    run(sim, 0.6);
    check('a later shockwave kills the split children', kids.every((k) => !k.alive));
}
// One shockwave never damages the same enemy twice.
{
    const sim = arena();
    const a = sim.debugSpawn('ARMORED', 0, 120);
    a.speed = 0;
    let hits = 0;
    sim.events.on('enemyHit', (p) => { if (p.enemy === a) hits++; });
    sim.tap();
    run(sim, 0.8);
    check('one shockwave hits an enemy at most once', hits === 1 && a.hp === 1, 'hits ' + hits + ' hp ' + a.hp);
}

// Split children are hit at most once by the same wave.
{
    const sim = arena();
    const a = sim.debugSpawn('ARMORED', 0, 100);
    a.speed = 0;
    a.hp = 1;
    const hitsById = new Map();
    sim.events.on('enemyHit', (p) => {
        if (p.source !== 'shockwave') return;
        hitsById.set(p.enemy.id, (hitsById.get(p.enemy.id) || 0) + 1);
    });
    sim.tap();
    run(sim, 0.8);
    const repeated = [...hitsById.values()].some((v) => v > 1);
    check('split children are hit at most once by the same shockwave', !repeated, JSON.stringify([...hitsById]));
}

// BOMBER explosion damages nearby enemies and chains.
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
    sim.tap();
    run(sim, 0.8);
    check('BOMBER dies to one hit', !b.alive);
    check('BOMBER explosion kills a nearby NORMAL', !near.alive);
    check('BOMBER explosion kills a nearby BOMBER', !nearBomber.alive);
    check('chain: second BOMBER explosion kills its own neighbour', !chainTarget.alive);
}

// RUSHER: smaller and faster.
{
    const e = GameConfig.enemies;
    check('RUSHER is smaller than NORMAL', e.RUSHER.radius < e.NORMAL.radius);
    check('RUSHER is faster than NORMAL', e.RUSHER.speed > e.NORMAL.speed);
    const sim = arena();
    const r = sim.debugSpawn('RUSHER', 0, 250);
    sim.tap();
    check('RUSHER dies to one hit', runUntil(sim, () => !r.alive, 1));
}

// Core contact damages the core; 3 contacts end the round.
{
    const sim = arena();
    sim.debugSpawn('NORMAL', 0, 40);
    const hit = runUntil(sim, () => sim.core.hp < 3, 2);
    check('enemy touching the core damages it', hit && sim.core.hp === 2, 'hp ' + sim.core.hp);
    check('enemy is consumed on contact', alive(sim).length === 0);
    sim.debugSpawn('RUSHER', 30, 0);
    runUntil(sim, () => sim.core.hp < 2, 2);
    check('second contact lowers HP to 1', sim.core.hp === 1, 'hp ' + sim.core.hp);
    sim.debugSpawn('ARMORED', -30, 0);
    runUntil(sim, () => sim.state === 'GAME_OVER', 2);
    check('core HP reaching 0 ends the round', sim.state === 'GAME_OVER' && sim.core.hp === 0, sim.state + ' hp ' + sim.core.hp);
    const tap = sim.tap();
    check('tap after game over starts a new round', tap === 'restarted' && sim.state === 'RUNNING' && sim.core.hp === 3);
}

// A full unattended round ends (finish is possible).
{
    const sim = new GameSimulation();
    sim.startRound();
    const over = runUntil(sim, () => sim.state === 'GAME_OVER', 300);
    check('an unattended round ends in game over', over, 'survival ' + sim.survivalTime.toFixed(1));
    console.log('   unattended round survival time: ' + sim.survivalTime.toFixed(1) + 's');
}

// Stress: dense clusters of bombers and armored, repeated taps, long run.
{
    let worstFrame = 0;
    let worstUpdateMs = 0;
    let maxAlive = 0;
    for (let round = 0; round < 5; round++) {
        const sim = new GameSimulation();
        sim.startRound();
        sim.enemyManager.updateSpawning = () => [];
        for (let i = 0; i < 40; i++) {
            const angle = (Math.PI * 2 * i) / 40;
            const radius = 90 + (i % 4) * 30;
            const type = ['BOMBER', 'ARMORED', 'NORMAL', 'RUSHER'][i % 4];
            const e = sim.debugSpawn(type, Math.cos(angle) * radius, Math.sin(angle) * radius);
            e.speed = 0;
        }
        for (let f = 0; f < 60 * 30; f++) {
            if (f % 20 === 0 && sim.enemies.length < 60) {
                const angle = Math.random() * Math.PI * 2;
                sim.debugSpawn(['BOMBER', 'ARMORED'][f % 2], Math.cos(angle) * 150, Math.sin(angle) * 150);
            }
            if (f % 30 === 0) sim.tap();
            const t0 = performance.now();
            sim.update(STEP);
            worstUpdateMs = Math.max(worstUpdateMs, performance.now() - t0);
            worstFrame = Math.max(worstFrame, sim.lastFrameChainEvents);
            maxAlive = Math.max(maxAlive, sim.enemies.length);
            if (sim.state !== 'RUNNING') sim.startRound();
        }
    }
    check('stress: chain events per frame stay within budget', worstFrame <= GameConfig.chain.maxEventsPerFrame, 'worst ' + worstFrame);
    check('stress: no slow frame in the simulation', worstUpdateMs < 50, 'worst ' + worstUpdateMs.toFixed(2) + 'ms');
    console.log('   stress worst chain events/frame ' + worstFrame + ', worst update ' + worstUpdateMs.toFixed(2) + 'ms, max enemies ' + maxAlive);
}

// Queue carries leftovers to the next frame instead of recursing.
{
    const sim = arena();
    for (let i = 0; i < 120; i++) {
        const angle = (Math.PI * 2 * i) / 120;
        const e = sim.debugSpawn('BOMBER', Math.cos(angle) * 120, Math.sin(angle) * 120);
        e.speed = 0;
    }
    sim.tap();
    let frames = 0;
    let worst = 0;
    while (alive(sim).length > 0 && frames < 600) {
        sim.update(STEP);
        worst = Math.max(worst, sim.lastFrameChainEvents);
        frames++;
    }
    check('stress: 120 clustered bombers all resolve through the queue', alive(sim).length === 0, 'left ' + alive(sim).length);
    check('stress: per-frame budget respected with 120 bombers', worst <= GameConfig.chain.maxEventsPerFrame, 'worst ' + worst);
    console.log('   120 bombers resolved in ' + frames + ' frames, worst events/frame ' + worst);
}

rmSync(out, { recursive: true, force: true });
console.log(passed + ' passed, ' + failed + ' failed');
if (failed) process.exitCode = 1;
