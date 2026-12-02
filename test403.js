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
  if (!login.data || !login.data.token) {
    console.log('Login problem:', login);
    process.exit(1);
  }
  return login.data.token;
}

async function main() {
  const organiser = await makeUser('org', 'organiser');
  const userA = await makeUser('usera', 'user');
  const userB = await makeUser('userb', 'user');

  const ev = await call('POST', '/events', organiser, { name: 'Test Concert ' + stamp, capacity: 10 });
  console.log('Create event:', ev.status, ev.data);
  const eventId = ev.data.id;

  const hold = await call('POST', `/events/${eventId}/hold`, userA, { seats: 2 });
  console.log('A holds:', hold.status, hold.data);
  const holdId = hold.data.id || hold.data.hold_id || (hold.data.hold && hold.data.hold.id);

  const t1 = await call('POST', `/holds/${holdId}/confirm`, userB, {}, { 'Idempotency-Key': 'b-' + stamp });
  console.log('B confirms A hold (want 403):', t1.status, t1.data);

  const t2 = await call('POST', `/holds/${holdId}/cancel`, userB, {});
  console.log('B cancels A hold (want 403):', t2.status, t2.data);

  const t3 = await call('POST', `/holds/${holdId}/confirm`, userA, {}, { 'Idempotency-Key': 'a-' + stamp });
  console.log('A confirms own hold (want 200 or 201):', t3.status, t3.data);
  const bookingId = t3.data.id || t3.data.booking_id || (t3.data.booking && t3.data.booking.id);

  const t4 = await call('POST', `/bookings/${bookingId}/cancel`, userB, {});
  console.log('B cancels A booking (want 403):', t4.status, t4.data);
}
main();