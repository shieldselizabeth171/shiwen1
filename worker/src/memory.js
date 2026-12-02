export function createMemoryDb(initial = {}) {
  const pages = new Map(initial.pages || []);
  const entries = new Map(initial.entries || []);
  const usage = new Map(initial.usage || []);

  return {
    snapshot() {
      return {
        pages: [...pages],
        entries: [...entries],
        usage: [...usage],
      };
    },
    async createPage({ id, name, tokenHash, now }) {
      pages.set(id, { id, name, tokenHash, createdAt: now, updatedAt: now });
    },
    async getPage(id) {
      const page = pages.get(id);
      return page ? { ...page } : null;
    },
    async renamePage(id, name, now) {
      const page = pages.get(id);
      if (!page) return false;
      page.name = name;
      page.updatedAt = now;
      return true;
    },
    async deletePage(id) {
      pages.delete(id);
      for (const [entryId, entry] of entries) {
        if (entry.pageId === id) entries.delete(entryId);
      }
    },
    async listEntries(pageId) {
      return [...entries.values()]
        .filter((entry) => entry.pageId === pageId)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
        .map((entry) => ({ ...entry }));
    },
    async countEntries(pageId) {
      let count = 0;
      for (const entry of entries.values()) if (entry.pageId === pageId) count += 1;
      return count;
    },
    async insertEntry({ id, pageId, data, now }) {
      entries.set(id, { id, pageId, data, createdAt: now, updatedAt: now });
      const page = pages.get(pageId);
      if (page) page.updatedAt = now;
    },
    async updateEntry(pageId, id, data, now) {
      const entry = entries.get(id);
      if (!entry || entry.pageId !== pageId) return false;
      entry.data = data;
      entry.updatedAt = now;
      const page = pages.get(pageId);
      if (page) page.updatedAt = now;
      return true;
    },
    async deleteEntry(pageId, id, now) {
      const entry = entries.get(id);
      if (!entry || entry.pageId !== pageId) return false;
      entries.delete(id);
      const page = pages.get(pageId);
      if (page) page.updatedAt = now;
      return true;
    },
    async bumpUsage(day, kind, bucket) {
      const key = `${day}|${kind}|${bucket}`;
      const count = (usage.get(key) || 0) + 1;
      usage.set(key, count);
      return count;
    },
  };
}
