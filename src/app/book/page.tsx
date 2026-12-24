import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Page } from "@/components/site";
import { StayForm } from "@/components/stay-form";
import { getDb } from "@/db";
import { availability, listRooms } from "@/lib/bookings";
import { formatDate, nightsBetween, today } from "@/lib/dates";
import { plural, rupees } from "@/lib/format";
import { hotel } from "@/lib/hotel";
import { roomContent } from "@/lib/rooms";
import { readStay, stayQuery } from "@/lib/stay-params";

export const metadata: Metadata = { title: "Book a room" };

export default async function Book({ searchParams }: PageProps<"/book">) {
  const { stay, room: roomId, asked, problem } = readStay(await searchParams);
  const db = await getDb();
  const wanted = roomId ? (await listRooms(db)).find((r) => r.id === roomId) : undefined;
  const results = problem ? [] : await availability(db, stay);
  if (wanted) results.sort((a, b) => Number(b.room.id === wanted.id) - Number(a.room.id === wanted.id));
  const nights = problem ? 0 : nightsBetween(stay.checkIn, stay.checkOut);
  const fits = results.filter((r) => r.free >= stay.rooms && stay.guests <= r.room.maxGuests * stay.rooms);

  return (
    <Page>
      <div className="bg-butter py-10">
        <div className="shell">
          <h1 className="text-4xl md:text-5xl">{wanted ? `Book the ${wanted.name}` : "Book a room"}</h1>
          {wanted && <Link className="link mt-3 inline-block" href={problem ? "/book" : `/book?${stayQuery(stay)}`}>See all rooms instead</Link>}
          <div className="mt-7 rounded-sm bg-white p-5 sm:p-7">
            <StayForm key={stayQuery(stay)} today={today()} stay={problem ? undefined : stay} room={wanted?.id} />
          </div>
        </div>
      </div>
      <div className="shell min-h-80 py-12">
        {asked && problem && <p role="alert" className="text-lg font-semibold text-crimson">{problem}</p>}
        {!asked && <p className="text-lg">{wanted ? "Choose your dates to see if it’s free and what it costs." : "Choose your dates to see which rooms are free and what they cost."}</p>}
        {!problem && (
          <>
            <h2 className="text-2xl">{formatDate(stay.checkIn)} to {formatDate(stay.checkOut)}, {plural(nights, "night")}</h2>
            {fits.length === 0 && (
              <p className="mt-3 max-w-xl text-lg">
                Nothing online fits this search. Try other dates, fewer guests per room, or call reception on{" "}
                <a className="link" href={hotel.phones[0].href}>{hotel.phones[0].label}</a>.
              </p>
            )}
            <ul className="mt-6 divide-y divide-line">
              {results.map(({ room, free }) => {
                const content = roomContent[room.id];
                const tooMany = stay.guests > room.maxGuests * stay.rooms;
                const full = free < stay.rooms;
                return (
                  <li key={room.id} className="grid gap-6 py-8 md:grid-cols-[18rem_1fr_auto] md:items-center">
                    {content && <Image src={content.photo} alt={content.alt} placeholder="blur" sizes="(min-width: 768px) 18rem, 100vw" className="aspect-[4/3] w-full rounded-lg object-cover" />}
                    <div>
                      <h3 className="text-2xl">{room.name}</h3>
                      <p className="mt-2 max-w-md">{content?.description}</p>
                      <p className="mt-2 text-muted">{[`Sleeps ${room.maxGuests}`, ...(content?.features ?? [])].join(" · ")}</p>
                    </div>
                    <div className="md:text-right">
                      <p className="text-2xl font-bold">{rupees(room.pricePaise * nights * stay.rooms)}</p>
                      <p className="mb-4 text-muted">{plural(nights, "night")}{stay.rooms > 1 ? `, ${stay.rooms} rooms` : ""}, taxes included</p>
                      {full ? <p className="font-semibold">{free > 0 ? `Only ${plural(free, "room")} free on these dates` : "Not free on these dates"}</p>
                        : tooMany ? <p className="font-semibold">Too small for {stay.guests} guests</p>
                        : <Link className="btn" href={`/book/${room.id}?${stayQuery(stay)}`}>Choose<span className="sr-only"> {room.name}</span></Link>}
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </Page>
  );
}
