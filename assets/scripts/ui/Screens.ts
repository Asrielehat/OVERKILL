import { GameState } from '../core/GameState';

/**
 * Screen buttons and HUD layout in design units, origin at screen center, y up.
 * Shared by the Cocos view and the browser preview so both screens behave the same.
 * Buttons sit at the edges or on overlay panels, away from the central play area.
 */
export type ButtonId =
    | 'start'
    | 'sound'
    | 'pause'
    | 'resume'
    | 'restart'
    | 'home'
    | 'again'
    | 'skins'
    | 'skinBack'
    | 'skin0'
    | 'skin1'
    | 'skin2'
    | 'skin3'
    | 'skin4'
    | 'skin5'
    | 'skin6'
    | 'skin7'
    | 'pick0'
    | 'pick1'
    | 'pick2';

export interface ButtonRect {
    id: ButtonId;
    label: string;
    x: number;
    y: number;
    w: number;
    h: number;
    /** Small square icon button. */
    icon?: boolean;
    /** Skin index for skin cards. */
    skinIndex?: number;
    /** Choice index for roguelike item cards. */
    pickIndex?: number;
}

/** Roguelike choice card layout: 3 vertical cards. */
export function choiceCardRect(index: number): { x: number; y: number; w: number; h: number } {
    return { x: 0, y: 210 - index * 200, w: 600, h: 176 };
}

export const SKIN_CARD_IDS: ButtonId[] = ['skin0', 'skin1', 'skin2', 'skin3', 'skin4', 'skin5', 'skin6', 'skin7'];

/** Skin card layout: 2 columns x 4 rows. */
export function skinCardRect(index: number): { x: number; y: number; w: number; h: number } {
    const col = index % 2;
    const row = Math.floor(index / 2);
    return { x: col === 0 ? -160 : 160, y: 300 - row * 190, w: 290, h: 170 };
}

export class Screens {
    /** Pause screen is asking to confirm restart. */
    confirmRestart = false;

    buttons(state: GameState, soundEnabled: boolean): ButtonRect[] {
        switch (state) {
            case 'HOME':
                return [
                    { id: 'start', label: '开始游戏', x: 0, y: -170, w: 300, h: 96 },
                    { id: 'skins', label: '皮肤', x: 0, y: -290, w: 300, h: 80 },
                    { id: 'sound', label: soundEnabled ? '音效 开' : '音效 关', x: 0, y: -395, w: 200, h: 64 },
                ];
            case 'RUNNING':
                return [
                    { id: 'pause', label: 'II', x: 296, y: 556, w: 72, h: 72, icon: true },
                ];
            case 'PAUSED':
                if (this.confirmRestart) {
                    return [
                        { id: 'restart', label: '确认重新开始', x: 0, y: -40, w: 320, h: 88 },
                        { id: 'resume', label: '取消', x: 0, y: -160, w: 320, h: 88 },
                    ];
                }
                return [
                    { id: 'resume', label: '继续游戏', x: 0, y: 20, w: 320, h: 88 },
                    { id: 'restart', label: '重新开始', x: 0, y: -100, w: 320, h: 88 },
                    { id: 'home', label: '返回首页', x: 0, y: -220, w: 320, h: 88 },
                    { id: 'sound', label: soundEnabled ? '音效 开' : '音效 关', x: 0, y: -340, w: 200, h: 64 },
                ];
            case 'SKINS': {
                const cards: ButtonRect[] = SKIN_CARD_IDS.map((id, i) => {
                    const r = skinCardRect(i);
                    return { id, label: '', x: r.x, y: r.y, w: r.w, h: r.h, skinIndex: i };
                });
                cards.push({ id: 'skinBack', label: '返回', x: 0, y: -520, w: 260, h: 80 });
                return cards;
            }
            case 'CHOICE':
                return [0, 1, 2].map((i) => {
                    const r = choiceCardRect(i);
                    return { id: ('pick' + i) as ButtonId, label: '', x: r.x, y: r.y, w: r.w, h: r.h, pickIndex: i };
                });
            case 'RESULT':
                return [
                    { id: 'again', label: '再来一局', x: 0, y: -250, w: 320, h: 92 },
                    { id: 'home', label: '返回首页', x: 0, y: -360, w: 320, h: 84 },
                ];
        }
        return [];
    }

    hit(state: GameState, soundEnabled: boolean, x: number, y: number): ButtonId | null {
        for (const b of this.buttons(state, soundEnabled)) {
            if (Math.abs(x - b.x) <= b.w / 2 && Math.abs(y - b.y) <= b.h / 2) {
                return b.id;
            }
        }
        return null;
    }
}

/**
 * Pointer routing shared by both views.
 * A press that starts on a button belongs to that button; releasing on the same
 * button activates it. A press on the play area while RUNNING charges.
 */
export type PointerTarget = { kind: 'button'; id: ButtonId } | { kind: 'play' } | { kind: 'none' };
