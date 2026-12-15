import { GameConfig } from '../core/GameConfig';
import { KeyValueStorage } from '../platform/Storage';
import { CoinSystem } from './CoinSystem';
import { DEFAULT_SKIN, SKINS, SkinId, SkinSystem } from './SkinSystem';

/** Player data saved locally. Matches the task book (5.2). */
export interface PlayerData {
    schemaVersion: number;
    bestScore: number;
    totalGames: number;
    totalCoins: number;
    unlockedSkins: string[];
    selectedSkin: string;
    soundEnabled: boolean;
}

export type BuyResult = 'bought' | 'already-unlocked' | 'not-enough-coins' | 'unknown-skin';

export function defaultPlayerData(): PlayerData {
    return {
        schemaVersion: GameConfig.save.schemaVersion,
        bestScore: 0,
        totalGames: 0,
        totalCoins: 0,
        unlockedSkins: [DEFAULT_SKIN],
        selectedSkin: DEFAULT_SKIN,
        soundEnabled: true,
    };
}

function nonNegativeInt(v: unknown, max: number): number | null {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) {
        return null;
    }
    return Math.min(max, Math.floor(v));
}

/**
 * Validates and repairs parsed save data. Returns null when the data is unusable.
 * Unknown skins are dropped, the default skin is always unlocked, and the
 * selected skin must be unlocked.
 */
export function sanitizePlayerData(raw: unknown): PlayerData | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return null;
    }
    const o = raw as Record<string, unknown>;
    const version = o.schemaVersion;
    if (typeof version !== 'number' || !Number.isFinite(version) || version < 1) {
        return null;
    }
    // Saves from a newer version than this build are not trusted.
    if (version > GameConfig.save.schemaVersion) {
        return null;
    }
    const d = defaultPlayerData();
    d.bestScore = nonNegativeInt(o.bestScore, Number.MAX_SAFE_INTEGER) ?? 0;
    d.totalGames = nonNegativeInt(o.totalGames, Number.MAX_SAFE_INTEGER) ?? 0;
    d.totalCoins = nonNegativeInt(o.totalCoins, GameConfig.coins.maxBalance) ?? 0;
    const unlocked = new Set<string>([DEFAULT_SKIN]);
    if (Array.isArray(o.unlockedSkins)) {
        for (const id of o.unlockedSkins) {
            if (SkinSystem.isSkinId(id)) {
                unlocked.add(id);
            }
        }
    }
    d.unlockedSkins = SKINS.filter((s) => unlocked.has(s.id)).map((s) => s.id);
    d.selectedSkin = SkinSystem.isSkinId(o.selectedSkin) && unlocked.has(o.selectedSkin) ? o.selectedSkin : DEFAULT_SKIN;
    d.soundEnabled = typeof o.soundEnabled === 'boolean' ? o.soundEnabled : true;
    return d;
}

/**
 * Local save with version and recovery.
 * Loading never throws: broken JSON, wrong types, or storage errors give default data.
 * Saves happen only on important changes, never every frame.
 */
export class SaveSystem {
    data: PlayerData;
    /** True when the last load found unusable data and restored defaults. */
    recoveredFromCorrupt = false;
    /** True when a save existed. */
    hadSave = false;

    constructor(private readonly storage: KeyValueStorage, private readonly key: string = GameConfig.save.key) {
        this.data = defaultPlayerData();
        this.load();
    }

    load(): PlayerData {
        this.recoveredFromCorrupt = false;
        this.hadSave = false;
        let text: string | null = null;
        try {
            text = this.storage.getItem(this.key);
        } catch {
            text = null;
        }
        if (text === null || text === undefined || text === '') {
            this.data = defaultPlayerData();
            return this.data;
        }
        this.hadSave = true;
        let parsed: unknown;
        try {
            parsed = JSON.parse(text);
        } catch {
            this.recoveredFromCorrupt = true;
            this.data = defaultPlayerData();
            return this.data;
        }
        const clean = sanitizePlayerData(parsed);
        if (!clean) {
            this.recoveredFromCorrupt = true;
            this.data = defaultPlayerData();
            return this.data;
        }
        this.data = clean;
        return this.data;
    }

    save(): boolean {
        try {
            this.storage.setItem(this.key, JSON.stringify(this.data));
            return true;
        } catch {
            return false;
        }
    }

    get coins(): number {
        return this.data.totalCoins;
    }

    isUnlocked(id: string): boolean {
        return this.data.unlockedSkins.indexOf(id) >= 0;
    }

    get selectedSkin(): SkinId {
        return SkinSystem.isSkinId(this.data.selectedSkin) ? this.data.selectedSkin : DEFAULT_SKIN;
    }

    /** Records the end of a round: coins, best score, games played. Saves once. */
    recordRound(score: number, survivalSeconds: number, coinMultiplier = 1): { coinsEarned: number; isNewBest: boolean } {
        const reward = CoinSystem.reward(score, survivalSeconds);
        const mult = Number.isFinite(coinMultiplier) && coinMultiplier > 0 ? coinMultiplier : 1;
        const earned = Math.min(GameConfig.coins.maxRewardPerRound * 4, Math.round(reward.total * mult));
        this.data.totalCoins = CoinSystem.add(this.data.totalCoins, earned);
        const s = Number.isFinite(score) && score > 0 ? Math.floor(score) : 0;
        const isNewBest = s > this.data.bestScore;
        if (isNewBest) {
            this.data.bestScore = s;
        }
        this.data.totalGames = Math.min(Number.MAX_SAFE_INTEGER, this.data.totalGames + 1);
        this.save();
        return { coinsEarned: earned, isNewBest };
    }

    /** Buys a locked skin if the balance is enough. Never makes the balance negative. */
    buy(id: string): BuyResult {
        const skin = SkinSystem.get(id);
        if (!skin) {
            return 'unknown-skin';
        }
        if (this.isUnlocked(id)) {
            return 'already-unlocked';
        }
        if (!CoinSystem.canAfford(this.data.totalCoins, skin.price)) {
            return 'not-enough-coins';
        }
        this.data.totalCoins = Math.max(0, this.data.totalCoins - skin.price);
        this.data.unlockedSkins.push(skin.id);
        this.data.unlockedSkins = SKINS.filter((s) => this.data.unlockedSkins.indexOf(s.id) >= 0).map((s) => s.id);
        this.data.selectedSkin = skin.id;
        this.save();
        return 'bought';
    }

    /** Selects an unlocked skin. Returns false for locked or unknown skins. */
    select(id: string): boolean {
        if (!SkinSystem.isSkinId(id) || !this.isUnlocked(id)) {
            return false;
        }
        if (this.data.selectedSkin !== id) {
            this.data.selectedSkin = id;
            this.save();
        }
        return true;
    }

    setSoundEnabled(enabled: boolean): void {
        if (this.data.soundEnabled !== enabled) {
            this.data.soundEnabled = enabled;
            this.save();
        }
    }
}
