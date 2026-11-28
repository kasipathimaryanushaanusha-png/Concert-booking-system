const BASE = 'http://localhost:5000/api';
const stamp = Date.now();
const USERS = 100;
const CAPACITY = 10;

async function call(method, path, token, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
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

async function main() {
  const organiser = await makeUser('org', 'organiser');
  const ev = await call('POST', '/events', organiser, { name: 'Race Test ' + stamp, capacity: CAPACITY });
  const eventId = ev.data.id;
  console.log('Event created. Capacity:', CAPACITY);

  console.log('Creating', USERS, 'users, please wait...');
  const tokens = [];
  for (let i = 0; i < USERS; i += 10) {
    const batch = [];
    for (let j = i; j < i + 10; j++) batch.push(makeUser('racer' + j + '_', 'user'));
    tokens.push(...(await Promise.all(batch)));
  }

  console.log('Firing', USERS, 'holds at the same time...');
  const results = await Promise.all(
    tokens.map((t) => call('POST', `/events/${eventId}/hold`, t, { seats: 1 }))
  );

  const counts = {};
  results.forEach((r) => { counts[r.status] = (counts[r.status] || 0) + 1; });
  console.log('RESULT COUNTS (status: how many):', counts);

  const list = await call('GET', '/events', tokens[0]);
  const arr = Array.isArray(list.data) ? list.data : (list.data.events || []);
  const e = arr.find((x) => x.id === eventId);
  console.log('EVENT NOW:', JSON.stringify(e));
  console.log(counts[201] === CAPACITY && e.available === 0 ? 'PASS: no oversell' : 'FAIL: check the numbers');
}
main();