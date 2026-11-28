import 'dotenv/config';
import pg from 'pg';

const [action, email] = process.argv.slice(2);
if (!['grant', 'revoke'].includes(action) || !email) {
  console.error('Usage: npm run access -- grant|revoke person@example.com');
  process.exit(1);
}
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false });
const client = await pool.connect();
try {
  await client.query('BEGIN');
  const result = await client.query("UPDATE users SET private_access = $1 WHERE lower(email) = lower($2) AND role <> 'guest' RETURNING id", [action === 'grant', email]);
  if (result.rowCount !== 1) throw new Error('Expected exactly one non-guest account. No change made.');
  await client.query('DELETE FROM private_sessions WHERE user_id = $1', [result.rows[0].id]);
  await client.query('COMMIT');
  console.log(action === 'grant' ? 'Access granted. Sign in again to start a four-hour session.' : 'Access revoked. Active connections close within two seconds.');
} catch (error) {
  await client.query('ROLLBACK');
  console.error(error.message);
  process.exitCode = 1;
} finally { client.release(); await pool.end(); }
