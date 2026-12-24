import Image, { type StaticImageData } from "next/image";
import { PageLink } from "@/components/glass";
import { HotelMap } from "@/components/map";
import { Page } from "@/components/site";
import { Sunset } from "@/components/sunset";
import { getDb } from "@/db";
import { listRooms } from "@/lib/bookings";
import { siteUrl } from "@/lib/env";
import { rupees } from "@/lib/format";
import { hotel } from "@/lib/hotel";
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

const nearby = [
  ["Out on the water", "Shikaras, the lake's long canopied boats, leave from the steps along Boulevard Road. At dawn, growers trade vegetables boat to boat at the floating market."],
  ["The Mughal gardens", "Chashme Shahi, Nishat and Shalimar are terraced gardens on the lake's eastern shore. The tulip garden nearby opens for a few weeks each spring."],
  ["Shankaracharya Temple", "An old stone temple on the hill above Dalgate, with the lake and the city spread out below."],
  ["The old city", "Go for the wooden pillars of Jamia Masjid, the painted papier-mâché walls of Khanqah-e-Moula, and workshops carving walnut wood."],
];

export default async function Home() {
  const prices = (await listRooms(await getDb())).map((r) => r.pricePaise);
  const structured = {
    "@context": "https://schema.org",
    "@type": "Hotel",
    name: hotel.name,
    url: siteUrl(),
    image: `${siteUrl()}/opengraph-image.jpg`,
    telephone: hotel.phones[0].label,
    hasMap: hotel.maps,
    geo: { "@type": "GeoCoordinates", latitude: hotel.position.lat, longitude: hotel.position.lng },
    address: {
      "@type": "PostalAddress",
      streetAddress: hotel.street, addressLocality: "Srinagar", addressRegion: "Jammu and Kashmir", addressCountry: "IN",
    },
    ...(prices.length ? { priceRange: `${rupees(Math.min(...prices))} to ${rupees(Math.max(...prices))}` } : {}),
  };

  return (
    <Page home>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structured).replace(/</g, "\\u003c") }} />
      <Sunset
        hero={
          <section className="flex min-h-svh items-end">
            <div className="lift shell flex flex-col items-start gap-x-12 gap-y-7 pb-14 md:flex-row md:items-end md:justify-between md:pb-16">
              <h1 className="rise max-w-3xl text-[clamp(2.9rem,7.2vw,6.25rem)]">Home away from home, in Srinagar</h1>
              <div className="rise shrink-0 md:pb-3" style={{ animationDelay: "180ms" }}><PageLink href="/rooms" className="btn-gold min-w-44">View Rooms</PageLink></div>
            </div>
          </section>
        }
        sunset={
          <section className="shell flex min-h-[130svh] flex-col justify-start pt-[24svh]">
            <h2 className="max-w-4xl text-[clamp(2.5rem,5.6vw,4.75rem)]">Gulistan means a garden of flowers</h2>
            <p className="mt-6 max-w-xl text-xl">
              Roses climb the front of the house and more flowers line the path to the door. We are a small
              hotel on Old Gagribal Road in Dalgate, and the sign in our lane says how we like to look after people:
              home away from home.
            </p>
          </section>
        }
        dusk={
          <section id="house" className="shell scroll-mt-24 pb-[35svh]">
            <div className="grid gap-x-16 gap-y-14 md:grid-cols-[1.25fr_1fr]">
              <figure>
                <Image src={lounge} alt="Long wood-panelled lounge with a patterned wooden ceiling and red carpet" placeholder="blur" sizes="(min-width: 768px) 42rem, 100vw" className="aspect-[4/5] w-full object-cover object-[50%_30%]" />
                <figcaption className="mt-5 max-w-md"><h2 className="text-4xl md:text-5xl">The lounge</h2><p className="mt-3">Look up: the ceiling is patterned wood from wall to wall. Fitted wooden ceilings, called khatamband, are one of Kashmir&apos;s old crafts.</p></figcaption>
              </figure>
              <figure className="md:mt-48">
                <Image src={garden} alt="Lawn and red flowers in front of the yellow hotel, under blue-framed arched windows" placeholder="blur" sizes="(min-width: 768px) 32rem, 100vw" className="aspect-[4/5] w-full object-cover object-bottom" />
                <figcaption className="mt-5 max-w-md"><h2 className="text-4xl md:text-5xl">The garden</h2><p className="mt-3">A green lawn and a bank of flowers, right under the blue-framed windows.</p></figcaption>
              </figure>
            </div>
            <h2 className="mt-28 max-w-2xl text-4xl md:mt-36 md:text-5xl">Every room has its own colour</h2>
            <p className="mt-4 max-w-xl">The walls change from door to door, and you choose the exact room when you book.</p>
            <ul className="mt-10 grid grid-cols-2 gap-5 lg:grid-cols-4 lg:gap-8">
              {colours.map((c) => (
                <li key={c.name}>
                  <div className="arch"><Image src={c.photo} alt={c.alt} placeholder="blur" sizes="(min-width: 1024px) 25vw, 50vw" className="aspect-[3/4] w-full object-cover" /></div>
                  <p className="mt-3 font-display text-xl">{c.name}</p>
                </li>
              ))}
            </ul>
          </section>
        }
        night={
          <section id="dal-lake">
            <div className="shell flex min-h-[125svh] flex-col pt-[16svh]">
              <h2 className="max-w-3xl text-[clamp(2.75rem,6.4vw,5.5rem)]">Dal Lake after dark</h2>
              <p className="mt-5 max-w-lg text-xl">The boats slow down, the shore lights come on, and the water carries them back across the lake.</p>
            </div>
            <div className="bg-linear-to-b from-transparent to-ink to-30% pb-24 pt-40">
              <div className="shell">
                <h2 className="max-w-2xl text-4xl md:text-5xl">Around Dalgate</h2>
                <dl className="mt-10 grid gap-x-16 gap-y-10 md:grid-cols-2">
                  {nearby.map(([name, text]) => <div key={name}><dt className="font-display text-3xl text-gold">{name}</dt><dd className="mt-2 max-w-md">{text}</dd></div>)}
                </dl>
                <p className="mt-10 max-w-xl">Back in town, try kahwa, green tea with saffron and almonds, or sit down to a wazwan, the many-course Kashmiri feast.</p>
              </div>
            </div>
          </section>
        }
      />

      <section id="find-us" className="on-dark relative -mt-px bg-ink text-ivory">
        <div className="shell grid gap-12 py-20 md:py-28 lg:grid-cols-[1fr_1.2fr] lg:gap-20">
          <div>
            <h2 className="text-4xl md:text-5xl">Look for the blue sign</h2>
            <p className="mt-5 max-w-md">You&apos;ll see it from the road, at the turn into our lane. Follow the pink wall to the gate.</p>
            <address className="mt-6 not-italic">{hotel.street}<br />{hotel.area}<br />{hotel.region}</address>
            <ul className="mt-4 font-semibold">
              {hotel.phones.map((p) => <li key={p.href}><a className="tap" href={p.href}>{p.label}</a></li>)}
            </ul>
            <div className="mt-6 flex flex-wrap gap-3">
              <a href={hotel.directions} className="btn-gold">Get directions</a>
              <a href={hotel.whatsapp} className="btn-light">WhatsApp us</a>
            </div>
          </div>
          <div className="grid gap-3 self-start">
            <Image src={sign} alt="The hotel's blue sign, reading Hotel Gulistan, Home away from home" placeholder="blur" sizes="(min-width: 1024px) 40rem, 100vw" className="aspect-[8/5] w-full object-cover object-[50%_60%]" />
            <Image src={lane} alt="The turn from the main road into the hotel's lane, beside the pink wall" placeholder="blur" sizes="(min-width: 1024px) 40rem, 100vw" className="aspect-[5/2] w-full object-cover object-[50%_60%]" />
          </div>
        </div>
        <HotelMap />
      </section>
    </Page>
  );
}
