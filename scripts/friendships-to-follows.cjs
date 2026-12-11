// One-time step for the switch from mutual friends to followers. Run right AFTER the
// followers release is live:  node scripts/friendships-to-follows.cjs
//
// Before: one accepted row (A → B) meant A and B were friends both ways.
// After:  a row means "A follows B", so each old friendship gets the reverse row too
//         and both people keep seeing each other. Pending requests stay as
//         "A asked to follow B". Running it twice changes nothing.
require("dotenv/config");
const pg = require("pg");

const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });

(async () => {
  await client.connect();
  try {
    await client.query("BEGIN");
    // Old friends who also had a request pending the other way: that request is now approved.
    const { rowCount: upgraded } = await client.query(`
      UPDATE friendships p SET status = 'accepted'
      WHERE p.status = 'pending'
        AND EXISTS (SELECT 1 FROM friendships a WHERE a.status = 'accepted' AND a.user_id = p.friend_id AND a.friend_id = p.user_id)`);
    const { rowCount } = await client.query(`
      INSERT INTO friendships (user_id, friend_id, status, created_at)
      SELECT f.friend_id, f.user_id, 'accepted', f.created_at
      FROM friendships f
      WHERE f.status = 'accepted'
        AND NOT EXISTS (SELECT 1 FROM friendships g WHERE g.user_id = f.friend_id AND g.friend_id = f.user_id)`);
    await client.query("COMMIT");
    console.log(`Added ${rowCount} reverse follow(s); approved ${upgraded} matching pending request(s).`);
  } catch (e) {
    await client.query("ROLLBACK");
    console.error("Rolled back:", e.message);
    process.exitCode = 1;
  } finally {
    await client.end();
  }
})();
