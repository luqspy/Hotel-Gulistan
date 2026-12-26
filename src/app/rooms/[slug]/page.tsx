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
import { hotel } from "@/lib/hotel";
import { ADVANCE_PERCENT } from "@/lib/pricing";
import { leftText, per, sleeps } from "@/lib/rooms";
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
  const facts = type.hall ? type.facilities : [type.beds, sleeps(type), ...type.facilities].filter(Boolean);

  return (
    <Page>
      {type.photos.length > 0 && <div className="shell pt-5 md:pt-8"><div className="overflow-hidden rounded-2xl bg-shade">
        <PhotoSlider photos={type.photos} name={type.name} first sizes="(min-width: 1230px) 1184px, 100vw" className="h-[min(70dvh,20rem)] sm:h-[min(70dvh,38rem)]" />
      </div></div>}
      <div className="shell grid gap-12 py-12 md:grid-cols-[1.2fr_1fr] md:gap-16">
        <div>
          <Link className="link" href={`/rooms?${query}`}>All rooms</Link>
          <h1 className="mt-5 text-4xl md:text-5xl">{type.name}</h1>
          <p className="mt-4"><strong className="text-2xl">{rupees(type.pricePaise)}</strong> {per(type)}, taxes included</p>
          <p className="mt-5 max-w-xl text-lg">{type.description}</p>
          {(facts.length > 0 || type.bedding) && (
            <>
              <h2 className="mt-9 text-2xl">What you get</h2>
              <ul className="mt-4 grid max-w-xl gap-x-8 border-t border-line sm:grid-cols-2">{facts.map((f) => <li key={f} className="border-b border-line py-3">{f}</li>)}</ul>
              {type.bedding && <p className="mt-4 max-w-xl">Need space for one more? Add extra bedding in the cart, at {rupees(extras.beddingPaise)} a night.</p>}
            </>
          )}
          {type.hall && <p className="mt-6 max-w-xl">Food isn&apos;t part of the price. Tell reception what you need on <a className="link whitespace-nowrap" href={hotel.phones[0].href}>{hotel.phones[0].label}</a>.</p>}
        </div>
        <section id="dates" aria-labelledby="dates-title" className="panel self-start">
          <h2 id="dates-title" className="text-2xl">Choose your dates</h2>
          <div className="mt-5"><StayForm key={query} today={today()} stay={stay} action={`/rooms/${slug}`} className="max-[359px]:grid-cols-1 lg:*:last:col-span-full" /></div>
          <div role="status" className="mt-6 border-t border-line pt-5">
            {problem && <p className="mb-3 font-semibold text-danger">{problem}</p>}
            <p className={`text-lg font-semibold ${type.left ? "text-leaf" : "text-danger"}`}>{leftText(type)}{chosen ? "" : type.hall ? " today" : " tonight"}</p>
            <p>{formatDate(stay.checkIn)} to {formatDate(stay.checkOut)}{type.left > 0 && !type.hall && `: ${rupees(type.pricePaise * nights)} for ${plural(nights, "night")}`}</p>
            {type.hall && type.left > 0 && nights > 1 && <p>Free on {type.freeDays.length === nights ? "every day" : type.freeDays.map(formatDate).join("; ")}. Pick the day in the cart.</p>}
          </div>
          <div className="mt-5"><AddRoom type={type} stay={stay} first={cookie} /></div>
          <p className="mt-5 text-muted">{type.hall ? "You choose the day and how to pay in the cart" : "You choose guests and how to pay in the cart"}: everything today, or {ADVANCE_PERCENT}% now and the rest online or in cash when you arrive.</p>
        </section>
      </div>
      <CartBar stay={stay} first={cookie} />
    </Page>
  );
}
