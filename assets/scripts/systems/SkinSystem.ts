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
}

export const SKINS: readonly SkinDef[] = [
    { id: 'default', name: '默认蓝色', price: 0, color: '#54E6FF', accent: '#EAF2FF', style: 'plain' },
    { id: 'lava', name: '熔岩红', price: 60, color: '#FF5A36', accent: '#FFC857', style: 'lava' },
    { id: 'venom', name: '毒液绿', price: 80, color: '#7CFF4F', accent: '#D6FF6B', style: 'venom' },
    { id: 'plasma', name: '紫色等离子', price: 120, color: '#B58AFF', accent: '#F0D6FF', style: 'plasma' },
    { id: 'gold', name: '黄金', price: 160, color: '#FFC857', accent: '#FFF1B8', style: 'gold' },
    { id: 'frost', name: '冰霜', price: 200, color: '#BDEEFF', accent: '#FFFFFF', style: 'frost' },
    { id: 'blackhole', name: '黑洞', price: 260, color: '#8A6BFF', accent: '#2A1B4D', style: 'blackhole' },
    { id: 'rainbow', name: '彩虹', price: 320, color: '#FF6BD6', accent: '#54E6FF', style: 'rainbow' },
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
