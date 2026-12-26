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
import { availability, getExtras } from "@/lib/catalogue";
import { formatDate, nightsBetween, today } from "@/lib/dates";
import { plural, rupees } from "@/lib/format";
import { hotel } from "@/lib/hotel";
import { ADVANCE_PERCENT } from "@/lib/pricing";
import { leftText, sleeps } from "@/lib/rooms";
import { readStay, stayQuery } from "@/lib/stay-params";

export const metadata: Metadata = { title: "Rooms", description: "Rooms and prices at Hotel Gulistan, Dalgate, Srinagar. Check dates and book online." };

export default async function Rooms({ searchParams }: PageProps<"/rooms">) {
  const cookie = (await cookies()).get(CART_COOKIE)?.value ?? "";
  const { stay, problem, chosen } = readStay(await searchParams, readCart(cookie));
  const db = await getDb();
  const [types, extras] = await Promise.all([availability(db, stay), getExtras(db)]);
  const nights = nightsBetween(stay.checkIn, stay.checkOut);
  const left = types.reduce((n, t) => n + t.left, 0);
  const query = stayQuery(stay);

  return (
    <Page>
      <div className="bg-sand py-10">
        <div className="shell">
          <h1 className="text-4xl md:text-5xl">Rooms</h1>
          <div className="mt-7 rounded-sm bg-white p-5 sm:p-7">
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
            : <>{!chosen && "Choose your dates to see what is free then. "}Add as many rooms as you need. Pay in full, or reserve with {ADVANCE_PERCENT}% and pay the rest online or in cash when you arrive. Dining is optional, at {rupees(extras.diningPaise)} a night for each room.</>}
        </p>
        <ul className="mt-6 divide-y divide-line">
          {types.map((type, i) => (
            <li key={type.id} className="grid gap-6 py-8 md:grid-cols-[20rem_1fr] lg:grid-cols-[24rem_1fr_auto] lg:items-center">
              <PhotoSlider photos={type.photos} name={type.name} first={i === 0} sizes="(min-width: 1024px) 24rem, (min-width: 768px) 20rem, 100vw" className="aspect-[4/3]" />
              <div>
                <h3 className="text-3xl"><Link className="hover:underline" href={`/rooms/${type.slug}?${query}`}>{type.name}</Link></h3>
                <p className="mt-2 max-w-md">{type.description}</p>
                <p className="mt-2">{[type.beds, sleeps(type)].filter(Boolean).join(". ")}.</p>
                {type.facilities.length > 0 && <p className="mt-2 text-muted">{type.facilities.join(" · ")}</p>}
                <Link className="tap link mt-1" href={`/rooms/${type.slug}?${query}`}>See the room<span className="sr-only">: {type.name}</span></Link>
              </div>
              <div className="md:col-start-2 lg:col-start-auto lg:min-w-56 lg:text-right">
                <p><strong className="text-2xl">{rupees(type.pricePaise)}</strong> a night</p>
                <p className="text-muted">{nights > 1 ? `${rupees(type.pricePaise * nights)} for ${plural(nights, "night")}, taxes included` : "Taxes included"}</p>
                <p className={`mb-4 mt-1 font-semibold ${type.left ? "text-leaf" : "text-danger"}`}>{leftText(type.left)}</p>
                <AddRoom slug={type.slug} name={type.name} left={type.left} stay={stay} first={cookie} />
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
