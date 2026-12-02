function rowToPage(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    tokenHash: row.token_hash,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToEntry(row) {
  let data = null;
  try {
    data = JSON.parse(row.data);
  } catch {
    data = null;
  }
  return { id: row.id, pageId: row.page_id, data, createdAt: row.created_at, updatedAt: row.updated_at };
}

export function createD1(db) {
  return {
    async createPage({ id, name, tokenHash, now }) {
      await db
        .prepare("INSERT INTO pages (id, name, token_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
        .bind(id, name, tokenHash, now, now)
        .run();
    },
    async getPage(id) {
      const row = await db
        .prepare("SELECT id, name, token_hash, created_at, updated_at FROM pages WHERE id = ?")
        .bind(id)
        .first();
      return rowToPage(row);
    },
    async renamePage(id, name, now) {
      const result = await db
        .prepare("UPDATE pages SET name = ?, updated_at = ? WHERE id = ?")
        .bind(name, now, id)
        .run();
      return Boolean(result.meta?.changes);
    },
    async deletePage(id) {
      await db.prepare("DELETE FROM entries WHERE page_id = ?").bind(id).run();
      await db.prepare("DELETE FROM pages WHERE id = ?").bind(id).run();
    },
    async listEntries(pageId) {
      const { results } = await db
        .prepare(
          "SELECT id, page_id, data, created_at, updated_at FROM entries WHERE page_id = ? ORDER BY created_at ASC, id ASC",
        )
        .bind(pageId)
        .all();
      return (results || []).map(rowToEntry);
    },
    async countEntries(pageId) {
      const row = await db.prepare("SELECT COUNT(*) AS count FROM entries WHERE page_id = ?").bind(pageId).first();
      return Number(row?.count || 0);
    },
    async insertEntry({ id, pageId, data, now }) {
      await db.batch([
        db
          .prepare("INSERT INTO entries (id, page_id, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
          .bind(id, pageId, JSON.stringify(data), now, now),
        db.prepare("UPDATE pages SET updated_at = ? WHERE id = ?").bind(now, pageId),
      ]);
    },
    async updateEntry(pageId, id, data, now) {
      const result = await db
        .prepare("UPDATE entries SET data = ?, updated_at = ? WHERE id = ? AND page_id = ?")
        .bind(JSON.stringify(data), now, id, pageId)
        .run();
      if (!result.meta?.changes) return false;
      await db.prepare("UPDATE pages SET updated_at = ? WHERE id = ?").bind(now, pageId).run();
      return true;
    },
    async deleteEntry(pageId, id, now) {
      const result = await db.prepare("DELETE FROM entries WHERE id = ? AND page_id = ?").bind(id, pageId).run();
      if (!result.meta?.changes) return false;
      await db.prepare("UPDATE pages SET updated_at = ? WHERE id = ?").bind(now, pageId).run();
      return true;
    },
    async bumpUsage(day, kind, bucket) {
      await db.prepare("INSERT INTO usage_log (day, kind, bucket) VALUES (?, ?, ?)").bind(day, kind, bucket).run();
      const row = await db
        .prepare("SELECT COUNT(*) AS count FROM usage_log WHERE day = ? AND kind = ? AND bucket = ?")
        .bind(day, kind, bucket)
        .first();
      return Number(row?.count || 0);
    },
  };
}
