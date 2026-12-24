import Link from "next/link";
import { hotel, links } from "@/lib/hotel";
import { policies } from "@/lib/policies";
import { PageLink } from "./glass";
import { CookieBanner, CookieSettings } from "./cookies";
import { HomeHeader } from "./home-header";
import { Logo } from "./logo";
import { Menu } from "./menu";

/** Links to other pages shatter; links to a place on the home page just go there. */
export function NavLink({ href, ...props }: { href: string; className?: string; children: React.ReactNode; onClick?: () => void }) {
  return href.includes("#") ? <Link href={href} {...props} /> : <PageLink href={href} {...props} />;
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
        <div className="flex items-center justify-end gap-8 self-stretch font-semibold">
          <PageLink href="/account" className={`tap whitespace-nowrap max-lg:hidden ${home ? "lg:mr-10" : ""}`}>My bookings</PageLink>
          {!home && <PageLink href="/rooms" className="flex items-center self-stretch bg-ink px-5 text-ivory transition-colors hover:bg-gold hover:text-ink lg:px-9">Book<span className="sr-only sm:not-sr-only">&nbsp;a room</span></PageLink>}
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
          <li><PageLink className="tap" href="/account">My bookings</PageLink></li>
        </ul>
        <ul>
          {Object.entries(policies).map(([slug, { title }]) => <li key={slug}><Link className="tap" href={`/policies/${slug}`}>{title}</Link></li>)}
          <li><CookieSettings className="tap" /></li>
        </ul>
      </div>
      <p className="shell border-t border-white/15 py-5 text-ivory/75">© 2026 Suhaffinity. All Rights Reserved.</p>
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
