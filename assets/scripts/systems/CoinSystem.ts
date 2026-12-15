import { GameConfig } from '../core/GameConfig';

export interface CoinReward {
    base: number;
    scorePart: number;
    survivalPart: number;
    total: number;
}

function safeNumber(v: number): number {
    return Number.isFinite(v) && v > 0 ? v : 0;
}

/**
 * Stage 3 coin rewards.
 * Reward = base + floor(score / scorePerCoin) + floor(survivalSeconds / secondsPerCoin).
 * Coefficients are in GameConfig.coins. Invalid or negative inputs count as 0.
 */
export const CoinSystem = {
    reward(score: number, survivalSeconds: number): CoinReward {
        const c = GameConfig.coins;
        const base = c.baseReward;
        const scorePart = Math.floor(safeNumber(score) / c.scorePerCoin);
        const survivalPart = Math.floor(safeNumber(survivalSeconds) / c.secondsPerCoin);
        const total = Math.min(c.maxRewardPerRound, base + scorePart + survivalPart);
        return { base, scorePart, survivalPart, total };
    },

    /** Adds coins to a balance without going negative or above the configured maximum. */
    add(balance: number, amount: number): number {
        const b = Number.isFinite(balance) && balance > 0 ? Math.floor(balance) : 0;
        const a = Number.isFinite(amount) && amount > 0 ? Math.floor(amount) : 0;
        return Math.min(GameConfig.coins.maxBalance, b + a);
    },

    canAfford(balance: number, price: number): boolean {
        return Number.isFinite(balance) && Number.isFinite(price) && price >= 0 && balance >= price;
    },
};
