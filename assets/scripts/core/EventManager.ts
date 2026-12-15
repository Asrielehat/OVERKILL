/**
 * Minimal typed event bus for gameplay notifications.
 * Listeners are copied before dispatch so a listener may unsubscribe safely.
 */
export type EventListener<T> = (payload: T) => void;

export class EventManager<Events extends Record<string, unknown>> {
    private readonly listeners = new Map<keyof Events, EventListener<never>[]>();

    on<K extends keyof Events>(type: K, listener: EventListener<Events[K]>): void {
        const list = this.listeners.get(type) ?? [];
        list.push(listener as EventListener<never>);
        this.listeners.set(type, list);
    }

    off<K extends keyof Events>(type: K, listener: EventListener<Events[K]>): void {
        const list = this.listeners.get(type);
        if (!list) {
            return;
        }
        const index = list.indexOf(listener as EventListener<never>);
        if (index >= 0) {
            list.splice(index, 1);
        }
    }

    emit<K extends keyof Events>(type: K, payload: Events[K]): void {
        const list = this.listeners.get(type);
        if (!list || list.length === 0) {
            return;
        }
        for (const listener of list.slice()) {
            (listener as EventListener<Events[K]>)(payload);
        }
    }

    clear(): void {
        this.listeners.clear();
    }
}
