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
    | 'again';

export interface ButtonRect {
    id: ButtonId;
    label: string;
    x: number;
    y: number;
    w: number;
    h: number;
    /** Small square icon button. */
    icon?: boolean;
}

export class Screens {
    /** Pause screen is asking to confirm restart. */
    confirmRestart = false;

    buttons(state: GameState, soundEnabled: boolean): ButtonRect[] {
        switch (state) {
            case 'HOME':
                return [
                    { id: 'start', label: '开始游戏', x: 0, y: -190, w: 300, h: 96 },
                    { id: 'sound', label: soundEnabled ? '音效 开' : '音效 关', x: 0, y: -320, w: 200, h: 64 },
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
            case 'RESULT':
                return [
                    { id: 'again', label: '再来一局', x: 0, y: -230, w: 320, h: 92 },
                    { id: 'home', label: '返回首页', x: 0, y: -350, w: 320, h: 84 },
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
