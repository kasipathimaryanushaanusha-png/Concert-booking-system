// ConcertBook server - Node.js 18+ (no npm install needed)
// Run:  node server.js      then open  http://localhost:3000
// Keep concertbook.html and an "images" folder next to this file.

const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PORT = 3000;
const HOLD_TTL_MS = 2 * 60 * 1000; // a hold lasts 2 minutes
const MAX_HOLD = 10;               // max seats per hold
const FEE = 180;                   // convenience fee per booking
const GST_RATE = 0.18;
const SEATS_PER_ROW = 10;
const THEMES = ['midnight', 'neon', 'sunset', 'ocean', 'forest'];
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

// ---------- in-memory data (resets when the server restarts) ----------
// Node runs one request at a time, so "check seats are free, then take them"
// cannot be interleaved with another request. A real deployment with several
// servers would need a database transaction here instead.
const users = new Map();       // email -> user
const tokens = new Map();      // session token -> user
const events = new Map();      // id -> event (with seats)
const holds = new Map();       // id -> hold
const bookings = new Map();    // id -> booking
const idempotency = new Map(); // `${userId}:${key}` -> bookingId
let counter = 0;
const newId = (p) => `${p}${Date.now().toString(36)}${(counter++).toString(36)}`;

class HttpError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; }
}
const reply = (status, body) => ({ __status: status, body });

// ---------- passwords and sessions ----------
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return { salt, hash: crypto.scryptSync(pw, salt, 64).toString('hex') };
}
function checkPassword(pw, u) {
  const given = crypto.scryptSync(pw, u.salt, 64);
  return crypto.timingSafeEqual(given, Buffer.from(u.hash, 'hex'));
}
function login(u) {
  const t = crypto.randomBytes(24).toString('hex');
  tokens.set(t, u);
  return t;
}
function publicUser(u) {
  return { id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, theme: u.theme, favs: u.favs };
}
function tokenOf(req) {
  const m = /^Bearer (\w+)$/.exec(req.headers.authorization || '');
  return m ? m[1] : null;
}
function userFromReq(req) {
  const t = tokenOf(req);
  return t && tokens.has(t) ? tokens.get(t) : null;
}

// ---------- events and seats ----------
function seatState(s) {
  return s.bookingId ? 'booked' : s.holdId ? 'held' : 'free';
}
function publicEvent(ev) {
  const { seats, ...rest } = ev;
  return { ...rest, capacity: seats.length, available: seats.filter(s => seatState(s) === 'free').length };
}
function addEvent(organiserId, d) {
  const seats = [];
  for (let i = 0; i < d.capacity; i++) {
    const row = Math.floor(i / SEATS_PER_ROW);
    const tier = row < 2 ? 3 : row < 5 ? 2 : 1; // front rows cost more
    const rowLetters = (row >= 26 ? String.fromCharCode(64 + Math.floor(row / 26)) : '') + String.fromCharCode(65 + (row % 26));
    seats.push({ label: `${rowLetters}${(i % SEATS_PER_ROW) + 1}`, tier, price: d.price * tier, holdId: null, bookingId: null });
  }
  const [y, m, dd] = d.date.split('-');
  const mon = MONTHS[+m - 1];
  const ev = {
    id: newId('e'), organiserId, name: d.name, genre: d.genre, city: d.city, venue: d.venue,
    date: `${dd} ${mon.charAt(0)}${mon.slice(1).toLowerCase()} ${y}`, time: d.time, mon, day: dd,
    fromPrice: d.price, grad: d.grad || ['#4f46e5', '#1e1b4b'], motif: d.motif || 'mic', img: d.img || '',
    seats
  };
  events.set(ev.id, ev);
  return ev;
}

// ---------- holds ----------
function releaseHold(h, status) {
  h.status = status;
  const ev = events.get(h.eventId);
  for (const i of h.seatIds) if (ev.seats[i].holdId === h.id) ev.seats[i].holdId = null;
}
// Runs before every request: any hold past its TTL gives its seats back.
function sweep() {
  const now = Date.now();
  for (const h of holds.values()) {
    if (h.status === 'active' && h.expiresAt <= now) releaseHold(h, 'expired');
  }
}
function holdView(h) {
  return {
    id: h.id, eventId: h.eventId, status: h.status, bookingId: h.bookingId,
    seats: h.seatIds.map(i => events.get(h.eventId).seats[i].label),
    sub: h.sub, fee: h.fee, gst: h.gst, total: h.total,
    remainingMs: Math.max(0, h.expiresAt - Date.now()),
    event: h.event
  };
}
function placeHold(user, eventId, seatIds) {
  const ev = events.get(eventId);
  if (!ev) throw new HttpError(404, 'Event not found');
  if (!Array.isArray(seatIds) || seatIds.length < 1 || seatIds.length > MAX_HOLD) {
    throw new HttpError(400, `Choose between 1 and ${MAX_HOLD} seats`);
  }
  const ids = seatIds.map(Number);
  if (new Set(ids).size !== ids.length || ids.some(i => !Number.isInteger(i) || i < 0 || i >= ev.seats.length)) {
    throw new HttpError(400, 'Invalid seat selection');
  }
  // A seat is taken if it is booked, or held by someone else (holds expire first, see sweep)
  const taken = ids.filter(i => {
    const s = ev.seats[i];
    if (s.bookingId) return true;
    return !!s.holdId && holds.get(s.holdId).userId !== user.id;
  });
  if (taken.length) {
    throw new HttpError(409, 'Some seats were just taken. Please pick again.', { taken: taken.map(i => ev.seats[i].label) });
  }
  // One active hold per user: a new hold replaces the old one
  for (const h of holds.values()) {
    if (h.userId === user.id && h.status === 'active') releaseHold(h, 'cancelled');
  }
  const sub = ids.reduce((a, i) => a + ev.seats[i].price, 0);
  const gst = Math.round((sub + FEE) * GST_RATE);
  const h = {
    id: newId('h'), eventId, userId: user.id, seatIds: ids, status: 'active',
    expiresAt: Date.now() + HOLD_TTL_MS, sub, fee: FEE, gst, total: sub + FEE + gst,
    bookingId: null, event: publicEvent(ev)
  };
  ids.forEach(i => { ev.seats[i].holdId = h.id; });
  holds.set(h.id, h);
  return h;
}

// ---------- confirm (idempotent) ----------
function confirmHold(user, holdId, key, payMethod) {
  if (!key) throw new HttpError(400, 'Idempotency-Key header is required');
  const idemKey = `${user.id}:${key}`;
  // Same key sent again (retry after a timeout): return the booking made the first time
  if (idempotency.has(idemKey)) return { booking: bookings.get(idempotency.get(idemKey)), created: false };

  const h = holds.get(holdId);
  if (!h || h.userId !== user.id) throw new HttpError(404, 'Hold not found');
  // Hold already confirmed under a different key: still never create a second booking
  if (h.status === 'confirmed') return { booking: bookings.get(h.bookingId), created: false };
  if (h.status !== 'active') throw new HttpError(410, 'Your hold has expired. Please choose seats again.');

  const ev = events.get(h.eventId);
  const b = {
    id: newId('b'), holdId: h.id, eventId: h.eventId, userId: user.id,
    seatIds: h.seatIds, seats: h.seatIds.map(i => ev.seats[i].label),
    event: h.event.name, date: h.event.date, time: h.event.time, venue: h.event.venue,
    payMethod: String(payMethod || 'Unknown').slice(0, 40),
    sub: h.sub, fee: h.fee, gst: h.gst, total: h.total,
    status: 'confirmed', createdAt: Date.now()
  };
  for (const i of h.seatIds) { ev.seats[i].holdId = null; ev.seats[i].bookingId = b.id; }
  h.status = 'confirmed';
  h.bookingId = b.id;
  bookings.set(b.id, b);
  idempotency.set(idemKey, b.id);
  return { booking: b, created: true };
}

// ---------- routes ----------
const routes = [];
function route(method, pattern, handler, open = false) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, handler, open });
}

// Accounts
route('POST', '/api/signup', ({ body }) => {
  const name = String(body.name || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  const role = body.role === 'organiser' ? 'organiser' : 'attendee';
  if (!name) throw new HttpError(400, 'Please enter your name.');
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new HttpError(400, 'Please enter a valid email.');
  if (password.length < 6) throw new HttpError(400, 'Password must be at least 6 characters.');
  if (users.has(email)) throw new HttpError(409, 'An account with this email already exists. Please log in.');
  const u = { id: newId('u'), name, email, ...hashPassword(password), phone: '', role, theme: 'midnight', favs: [] };
  users.set(email, u);
  return reply(201, { token: login(u), user: publicUser(u) });
}, true);

route('POST', '/api/login', ({ body }) => {
  const u = users.get(String(body.email || '').trim().toLowerCase());
  if (!u || !checkPassword(String(body.password || ''), u)) throw new HttpError(401, 'Wrong email or password.');
  return { token: login(u), user: publicUser(u) };
}, true);

route('POST', '/api/logout', ({ req }) => {
  const t = tokenOf(req);
  if (t) tokens.delete(t);
  return { ok: true };
});

route('GET', '/api/me', ({ user }) => publicUser(user));

route('PUT', '/api/me', ({ body, user }) => {
  if (body.name !== undefined) {
    const n = String(body.name).trim();
    if (!n) throw new HttpError(400, 'Name cannot be empty');
    user.name = n;
  }
  if (body.phone !== undefined) user.phone = String(body.phone).trim().slice(0, 20);
  if (body.theme !== undefined) {
    if (!THEMES.includes(body.theme)) throw new HttpError(400, 'Unknown theme');
    user.theme = body.theme;
  }
  return publicUser(user);
});

route('POST', '/api/me/favs/:id', ({ params, user }) => {
  if (!events.has(params.id)) throw new HttpError(404, 'Event not found');
  const i = user.favs.indexOf(params.id);
  if (i >= 0) user.favs.splice(i, 1); else user.favs.push(params.id);
  return { favs: user.favs };
});

// Events (browse = anyone signed in; create = organisers only)
route('GET', '/api/events', () => [...events.values()].map(publicEvent));

route('GET', '/api/events/:id', ({ params }) => {
  const ev = events.get(params.id);
  if (!ev) throw new HttpError(404, 'Event not found');
  return {
    ...publicEvent(ev),
    seats: ev.seats.map((s, i) => ({ id: i, label: s.label, tier: s.tier, price: s.price, state: seatState(s) }))
  };
});

route('POST', '/api/events', ({ body, user }) => {
  if (user.role !== 'organiser') throw new HttpError(403, 'Only organisers can create events');
  const d = {
    name: String(body.name || '').trim(),
    genre: String(body.genre || 'Pop'),
    city: String(body.city || '').trim(),
    venue: String(body.venue || '').trim(),
    date: String(body.date || ''),
    time: String(body.time || '19:00'),
    price: Math.round(Number(body.price)),
    capacity: Math.round(Number(body.capacity)),
    motif: String(body.motif || 'mic'),
    img: ''
  };
  if (!d.name || !d.city || !d.venue) throw new HttpError(400, 'Name, city and venue are required');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) throw new HttpError(400, 'Please pick a date');
  if (!(d.capacity >= 1 && d.capacity <= 500)) throw new HttpError(400, 'Capacity must be between 1 and 500');
  if (!(d.price >= 0)) throw new HttpError(400, 'Price must be 0 or more');
  return reply(201, publicEvent(addEvent(user.id, d)));
});
route('DELETE', '/api/events/:id', ({ params, user }) => {
  if (user.role !== 'organiser') throw new HttpError(403, 'Only organisers can delete events');
  const ev = events.get(params.id);
  if (!ev) throw new HttpError(404, 'Event not found');
  if (ev.organiserId !== user.id) throw new HttpError(403, 'You can only delete your own events');
  if (ev.seats.some(s => s.bookingId || s.holdId)) {
    throw new HttpError(409, 'This event has bookings or holds, so it cannot be deleted');
  }
  events.delete(params.id);
  return reply(200, { ok: true });
});

// Holds, confirm, cancel
route('POST', '/api/events/:id/holds', ({ params, body, user }) =>
  reply(201, { hold: holdView(placeHold(user, params.id, body.seatIds)) }));

route('POST', '/api/holds/:id/confirm', ({ params, body, user, req }) => {
  const r = confirmHold(user, params.id, req.headers['idempotency-key'], body.payMethod);
  return reply(r.created ? 201 : 200, { booking: r.booking });
});

route('POST', '/api/holds/:id/cancel', ({ params, user }) => {
  const h = holds.get(params.id);
  if (!h || h.userId !== user.id) throw new HttpError(404, 'Hold not found');
  if (h.status === 'active') releaseHold(h, 'cancelled');
  return { hold: holdView(h) };
});

route('POST', '/api/bookings/:id/cancel', ({ params, user }) => {
  const b = bookings.get(params.id);
  if (!b || b.userId !== user.id) throw new HttpError(404, 'Booking not found');
  if (b.status === 'confirmed') {
    b.status = 'cancelled';
    const ev = events.get(b.eventId);
    for (const i of b.seatIds) if (ev.seats[i].bookingId === b.id) ev.seats[i].bookingId = null;
  }
  return { booking: b };
});

// My bookings: my active holds and my bookings
route('GET', '/api/me/bookings', ({ user }) => ({
  holds: [...holds.values()].filter(h => h.userId === user.id && h.status === 'active').map(holdView),
  bookings: [...bookings.values()].filter(b => b.userId === user.id).reverse()
}));

// ---------- HTTP plumbing ----------
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', c => {
      data += c;
      if (data.length > 1e6) { req.destroy(); reject(new HttpError(413, 'Request too large')); }
    });
    req.on('end', () => {
      try { resolve(data ? JSON.parse(data) : {}); }
      catch { reject(new HttpError(400, 'Bad JSON')); }
    });
  });
}
function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}
const MIME = { '.html': 'text/html; charset=utf-8', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
function serveStatic(pathname, res) {
  const file = pathname === '/' ? 'concertbook.html' : decodeURIComponent(pathname.slice(1));
  if (!/^(concertbook\.html|images\/[^/]+)$/.test(file)) { res.writeHead(404); return res.end('Not found'); }
  const full = path.join(__dirname, file);
  if (!fs.existsSync(full)) { res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream' });
  fs.createReadStream(full).pipe(res);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (!url.pathname.startsWith('/api/')) return serveStatic(url.pathname, res);

    sweep(); // free up seats whose hold has timed out
    const body = req.method === 'GET' ? {} : await readBody(req);

    let matched = null, params = {};
    for (const r of routes) {
      const m = r.re.exec(url.pathname);
      if (m && r.method === req.method) {
        matched = r;
        params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
        break;
      }
    }
    if (!matched) throw new HttpError(404, 'Not found');

    const user = userFromReq(req);
    if (!matched.open && !user) throw new HttpError(401, 'Please log in');

    const out = await matched.handler({ params, body, user, req });
    if (out && out.__status) send(res, out.__status, out.body);
    else send(res, 200, out);
  } catch (err) {
    if (!(err instanceof HttpError)) console.error(err);
    const status = err instanceof HttpError ? err.status : 500;
    send(res, status, { error: err instanceof HttpError ? err.message : 'Server error', ...(err.extra || {}) });
  }
});

// ---------- demo data ----------
function seed() {
  const org = { id: newId('u'), name: 'Demo Organiser', email: 'organiser@demo.com', ...hashPassword('demo123'), phone: '', role: 'organiser', theme: 'midnight', favs: [] };
  users.set(org.email, org);
  const base = { capacity: 60 };
  addEvent(org.id, { ...base, name: 'Arijit Singh Live in Delhi', genre: 'Bollywood', city: 'Delhi', venue: 'Jawaharlal Nehru Stadium', date: '2027-03-27', time: '18:00', price: 3000, motif: 'mic', grad: ['#4f46e5', '#1e1b4b'], img: 'images/arijit-delhi.jpg' });
  addEvent(org.id, { ...base, name: 'Sunburn Pop Night', genre: 'Pop', city: 'Mumbai', venue: 'NSCI Dome', date: '2027-04-10', time: '19:00', price: 4000, motif: 'star', grad: ['#ec4899', '#7c3aed'], img: 'images/sunburn-pop.jpg' });
  addEvent(org.id, { ...base, name: 'Rock The Night', genre: 'Rock', city: 'Bengaluru', venue: 'Open Air Amphitheatre', date: '2027-06-25', time: '20:00', price: 2200, motif: 'guitar', grad: ['#b91c1c', '#111827'], img: 'images/rock-the-night.jpg' });
  addEvent(org.id, { ...base, name: 'Electric Pulse', genre: 'Electronic', city: 'Goa', venue: 'Beach Arena', date: '2027-08-01', time: '21:00', price: 2500, motif: 'pulse', grad: ['#22d3ee', '#701a75'], img: 'images/electric-pulse.jpg' });
}

seed();
if (require.main === module) {
server.listen(PORT, () => console.log(`ConcertBook running at http://localhost:${PORT}`));
}
module.exports = server;
