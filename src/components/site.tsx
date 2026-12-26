import Link from "next/link";
import { hotel, links } from "@/lib/hotel";
import { policies } from "@/lib/policies";
import { PageLink } from "./shikara-page-transition";
import { CartLink } from "./cart";
import { CookieBanner, CookieSettings } from "./cookies";
import { HomeHeader } from "./home-header";
import { Logo } from "./logo";
import { Menu } from "./menu";

export function NavLink({ href, ...props }: { href: string; className?: string; children: React.ReactNode; onClick?: () => void }) {
  return <PageLink href={href} {...props} />;
}

function Bar({ home }: { home?: boolean }) {
  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-30 focus:bg-white focus:p-3 focus:text-ink">Skip to content</a>
      <div className="grid min-h-18 grid-cols-[1fr_auto_1fr] items-center">
        <div>
          <Menu />
          <nav aria-label="Main" className="hidden gap-7 pl-10 font-semibold lg:flex">
            {links.map((l) => <NavLink key={l.href} href={l.href} className="tap whitespace-nowrap">{l.label}</NavLink>)}
          </nav>
        </div>
        <Logo />
        <div className="flex items-center justify-end gap-4 self-stretch lg:gap-8 font-semibold">
          <Link href="/account" className="tap whitespace-nowrap max-lg:hidden">My bookings</Link>
          <CartLink className={`tap whitespace-nowrap ${home ? "mr-5 lg:mr-10" : "max-[359px]:mr-3"}`} />
          {!home && <Link href="/rooms" className="btn gap-0 self-stretch rounded-none px-5 after:hidden max-[359px]:hidden lg:px-9">Book<span className="sr-only sm:not-sr-only">&nbsp;a room</span></Link>}
        </div>
      </div>
    </>
  );
}

export function Footer() {
  return (
    <footer className="on-dark border-t border-white/15 bg-ink text-ivory">
      <div className="shell grid gap-8 py-14 md:grid-cols-[1.5fr_1fr_1fr_1fr]">
        <div>
          <p className="font-display text-3xl text-gold">{hotel.name}</p>
          <address className="mt-3 not-italic">{hotel.street}<br />{hotel.area}<br />{hotel.region}</address>
        </div>
        <ul>
          {hotel.phones.map((p) => <li key={p.href}><a className="tap" href={p.href}>{p.label}</a></li>)}
          <li><a className="tap" href={hotel.whatsapp}>WhatsApp</a></li>
          <li><a className="tap" href={hotel.maps}>Directions</a></li>
        </ul>
        <ul>
          {links.map((l) => <li key={l.href}><NavLink className="tap" href={l.href}>{l.label}</NavLink></li>)}
          <li><Link className="tap" href="/account">My bookings</Link></li>
        </ul>
        <ul>
          {Object.entries(policies).map(([slug, { title }]) => <li key={slug}><Link className="tap" href={`/policies/${slug}`}>{title}</Link></li>)}
          <li><CookieSettings className="tap" /></li>
        </ul>
      </div>
      <p className="shell border-t border-white/15 py-5 text-ivory/75">© 2026 Suhaffinity.ltd.co. All rights reserved.</p>
    </footer>
  );
}

export function Page({ children, home }: { children: React.ReactNode; home?: boolean }) {
  return (
    <>
      <CookieBanner />
      {home ? <HomeHeader><Bar home /></HomeHeader> : <header className="sticky top-0 z-20 border-b border-line bg-ivory"><Bar /></header>}
      <main id="main">{children}</main>
      <Footer />
    </>
  );
}
