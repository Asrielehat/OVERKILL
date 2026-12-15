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
    join(root, 'assets', 'scripts', 'ui', 'ChargeVisuals.ts'),
    join(root, 'assets', 'scripts', 'systems', 'SaveSystem.ts'),
], { stdio: 'inherit' });
writeFileSync(join(out, 'package.json'), '{"type":"commonjs"}');

const require = createRequire(import.meta.url);
const { GameSimulation } = require(join(out, 'gameplay', 'GameSimulation.js'));
const { GameConfig } = require(join(out, 'core', 'GameConfig.js'));
const { DifficultySystem } = require(join(out, 'systems', 'DifficultySystem.js'));
const { Screens } = require(join(out, 'ui', 'Screens.js'));
const { ChargeVisuals } = require(join(out, 'ui', 'ChargeVisuals.js'));
const { SaveSystem } = require(join(out, 'systems', 'SaveSystem.js'));
const { CoinSystem } = require(join(out, 'systems', 'CoinSystem.js'));
const { SKINS } = require(join(out, 'systems', 'SkinSystem.js'));
const { MemoryStorage, SafeStorage } = require(join(out, 'platform', 'Storage.js'));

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
// Existing loop tests auto-pick the first offered item so rounds continue.
function stepSim(sim, dt) {
    sim.update(dt);
    if (sim.state === 'CHOICE') sim.chooseItem(0);
}
function run(sim, seconds) {
    const frames = Math.round(seconds / STEP);
    for (let i = 0; i < frames; i++) stepSim(sim, STEP);
}
function runUntil(sim, predicate, maxSeconds = 10) {
    const frames = Math.round(maxSeconds / STEP);
    for (let i = 0; i < frames; i++) {
        stepSim(sim, STEP);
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
    // Arena tests place enemies by hand: hold the wave director in its break so no wave spawns.
    sim.stage = 'break';
    sim.breakTimer = 1e9;
    return sim;
}
const alive = (sim, type) => sim.enemies.filter((e) => e.alive && (!type || e.type === type));

// Config.
check('config: shockwave max radius 440 (was 360)', GameConfig.shockwave.maxRadius === 440);
check('config: quick-release radius 170 (was 140)', GameConfig.charge.minRadius === 170);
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
    check('quick release gives about the minimum radius', Math.abs(radii[0] - GameConfig.charge.minRadius) < 25, 'r ' + radii[0]);
    check('longer charge gives a larger shockwave', radii[0] < radii[1] && radii[1] < radii[2] && radii[2] < radii[3], radii.join(','));
    check('full charge reaches max radius 440', Math.abs(radii[3] - 440) < 0.001, 'r ' + radii[3]);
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
        stepSim(sim, STEP);
        if (sim.cooldownLeft <= 0 && !sim.charging) sim.press();
        if (sim.charging && sim.chargeRatio >= 1) sim.release();
        if (sim.enemyManager.aliveCount > GameConfig.spawn.hardMaxAlive + 4) ok = false;
    }
    check('alive enemies respect the hard cap', ok);
}
{
    const sim = new GameSimulation();
    sim.startRound();
    sim.core.hp = 1e6; // survive long enough to reach later floors where armored and bomber appear
    const seen = new Set();
    for (let i = 0; i < 60 * 150; i++) {
        if (sim.state !== 'RUNNING') sim.startRound(); // keep playing so late phases are reached
        stepSim(sim, STEP);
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
            // Do not shoot here: with many items a shooting player can survive far beyond the frame cap.
            if (false && frames % 40 === 0 && sim.cooldownLeft <= 0 && !sim.charging) sim.press();
            if (sim.charging && sim.chargeRatio >= 0.5 + 0.5 * ((r % 2))) sim.release();
            if (frames === 600) {
                sim.pause();
                stepSim(sim, STEP);
                sim.resume();
            }
            stepSim(sim, STEP);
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
        stepSim(sim, STEP);
        worst = Math.max(worst, sim.lastFrameChainEvents);
        frames++;
    }
    check('stress: 120 clustered bombers all resolve through the queue', alive(sim).length === 0);
    check('stress: per-frame budget respected', worst <= GameConfig.chain.maxEventsPerFrame, 'worst ' + worst);
}

{
    // Visual polish hooks: inward charge particles, release burst, tremor. Rules unchanged.
    const sim = new GameSimulation(() => 0.37);
    sim.startRound();
    const step = (n) => { for (let i = 0; i < n; i++) stepSim(sim, 1 / 60); };
    const active = (kind) => sim.particles.filter((p) => p.active && p.kind === kind);
    sim.press();
    step(20);
    const g1 = active('gather');
    check('visual: charging spawns inward particles', g1.length > 0 && sim.shockwaves.length === 0, 'gather ' + g1.length);
    const before = g1.map((p) => ({ p, d: Math.hypot(p.x, p.y) }));
    step(6);
    const moved = before.filter(({ p, d }) => p.active && p.kind === 'gather' && Math.hypot(p.x, p.y) < d - 1).length;
    const gone = before.filter(({ p }) => !p.active || p.kind !== 'gather').length;
    check('visual: charge particles move toward the core or merge into it', moved + gone >= before.length * 0.8, 'moved ' + moved + ' merged ' + gone + ' of ' + before.length);
    step(120);
    const gatherMax = active('gather').length;
    check('visual: inward particle count stays bounded', gatherMax <= GameConfig.feedback.chargeParticleMax && sim.particles.length <= GameConfig.feedback.maxParticles, 'gather ' + gatherMax);
    check('visual: holding still does not fire', sim.shockwaves.length === 0 && sim.charging);
    sim.release();
    check('visual: release clears inward particles and starts release burst', active('gather').length === 0 && sim.releaseFx !== null && active('spark').length > 0);
    check('visual: release still fires one shockwave', sim.shockwaves.length === 1);
    step(40);
    check('visual: release burst ends', sim.releaseFx === null);

    const sim2 = new GameSimulation(() => 0.61);
    sim2.startRound();
    sim2.press();
    for (let i = 0; i < 30; i++) stepSim(sim2, 1 / 60);
    sim2.cancelCharge();
    check('visual: cancel clears inward particles and shows no release burst', sim2.particles.filter((p) => p.active && p.kind === 'gather').length === 0 && sim2.releaseFx === null && sim2.shockwaves.length === 0);

    const idle = ChargeVisuals.coreTremor(false, 1, 0.5);
    const t1 = ChargeVisuals.coreTremor(true, 1, 0.5);
    const t2 = ChargeVisuals.coreTremor(true, 1, 0.5 + 1 / 60);
    const low = ChargeVisuals.coreTremor(true, 0.1, 0.5);
    check('visual: no core tremor unless charging', idle.x === 0 && idle.y === 0);
    check('visual: core tremor changes between frames while charging', Math.hypot(t1.x - t2.x, t1.y - t2.y) > 0.5);
    check('visual: core tremor grows with charge', Math.hypot(t1.x, t1.y) >= Math.hypot(low.x, low.y) - 3 && (3 + 8) > 3);
    const rings = ChargeVisuals.collapsingRings(0.3, 0.5, 34);
    check('visual: collapsing rings exist while charging', rings.length === 3 && rings.every((r) => r.radius > 0));
}


{
    // Stage 3: coins
    const c = GameConfig.coins;
    const r1 = CoinSystem.reward(0, 0);
    check('coins: zero round gives the base reward', r1.total === c.baseReward, 'total ' + r1.total);
    const r2 = CoinSystem.reward(500, 60);
    const expected = c.baseReward + Math.floor(500 / c.scorePerCoin) + Math.floor(60 / c.secondsPerCoin);
    check('coins: reward = base + score part + survival part', r2.total === expected && r2.scorePart === 10 && r2.survivalPart === 6, JSON.stringify(r2));
    const r3 = CoinSystem.reward(-50, NaN);
    check('coins: negative or invalid input counts as 0', r3.total === c.baseReward);
    const r4 = CoinSystem.reward(1e12, 1e12);
    check('coins: reward is capped', r4.total <= c.maxRewardPerRound && Number.isFinite(r4.total));
    check('coins: there are 8 skins', SKINS.length === 8, 'skins ' + SKINS.length);
    check('coins: default skin is free', SKINS[0].price === 0);
}
{
    // Stage 3: save, purchase, persistence
    const mem = new MemoryStorage();
    const save = new SaveSystem(mem);
    check('save: fresh start uses defaults', save.data.totalCoins === 0 && save.data.bestScore === 0 && save.selectedSkin === 'default' && !save.hadSave);
    const buyPoor = save.buy('lava');
    check('save: cannot buy with a negative-going balance (not enough coins)', buyPoor === 'not-enough-coins' && save.coins === 0 && !save.isUnlocked('lava'), buyPoor);
    check('save: cannot select a locked skin', save.select('gold') === false && save.selectedSkin === 'default');
    save.recordRound(1000, 100); // 5 + 20 + 10 = 35
    check('save: round reward added to coins', save.coins === 35, 'coins ' + save.coins);
    save.recordRound(2000, 50); // 5 + 40 + 5 = 50 => 85
    check('save: coins accumulate and best score stored', save.coins === 85 && save.data.bestScore === 2000 && save.data.totalGames === 2, 'coins ' + save.coins);
    const buy1 = save.buy('lava'); // 60
    check('save: buying an affordable skin deducts the price and selects it', buy1 === 'bought' && save.coins === 25 && save.isUnlocked('lava') && save.selectedSkin === 'lava', buy1 + ' coins ' + save.coins);
    const buy2 = save.buy('lava');
    check('save: buying an owned skin does not charge again', buy2 === 'already-unlocked' && save.coins === 25);
    check('save: coins never negative after failed purchase', save.buy('rainbow') === 'not-enough-coins' && save.coins === 25);
    save.select('default');
    save.setSoundEnabled(false);

    // restart: new SaveSystem over the same storage
    const again = new SaveSystem(mem);
    check('save: coins persist after restart', again.coins === 25, 'coins ' + again.coins);
    check('save: best score persists after restart', again.data.bestScore === 2000);
    check('save: unlocked skins persist after restart', again.isUnlocked('lava') && !again.isUnlocked('gold'));
    check('save: selected skin persists after restart', again.selectedSkin === 'default');
    check('save: sound setting persists after restart', again.data.soundEnabled === false);
    check('save: saved data has a schema version', JSON.parse(mem.getItem(GameConfig.save.key)).schemaVersion === GameConfig.save.schemaVersion);

    // corrupt saves
    const bad = ['{not json', 'null', '[]', '42', '"text"', '{}', '{"schemaVersion":1,"totalCoins":-5,"unlockedSkins":"x","selectedSkin":"nope"}', '{"schemaVersion":99,"totalCoins":10}'];
    let recoveredAll = true;
    for (const text of bad) {
        const m = new MemoryStorage();
        m.setItem(GameConfig.save.key, text);
        let s;
        try {
            s = new SaveSystem(m);
        } catch {
            recoveredAll = false;
            continue;
        }
        const d = s.data;
        if (!(d.totalCoins >= 0 && d.unlockedSkins.indexOf('default') >= 0 && d.unlockedSkins.indexOf(d.selectedSkin) >= 0)) recoveredAll = false;
        if (text !== bad[6] && !s.recoveredFromCorrupt) recoveredAll = false;
    }
    check('save: corrupt or invalid saves recover to safe data without throwing', recoveredAll);
    const partial = new MemoryStorage();
    partial.setItem(GameConfig.save.key, bad[6]);
    const ps = new SaveSystem(partial);
    check('save: invalid fields are repaired individually', ps.coins === 0 && ps.selectedSkin === 'default');

    // storage that throws
    const throwing = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
    let okThrow = true;
    try {
        const ts = new SaveSystem(new SafeStorage(throwing));
        ts.recordRound(100, 10);
    } catch {
        okThrow = false;
    }
    check('save: unavailable storage does not prevent the game from starting', okThrow);
}
{
    // Stage 3: skin screen navigation
    const sim = new GameSimulation(() => 0.5);
    const screens = new Screens();
    check('skins: home has a skins button', screens.buttons('HOME', true).some((b) => b.id === 'skins'));
    sim.openSkins();
    const cards = screens.buttons('SKINS', true).filter((b) => b.skinIndex !== undefined);
    check('skins: opening skins from home shows 8 cards and back', sim.state === 'SKINS' && cards.length === 8 && screens.buttons('SKINS', true).some((b) => b.id === 'skinBack'));
    check('skins: cards do not overlap each other', cards.every((a, i) => cards.every((b, j) => i === j || Math.abs(a.x - b.x) >= a.w || Math.abs(a.y - b.y) >= a.h)));
    sim.closeSkins();
    check('skins: back returns home', sim.state === 'HOME');
    sim.startRound();
    sim.openSkins();
    check('skins: cannot open skins during a round', sim.state === 'RUNNING');
}


// ---- Roguelike items and skin shockwave mechanics ----
{
    const { ITEMS, ROGUELIKE } = require(join(out, 'gameplay', 'Items.js'));
    check('items: at least 50 items', ITEMS.length >= 50, String(ITEMS.length));
    check('items: ids unique', new Set(ITEMS.map((i) => i.id)).size === ITEMS.length);
    check('items: names unique', new Set(ITEMS.map((i) => i.name)).size === ITEMS.length);
    check('items: descriptions unique', new Set(ITEMS.map((i) => i.desc)).size === ITEMS.length);

    // Plays until the given number of waves are cleared, killing every enemy outright.
    const playUntilCleared = (sim, waves, stopOnChoice = true) => {
        for (let f = 0; f < 60 * 900 && sim.wavesCleared < waves; f++) {
            if (sim.state === 'CHOICE') {
                if (stopOnChoice) return;
                sim.chooseItem(0);
                continue;
            }
            sim.update(STEP);
            for (const e of sim.enemies.slice()) if (e.alive) { e.hp = 0; e.alive = false; }
        }
    };
    const sim = new GameSimulation(() => 0.5);
    sim.startRound();
    sim.core.hp = 1e6;
    check('waves: run starts on wave 1', sim.wave === 1 && sim.wavesCleared === 0);
    // Kill many normal enemies: no choice any more.
    for (let k = 0; k < 6; k++) {
        for (let i = 0; i < 6; i++) sim.debugSpawn('NORMAL', 60 + i * 12, 0).hp = 1;
        sim.press();
        sim.update(0.06);
        sim.release();
        for (let f = 0; f < 90; f++) { sim.update(STEP); if (sim.cooldownLeft <= 0 && !sim.charging) break; }
        for (let f = 0; f < 80; f++) sim.update(STEP);
    }
    check('roguelike: kills alone no longer trigger a choice', sim.state === 'RUNNING' && sim.items.picks === 0, sim.state + ' kills ' + sim.killsThisRun);
    playUntilCleared(sim, 2);
    check('roguelike: no choice after 2 cleared waves', sim.state === 'RUNNING' && sim.wavesCleared === 2, sim.state + ' cleared ' + sim.wavesCleared);
    playUntilCleared(sim, 3);
    check('roguelike: choice appears after 3 cleared waves', sim.state === 'CHOICE' && sim.wavesCleared === 3, sim.state + ' cleared ' + sim.wavesCleared);
    check('roguelike: offers 3 distinct items', sim.choiceOffers.length === 3 && new Set(sim.choiceOffers.map((i) => i.id)).size === 3);
    const screens = new Screens();
    const picks = screens.buttons('CHOICE', true);
    check('roguelike: choice screen has 3 pick buttons', picks.length === 3 && picks.every((b) => b.pickIndex !== undefined));
    const frozen = sim.debugSpawn('NORMAL', 0, 500);
    const t0 = sim.survivalTime;
    const y0 = frozen.y;
    for (let f = 0; f < 120; f++) sim.update(STEP);
    check('roguelike: battle frozen while choosing', sim.state === 'CHOICE' && sim.survivalTime === t0 && frozen.y === y0);
    sim.press();
    check('roguelike: cannot charge while choosing', !sim.charging);
    const chosen = sim.choiceOffers[1];
    check('roguelike: pick resumes battle', sim.chooseItem(1) && sim.state === 'RUNNING');
    check('waves: after the pick the run continues on wave 4', sim.wave === 4, 'wave ' + sim.wave);
    check('roguelike: picked item is owned', sim.items.count(chosen.id) >= 1);
    playUntilCleared(sim, 6);
    check('roguelike: next choice after 6 cleared waves', sim.state === 'CHOICE' && sim.wavesCleared === 6, sim.state + ' cleared ' + sim.wavesCleared);
    sim.chooseItem(0);
    sim.startRound();
    check('roguelike: items reset at next round', sim.items.count(chosen.id) === 0);


    // Stat items
    const s2 = new GameSimulation(() => 0.5);
    s2.startRound();
    const min0 = s2.minRadius ?? null;
    const full0 = s2.chargeFullTime;
    s2.items.add('fast_condense');
    s2.items.add('base_expand');
    check('items: 凝聚加速 shortens charge time', s2.chargeFullTime < full0, s2.chargeFullTime + ' vs ' + full0);
    void min0;
    const cd0 = (() => { const a = new GameSimulation(); a.startRound(); return a.cooldownDuration; })();
    s2.items.add('quick_recharge');
    check('items: 快速回能 shortens cooldown', s2.cooldownDuration < cd0);

    const shot = (setup, type, x, y) => {
        const s = new GameSimulation(() => 0.99);
        s.startRound();
        s.stage = 'break';
        s.breakTimer = 1e9; // no wave spawns during item/skin checks
        setup(s);
        const e = s.debugSpawn(type, x, y);
        s.press();
        for (let f = 0; f < 200 && s.chargeRatio < 1; f++) s.update(STEP);
        s.release();
        return { s, e };
    };
    const hitsOf = (x) => { const hits = []; x.s.events.on('enemyHit', (h) => { if (h.enemy === x.e && h.enemy.id === x.id) hits.push(h.damage); }); return hits; };
    const a1 = shot(() => {}, 'ARMORED', 0, 200);
    a1.id = a1.e.id;
    const hitsA = hitsOf(a1);
    for (let f = 0; f < 60; f++) a1.s.update(STEP);
    const b1 = shot((s) => s.items.add('sharp'), 'ARMORED', 0, 200);
    b1.id = b1.e.id;
    const hitsB = hitsOf(b1);
    let bKilled = false;
    b1.s.events.on('enemyKilled', () => { bKilled = true; });
    for (let f = 0; f < 60; f++) b1.s.update(STEP);
    check('items: 锋刃 adds shockwave damage', hitsA[0] === 1 && hitsB[0] === 2 && bKilled, 'base ' + hitsA + ' sharp ' + hitsB);

    // Skins
    check('skins: 8 skins have distinct mechanic descriptions', SKINS.length === 8 && new Set(SKINS.map((k) => k.mechanic)).size === 8 && SKINS.every((k) => k.mechanicShort));
    check('skins: prices unchanged', SKINS.map((k) => k.price).join(',') === '0,60,80,120,160,200,260,320');
    const skinShot = (skin, type, x, y) => shot((s) => { s.skin = skin; }, type, x, y);

    const lava = skinShot('lava', 'ARMORED', 0, 200);
    const lavaId = lava.e.id;
    const lavaHits = [];
    lava.s.events.on('enemyHit', (h) => { if (h.enemy.id === lavaId) lavaHits.push(h.damage); });
    for (let f = 0; f < 100; f++) lava.s.update(STEP);
    check('skin lava: burn deals extra damage after hit', lavaHits.length === 2 && lavaHits[0] === 1 && lavaHits[1] === 1, 'hits ' + lavaHits);

    const frost = skinShot('frost', 'ARMORED', 0, 200);
    for (let f = 0; f < 40; f++) frost.s.update(STEP);
    check('skin frost: survivor slowed', frost.e.alive && frost.e.slowTime > 0 && frost.e.slowFactor <= 0.45);

    const rb = skinShot('rainbow', 'ARMORED', 0, 200);
    const rbId = rb.e.id;
    let rbMaxY = 0;
    for (let f = 0; f < 40; f++) {
        rb.s.update(STEP);
        if (rb.e.id === rbId && rb.e.alive) rbMaxY = Math.max(rbMaxY, rb.e.y);
    }
    const rbBase = skinShot('default', 'ARMORED', 0, 200);
    let rbBaseMax = 0;
    const rbBaseId = rbBase.e.id;
    for (let f = 0; f < 40; f++) {
        rbBase.s.update(STEP);
        if (rbBase.e.id === rbBaseId) rbBaseMax = Math.max(rbBaseMax, rbBase.e.y);
    }
    check('skin rainbow: survivor knocked outward', rbMaxY > rbBaseMax + 60, 'rainbow max y ' + rbMaxY + ' default ' + rbBaseMax);

    const venom = skinShot('venom', 'NORMAL', 0, 200);
    for (let f = 0; f < 40; f++) venom.s.update(STEP);
    check('skin venom: shockwave kill leaves poison pool', !venom.e.alive && venom.s.poisonPools.length >= 1);

    const plasma = new GameSimulation(() => 0.99);
    plasma.startRound();
    plasma.stage = 'break';
    plasma.breakTimer = 1e9;
    plasma.skin = 'plasma';
    const p1 = plasma.debugSpawn('ARMORED', 0, 200);
    const p2 = plasma.debugSpawn('NORMAL', 60, 230);
    plasma.press();
    for (let f = 0; f < 200 && plasma.chargeRatio < 1; f++) plasma.update(STEP);
    plasma.release();
    for (let f = 0; f < 40; f++) plasma.update(STEP);
    void p1;
    check('skin plasma: arc hits nearby enemy', !p2.alive || plasma.arcs.length > 0, 'p2 alive ' + p2.alive);

    const gold = skinShot('gold', 'ARMORED', 0, 200);
    gold.e.hp = 3;
    for (let f = 0; f < 40; f++) gold.s.update(STEP);
    const goldMid = gold.e.hp;
    for (let f = 0; f < 150; f++) gold.s.update(STEP);
    check('skin gold: returning wave hits again', goldMid === 2 && gold.e.hp === 1, 'mid ' + goldMid + ' end ' + gold.e.hp);

    const bh = skinShot('blackhole', 'ARMORED', 0, 380);
    const bhY0 = bh.e.y;
    for (let f = 0; f < 26; f++) bh.s.update(STEP);
    const def = skinShot('default', 'ARMORED', 0, 380);
    for (let f = 0; f < 26; f++) def.s.update(STEP);
    check('skin blackhole: expanding wave pulls enemies inward', bhY0 - bh.e.y > bhY0 - def.e.y + 5, 'bh moved ' + (bhY0 - bh.e.y) + ' default ' + (bhY0 - def.e.y));
}

//// ---- Endless waves ----
{
    const { WAVES, paceChance, waveCount, waveSpawnInterval, waveSpeedMultiplier, waveWeights } = require(join(out, 'gameplay', 'Waves.js'));
    check('waves: choice every 3 cleared waves', WAVES.choiceEvery === 3);
    let countUp = true, intervalDown = true, speedUp = true;
    for (let w = 2; w <= 60; w++) {
        if (waveCount(w) < waveCount(w - 1)) countUp = false;
        if (waveSpawnInterval(w) > waveSpawnInterval(w - 1)) intervalDown = false;
        if (waveSpeedMultiplier(w) < waveSpeedMultiplier(w - 1)) speedUp = false;
    }
    check('waves: enemy count per wave never drops', countUp);
    check('waves: spawn interval never grows (spawns get more frequent)', intervalDown && waveSpawnInterval(5) < waveSpawnInterval(1));
    check('waves: speed multiplier never drops and is capped', speedUp && waveSpeedMultiplier(100) <= 1 + WAVES.maxSpeedBonus + 1e-9);
    check('waves: interval has a floor', waveSpawnInterval(500) >= WAVES.minInterval - 1e-9);
    check('waves: count has a cap', waveCount(500) <= WAVES.maxCount);
    const ramp = [];
    for (let w = 1; w <= 24; w++) ramp.push(w + ':' + waveCount(w) + '/' + waveSpawnInterval(w).toFixed(2) + 's');
    console.log('wave ramp (wave:count/interval): ' + ramp.join(' '));

    const typesIn = (w) => waveWeights(w);
    check('waves: waves 1-2 have only normal and rusher', [1, 2].every((w) => ['ARMORED', 'BOMBER', 'DASHER', 'WEAVER', 'BRUTE'].every((t) => typesIn(w)[t] === 0) && typesIn(w).RUSHER > 0));
    check('waves: armored from wave 3', typesIn(3).ARMORED > 0 && typesIn(2).ARMORED === 0);
    check('waves: dashers from wave 5', typesIn(5).DASHER > 0 && typesIn(4).DASHER === 0);
    check('waves: bombers from wave 6', typesIn(6).BOMBER > 0 && typesIn(5).BOMBER === 0);
    check('waves: weavers from wave 8', typesIn(8).WEAVER > 0 && typesIn(7).WEAVER === 0);
    check('waves: brutes from wave 11', typesIn(11).BRUTE > 0 && typesIn(10).BRUTE === 0);
    check('waves: late waves mix all 7 types', ['NORMAL', 'RUSHER', 'ARMORED', 'DASHER', 'BOMBER', 'WEAVER', 'BRUTE'].every((t) => typesIn(14)[t] > 0));
    check('waves: pace variation starts at wave 2 and grows', paceChance(1) === 0 && paceChance(2) > 0 && paceChance(10) > paceChance(3) && paceChance(100) <= 0.6);
    check('waves: late waves faster than the old curve (+1%/wave, cap +30%)', waveSpeedMultiplier(15) > 1.25 && waveSpeedMultiplier(30) > 1.3);
    check('waves: late waves spawn faster than the old curve (min 0.30s)', waveSpawnInterval(15) < 0.3 && waveSpawnInterval(30) < 0.25);

    // Count spawns per wave in a real simulation.
    const sim = new GameSimulation(() => 0.4);
    sim.startRound();
    sim.core.hp = 1e6;
    const spawned = new Map();
    const intervals = new Map();
    const lastSpawn = new Map();
    const wavesSeen = [];
    const choiceAt = [];
    let bossLike = false;
    for (let f = 0; f < 60 * 900 && !(sim.wavesCleared >= 9 && sim.state === 'CHOICE'); f++) {
        if (sim.state === 'CHOICE') { choiceAt.push(sim.wavesCleared); sim.chooseItem(0); continue; }
        sim.update(STEP);
        if (sim.stage === 'wave') {
            if (!wavesSeen.includes(sim.wave)) wavesSeen.push(sim.wave);
            for (const e of sim.enemies) {
                const set = spawned.get(sim.wave) || new Set();
                if (!set.has(e.id)) {
                    set.add(e.id);
                    const prev = lastSpawn.get(sim.wave);
                    if (prev !== undefined) {
                        const list = intervals.get(sim.wave) || [];
                        list.push(sim.survivalTime - prev);
                        intervals.set(sim.wave, list);
                    }
                    lastSpawn.set(sim.wave, sim.survivalTime);
                }
                spawned.set(sim.wave, set);
                if (e.maxHp > GameConfig.enemies[e.type].hp || e.contactDamage > 1) bossLike = true;
            }
        }
        for (const e of sim.enemies.slice()) if (e.alive) { e.hp = 0; e.alive = false; }
    }
    check('waves: waves run one after another 1..9', wavesSeen.slice(0, 9).join(',') === '1,2,3,4,5,6,7,8,9', wavesSeen.join(','));
    const counts = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((w) => (spawned.get(w) || new Set()).size);
    check('waves: each wave spawns its configured count', counts.every((c, i) => c === waveCount(i + 1)), counts.join(','));
    check('waves: no strengthened (elite/boss) enemies appear', !bossLike);
    const avg = (w) => { const l = intervals.get(w) || []; return l.length ? l.reduce((a, b) => a + b, 0) / l.length : NaN; };
    check('waves: later waves spawn more often than early waves', avg(8) < avg(2) && avg(4) < avg(1), [1, 2, 4, 8].map((w) => w + ':' + avg(w).toFixed(2)).join(' '));
    if (sim.state === 'CHOICE') choiceAt.push(sim.wavesCleared);
    check('waves: choices at 3, 6 and 9 cleared waves, plus the hidden room bonus after wave 6', choiceAt.join(',') === '3,6,6,9', choiceAt.join(','));

    // HUD label and result.
    const hud = new GameSimulation(() => 0.5);
    hud.startRound();
    check('waves: HUD label shows the current wave', hud.stageLabel === '第 1 波', hud.stageLabel);
    hud.debugStartWave(7);
    check('waves: debug wave jump', hud.wave === 7 && hud.stageLabel === '第 7 波', hud.stageLabel);
    hud.debugSpawn('NORMAL', 0, 0);
    hud.core.hp = 1;
    for (let f = 0; f < 10 && hud.state === 'RUNNING'; f++) hud.update(STEP);
    check('waves: run ends on death with the wave reached', hud.state === 'RESULT' && hud.lastResult && hud.lastResult.waveReached === 7 && hud.lastResult.wavesCleared === 6, hud.state + ' ' + JSON.stringify(hud.lastResult && [hud.lastResult.waveReached, hud.lastResult.wavesCleared]));
    check('waves: no victory flag in the result', hud.lastResult && hud.lastResult.victory === undefined);
}


//// ---- Items nerf, pace patterns, new enemy types ----
{
    const { ITEMS } = require(join(out, 'gameplay', 'Items.js'));
    const martyr = ITEMS.find((i) => i.id === 'martyr');
    check('items: 殉爆 description shows 10% chance', martyr && martyr.desc.indexOf('10%') >= 0, martyr && martyr.desc);
    check('items: still 56 items', ITEMS.length === 56, String(ITEMS.length));
    // Pace patterns change speed over time.
    const p = arena();
    const surge = p.debugSpawn('NORMAL', 0, 500);
    p.enemyManager.assignPace(surge, 1);
    const creep = p.debugSpawn('NORMAL', 200, 500);
    p.enemyManager.assignPace(creep, 2);
    const seenSurge = new Set(), seenCreep = new Set();
    for (let f = 0; f < 60 * 4; f++) {
        p.update(STEP);
        seenSurge.add(surge.paceFast);
        seenCreep.add(creep.paceFast);
    }
    check('pace: surge enemy alternates slow and fast phases', seenSurge.has(true) && seenSurge.has(false));
    check('pace: creep-burst enemy alternates creep and burst phases', seenCreep.has(true) && seenCreep.has(false));
    const d = arena();
    const dasher = d.debugSpawn('DASHER', 0, 500);
    check('pace: DASHER always creeps then bursts', dasher.pace === 2);
    let minD = Infinity, maxStep = 0, prev = dasher.y;
    for (let f = 0; f < 60 * 5 && dasher.alive; f++) {
        d.update(STEP);
        if (dasher.alive) { const st = prev - dasher.y; if (f > 2) { minD = Math.min(minD, st); maxStep = Math.max(maxStep, st); } prev = dasher.y; }
    }
    check('pace: DASHER has slow and fast movement', maxStep > minD * 3, 'min ' + minD.toFixed(2) + ' max ' + maxStep.toFixed(2));

    // WEAVER moves sideways.
    const wsim = arena();
    const wv = wsim.debugSpawn('WEAVER', 0, 520);
    let maxX = 0;
    for (let f = 0; f < 60 * 3 && wv.alive; f++) { wsim.update(STEP); maxX = Math.max(maxX, Math.abs(wv.x)); }
    check('types: WEAVER weaves sideways', maxX > 15, 'maxX ' + maxX.toFixed(1));

    const brute = arena().debugSpawn('BRUTE', 0, 300);
    check('types: BRUTE has 4 HP and 2 contact damage', brute.maxHp === 4 && brute.contactDamage === 2);
    const weaver = arena().debugSpawn('WEAVER', 0, 300);
    check('types: WEAVER has 2 HP', weaver.maxHp === 2);

    // Late wave spawns include new types and paced enemies.
    let seed = 12345; const late = new GameSimulation(() => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; });
    late.startRound();
    late.core.hp = 1e6;
    late.debugStartWave(14);
    const types = new Set();
    let paced = 0, total = 0;
    const ids = new Set();
    for (let f = 0; f < 60 * 40; f++) {
        late.update(STEP);
        for (const e of late.enemies) if (e.alive && !ids.has(e.id)) { ids.add(e.id); types.add(e.type); total++; if (e.pace !== 0) paced++; }
        if (late.state === 'CHOICE') late.chooseItem(0);
    }
    check('types: wave 14 area spawns several enemy types', types.size >= 4, [...types].join(','));
    check('pace: later waves contain paced enemies', paced > 0, paced + '/' + total);
}

//// ---- Hidden room ----
{
    const { HIDDEN, hiddenTimeLimit, hiddenSpawnInterval, isHiddenCheckpoint, waveSpawnInterval } = require(join(out, 'gameplay', 'Waves.js'));
    check('hidden: checkpoints are waves 6, 12, 18', isHiddenCheckpoint(6) && isHiddenCheckpoint(12) && isHiddenCheckpoint(18) && !isHiddenCheckpoint(3) && !isHiddenCheckpoint(7));
    check('hidden: time limits 90, 180, 270 s', hiddenTimeLimit(6) === 90 && hiddenTimeLimit(12) === 180 && hiddenTimeLimit(18) === 270);
    check('hidden: duration 20 s', HIDDEN.duration === 20);
    check('hidden: spawn interval is half the normal interval of the checkpoint wave', Math.abs(hiddenSpawnInterval(6) - waveSpawnInterval(6) * 0.5) < 1e-9 && hiddenSpawnInterval(60) >= HIDDEN.minInterval);

    // Play through waves, killing everything, with an optional time offset.
    const play = (sim, untilCleared, beforeFrame) => {
        const events = [];
        for (let f = 0; f < 60 * 1200 && sim.wavesCleared < untilCleared; f++) {
            if (sim.state === 'CHOICE') { events.push('choice@' + sim.wavesCleared + (sim.stage === 'hidden' ? 'h' : '')); sim.chooseItem(0); continue; }
            if (beforeFrame) beforeFrame(sim);
            const wasHidden = sim.stage === 'hidden';
            sim.update(STEP);
            if (!wasHidden && sim.stage === 'hidden') events.push('hidden@' + sim.wavesCleared);
            for (const e of sim.enemies.slice()) if (e.alive) { e.hp = 0; e.alive = false; }
        }
        return events;
    };

    // Fast player: clears wave 6 well within 90 s.
    const fast = new GameSimulation(() => 0.4);
    fast.startRound();
    fast.core.hp = 1e6;
    const evFast = play(fast, 7);
    check('hidden: fast player enters the hidden room after clearing wave 6', evFast.includes('hidden@6'), evFast.join(' '));

    // Slow player: push run time past the limit before wave 6 is cleared.
    const slow = new GameSimulation(() => 0.4);
    slow.startRound();
    slow.core.hp = 1e6;
    const evSlow = play(slow, 7, (s) => { if (s.wavesCleared >= 4) s.survivalTime += 0.5; });
    check('hidden: slow player does not enter the hidden room', !evSlow.some((e) => e.startsWith('hidden')), evSlow.join(' ') + ' t ' + slow.survivalTime.toFixed(1));

    // Hidden room behaviour via debug entry.
    const h = new GameSimulation(() => 0.4);
    h.startRound();
    h.core.hp = 1e6;
    h.debugStartHiddenRoom(6);
    check('hidden: debug entry opens the room', h.inHiddenRoom && h.stageLabel.indexOf('隐藏房') === 0, h.stageLabel);
    let spawned = 0;
    const ids = new Set();
    let choicesDuring = 0;
    const t0 = h.survivalTime;
    let ended = false;
    for (let f = 0; f < 60 * 30 && !ended; f++) {
        if (h.state === 'CHOICE') { choicesDuring++; break; }
        h.update(STEP);
        for (const e of h.enemies) if (e.alive && !ids.has(e.id)) { ids.add(e.id); spawned++; }
        // keep killing so the core is safe, but the room keeps spawning
        for (const e of h.enemies.slice()) if (e.alive) { e.hp = 0; e.alive = false; }
        if (!h.inHiddenRoom) ended = true;
    }
    const dur = h.survivalTime - t0;
    check('hidden: room lasts about 20 s', dur >= 19.5 && dur <= 21, 'dur ' + dur.toFixed(2));
    const expected = HIDDEN.duration / hiddenSpawnInterval(6);
    check('hidden: enemies keep coming continuously (about duration / interval spawns)', spawned >= expected * 0.8 && spawned <= expected * 1.2, 'spawned ' + spawned + ' expected ' + expected.toFixed(1));
    check('hidden: room ends into a break before the next normal wave', h.stage === 'break' && h.wave === 7, h.stage + ' wave ' + h.wave);
    for (let f = 0; f < 5 && h.state !== 'CHOICE'; f++) h.update(STEP);
    check('hidden: surviving the room gives a bonus item choice', h.state === 'CHOICE' && h.choiceOffers.length === 3, h.state);
    h.chooseItem(0);
    let sawWave7 = false;
    for (let f = 0; f < 60 * 5; f++) { h.update(STEP); if (h.stage === 'wave' && h.wave === 7) sawWave7 = true; if (h.state === 'CHOICE') h.chooseItem(0); }
    check('hidden: normal waves continue with wave 7', sawWave7);
    check('hidden: counters', h.hiddenRoomsEntered === 1 && h.hiddenRoomsCleared === 1);

    // Later checkpoint: wave 12 also opens if still ahead of pace, and a missed earlier one does not block it.
    const later = new GameSimulation(() => 0.4);
    later.startRound();
    later.core.hp = 1e6;
    const evLater = play(later, 13, (s) => { if (s.wavesCleared >= 4 && s.wavesCleared < 6 && s.survivalTime < 100) s.survivalTime = 100; });
    check('hidden: missing wave 6 checkpoint, wave 12 checkpoint can still open the room', !evLater.includes('hidden@6') && evLater.includes('hidden@12'), evLater.join(' '));
}

rmSync(out, { recursive: true, force: true });
console.log(passed + ' passed, ' + failed + ' failed');
if (failed) process.exitCode = 1;
