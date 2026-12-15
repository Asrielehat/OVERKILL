/**
 * Stage 3 skins. Eight core looks from the task book (4.5).
 * Skins only change appearance, never gameplay values.
 */
export type SkinId = 'default' | 'lava' | 'venom' | 'plasma' | 'gold' | 'frost' | 'blackhole' | 'rainbow';

export type SkinStyle = 'plain' | 'lava' | 'venom' | 'plasma' | 'gold' | 'frost' | 'blackhole' | 'rainbow';

export interface SkinDef {
    id: SkinId;
    name: string;
    price: number;
    /** Main color of the core. */
    color: string;
    /** Secondary accent color. */
    accent: string;
    style: SkinStyle;
    /** Short description of this skin's shockwave mechanic. */
    mechanic: string;
    mechanicShort: string;
}

export const SKINS: readonly SkinDef[] = [
    { id: 'default', name: '默认蓝色', price: 0, color: '#54E6FF', accent: '#EAF2FF', style: 'plain', mechanic: '标准冲击波：圆环向外扩散，命中造成伤害。', mechanicShort: '标准冲击波' },
    { id: 'lava', name: '熔岩红', price: 60, color: '#FF5A36', accent: '#FFC857', style: 'lava', mechanic: '点燃：冲击波命中但未消灭的敌人会被点燃，0.7 秒后再受 1 点伤害。', mechanicShort: '点燃：命中后再追加 1 伤害' },
    { id: 'venom', name: '毒液绿', price: 80, color: '#7CFF4F', accent: '#D6FF6B', style: 'venom', mechanic: '毒池：冲击波消灭的敌人留下毒池 2.5 秒，池中敌人每 0.6 秒受 1 点伤害。', mechanicShort: '毒池：击杀处留下持续伤害' },
    { id: 'plasma', name: '紫色等离子', price: 120, color: '#B58AFF', accent: '#F0D6FF', style: 'plasma', mechanic: '电弧：冲击波命中敌人时，向 180 内最近的另一个敌人放出电弧，造成 1 点伤害。', mechanicShort: '电弧：命中时跳向附近敌人' },
    { id: 'gold', name: '黄金', price: 160, color: '#FFC857', accent: '#FFF1B8', style: 'gold', mechanic: '回波：冲击波到达最大半径后向内收回，回程再次命中敌人。', mechanicShort: '回波：扩散后收回再命中一次' },
    { id: 'frost', name: '冰霜', price: 200, color: '#BDEEFF', accent: '#FFFFFF', style: 'frost', mechanic: '冰冻：冲击波命中但存活的敌人减速 55%，持续 2.5 秒。', mechanicShort: '冰冻：命中的存活敌人减速' },
    { id: 'blackhole', name: '黑洞', price: 260, color: '#8A6BFF', accent: '#2A1B4D', style: 'blackhole', mechanic: '引力：冲击波扩散时，把波及范围内的敌人向核心拉近。', mechanicShort: '引力：扩散时把敌人拉向核心' },
    { id: 'rainbow', name: '彩虹', price: 320, color: '#FF6BD6', accent: '#54E6FF', style: 'rainbow', mechanic: '击退：冲击波命中但存活的敌人被向外推开 70。', mechanicShort: '击退：命中的存活敌人被推开' },
];

export const DEFAULT_SKIN: SkinId = 'default';

export const SkinSystem = {
    all(): readonly SkinDef[] {
        return SKINS;
    },

    get(id: string): SkinDef | null {
        return SKINS.find((s) => s.id === id) || null;
    },

    isSkinId(id: unknown): id is SkinId {
        return typeof id === 'string' && SKINS.some((s) => s.id === id);
    },

    /** Rainbow hue color for animation; t in seconds. */
    rainbowColor(t: number, offset = 0): string {
        const h = ((t * 0.25 + offset) % 1 + 1) % 1;
        const f = (n: number) => {
            const k = (n + h * 6) % 6;
            const v = 1 - Math.max(0, Math.min(k, 4 - k, 1));
            return Math.round(120 + 135 * v);
        };
        const hex = (v: number) => v.toString(16).padStart(2, '0');
        return '#' + hex(f(5)) + hex(f(3)) + hex(f(1));
    },
};
