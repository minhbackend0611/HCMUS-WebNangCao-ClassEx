import { readFile } from 'node:fs/promises';
import { Pool, type PoolClient } from 'pg';
import { z } from 'zod';

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const today = "(now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date";
const stateFields = "generation, start_date::text AS start, (start_date + 20)::text AS end";
const bookingFields = "id, account_id AS account, court_id AS court, day::text, hour, status, version";
export const slot = z.object({
  court: z.number().int().min(1).max(3),
  day: z.iso.date(),
  hour: z.number().int().min(6).max(21),
});
const revision = z.object({ version: z.number().int().positive(), generation: z.number().int().positive() });
export const customerInput = slot.extend(revision.shape).strict();
export const adminInput = customerInput.extend({
  account: z.enum(['minh', 'lan', 'khoa']),
  status: z.enum(['confirmed', 'cancelled']),
}).strict();
type Update = z.infer<typeof customerInput> | z.infer<typeof adminInput>;
export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

async function transaction<T>(work: (db: PoolClient) => Promise<T>) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const value = await work(db);
    await db.query('COMMIT');
    return value;
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally {
    db.release();
  }
}

async function seed(db: PoolClient) {
  await db.query(`
    INSERT INTO bookings (id, account_id, court_id, day, hour, status)
    SELECT 'DS-' || (1042 + n * 3 + a), (ARRAY['minh','lan','khoa'])[a + 1],
      ((n + a) % 3) + 1, start_date + n, 17 + a, 'confirmed'
    FROM demo_state CROSS JOIN generate_series(3, 20, 2) AS n CROSS JOIN generate_series(0, 2) AS a
    UNION ALL
    SELECT id, account, court, start_date + offset_days, hour, 'confirmed'
    FROM demo_state CROSS JOIN (VALUES
      ('DS-1042', 'minh', 3, 1, 18),
      ('DS-1043', 'minh', 1, 2, 19),
      ('DS-1044', 'lan', 2, 2, 19)
    ) AS examples(id, account, court, offset_days, hour)
  `);
}

export async function initialize() {
  const schema = await readFile(new URL('../../src/schema.sql', import.meta.url), 'utf8');
  await transaction(async db => {
    await db.query('SELECT pg_advisory_xact_lock(570111)');
    await db.query(schema);
    const result = await db.query(`INSERT INTO demo_state (generation, start_date) VALUES (1, ${today}) ON CONFLICT DO NOTHING`);
    if (result.rowCount) await seed(db);
  });
}

export async function health() {
  await pool.query('SELECT 1');
}

export async function reset() {
  return transaction(async db => {
    await db.query('SELECT generation FROM demo_state FOR UPDATE');
    await db.query('DELETE FROM bookings');
    const next = await db.query(`UPDATE demo_state SET generation = generation + 1, start_date = ${today} RETURNING ${stateFields}`);
    await seed(db);
    return next.rows[0];
  });
}

export async function snapshot(account?: string, admin = false) {
  return transaction(async db => {
    const state = (await db.query(`SELECT ${stateFields} FROM demo_state FOR SHARE`)).rows[0];
    const rows = await db.query(`SELECT ${bookingFields} FROM bookings ORDER BY day, hour, id`);
    const occupied = rows.rows.filter(row => row.status === 'confirmed').map(({ court, day, hour }) => ({ court, day, hour }));
    const bookings = admin ? rows.rows : rows.rows.filter(row => row.account === account);
    return { ...state, occupied, bookings };
  });
}

export async function availability(day: string, court?: number) {
  return transaction(async db => {
    const state = (await db.query(`SELECT ${stateFields} FROM demo_state FOR SHARE`)).rows[0];
    if (day < state.start || day > state.end) {
      throw new HttpError(422, 'OUT_OF_RANGE', `Ngày phải nằm trong lịch demo (${state.start} đến ${state.end}).`);
    }
    const result = await db.query(`
      SELECT courts.id AS court, courts.name, slot_hour AS hour
      FROM courts CROSS JOIN generate_series(6, 21) AS slot_hour
      WHERE ($2::integer IS NULL OR courts.id = $2)
        AND (CAST($1 AS date) + make_time(slot_hour, 0, 0)) AT TIME ZONE 'Asia/Ho_Chi_Minh' > now()
        AND NOT EXISTS (
          SELECT 1 FROM bookings WHERE court_id = courts.id AND day = $1
            AND hour = slot_hour AND status = 'confirmed'
        )
      ORDER BY courts.id, slot_hour
    `, [day, court ?? null]);
    return { day, timezone: 'Asia/Ho_Chi_Minh', slots: result.rows };
  });
}

export async function updateBooking(id: string, input: Update, account?: string) {
  try {
    return await transaction(async db => {
      const state = (await db.query(`SELECT ${stateFields} FROM demo_state FOR SHARE`)).rows[0];
      if (state.generation !== input.generation) {
        throw new HttpError(409, 'RESET', 'Dữ liệu đã được reset. Hãy chọn lại đơn.');
      }
      if (input.day < state.start || input.day > state.end) {
        throw new HttpError(422, 'OUT_OF_RANGE', 'Khung giờ nằm ngoài lịch demo.');
      }
      const result = await db.query(`
        SELECT ${bookingFields},
          (day + make_time(hour, 0, 0)) AT TIME ZONE 'Asia/Ho_Chi_Minh' >= now() + interval '3 hours' AS can_move,
          (CAST($2 AS date) + make_time($3, 0, 0)) AT TIME ZONE 'Asia/Ho_Chi_Minh' > now() AS target_future
        FROM bookings WHERE id = $1 FOR UPDATE
      `, [id, input.day, input.hour]);
      const row = result.rows[0];
      if (!row || (account && row.account !== account)) throw new HttpError(404, 'NOT_FOUND', 'Không tìm thấy đơn.');
      if (row.version !== input.version) throw new HttpError(409, 'STALE', 'Đơn đã thay đổi. Hãy xem lại lịch.');
      if (account && (row.status !== 'confirmed' || !row.can_move || !row.target_future)) {
        throw new HttpError(422, 'CANNOT_MOVE', 'Chỉ đổi đơn đã xác nhận trước giờ chơi ít nhất 3 giờ và chọn giờ còn ở tương lai.');
      }
      const next = await db.query(`
        UPDATE bookings SET court_id = $2, day = $3, hour = $4, account_id = $5,
          status = $6, version = version + 1
        WHERE id = $1 AND version = $7 RETURNING ${bookingFields}
      `, [id, input.court, input.day, input.hour, 'account' in input ? input.account : row.account,
        'status' in input ? input.status : row.status, input.version]);
      return next.rows[0];
    });
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23505') {
      throw new HttpError(409, 'SLOT_TAKEN', 'Khung giờ vừa có người đặt. Lịch cũ vẫn được giữ.');
    }
    throw error;
  }
}
