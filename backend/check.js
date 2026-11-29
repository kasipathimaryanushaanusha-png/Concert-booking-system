require('dotenv').config();
const { Pool } = require('pg');
const v = Object.values(process.env).find(x => x && x.startsWith('postgres'));
const p = new Pool({ connectionString: v });
const names = ['Test Concert%', 'Expiry Test%', 'Race Test%', 'Anusha Live Show%'];
(async () => {
  try {
    const found = (await p.query('SELECT id, name FROM events WHERE name ILIKE ANY($1)', [names])).rows;
    console.log('FOUND:', found.map(x => x.id + ' ' + x.name).join(' | ') || 'none');
    const ids = found.map(x => x.id);
    if (ids.length) {
      await p.query('DELETE FROM bookings WHERE event_id = ANY($1)', [ids]);
      await p.query('DELETE FROM holds WHERE event_id = ANY($1)', [ids]);
      const r = await p.query('DELETE FROM events WHERE id = ANY($1)', [ids]);
      console.log('DELETED events:', r.rowCount);
    }
  } catch (e) {
    console.log('ERR:', e.message);
  } finally {
    await p.end();
  }
})();