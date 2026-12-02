const express = require('express');
const pool = require('./db');
const { requireAuth } = require('./auth');

const router = express.Router();

router.post('/', requireAuth, async (req, res) => {
  if (req.user.role !== 'organiser') {
    return res.status(403).json({ error: 'Only organisers can create events' });
  }
  const { name } = req.body;
  const capacity = parseInt(req.body.capacity, 10);
  if (!name || !Number.isInteger(capacity) || capacity <= 0) {
    return res.status(400).json({ error: 'Name and a positive capacity are required' });
  }
  try {
    const r = await pool.query(
'INSERT INTO events (name, capacity, created_by, category, venue, event_date, price) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *',
      [name, capacity, req.user.id, req.body.category || 'Concert', req.body.venue || 'TBA', req.body.event_date || null, parseInt(req.body.price) || 0]
    );
    res.status(201).json(r.rows[0]);
  } catch (e) {
    console.log(e);
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/', requireAuth, async (req, res) => {
  try {
    const r = await pool.query(`
      SELECT e.id, e.name, e.capacity,  
      e.category, e.venue, e.event_date, e.price,
        (e.capacity
          - COALESCE((SELECT SUM(b.seats) FROM bookings b
                      WHERE b.event_id = e.id AND b.status = 'confirmed'), 0)
          - COALESCE((SELECT SUM(h.seats) FROM holds h
                      WHERE h.event_id = e.id AND h.status = 'active'
                        AND h.expires_at > now()), 0)
        )::int AS available
      FROM events e
      ORDER BY e.id
    `);
    res.json(r.rows);
  } catch (e) {
    res.status(500).json({ error: 'Server error' });
  }
});
router.delete('/:id', requireAuth, async (req, res) => {
  if (req.user.role !== 'organiser') {
    return res.status(403).json({ error: 'Only organisers can delete events' });
  }
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) {
    return res.status(400).json({ error: 'Invalid event id' });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM bookings WHERE event_id = $1', [id]);
    await client.query('DELETE FROM holds WHERE event_id = $1', [id]);
    const r = await client.query('DELETE FROM events WHERE id = $1 RETURNING id', [id]);
    await client.query('COMMIT');
    if (r.rowCount === 0) {
      return res.status(404).json({ error: 'Event not found' });
    }
    res.json({ deleted: id });
  } catch (e) {
    await client.query('ROLLBACK');
    console.log(e);
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
});
module.exports = router;