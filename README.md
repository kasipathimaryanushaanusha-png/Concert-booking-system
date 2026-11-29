# SeatLock

A concert booking backend with a simple web page. Built for the Snovasys Fresher Hiring Challenge, Round 2.

**Live link:** https://seatlock-backend-anst.onrender.com

The free Render plan sleeps when idle, so the first load can take about 30 seconds.

## What it does

- Sign up and log in (roles: user, organiser)
- Organisers create events with a fixed capacity
- Everyone can browse events and see seats left
- Users hold seats for 2 minutes
- Confirm a hold to make a booking (safe to retry with an Idempotency-Key header)
- Cancelling a booking or letting a hold expire returns the seats
- "My bookings" shows your holds and bookings

## Tech

Node.js, Express, PostgreSQL (Neon), hosted on Render. The front end is one plain HTML file in `backend/public`.

## API

| Method | Path | What it does |
|---|---|---|
| POST | /api/auth/signup | Create an account |
| POST | /api/auth/login | Log in, returns a token |
| POST | /api/events | Create an event (organiser) |
| GET | /api/events | List events with seats left |
| POST | /api/events/:id/hold | Hold seats for 2 minutes |
| POST | /api/holds/:id/confirm | Confirm a hold (Idempotency-Key header) |
| POST | /api/holds/:id/cancel | Release a hold |
| POST | /api/bookings/:id/cancel | Cancel a booking |
| GET | /api/my | My holds and bookings |

## Run it locally

1. Open the `backend` folder and run `npm install`
2. Create a `.env` file with your own database address and secret (never upload this file)
3. Load `backend/schema.sql` into your PostgreSQL database
4. Run `node server.js`, then open http://localhost:5000

## Tests

In the `backend` folder:

- `node test403.js` checks users cannot act on other users' holds or bookings
- `node testexpiry.js` checks holds expire and return seats
- `node testconcurrency.js` makes 100 users race for 10 seats; exactly 10 succeed

## Rules this project follows

- No overselling, enforced in the database
- Holds expire by themselves after 2 minutes
- Confirm is idempotent
- Ownership is checked on the server for every hold and booking
