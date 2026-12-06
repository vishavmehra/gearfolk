// localStorage that never throws: a sandboxed webview may refuse it, and Devvit clears it on every app update, so it only ever holds
// "seen it" flags (coach marks, shared-today). A refused store falls back to memory for the page's life.

const memory = new Map<string, string>();

export const store = {
  get(key: string): string | null {
    try {
      return window.localStorage.getItem(key) ?? memory.get(key) ?? null;
    } catch {
      return memory.get(key) ?? null;
    }
  },
  /** Forgets the in-memory copies (the page's own localStorage is the caller's to clear); for tests and sign-out. */
  clear(): void {
    memory.clear();
  },
  set(key: string, value: string): void {
    memory.set(key, value);
    try {
      window.localStorage.setItem(key, value);
    } catch {
      /* memory copy above is enough */
    }
  },
};
