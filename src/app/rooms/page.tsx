import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { GoodToKnow } from "@/components/good-to-know";
import { Page } from "@/components/site";
import { StayForm } from "@/components/stay-form";
import { getDb } from "@/db";
import { beddingRequest } from "@/lib/bedding";
import { freeRooms, listRooms } from "@/lib/bookings";
import { formatDate, nightsBetween, today } from "@/lib/dates";
import { plural, rupees } from "@/lib/format";
import { EXTRA_BEDDING_PAISE, hotel } from "@/lib/hotel";
import { ADVANCE_PERCENT, priceStay } from "@/lib/pricing";
import { photosOf } from "@/lib/rooms";
import { readStay, stayQuery } from "@/lib/stay-params";

export const metadata: Metadata = { title: "Rooms", description: "Rooms and prices at Hotel Gulistan, Dalgate, Srinagar. Check dates and book online." };

export default async function Rooms({ searchParams }: PageProps<"/rooms">) {
  const { stay, asked, problem } = readStay(await searchParams);
  const db = await getDb();
  const searched = asked && !problem;
  const rooms = searched ? await freeRooms(db, stay) : await listRooms(db);
  const needsBedding = searched && rooms.some((r) => stay.guests > r.maxGuests);
  const nights = searched ? nightsBetween(stay.checkIn, stay.checkOut) : 0;

  return (
    <Page>
      <div className="bg-sand py-10">
        <div className="shell">
          <h1 className="text-4xl md:text-5xl">Rooms</h1>
          <div className="mt-7 rounded-sm bg-white p-5 sm:p-7">
            <StayForm key={stayQuery(stay)} today={today()} stay={searched ? stay : undefined} />
          </div>
        </div>
      </div>
      <div className="shell min-h-80 py-12">
        {asked && problem && <p role="alert" className="text-lg font-semibold text-danger">{problem}</p>}
        <h2 className="text-2xl">
          {searched
            ? `${rooms.length ? `${plural(rooms.length, "room")} free` : "Nothing free"}, ${formatDate(stay.checkIn)} to ${formatDate(stay.checkOut)}`
            : "All our rooms"}
        </h2>
        <p className="mt-2 max-w-2xl">
          {searched && !rooms.length
            ? <>No room is free on every night. Try other dates or call <a className="link" href={hotel.phones[0].href}>{hotel.phones[0].label}</a>.</>
            : needsBedding
            ? <>For {plural(stay.guests, "guest")}, ask us for extra bedding before you book ({rupees(EXTRA_BEDDING_PAISE)} a night for each one, on top of the room price), or book more than one room.</>
            : <>Book now and pay in full, or reserve with {ADVANCE_PERCENT}% and pay the rest online or in cash when you arrive.</>}
        </p>
        <ul className="mt-6 divide-y divide-line">
          {rooms.map((room) => {
            const [main] = photosOf(room);
            const page = `/rooms/${room.number}`;
            const checkout = (plan: string) => (searched ? `${page}/book?${stayQuery(stay)}&plan=${plan}` : `${page}#dates`);
            return (
              <li key={room.id} className="grid gap-6 py-8 md:grid-cols-[18rem_1fr_auto] md:items-center">
                {main ? <Image src={main.photo} alt={main.alt} placeholder="blur" sizes="(min-width: 768px) 18rem, 100vw" className="aspect-[4/3] w-full object-cover" /> : <div className="hidden md:block" />}
                <div>
                  <p className="font-semibold text-muted">Room {room.number}</p>
                  <h3 className="text-2xl"><Link className="hover:underline" href={searched ? `${page}?${stayQuery(stay)}` : page}>{room.name}</Link></h3>
                  <p className="mt-2 max-w-md">{room.description}</p>
                  <p className="mt-2 text-muted">{[`Sleeps ${room.maxGuests}`, ...room.facilities].join(" · ")}</p>
                </div>
                <div className="md:text-right">
                  <p><strong className="text-2xl">{rupees(room.pricePaise)}</strong> a night</p>
                  <p className="text-muted">{searched ? `${rupees(priceStay(room.pricePaise, stay).totalPaise)} for ${plural(nights, "night")}, taxes included` : "Taxes included"}</p>
                  <p className={`mt-1 font-semibold ${searched ? "text-leaf" : "text-muted"}`}>{searched ? "Free on your dates" : "Choose dates to see if it’s free"}</p>
                  <div className="mt-4 flex gap-3 md:justify-end">
                    {searched && stay.guests > room.maxGuests ? (
                      <a className="btn" href={beddingRequest(room, stay)}>Ask for extra bedding<span className="sr-only"> in room {room.number}, on WhatsApp</span></a>
                    ) : (
                      <>
                        <Link className="btn" href={checkout("full")}>Book now<span className="sr-only">, room {room.number}</span></Link>
                        <Link className="btn-plain" href={checkout("advance")}>Reserve now<span className="sr-only">, room {room.number}</span></Link>
                      </>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
        {!searched && !rooms.length && <p className="mt-6 text-lg">Rooms can&apos;t be booked online yet. Please call <a className="link" href={hotel.phones[0].href}>{hotel.phones[0].label}</a>.</p>}
      </div>
      <GoodToKnow />
    </Page>
  );
}
