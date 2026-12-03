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
    async createPage({ id, name, tokenHash, now, passwordHash, keyWrap }) {
      const statements = [
        db
          .prepare("INSERT INTO pages (id, name, token_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
          .bind(id, name, tokenHash, now, now),
      ];
      if (passwordHash) {
        statements.push(
          db
            .prepare("INSERT INTO page_passwords (password_hash, page_id, key_wrap) VALUES (?, ?, ?)")
            .bind(passwordHash, id, keyWrap),
        );
      }
      await db.batch(statements);
    },
    async passwordTaken(passwordHash) {
      try {
        const row = await db.prepare("SELECT page_id FROM page_passwords WHERE password_hash = ?").bind(passwordHash).first();
        return Boolean(row);
      } catch (error) {
        if (/no such table/i.test(String(error && error.message))) return false;
        throw error;
      }
    },
    async getPasswordByHash(passwordHash) {
      try {
        const row = await db
          .prepare("SELECT password_hash, page_id, key_wrap FROM page_passwords WHERE password_hash = ?")
          .bind(passwordHash)
          .first();
        if (!row) return null;
        return { passwordHash: row.password_hash, pageId: row.page_id, keyWrap: row.key_wrap };
      } catch (error) {
        if (/no such table/i.test(String(error && error.message))) return null;
        throw error;
      }
    },
    async getPagePassword(pageId) {
      try {
        const row = await db
          .prepare("SELECT password_hash, key_wrap FROM page_passwords WHERE page_id = ?")
          .bind(pageId)
          .first();
        if (!row) return null;
        return { passwordHash: row.password_hash, keyWrap: row.key_wrap };
      } catch (error) {
        if (/no such table/i.test(String(error && error.message))) return null;
        throw error;
      }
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
      try {
        await db.prepare("DELETE FROM appreciate_jobs WHERE page_id = ?").bind(id).run();
      } catch (error) {
        if (!/no such table/i.test(String(error && error.message))) throw error;
      }
      try {
        await db.prepare("DELETE FROM page_passwords WHERE page_id = ?").bind(id).run();
      } catch (error) {
        if (!/no such table/i.test(String(error && error.message))) throw error;
      }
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
    async insertJob(job) {
      await db
        .prepare(
          "INSERT INTO appreciate_jobs (id, page_id, status, title, article, error, draft, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(
          job.id,
          job.pageId,
          job.status,
          job.title || "",
          job.article || "",
          job.error || "",
          JSON.stringify(job.draft || null),
          job.createdAt,
          job.updatedAt,
        )
        .run();
    },
    async getJob(id) {
      const row = await db
        .prepare(
          "SELECT id, page_id, status, title, article, error, draft, created_at, updated_at FROM appreciate_jobs WHERE id = ?",
        )
        .bind(id)
        .first();
      if (!row) return null;
      let draft = null;
      try {
        draft = JSON.parse(row.draft);
      } catch {
        draft = null;
      }
      return {
        id: row.id,
        pageId: row.page_id,
        status: row.status,
        title: row.title,
        article: row.article,
        error: row.error,
        draft,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    },
    async finishJob(id, { status, error, draft, now }) {
      const result = await db
        .prepare("UPDATE appreciate_jobs SET status = ?, error = ?, draft = ?, updated_at = ? WHERE id = ?")
        .bind(status, error || "", JSON.stringify(draft || null), now, id)
        .run();
      return Boolean(result.meta?.changes);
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
