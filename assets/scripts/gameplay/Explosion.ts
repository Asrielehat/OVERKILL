import { EnemyType } from '../core/GameConfig';

export type ChainEvent =
    | { kind: 'death'; type: EnemyType; x: number; y: number; dirX: number; dirY: number; source?: string; boss?: boolean }
    | { kind: 'explosion'; x: number; y: number; radius: number; damage: number }
    | { kind: 'split'; x: number; y: number; dirX: number; dirY: number };

/**
 * Controlled FIFO queue for death effects.
 * Deaths never resolve their effects inline, so explosions and splits cannot
 * recurse. The owner drains the queue with a per-frame budget.
 */
export class ChainQueue {
    private items: ChainEvent[] = [];
    private head = 0;

    get length(): number {
        return this.items.length - this.head;
    }

    push(event: ChainEvent): void {
        this.items.push(event);
    }

    shift(): ChainEvent | undefined {
        if (this.head >= this.items.length) {
            return undefined;
        }
        const item = this.items[this.head];
        this.head++;
        if (this.head > 32 && this.head * 2 > this.items.length) {
            this.items = this.items.slice(this.head);
            this.head = 0;
        }
        return item;
    }

    clear(): void {
        this.items = [];
        this.head = 0;
    }
}

/** Visual-only explosion ring. */
export interface ExplosionFx {
    x: number;
    y: number;
    radius: number;
    age: number;
    life: number;
}

/** Visual-only death burst. */
export interface DeathFx {
    x: number;
    y: number;
    radius: number;
    type: EnemyType;
    age: number;
    life: number;
}
