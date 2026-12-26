import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { AddRoom, CartBar } from "@/components/cart";
import { PhotoSlider } from "@/components/photo-slider";
import { Page } from "@/components/site";
import { StayForm } from "@/components/stay-form";
import { getDb } from "@/db";
import { CART_COOKIE, readCart } from "@/lib/cart";
import { availability, findType, getExtras } from "@/lib/catalogue";
import { formatDate, nightsBetween, today } from "@/lib/dates";
import { plural, rupees } from "@/lib/format";
import { ADVANCE_PERCENT } from "@/lib/pricing";
import { leftText, sleeps } from "@/lib/rooms";
import { readStay, stayQuery } from "@/lib/stay-params";

const typeAt = cache(async (slug: string) => findType(await getDb(), slug));

export async function generateMetadata({ params }: PageProps<"/rooms/[slug]">): Promise<Metadata> {
  const type = await typeAt((await params).slug);
  return type ? { title: type.name, description: type.description } : {};
}

export default async function RoomPage({ params, searchParams }: PageProps<"/rooms/[slug]">) {
  const { slug } = await params;
  if (!(await typeAt(slug))) notFound();
  const cookie = (await cookies()).get(CART_COOKIE)?.value ?? "";
  const { stay, problem, chosen } = readStay(await searchParams, readCart(cookie));
  const db = await getDb();
  const [types, extras] = await Promise.all([availability(db, stay), getExtras(db)]);
  const type = types.find((t) => t.slug === slug);
  if (!type) notFound();
  const nights = nightsBetween(stay.checkIn, stay.checkOut);
  const query = stayQuery(stay);

  return (
    <Page>
      <div className="bg-shade"><div className="mx-auto max-w-[90rem]">
        <PhotoSlider photos={type.photos} name={type.name} first sizes="(min-width: 1440px) 1440px, 100vw" className="h-[min(70dvh,20rem)] sm:h-[min(70dvh,38rem)]" />
      </div></div>
      <div className="shell grid gap-12 py-12 md:grid-cols-[1.2fr_1fr] md:gap-16">
        <div>
          <Link className="link" href={`/rooms?${query}`}>All rooms</Link>
          <h1 className="mt-5 text-4xl md:text-5xl">{type.name}</h1>
          <p className="mt-4"><strong className="text-2xl">{rupees(type.pricePaise)}</strong> a night, taxes included</p>
          <p className="mt-5 max-w-xl text-lg">{type.description}</p>
          <h2 className="mt-9 text-2xl">What you get</h2>
          <ul className="mt-3 list-disc space-y-1 pl-5">
            {type.beds && <li>{type.beds}</li>}
            <li>{sleeps(type)}</li>
            {type.facilities.map((f) => <li key={f}>{f}</li>)}
          </ul>
          <h2 className="mt-9 text-2xl">Optional extras</h2>
          <ul className="mt-3 list-disc space-y-1 pl-5">
            <li>Dining: {rupees(extras.diningPaise)} a night for the room</li>
            {type.bedding && <li>Extra bedding for one more person: {rupees(extras.beddingPaise)} a night</li>}
          </ul>
        </div>
        <section id="dates" aria-labelledby="dates-title" className="self-start bg-sand p-6">
          <h2 id="dates-title" className="text-2xl">Choose your dates</h2>
          <div className="mt-5"><StayForm key={query} today={today()} stay={stay} action={`/rooms/${slug}`} className="max-[359px]:grid-cols-1 lg:*:last:col-span-full" /></div>
          <div role="status" className="mt-6 border-t border-line pt-5">
            {problem && <p className="mb-3 font-semibold text-danger">{problem}</p>}
            <p className={`text-lg font-semibold ${type.left ? "text-leaf" : "text-danger"}`}>{leftText(type.left)}{chosen ? "" : " tonight"}</p>
            <p>{formatDate(stay.checkIn)} to {formatDate(stay.checkOut)}{type.left > 0 && `: ${rupees(type.pricePaise * nights)} for ${plural(nights, "night")}`}</p>
          </div>
          <div className="mt-5"><AddRoom slug={slug} name={type.name} left={type.left} stay={stay} first={cookie} /></div>
          <p className="mt-5">You choose guests, dining and how to pay in the cart: everything today, or {ADVANCE_PERCENT}% now and the rest online or in cash when you arrive.</p>
        </section>
      </div>
      <CartBar stay={stay} first={cookie} />
    </Page>
  );
}
