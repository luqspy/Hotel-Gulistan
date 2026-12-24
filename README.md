# Hotel Gulistan

Website for Hotel Gulistan, Dalgate, Srinagar. Guests check dates, book a room, pay online and get a
confirmation email. Staff manage bookings, refunds, room counts and prices at `/staff`.

| Part | Choice |
|---|---|
| Site and server | Next.js (App Router), React, TypeScript, Tailwind CSS |
| Database | PostgreSQL with Drizzle ORM |
| Payments | Razorpay (UPI, cards, netbanking) |
| Email | Resend |
| Tests | Vitest |

## Run it on your computer

```
npm install
npm run dev
```

Copy `.env.example` to `.env.local` first if you don't have one, and fill in `STAFF_PASSWORD` and
`SESSION_SECRET`. Nothing else is needed: without other keys, the site uses a local database in `.data/`,
a test payment window, and saves emails as files in `.data/outbox/`. Delete `.data/` to start fresh.

Checks: `npm test`, `npm run lint`, `npm run typecheck`, `npm run build`.

## Go live

1. **Database.** Create a Postgres database (Neon and Supabase both work). With `DATABASE_URL` set in your
   shell, run `npm run db:migrate`. Run it again after any update that adds files to `drizzle/`.
2. **Razorpay.** Finish Razorpay's business verification, then create API keys. Add a webhook to
   `https://YOUR-DOMAIN/api/payments/webhook` for the event `payment.captured`, with a secret you choose.
   Start with test-mode keys, make a booking, then switch to live keys.
3. **Resend.** Verify your domain and create an API key. `EMAIL_FROM` must use that domain.
4. **Hosting.** Import the repository on Vercel, or any host that runs Node, and set every variable in
   `.env.example` except `LOCAL_DEMO`.
5. **Rooms.** Sign in at `/staff`, open Rooms and prices, and set the real number of rooms, guest limits and
   prices. The starting count is one of each type, so nothing is oversold before you do this.
6. **Policies.** Read `src/app/policies/[slug]/page.tsx` and correct anything that isn't your policy.

## How booking works

- Choosing a room holds it for 15 minutes. The price is always worked out on the server.
- A booking is confirmed once Razorpay reports the money captured, through the guest's browser or the
  webhook, whichever comes first. Repeats are harmless.
- If a payment arrives after the hold ended, the booking is confirmed when the room is still free.
  Otherwise it appears under "Refunds to settle" on the staff page.
- Phone, walk-in and travel-site bookings must be added at `/staff/new`, or the website may sell the same room.
- Emails that fail stay queued, and the staff page offers to send them again.

## Where things are

- `src/lib/hotel.ts`: phone numbers, address, hold time
- `src/lib/rooms.ts`: room descriptions and photos
- `src/lib/bookings.ts`: availability, holds, confirmation, cancellation
- `photos-original/`: full-size photos. `npm run photos` makes the web versions listed in `scripts/photos.mjs`
