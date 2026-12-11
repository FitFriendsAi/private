/**
 * Delete a person's account and everything that belongs to them.
 *
 * Rather than keep a hand-written list of tables (which goes stale every time
 * one is added), this asks the database which tables point at the user, and
 * at those tables' rows in turn, and removes children before parents. Tables
 * that have a plain `user_id` column but no foreign key are cleared too.
 *
 * Everything runs in one transaction: it all goes, or none of it does.
 * Things other people made that depend on this person's content go with it
 * (for example, replies to their posts, and other people's saved copies of
 * their shared recipes).
 */
import { sql } from "drizzle-orm";

const rowsOf = (r: any): any[] => r?.rows ?? [];
const q = (name: string) => sql.identifier(name);

interface Fk { child: string; childCol: string; parent: string; parentCol: string }

export async function deleteAccount(db: any, userId: number): Promise<{ tables: number }> {
  if (!Number.isInteger(userId) || userId <= 0) throw new Error("Bad user id");

  return db.transaction(async (tx: any) => {
    const fks: Fk[] = rowsOf(await tx.execute(sql`
      SELECT cc.relname AS child, ca.attname AS "childCol", pc.relname AS parent, pa.attname AS "parentCol"
      FROM pg_constraint c
      JOIN pg_class cc ON cc.oid = c.conrelid
      JOIN pg_class pc ON pc.oid = c.confrelid
      JOIN pg_attribute ca ON ca.attrelid = c.conrelid AND ca.attnum = c.conkey[1]
      JOIN pg_attribute pa ON pa.attrelid = c.confrelid AND pa.attnum = c.confkey[1]
      WHERE c.contype = 'f' AND array_length(c.conkey, 1) = 1 AND c.connamespace = 'public'::regnamespace`));

    const touched = new Set<string>();

    /** Deletes rows of `table` matching `where`, after deleting everything that depends on them. */
    async function remove(table: string, where: any, path: string[]) {
      for (const fk of fks) {
        if (fk.parent !== table || path.includes(fk.child)) continue;
        if (fk.child === table) continue; // self-reference: handled below
        await remove(fk.child, sql`${q(fk.childCol)} IN (SELECT ${q(fk.parentCol)} FROM ${q(table)} WHERE ${where})`, [...path, table]);
      }
      const selfRef = fks.find(f => f.child === table && f.parent === table);
      if (selfRef) {
        // Replies, threads and the like: take the whole tree in one statement
        const pk = selfRef.parentCol;
        await tx.execute(sql`WITH RECURSIVE gone AS (
            SELECT ${q(pk)} AS k FROM ${q(table)} WHERE ${where}
            UNION SELECT t.${q(pk)} FROM ${q(table)} t JOIN gone g ON t.${q(selfRef.childCol)} = g.k)
          DELETE FROM ${q(table)} WHERE ${q(pk)} IN (SELECT k FROM gone)`);
      } else {
        await tx.execute(sql`DELETE FROM ${q(table)} WHERE ${where}`);
      }
      touched.add(table);
    }

    // Plain user_id columns with no foreign key (first, so nothing is left behind)
    const loose = rowsOf(await tx.execute(sql`
      SELECT c.table_name AS t FROM information_schema.columns c
      JOIN information_schema.tables x ON x.table_schema = c.table_schema AND x.table_name = c.table_name AND x.table_type = 'BASE TABLE'
      WHERE c.table_schema = 'public' AND c.column_name = 'user_id'`)).map(r => r.t as string);
    const governed = new Set(fks.filter(f => f.parent === "users").map(f => f.child));
    for (const t of loose) {
      if (governed.has(t) || t === "users") continue;
      await remove(t, sql`${q("user_id")} = ${userId}`, []);
    }

    await remove("users", sql`${q("id")} = ${userId}`, []);
    return { tables: touched.size };
  });
}
