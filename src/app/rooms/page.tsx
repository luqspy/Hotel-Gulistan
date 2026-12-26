import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { AddRoom, CartBar } from "@/components/cart";
import { GoodToKnow } from "@/components/good-to-know";
import { PhotoSlider } from "@/components/photo-slider";
import { Page } from "@/components/site";
import { StayForm } from "@/components/stay-form";
import { getDb } from "@/db";
import { CART_COOKIE, readCart } from "@/lib/cart";
import { availability } from "@/lib/catalogue";
import { formatDate, nightsBetween, today } from "@/lib/dates";
import { plural, rupees } from "@/lib/format";
import { hotel } from "@/lib/hotel";
import { ADVANCE_PERCENT } from "@/lib/pricing";
import { leftText, per, sleeps } from "@/lib/rooms";
import { readStay, stayQuery } from "@/lib/stay-params";

export const metadata: Metadata = { title: "Rooms", description: "Rooms and prices at Hotel Gulistan, Dalgate, Srinagar. Check dates and book online." };

export default async function Rooms({ searchParams }: PageProps<"/rooms">) {
  const cookie = (await cookies()).get(CART_COOKIE)?.value ?? "";
  const { stay, problem, chosen } = readStay(await searchParams, readCart(cookie));
  const db = await getDb();
  const types = await availability(db, stay);
  const nights = nightsBetween(stay.checkIn, stay.checkOut);
  const left = types.reduce((n, t) => n + (t.hall ? 0 : t.left), 0);
  const hall = types.find((t) => t.hall);
  const query = stayQuery(stay);

  return (
    <Page>
      <div className="bg-sand py-10 md:py-14">
        <div className="shell">
          <h1 className="text-4xl md:text-5xl">Rooms</h1>
          <div className="mt-7 panel">
            <StayForm key={query} today={today()} stay={stay} action="/rooms" className="lg:grid-cols-[1fr_1fr_auto]" />
          </div>
        </div>
      </div>
      <div className="shell min-h-80 py-12">
        {problem && <p role="alert" className="mb-4 text-lg font-semibold text-danger">{problem}</p>}
        <h2 className="text-2xl">{chosen ? `${formatDate(stay.checkIn)} to ${formatDate(stay.checkOut)}, ${plural(nights, "night")}` : "Free tonight"}</h2>
        <p className="mt-2 max-w-2xl">
          {types.length > 0 && !left
            ? <>Every room is taken on at least one of these nights. Try other dates or call <a className="link" href={hotel.phones[0].href}>{hotel.phones[0].label}</a>.</>
            : <>{!chosen && "Choose your dates to see what is free then. "}Add as many rooms as you need. Pay in full, or reserve with {ADVANCE_PERCENT}% and pay the rest online or in cash when you arrive.{hall && ` You can also book the ${hall.name} for a day.`}</>}
        </p>
        <ul className="mt-8 grid gap-6">
          {types.map((type, i) => (
            <li key={type.id} className="grid overflow-hidden rounded-xl border border-line bg-white shadow-soft md:grid-cols-[19rem_1fr] lg:grid-cols-[24rem_1fr_16rem]">
              <PhotoSlider photos={type.photos} name={type.name} first={i === 0} sizes="(min-width: 1024px) 24rem, (min-width: 768px) 19rem, 100vw" className="aspect-[4/3] h-full w-full" />
              <div className="p-5 pb-0 md:p-7 md:pb-0 lg:pb-7">
                <h3 className="text-3xl"><Link className="hover:underline" href={`/rooms/${type.slug}?${query}`}>{type.name}</Link></h3>
                <p className="mt-2 max-w-md">{type.description}</p>
                {!type.hall && <p className="mt-3 font-semibold">{[type.beds, sleeps(type)].filter(Boolean).join(". ")}</p>}
                {type.facilities.length > 0 && <p className="mt-1 text-muted">{type.facilities.join(" · ")}</p>}
                <Link className="tap link mt-1" href={`/rooms/${type.slug}?${query}`}>{type.hall ? "See the hall" : "See the room"}<span className="sr-only">: {type.name}</span></Link>
              </div>
              <div className="flex flex-col p-5 md:col-start-2 md:p-7 md:pt-4 lg:col-start-auto lg:justify-center lg:border-l lg:border-line lg:p-7">
                <p><strong className="font-display text-3xl">{rupees(type.pricePaise)}</strong> {per(type)}</p>
                <p className="text-muted">{nights > 1 && !type.hall ? `${rupees(type.pricePaise * nights)} for ${plural(nights, "night")}, taxes included` : "Taxes included"}</p>
                <p className={`mb-4 mt-2 font-semibold ${type.left ? "text-leaf" : "text-danger"}`}>{leftText(type)}</p>
                <AddRoom type={type} stay={stay} first={cookie} />
              </div>
            </li>
          ))}
        </ul>
        {!types.length && <p className="mt-6 text-lg">Rooms can&apos;t be booked online yet. Please call <a className="link" href={hotel.phones[0].href}>{hotel.phones[0].label}</a>.</p>}
      </div>
      <CartBar stay={stay} first={cookie} />
      <GoodToKnow />
    </Page>
  );
}
