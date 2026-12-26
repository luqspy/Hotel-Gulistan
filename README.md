# Hotel Gulistan

Website for Hotel Gulistan, Dalgate, Srinagar. Guests check dates, add one or more types of room to a cart, pay in
full or reserve with 30%, and get a confirmation email. Staff run the hotel side at `/staff`.

| Part | Choice |
|---|---|
| Site and server | Next.js (App Router), React, TypeScript, Tailwind CSS |
| Database | PostgreSQL with Drizzle ORM |
| Payments | Razorpay (UPI, cards, netbanking) |
| Email | Resend |
| PDFs | PDFKit |
| Charts, Excel | Recharts, write-excel-file |
| Animation | Motion |
| Map | Google Maps, optional |
| Tests | Vitest |

## Run it on your computer

```
npm install
npm run dev
```

Copy `.env.example` to `.env.local` first if you don't have one, and fill in
`STAFF_PASSWORD`. You need Node 24.7 or newer. Nothing else is needed: without other keys, the site uses a local database in `.data/`,
and saves emails and their PDFs as files in `.data/outbox/`. Nothing can be paid until you add
Razorpay test keys (`rzp_test_...`), which are free and move no real money. It starts with three sample rooms, S1 to S3, which are never
added to a live database. The local database is `.data/db/`. To use the hotel's own rooms instead, stop the site
and run `npm run db:rooms`. Their first photos come from `Room/`, through `npm run photos`; that folder is kept out of Git.

Checks: `npm test`, `npm run lint`, `npm run typecheck`, `npm run build`.

## The home page scene and page changes

- `src/components/sunset.tsx` moves from golden hour to sunset to Dal Lake at night as the page scrolls. Its layers are made
  from two photos by `scripts/hero.mjs`. To change them, replace `photos-original/hotel-exterior-1.jpg` or
  `dal-lake-night.jpg` and run `npm run photos`. A new hotel photo also needs a new crop and roof outline in that script.
- `src/components/shikara-page-transition.tsx` plays when a `PageLink` leads from the home page to Rooms: Dal Lake, with a
  Shikara coming towards the visitor. `plays` at the top of the file decides which links use it. All other links, Back and
  Forward open at once. The pictures in `src/assets/shikara` are made from `photos-original/dal-lake-shikara.webp` by
  `scripts/shikara.py`. A new photo also needs new boat outlines in that script.
- Visitors who ask their device for less motion get fades instead of movement in both.
- The night photo is "Lake Dal on a moonlit night" by Debapriya Hore, from Wikimedia Commons, released as CC0.

## Go live

1. **Database.** Create a Postgres database (Neon and Supabase both work). With `DATABASE_URL` set in your
   shell, run `npm run db:migrate`. Run it again after any update that adds files to `drizzle/`.
2. **Razorpay.** Finish Razorpay's business verification, then create API keys. Add a webhook to
   `https://YOUR-DOMAIN/api/payments/webhook` for the events `payment.captured`, `payment.failed`,
   `refund.processed` and `refund.failed`, with a secret you choose.
   Start with test-mode keys, make a booking, then switch to live keys.
3. **Resend.** Verify your domain and create an API key. `EMAIL_FROM` must use that domain.
4. **Hosting.** Import the repository on Vercel, or any host that runs Node, and set every variable in
   `.env.example` except `LOCAL_DEMO`.
5. **Owner and rooms.** Open `/staff/login` straight after launch and create the owner account with `STAFF_PASSWORD`.
   A new live database has no rooms, so nothing can be booked yet. With `DATABASE_URL` set, run `npm run db:rooms` to add
   the rooms listed in `scripts/rooms.ts`, then check their numbers, guests and prices under Rooms and prices.
6. **Map.** Create a Google Maps key, limit it to your domain and the Maps JavaScript API, and set
   `NEXT_PUBLIC_GOOGLE_MAPS_KEY` before building. Without it the home page shows directions only.
7. **Security check.** In Cloudflare's dashboard, create a free Turnstile widget of the "Managed" kind for your domain and
   leave pre-clearance off. Set `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` before building. The booking page then
   checks that a person is booking. Without the keys there is no check, and programs can block rooms by holding them unpaid.
8. **Policies.** Read `src/lib/policies.ts` and correct anything that isn't your policy. Fill in `business` in `src/lib/hotel.ts`:
   the legal name, an email address and the grievance officer that India's e-commerce rules ask for.
   Have someone who knows Indian law check the pages.

### Before you tell guests about it

- [ ] Backups are on for the live database, and you have restored one once to check that it works. Bookings and payments
      exist nowhere else. Your database provider's plan decides how far back you can go.
- [ ] With Razorpay test keys on the live address: pay in full, reserve with 30% and pay the rest, close the payment
      window, let a payment fail, and cancel with a refund. Check the emails, PDFs and staff pages each time.
- [ ] In Razorpay's dashboard, the webhook shows successful deliveries for those payments.
- [ ] The confirmation email arrives in Gmail and isn't in spam, and replies reach reception.
- [ ] `http://` addresses go to `https://`. Vercel does this itself; another host may need it switched on.
- [ ] On a host other than Vercel, its proxy sets `X-Forwarded-For` itself. The limits on repeated tries rely on it.
- [ ] Sample rooms and test bookings are not in the live database, and the prices are right.
- [ ] The policy pages and `business` in `src/lib/hotel.ts` are complete and have been checked.
- [ ] The site works on a real iPhone and a real Android phone.
- [ ] The security check shows on the booking page and a booking goes through with it. Its keys are not the test keys, which let everything through.
- [ ] Two people have owner accounts.
- [ ] Live Razorpay keys and the live webhook secret have replaced the test ones, and one small real payment and refund worked.

`next.config.ts` lists the only other sites that pages may load from: Razorpay, Cloudflare for the security check, and Google when there is a map key.
Anything added later, such as visitor statistics, must be added there too.

## How booking works

- Guests choose a room type; the site picks the numbered room, which only staff see. A booking has one row in
  `booked_rooms` for each room, with its people, bedding and prices. Postgres itself refuses two held or
  confirmed bookings for the same room and night (`drizzle/0007_room_types.sql`).
- The cart is a cookie with room types and dates only. Nothing is held until the guest continues to payment.
- Room photos are kept in the database and served from `/photos/<id>`, so staff can change them without a new release.
- A paid website booking earns a coupon for the next stay (`NEXT_STAY` in `src/lib/hotel.ts`), for that guest only.
  Cancelling the booking switches it off.
- Starting a payment holds the room for 15 minutes. The price is always worked out on the server.
- Book now takes the full total. Reserve now takes 30% of the total after any coupon; the guest pays the rest
  from their booking page.
- With Cloudflare keys, the server holds a room only after Cloudflare confirms the check on the booking page. If Cloudflare
  can't be reached, the booking goes ahead and only the limits on repeated tries apply.
- A coupon use counts while a booking is held or confirmed, and is given back if it expires or is cancelled. The limit for
  each guest goes by email and phone, which a guest can change, so give a valuable coupon a total limit too.
- Every order is a row in `payments`, so advances, balances and refunds are tracked one by one.
- A booking is confirmed once Razorpay reports the money captured, through the guest's browser or the
  webhook, whichever comes first. Repeats are harmless.
- If a payment arrives after the hold ended, the booking is confirmed when the room is still free and a guest could still
  book the same stay at the same price and with the same coupon. Otherwise it appears under "Refunds to settle" on the staff page.
- Money taken at the desk is recorded on the booking. It counts towards the balance and revenue, and its refunds are
  handed back by staff and marked as done.
- A room closed for repairs is a booking row with source `closure`, so the same no-overlap rule protects it. Closures
  are left out of lists, counts, charts and Excel.
- Phone and walk-in bookings must be added at `/staff/new`, or the website may sell the same room. So must bookings from
  travel sites that aren't connected.
- Booking.com, Agoda and Goibibo don't connect to a single hotel, so the site connects to Beds24, a paid channel manager
  that does. `src/lib/channels.ts` brings their bookings in, where each takes a numbered room, and closes a room there for
  every room taken here, without guest details. It runs after each change here, when Beds24 calls `/api/channels/sync`,
  and every ten minutes (`vercel.json`). Two guests booking the last room in the same minute can still clash; staff then
  get an email and see it at `/staff/channels`. That page also lists the steps to connect.
  Without `BEDS24_REFRESH_TOKEN` all of this is off.
- Guests sign in at `/account` with an eight-digit code sent to the email they booked with. The code works only
  in the browser that asked for it, and only for someone with a booking that was paid or confirmed. A booking opens only
  for that guest, or in the browser that made it for 7 days. Knowing its address isn't enough.
- Confirmation and receipt PDFs are made from the database when asked for, and are attached to emails.
- Emails that fail stay queued, and the staff page offers to send them again.

## Staff accounts

- Each person has their own account and one role. Reception handles bookings, desk payments and cancelling without a
  refund. Managers also handle refunds, rooms, prices, coupons, charts and Excel. Owners also manage staff accounts and
  see the change record. The rules are checked on the server for every page and action.
- Clicking the hotel's name five times quickly opens the staff sign-in. That is only a shortcut, not protection.
- Passwords are stored as Argon2id hashes, using Node's built-in version. Sessions last 12 hours and end at once when an
  account is switched off or gets a new password.
- There is no "forgot password" email. An owner sets a new password for anyone else, so keep two owner accounts.

## Where things are

- `src/lib/hotel.ts`: phone numbers, address, hold time
- `/staff/rooms`: room types, rooms, photos, and the prices of rooms, the dining hall and extra bedding
- `/staff/sales`: sales of the day, month and year, the tax inside them, a tax calculator, and sales made outside bookings
- `/staff/channels`: the connection to travel sites, matching rooms, and bookings that found no room
- `src/lib/pricing.ts`: the 30% rule and discounts
- `src/lib/bookings.ts`: availability, holds, confirmation, cancellation
- `src/lib/staff.ts`: staff roles, passwords, sessions and the change record
- `src/lib/desk.ts`: figures, search and chart data for staff
- `src/lib/customer.ts`: guest sign-in codes and sessions
- `src/lib/pdf.ts`: confirmation and receipt PDFs
- `photos-original/`: full-size photos. `npm run photos` makes the web versions listed in `scripts/photos.mjs`
