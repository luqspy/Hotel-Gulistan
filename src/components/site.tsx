import Link from "next/link";
import { hotel, links } from "@/lib/hotel";
import { Menu } from "./menu";

export function Header() {
  return (
    <header className="sticky top-0 z-20 bg-butter">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-30 focus:bg-white focus:p-3">Skip to content</a>
      <div className="grid min-h-18 grid-cols-[1fr_auto_1fr] items-center">
        <div>
          <Menu />
          <nav aria-label="Main" className="hidden gap-7 pl-10 font-semibold lg:flex">
            {links.map((l) => <Link key={l.href} href={l.href} className="tap whitespace-nowrap">{l.label}</Link>)}
          </nav>
        </div>
        <Link href="/" className="py-3 text-center font-display text-[min(1.65rem,6.2vw)] font-bold leading-none tracking-tight">{hotel.name}</Link>
        <div className="flex items-center justify-end gap-8 self-stretch font-semibold">
          <Link href="/account" className="tap hidden whitespace-nowrap lg:inline-flex">My bookings</Link>
          <a href={hotel.phones[0].href} className="tap hidden whitespace-nowrap 2xl:inline-flex">{hotel.phones[0].label}</a>
          <Link href="/rooms" className="flex items-center self-stretch bg-crimson px-5 text-white hover:bg-crimson-dark lg:px-9">Book<span className="sr-only sm:not-sr-only">&nbsp;a room</span></Link>
        </div>
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="border-t border-white/20 bg-ink text-white">
      <div className="shell grid gap-8 py-14 md:grid-cols-[1.5fr_1fr_1fr]">
        <div>
          <p className="font-display text-2xl font-bold text-butter">{hotel.name}</p>
          <address className="mt-3 not-italic">{hotel.street}<br />{hotel.area}<br />{hotel.region}</address>
        </div>
        <ul>
          {hotel.phones.map((p) => <li key={p.href}><a className="tap" href={p.href}>{p.label}</a></li>)}
          <li><a className="tap" href={hotel.whatsapp}>WhatsApp</a></li>
          <li><a className="tap" href={hotel.maps}>Directions</a></li>
        </ul>
        <ul>
          <li><Link className="tap" href="/account">My bookings</Link></li>
          <li><Link className="tap" href="/policies/cancellation">Cancellations and refunds</Link></li>
          <li><Link className="tap" href="/policies/terms">Booking terms</Link></li>
          <li><Link className="tap" href="/policies/privacy">Privacy</Link></li>
        </ul>
      </div>
    </footer>
  );
}

export function Page({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Header />
      <main id="main">{children}</main>
      <Footer />
    </>
  );
}
