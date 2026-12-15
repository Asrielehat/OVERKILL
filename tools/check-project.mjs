import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const BASE64_KEYS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function compressUuid(value, minMode) {
    const hexstr = value.replace(/-/g, '').toLowerCase();
    const reserved = minMode ? 2 : 5;
    const head = hexstr.slice(0, reserved);
    const rest = hexstr.slice(reserved);
    if (rest.length % 3 !== 0) {
        throw new Error(`bad uuid ${value}`);
    }
    let out = '';
    for (let i = 0; i < rest.length; i += 3) {
        const h1 = parseInt(rest[i], 16);
        const h2 = parseInt(rest[i + 1], 16);
        const h3 = parseInt(rest[i + 2], 16);
        out += BASE64_KEYS[(h1 << 2) | (h2 >> 2)];
        out += BASE64_KEYS[((h2 & 3) << 4) | h3];
    }
    return head + out;
}

function readJson(rel) {
    return JSON.parse(readFileSync(join(root, rel), 'utf8'));
}

function fail(message) {
    console.error(`FAIL ${message}`);
    process.exitCode = 1;
}

const known = compressUuid('9e7d6c5b-4a39-4281-b7f6-e5d4c3b2a190', false);
if (known !== '9e7d6xbSjlCgbf25dTDsqGQ') {
    fail(`uuid compression self-check got ${known}`);
}

const pkg = readJson('package.json');
if (pkg.creator?.version !== '3.8.8') {
    fail(`creator.version is ${pkg.creator?.version}`);
}
if (pkg.name !== 'OVERKILL') {
    fail(`package name is ${pkg.name}`);
}

const project = readJson('settings/v2/packages/project.json');
const resolution = project.general?.designResolution;
if (!resolution || resolution.width !== 720 || resolution.height !== 1280 || resolution.fitWidth !== true || resolution.fitHeight !== false) {
    fail(`design resolution is ${JSON.stringify(resolution)}`);
}

const engine = readJson('settings/v2/packages/engine.json');
const modules = engine.modules?.configs?.defaultConfig?.includeModules ?? [];
for (const name of ['2d', 'ui', 'graphics']) {
    if (!modules.includes(name)) {
        fail(`engine includeModules missing ${name}`);
    }
}

const required = [
    'assets/scenes/Main.scene',
    'assets/scenes/Main.scene.meta',
    'assets/scripts/boot/Boot.ts',
    'assets/scripts/boot/Boot.ts.meta',
    'assets/scripts/core/.gitkeep',
    'assets/scripts/gameplay/.gitkeep',
    'assets/scripts/systems/.gitkeep',
    'assets/scripts/ads/.gitkeep',
    'assets/scripts/platform/.gitkeep',
    'assets/scripts/ui/.gitkeep',
    'assets/prefabs/.gitkeep',
    'assets/textures/.gitkeep',
    'assets/effects/.gitkeep',
    'assets/audio/.gitkeep',
    'tsconfig.json',
    'profiles/v2/packages/scene.json',
];
for (const rel of required) {
    if (!existsSync(join(root, rel))) {
        fail(`missing ${rel}`);
    }
}

const sceneMeta = readJson('assets/scenes/Main.scene.meta');
const scriptMeta = readJson('assets/scripts/boot/Boot.ts.meta');
const scene = readJson('assets/scenes/Main.scene');
if (scene[1]?._id !== sceneMeta.uuid) {
    fail('scene _id does not match Main.scene.meta uuid');
}

const scriptType = compressUuid(scriptMeta.uuid, false);
const bootComponent = scene.find((item) => item.__type__ === scriptType);
if (!bootComponent) {
    fail(`scene has no component of type ${scriptType}`);
}

const canvasNode = scene.find((item) => item.__type__ === 'cc.Node' && item._name === 'Canvas');
const canvasUi = scene.find((item) => item.__type__ === 'cc.UITransform' && item.node?.__id__ === scene.indexOf(canvasNode));
if (!canvasUi || canvasUi._contentSize.width !== 720 || canvasUi._contentSize.height !== 1280) {
    fail(`canvas size is ${JSON.stringify(canvasUi?._contentSize)}`);
}
if (canvasNode._lpos.x !== 360 || canvasNode._lpos.y !== 640) {
    fail(`canvas position is ${canvasNode._lpos.x},${canvasNode._lpos.y}`);
}

const camera = scene.find((item) => item.__type__ === 'cc.Camera');
if (!camera || camera._orthoHeight !== 640 || camera._projection !== 0) {
    fail('camera is not an orthographic camera with orthoHeight 640');
}
if (camera._color.r !== 11 || camera._color.g !== 16 || camera._color.b !== 32) {
    fail('camera clear color is not #0B1020');
}

const widget = scene.find((item) => item.__type__ === 'cc.Widget');
if (!widget || widget._alignFlags !== 45) {
    fail('canvas widget is not aligned to all four edges');
}

for (const item of scene) {
    for (const [key, value] of Object.entries(item)) {
        if (value && typeof value === 'object' && !Array.isArray(value) && Object.prototype.hasOwnProperty.call(value, '__id__')) {
            const index = value.__id__;
            if (!Number.isInteger(index) || index < 0 || index >= scene.length) {
                fail(`${item.__type__}.${key} references missing id ${index}`);
            }
        }
    }
}

if (process.exitCode) {
    console.error('project structure check failed');
} else {
    console.log('project structure check passed');
    console.log(`creator ${pkg.creator.version}; design ${resolution.width}x${resolution.height} fitWidth=${resolution.fitWidth} fitHeight=${resolution.fitHeight}`);
    console.log(`scene ${sceneMeta.uuid}; boot script ${scriptMeta.uuid} -> ${scriptType}`);
}
