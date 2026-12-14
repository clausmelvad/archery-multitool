// Local-only storage. Every user's data lives in their own browser (localStorage).
// Collections are arrays of objects with an `id`. Single values use get/set.

const PREFIX = 'amt:';
const SCHEMA_VERSION = 1;

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch (e) {
    console.error('Storage write failed', e);
    return false;
  }
}

export const uid = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export const store = {
  get: (key, fallback = null) => read(key, fallback),
  set: (key, value) => write(key, value),

  list(collection) {
    return read(collection, []);
  },
  find(collection, id) {
    return this.list(collection).find((x) => x.id === id) || null;
  },
  save(collection, item) {
    const items = this.list(collection);
    const now = new Date().toISOString();
    if (!item.id) {
      item.id = uid();
      item.created = now;
    }
    item.updated = now;
    const i = items.findIndex((x) => x.id === item.id);
    if (i >= 0) items[i] = item;
    else items.unshift(item);
    write(collection, items);
    return item;
  },
  remove(collection, id) {
    write(collection, this.list(collection).filter((x) => x.id !== id));
  },

  // ---- backup ----
  exportAll() {
    const data = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(PREFIX)) data[k.slice(PREFIX.length)] = read(k.slice(PREFIX.length), null);
    }
    return { app: 'archery-multitool', schema: SCHEMA_VERSION, exported: new Date().toISOString(), data };
  },
  importAll(payload, { merge = true } = {}) {
    if (!payload || payload.app !== 'archery-multitool' || typeof payload.data !== 'object') {
      throw new Error('This file is not an Archery Multitool backup.');
    }
    if (!merge) this.clearAll();
    for (const [key, value] of Object.entries(payload.data)) {
      if (merge && Array.isArray(value)) {
        const existing = read(key, []);
        const byId = new Map(existing.map((x) => [x.id, x]));
        for (const item of value) {
          const cur = byId.get(item.id);
          if (!cur || (item.updated || '') > (cur.updated || '')) byId.set(item.id, item);
        }
        write(key, [...byId.values()].sort((a, b) => (b.created || '').localeCompare(a.created || '')));
      } else {
        write(key, value);
      }
    }
  },
  clearAll() {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(PREFIX)) keys.push(k);
    }
    keys.forEach((k) => localStorage.removeItem(k));
  },
};
