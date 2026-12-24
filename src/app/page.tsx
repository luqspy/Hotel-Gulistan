import Image, { getImageProps, type StaticImageData } from "next/image";
import Link from "next/link";
import { Page } from "@/components/site";
import { StayForm } from "@/components/stay-form";
import { getDb } from "@/db";
import { listRooms } from "@/lib/bookings";
import { today } from "@/lib/dates";
import { siteUrl } from "@/lib/env";
import { rupees } from "@/lib/format";
import { hotel } from "@/lib/hotel";
import { ADVANCE_PERCENT } from "@/lib/pricing";
import { photosOf } from "@/lib/rooms";
import entrance from "@/assets/photos/entrance.jpg";
import facade from "@/assets/photos/facade.jpg";
import garden from "@/assets/photos/garden.jpg";
import lane from "@/assets/photos/lane.jpg";
import lounge from "@/assets/photos/lounge.jpg";
import cream from "@/assets/photos/room-cream.jpg";
import lilac from "@/assets/photos/room-lilac.jpg";
import peach from "@/assets/photos/room-peach.jpg";
import white from "@/assets/photos/room-white.jpg";
import sign from "@/assets/photos/sign.jpg";

export const dynamic = "force-dynamic";

const colours: { photo: StaticImageData; name: string; alt: string }[] = [
  { photo: peach, name: "Peach", alt: "Peach-coloured room with a wooden bed and tall window" },
  { photo: lilac, name: "Lilac", alt: "Lilac room with a bed beside a wide window" },
  { photo: white, name: "White and green", alt: "White room with green trim, a green carpet and a wooden bed" },
  { photo: cream, name: "Cream", alt: "Cream room with blue trim and two beds" },
];

const house: { title: string; text: string; photo: StaticImageData; alt: string; position: string }[] = [
  {
    title: "The lounge", photo: lounge, position: "50% 30%",
    text: "Look up: the ceiling is patterned wood from wall to wall. The big windows at the far end face the garden.",
    alt: "Long wood-panelled lounge with a patterned wooden ceiling and red carpet",
  },
  {
    title: "The garden", photo: garden, position: "50% 100%",
    text: "A green lawn and a bank of flowers, right under the blue-framed windows.",
    alt: "Lawn and red flowers in front of the yellow hotel, under blue-framed arched windows",
  },
];

export default async function Home() {
  const allRooms = await listRooms(await getDb());
  const rooms = allRooms.slice(0, 3);
  const prices = allRooms.map((r) => r.pricePaise);
  // Phones get the upright photo of the entrance; wider screens get the whole front.
  const narrow = getImageProps({ src: entrance, alt: "", sizes: "100vw", preload: false, loading: "eager", fetchPriority: "high", decoding: "sync" }).props;
  const { srcSet, width, height } = getImageProps({ src: facade, alt: "", sizes: "100vw" }).props;
  const wide = { srcSet, width, height };
  const structured = {
    "@context": "https://schema.org",
    "@type": "Hotel",
    name: hotel.name,
    url: siteUrl(),
    image: `${siteUrl()}/opengraph-image.jpg`,
    telephone: hotel.phones[0].label,
    hasMap: hotel.maps,
    address: {
      "@type": "PostalAddress",
      streetAddress: hotel.street, addressLocality: "Srinagar", addressRegion: "Jammu and Kashmir", addressCountry: "IN",
    },
    ...(prices.length ? { priceRange: `${rupees(Math.min(...prices))} to ${rupees(Math.max(...prices))}` } : {}),
  };

  return (
    <Page>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structured).replace(/</g, "\\u003c") }} />

      <section>
        <div className="relative isolate flex min-h-[19rem] items-end overflow-hidden bg-ink text-white sm:min-h-[26rem] lg:min-h-[min(72svh,46rem)]">
          <picture className="absolute inset-0 -z-10">
            <source media="(min-width: 640px)" {...wide} sizes="100vw" />
            <img {...narrow} alt="Hotel Gulistan, a yellow house with blue arched windows and flowers" className="size-full object-cover object-[50%_18%] sm:object-[50%_72%]" />
          </picture>
          <div className="absolute inset-0 -z-10 bg-linear-to-t from-shade/80 via-shade/50 via-25% to-transparent to-55%" />
          <h1 className="shell pb-6 text-[clamp(2.4rem,6vw,5.25rem)] lg:pb-10">Home away from home, in Srinagar</h1>
        </div>
        <div className="bg-butter py-5 lg:py-8">
          <div className="shell">
            <StayForm today={today()} />
            {prices.length > 0 && <p className="mt-4 font-semibold">Rooms from {rupees(Math.min(...prices))} a night, taxes included</p>}
          </div>
        </div>
      </section>

      <section className="shell py-12 md:py-16">
        <p className="mx-auto max-w-4xl text-center font-display text-2xl md:text-3xl font-semibold leading-tight tracking-tight text-balance">
          A small hotel on Old Gagribal Road in Dalgate, with flowers at the door and rooms in every colour.
        </p>
      </section>

      <section id="rooms" className="pb-20 md:pb-28">
        <h2 className="shell pb-8 text-4xl md:text-5xl">Rooms and prices</h2>
        <div className="grid gap-y-16 lg:grid-cols-2 lg:gap-x-1 lg:gap-y-20">
          {rooms.map((room, i) => {
            const [main, ...more] = photosOf(room);
            const lead = i === 0;
            return (
              <article key={room.id} className={lead ? "lg:col-span-2" : ""}>
                {main && (
                  <div className={`grid gap-1 ${more.length === 0 ? "" : more.length > 1 && lead ? "grid-cols-2 md:grid-cols-[2.2fr_1fr_1fr]" : "grid-cols-[1.9fr_1fr]"}`}>
                    <Image
                      src={main.photo} alt={main.alt} placeholder="blur" sizes={lead ? "(min-width: 768px) 55vw, 100vw" : "(min-width: 1024px) 34vw, 66vw"}
                      className={`w-full object-cover ${lead ? `h-72 md:h-[34rem] ${more.length > 1 ? "col-span-2 md:col-span-1" : ""}` : "h-80 md:h-[27rem]"}`}
                    />
                    {more.slice(0, lead ? 2 : 1).map((m) => (
                      <Image
                        key={m.alt} src={m.photo} alt={m.alt} placeholder="blur" sizes={lead ? "(min-width: 768px) 24vw, 50vw" : "(min-width: 1024px) 17vw, 34vw"}
                        className={`w-full object-cover ${lead ? "h-64 md:h-[34rem]" : "h-80 md:h-[27rem]"}`}
                      />
                    ))}
                  </div>
                )}
                <div className={`pt-6 ${lead ? "shell grid gap-x-16 gap-y-4 md:grid-cols-[1fr_1.2fr_auto] md:items-start" : `w-[min(37rem,100%-2.5rem)] space-y-4 max-lg:mx-auto max-lg:w-[min(74rem,100%-2.5rem)] ${i % 2 ? "lg:ml-auto lg:pr-10" : "lg:pl-10"}`}`}>
                  <div>
                    <h3 className="text-2xl md:text-3xl">{room.name}</h3>
                    <p className="mt-1"><strong className="text-xl">{rupees(room.pricePaise)}</strong> a night, taxes included</p>
                  </div>
                  <div>
                    <p>{room.description}</p>
                    <p className="mt-2 text-muted">{[`Sleeps ${room.maxGuests}`, ...room.facilities].join(" · ")}</p>
                  </div>
                  <Link href={`/rooms/${room.number}`} className="btn-plain justify-self-start">See room<span className="sr-only"> {room.number}, {room.name}</span></Link>
                </div>
              </article>
            );
          })}
        </div>
        <div className="shell pt-12"><Link className="btn-plain" href="/rooms">See all rooms</Link></div>
      </section>

      <section className="bg-sky py-20 md:py-28">
        <div className="shell">
          <h2 className="max-w-2xl text-4xl md:text-5xl">Every room has its own colour</h2>
          <p className="mt-4 max-w-xl">
            Lime, violet, peach, lilac: the walls change from door to door. You choose the exact room when
            you book.
          </p>
          <ul className="mt-12 grid grid-cols-2 gap-5 lg:grid-cols-4 lg:gap-8">
            {colours.map((c) => (
              <li key={c.name}>
                <div className="arch bg-white">
                  <Image src={c.photo} alt={c.alt} placeholder="blur" sizes="(min-width: 1024px) 25vw, 50vw" className="aspect-[3/4] w-full object-cover" />
                </div>
                <p className="mt-3 text-center font-semibold">{c.name}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="house" aria-label="The house" className="grid gap-1 md:grid-cols-2">
        {house.map((h) => (
          <article key={h.title} className="bg-ink text-white">
            <div className="relative isolate flex h-[24rem] items-end overflow-hidden md:h-[min(80svh,42rem)]">
              <Image src={h.photo} alt={h.alt} fill placeholder="blur" sizes="(min-width: 768px) 50vw, 100vw" className="-z-10 object-cover" style={{ objectPosition: h.position }} />
              <div className="absolute inset-x-0 bottom-0 -z-10 h-48 bg-linear-to-t from-shade/80 to-transparent" />
              <h2 className="px-5 pb-4 text-4xl md:px-10 md:text-5xl">{h.title}</h2>
            </div>
            <p className="max-w-md px-5 pb-8 pt-4 md:box-content md:px-10 md:pb-12">{h.text}</p>
          </article>
        ))}
      </section>

      <section id="good-to-know" className="shell py-20 md:py-28">
        <h2 className="text-4xl md:text-5xl">Good to know</h2>
        <dl className="mt-10 grid gap-x-16 gap-y-9 md:grid-cols-2">
          {[
            ["When should I arrive?", `Before ${hotel.latestArrival}. If you're running late, call reception.`],
            ["Is breakfast included?", "Yes, with the Deluxe Balcony Room. For the other rooms, ask reception."],
            ["Is there hot water?", "The bathrooms have their own water heaters."],
            ["How do I pay?", `Online, by UPI, card or netbanking. Pay in full when you book, or pay ${ADVANCE_PERCENT}% to reserve and the rest later. Taxes are already in the price.`],
          ].map(([q, a]) => (
            <div key={q}><dt className="font-display text-xl font-semibold">{q}</dt><dd className="mt-2 max-w-md">{a}</dd></div>
          ))}
          <div>
            <dt className="font-display text-xl font-semibold">Can I change or cancel?</dt>
            <dd className="mt-2 max-w-md">Call reception with your booking reference. They&apos;ll tell you what refund applies. <Link className="link" href="/policies/cancellation">Read the policy</Link></dd>
          </div>
          <div>
            <dt className="font-display text-xl font-semibold">Something else?</dt>
            <dd className="mt-2 max-w-md">Ask about Wi-Fi, parking, winter heating or getting to Dal Lake <a className="link" href={hotel.whatsapp}>on WhatsApp</a> before you book.</dd>
          </div>
        </dl>
      </section>

      <section id="find-us" className="grid bg-ink text-white lg:grid-cols-2">
        <div className="flex flex-col justify-center px-5 py-16 md:px-10 lg:py-24 xl:pl-[max(2.5rem,calc((100vw-74rem)/2))]">
          <h2 className="text-4xl text-butter md:text-5xl">Look for the blue sign</h2>
          <p className="mt-5 max-w-md">You&apos;ll see it from the road, at the turn into our lane. Follow the pink wall to the gate.</p>
          <address className="mt-6 not-italic">{hotel.street}<br />{hotel.area}<br />{hotel.region}</address>
          <ul className="mt-4 font-semibold">
            {hotel.phones.map((p) => <li key={p.href}><a className="tap" href={p.href}>{p.label}</a></li>)}
          </ul>
          <div className="mt-6 flex flex-wrap gap-3">
            <a href={hotel.maps} className="btn-butter">Get directions</a>
            <a href={hotel.whatsapp} className="btn-plain">WhatsApp us</a>
          </div>
        </div>
        <div className="grid gap-1 lg:grid-rows-[1.5fr_1fr]">
          <Image src={sign} alt="The hotel's blue sign, reading Hotel Gulistan, Home away from home" placeholder="blur" sizes="(min-width: 1024px) 50vw, 100vw" className="h-72 w-full object-cover lg:h-full lg:max-h-[30rem]" />
          <Image src={lane} alt="The turn from the main road into the hotel's lane, beside the pink wall" placeholder="blur" sizes="(min-width: 1024px) 50vw, 100vw" className="h-52 w-full object-cover lg:h-full lg:max-h-80" />
        </div>
      </section>
    </Page>
  );
}
