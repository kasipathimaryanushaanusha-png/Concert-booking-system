const express = require('express');
const pool = require('./db');
const { requireAuth } = require('./auth');

const router = express.Router();
const HOLD_MINUTES = 2;
const MAX_SEATS_PER_HOLD = 6;

function fail(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

function sendError(res, e) {
  if (e.status) return res.status(e.status).json({ error: e.message });
  if (e.code === '23505') {
    return res.status(409).json({ error: 'Idempotency key already used for a different request' });
  }
  console.error(e);
  res.status(500).json({ error: 'Server error' });
}

router.post('/events/:id/hold', requireAuth, async (req, res) => {
  const eventId = parseInt(req.params.id, 10);
  const seats = parseInt(req.body.seats, 10);
  if (!Number.isInteger(eventId) || !Number.isInteger(seats) || seats < 1 || seats > MAX_SEATS_PER_HOLD) {
    return res.status(400).json({ error: `Seats must be between 1 and ${MAX_SEATS_PER_HOLD}` });
  }
  try {
    const hold = await tx(async (db) => {
      const ev = await db.query('SELECT capacity FROM events WHERE id = $1 FOR UPDATE', [eventId]);
      if (ev.rowCount === 0) throw fail(404, 'Event not found');
      const u = await db.query(
        `SELECT (
           COALESCE((SELECT SUM(seats) FROM bookings WHERE event_id = $1 AND status = 'confirmed'), 0)
         + COALESCE((SELECT SUM(seats) FROM holds WHERE event_id = $1 AND status = 'active' AND expires_at > now()), 0)
         )::int AS used`,
        [eventId]
      );
      const available = ev.rows[0].capacity - u.rows[0].used;
      if (seats > available) throw fail(409, `Only ${available} seat(s) left`);
      const r = await db.query(
        `INSERT INTO holds (event_id, user_id, seats, expires_at)
         VALUES ($1, $2, $3, now() + make_interval(mins => $4::int)) RETURNING *`,
        [eventId, req.user.id, seats, HOLD_MINUTES]
      );
      return r.rows[0];
    });
    res.status(201).json(hold);
  } catch (e) {
    sendError(res, e);
  }
});

router.post('/holds/:id/confirm', requireAuth, async (req, res) => {
  const holdId = parseInt(req.params.id, 10);
  const key = req.get('Idempotency-Key');
  if (!Number.isInteger(holdId)) return res.status(400).json({ error: 'Invalid hold id' });
  if (!key || key.length > 100) return res.status(400).json({ error: 'Idempotency-Key header is required' });
  try {
    const result = await tx(async (db) => {
      const h = await db.query(
        'SELECT *, (expires_at <= now()) AS expired FROM holds WHERE id = $1 FOR UPDATE',
        [holdId]
      );
      if (h.rowCount === 0) throw fail(404, 'Hold not found');
      const hold = h.rows[0];
      if (hold.user_id !== req.user.id) throw fail(403, 'Not your hold');
      const existing = await db.query('SELECT * FROM bookings WHERE hold_id = $1', [holdId]);
      if (existing.rowCount > 0) return { booking: existing.rows[0], created: false };
      if (hold.status !== 'active') throw fail(409, `Hold is ${hold.status}`);
      if (hold.expired) throw fail(410, 'Hold has expired');
      const b = await db.query(
        `INSERT INTO bookings (hold_id, event_id, user_id, seats, idempotency_key)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [hold.id, hold.event_id, hold.user_id, hold.seats, key]
      );
      await db.query(`UPDATE holds SET status = 'confirmed' WHERE id = $1`, [holdId]);
      return { booking: b.rows[0], created: true };
    });
    res.status(result.created ? 201 : 200).json(result.booking);
  } catch (e) {
    sendError(res, e);
  }
});

router.post('/holds/:id/cancel', requireAuth, async (req, res) => {
  const holdId = parseInt(req.params.id, 10);
  if (!Number.isInteger(holdId)) return res.status(400).json({ error: 'Invalid hold id' });
  try {
    const hold = await tx(async (db) => {
      const h = await db.query('SELECT * FROM holds WHERE id = $1 FOR UPDATE', [holdId]);
      if (h.rowCount === 0) throw fail(404, 'Hold not found');
      if (h.rows[0].user_id !== req.user.id) throw fail(403, 'Not your hold');
      if (h.rows[0].status === 'confirmed') throw fail(409, 'Already confirmed. Cancel the booking instead');
      const r = await db.query(`UPDATE holds SET status = 'cancelled' WHERE id = $1 RETURNING *`, [holdId]);
      return r.rows[0];
    });
    res.json(hold);
  } catch (e) {
    sendError(res, e);
  }
});
router.get('/my', requireAuth, async (req, res) => {
  try {
    const holds = await pool.query(
      `SELECT h.id, h.event_id, e.name AS event_name, h.seats,
              CASE WHEN h.status = 'active' AND h.expires_at <= now() THEN 'expired' ELSE h.status END AS status,
              h.expires_at, h.created_at
       FROM holds h JOIN events e ON e.id = h.event_id
       WHERE h.user_id = $1 AND h.status <> 'confirmed'
       ORDER BY h.id DESC`,
      [req.user.id]
    );
    const bookings = await pool.query(
      `SELECT b.id, b.hold_id, b.event_id, e.name AS event_name, b.seats, b.status, b.created_at
       FROM bookings b JOIN events e ON e.id = b.event_id
       WHERE b.user_id = $1 ORDER BY b.id DESC`,
      [req.user.id]
    );
    res.json({ holds: holds.rows, bookings: bookings.rows });
  } catch (e) {
    sendError(res, e);
  }
});
router.post('/bookings/:id/cancel', requireAuth, async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid booking id' });
  try {
    const result = await tx(async (db) => {
      const r = await db.query('SELECT * FROM bookings WHERE id = $1 FOR UPDATE', [id]);
      if (r.rowCount === 0) throw fail(404, 'Booking not found');
      const b = r.rows[0];
      if (b.user_id !== req.user.id) throw fail(403, 'Not your booking');
      if (b.status === 'cancelled') return b;
      const u = await db.query(
        "UPDATE bookings SET status = 'cancelled' WHERE id = $1 RETURNING *", [id]);
      await db.query("UPDATE holds SET status = 'cancelled' WHERE id = $1", [b.hold_id]);
      return u.rows[0];
    });
    res.json(result);
  } catch (e) { sendError(res, e); }
});
module.exports = router;