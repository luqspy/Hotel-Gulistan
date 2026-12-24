import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Page } from "@/components/site";
import { StaySummary } from "@/components/stay-summary";
import { getDb } from "@/db";
import { listRooms } from "@/lib/bookings";
import { nightsBetween } from "@/lib/dates";
import { roomContent } from "@/lib/rooms";
import { readStay, stayQuery } from "@/lib/stay-params";
import { DetailsForm } from "./details-form";

export const metadata: Metadata = { title: "Your details", robots: { index: false } };

export default async function Details({ params, searchParams }: PageProps<"/book/[room]">) {
  const { room: id } = await params;
  const { stay, problem } = readStay(await searchParams);
  if (problem) redirect(`/book?${stayQuery(stay)}`);
  const room = (await listRooms(await getDb())).find((r) => r.id === id);
  if (!room) notFound();
  const content = roomContent[room.id];

  return (
    <Page>
      <div className="shell grid gap-12 py-12 md:grid-cols-[1.3fr_1fr] md:gap-16">
        <div>
          <Link className="link" href={`/book?${stayQuery(stay)}`}>Change dates or room</Link>
          <h1 className="mt-5 text-4xl md:text-5xl">Who&apos;s staying?</h1>
          <DetailsForm roomTypeId={room.id} stay={stay} />
        </div>
        <aside className="self-start rounded-xl bg-sky p-6">
          {content && <Image src={content.photo} alt={content.alt} placeholder="blur" sizes="(min-width: 768px) 30rem, 100vw" className="mb-5 aspect-[3/2] w-full rounded-lg object-cover" />}
          <StaySummary {...stay} roomName={room.name} totalPaise={room.pricePaise * stay.rooms * nightsBetween(stay.checkIn, stay.checkOut)} />
        </aside>
      </div>
    </Page>
  );
}
