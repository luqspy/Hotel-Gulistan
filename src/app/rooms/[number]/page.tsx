import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Page } from "@/components/site";
import { StayForm } from "@/components/stay-form";
import { getDb } from "@/db";
import { beddingRequest } from "@/lib/bedding";
import { findRoom, isFree } from "@/lib/bookings";
import { formatDate, nightsBetween, today } from "@/lib/dates";
import { plural, rupees } from "@/lib/format";
import { EXTRA_BEDDING_PAISE } from "@/lib/hotel";
import { ADVANCE_PERCENT, priceStay } from "@/lib/pricing";
import { photosOf } from "@/lib/rooms";
import { readStay, stayQuery } from "@/lib/stay-params";

export async function generateMetadata({ params }: PageProps<"/rooms/[number]">): Promise<Metadata> {
  const room = await findRoom(await getDb(), (await params).number);
  return room ? { title: `Room ${room.number}, ${room.name}`, description: room.description } : {};
}

export default async function RoomPage({ params, searchParams }: PageProps<"/rooms/[number]">) {
  const db = await getDb();
  const room = await findRoom(db, (await params).number);
  if (!room) notFound();
  const { stay, asked, problem } = readStay(await searchParams);
  const valid = asked && !problem;
  const free = valid && (await isFree(db, room.id, stay));
  const photos = photosOf(room);

  return (
    <Page>
      <div className={`grid gap-1 ${photos.length > 1 ? "md:grid-cols-[2fr_1fr]" : ""} ${photos.length > 2 ? "lg:grid-cols-[2fr_1fr_1fr]" : ""}`}>
        {photos.map((p, i) => (
          <Image key={p.alt} src={p.photo} alt={p.alt} placeholder="blur" priority={i === 0} sizes={i === 0 ? "(min-width: 768px) 66vw, 100vw" : "(min-width: 768px) 33vw, 100vw"}
            className={`h-64 w-full object-cover md:h-[26rem] ${i === 2 ? "md:max-lg:hidden" : ""}`} />
        ))}
      </div>
      <div className="shell grid gap-12 py-12 md:grid-cols-[1.2fr_1fr] md:gap-16">
        <div>
          <Link className="link" href={valid ? `/rooms?${stayQuery(stay)}` : "/rooms"}>All rooms</Link>
          <p className="mt-5 font-semibold text-muted">Room {room.number}</p>
          <h1 className="text-4xl md:text-5xl">{room.name}</h1>
          <p className="mt-4"><strong className="text-2xl">{rupees(room.pricePaise)}</strong> a night, taxes included</p>
          <p className="mt-5 max-w-xl text-lg">{room.description}</p>
          <h2 className="mt-9 text-2xl">What you get</h2>
          <ul className="mt-3 list-disc space-y-1 pl-5">
            <li>Sleeps {room.maxGuests}</li>
            {room.facilities.map((f) => <li key={f}>{f}</li>)}
          </ul>
        </div>
        <section id="dates" aria-labelledby="dates-title" className="self-start bg-sand p-6">
          <h2 id="dates-title" className="text-2xl">Choose your dates</h2>
          <div role="status" className="font-semibold">
            {asked && problem && <p className="mt-3 text-danger">{problem}</p>}
            {valid && !free && <p className="mt-3 text-danger">This room isn&apos;t free from {formatDate(stay.checkIn)} to {formatDate(stay.checkOut)}. Try other dates or <Link className="link" href={`/rooms?${stayQuery(stay)}`}>see free rooms</Link>.</p>}
            {free && <p className="mt-3 text-leaf">Free on your dates: {rupees(priceStay(room.pricePaise, stay).totalPaise)} for {plural(nightsBetween(stay.checkIn, stay.checkOut), "night")}.</p>}
          </div>
          <div className="mt-5">
            <StayForm key={stayQuery(stay)} today={today()} stay={valid ? stay : undefined} action={`/rooms/${room.number}/book`} maxGuests={room.maxGuests} className="max-[359px]:grid-cols-1">
              <button className="btn" name="plan" value="full">Book now</button>
              <button className="btn-plain" name="plan" value="advance">Reserve now</button>
            </StayForm>
          </div>
          <p className="mt-4">More than {plural(room.maxGuests, "guest")}? <a className="link" href={beddingRequest(room, valid && stay.guests > room.maxGuests ? stay : undefined)}>Ask us for extra bedding</a> before you book. Each one costs {rupees(EXTRA_BEDDING_PAISE)} a night.</p>
          <p className="mt-4">Book now means you pay in full. Reserve now means you pay {ADVANCE_PERCENT}% today and the rest online or in cash when you arrive.</p>
        </section>
      </div>
    </Page>
  );
}
