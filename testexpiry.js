const BASE = 'http://localhost:5000/api';
const stamp = Date.now();

async function call(method, path, token, body, extraHeaders = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...extraHeaders,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch (e) {}
  return { status: res.status, data };
}

async function makeUser(label, role) {
  const email = `${label}${stamp}@test.com`;
  const password = 'secret123';
  await call('POST', '/auth/signup', null, { email, password, role });
  const login = await call('POST', '/auth/login', null, { email, password });
  return login.data.token;
}

async function showEvent(token, eventId, label) {
  const list = await call('GET', '/events', token);
  const arr = Array.isArray(list.data) ? list.data : (list.data.events || []);
  const ev = arr.find((e) => e.id === eventId);
  console.log(label, JSON.stringify(ev));
}

async function main() {
  const organiser = await makeUser('org', 'organiser');
  const user = await makeUser('user', 'user');

  const ev = await call('POST', '/events', organiser, { name: 'Expiry Test ' + stamp, capacity: 5 });
  const eventId = ev.data.id;
  await showEvent(user, eventId, 'START (capacity 5):');

  const hold = await call('POST', `/events/${eventId}/hold`, user, { seats: 2 });
  const holdId = hold.data.id || hold.data.hold_id;
  console.log('Hold created:', hold.status);
  await showEvent(user, eventId, 'AFTER HOLD (2 seats held):');

  console.log('Waiting 130 seconds for the hold to expire...');
  await new Promise((r) => setTimeout(r, 130000));

  await showEvent(user, eventId, 'AFTER EXPIRY (seats should be back):');

  const late = await call('POST', `/holds/${holdId}/confirm`, user, {}, { 'Idempotency-Key': 'late-' + stamp });
  console.log('Confirm after expiry (want 410):', late.status, late.data);
}
main();