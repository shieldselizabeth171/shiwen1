export function createMemoryDb(initial = {}) {
  const pages = new Map(initial.pages || []);
  const entries = new Map(initial.entries || []);
  const usage = new Map(initial.usage || []);
  const jobs = new Map(initial.jobs || []);
  const passwords = new Map(initial.passwords || []);

  return {
    snapshot() {
      return {
        pages: [...pages],
        entries: [...entries],
        usage: [...usage],
        jobs: [...jobs],
        passwords: [...passwords],
      };
    },
    async createPage({ id, name, tokenHash, now, passwordHash, keyWrap }) {
      if (passwordHash && passwords.has(passwordHash)) {
        const error = new Error("UNIQUE constraint failed: page_passwords.password_hash");
        throw error;
      }
      pages.set(id, { id, name, tokenHash, createdAt: now, updatedAt: now });
      if (passwordHash) passwords.set(passwordHash, { passwordHash, pageId: id, keyWrap });
    },
    async passwordTaken(passwordHash) {
      return passwords.has(passwordHash);
    },
    async getPasswordByHash(passwordHash) {
      const record = passwords.get(passwordHash);
      return record ? { ...record } : null;
    },
    async getPagePassword(pageId) {
      for (const record of passwords.values()) {
        if (record.pageId === pageId) return { ...record };
      }
      return null;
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
      for (const [jobId, job] of jobs) {
        if (job.pageId === id) jobs.delete(jobId);
      }
      for (const [passwordHash, record] of passwords) {
        if (record.pageId === id) passwords.delete(passwordHash);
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
    async insertJob(job) {
      jobs.set(job.id, { ...job, draft: job.draft || null });
    },
    async getJob(id) {
      const job = jobs.get(id);
      return job ? { ...job, draft: job.draft ? { ...job.draft, deep: { ...job.draft.deep } } : null } : null;
    },
    async finishJob(id, { status, error, draft, now }) {
      const job = jobs.get(id);
      if (!job) return false;
      job.status = status;
      job.error = error || "";
      job.draft = draft || null;
      job.updatedAt = now;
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
