const pool = require('./db');
pool.query('SELECT NOW()')
  .then(r => { console.log('DB connected:', r.rows[0]); process.exit(); })
  .catch(e => { console.error('DB error:', e.message); process.exit(1); });