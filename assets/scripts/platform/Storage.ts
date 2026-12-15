/**
 * Minimal key-value storage interface so save code does not depend on a platform.
 * The browser preview uses localStorage. The Cocos view uses cc.sys.localStorage,
 * which also maps to WeChat storage on the mini game platform.
 */
export interface KeyValueStorage {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
}

/** In-memory fallback when persistent storage is unavailable or throws. */
export class MemoryStorage implements KeyValueStorage {
    private readonly data = new Map<string, string>();

    getItem(key: string): string | null {
        return this.data.has(key) ? (this.data.get(key) as string) : null;
    }

    setItem(key: string, value: string): void {
        this.data.set(key, value);
    }
}

/** Wraps a storage so any thrown error (blocked storage, quota) falls back to memory. */
export class SafeStorage implements KeyValueStorage {
    private readonly fallback = new MemoryStorage();
    private broken = false;

    constructor(private readonly inner: KeyValueStorage | null) {}

    get persistent(): boolean {
        return !!this.inner && !this.broken;
    }

    getItem(key: string): string | null {
        if (this.inner && !this.broken) {
            try {
                return this.inner.getItem(key);
            } catch {
                this.broken = true;
            }
        }
        return this.fallback.getItem(key);
    }

    setItem(key: string, value: string): void {
        this.fallback.setItem(key, value);
        if (this.inner && !this.broken) {
            try {
                this.inner.setItem(key, value);
            } catch {
                this.broken = true;
            }
        }
    }
}
