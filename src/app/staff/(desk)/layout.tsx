import type { Metadata } from "next";
import Link from "next/link";
import { DeskMenu, type DeskLink } from "@/components/desk";
import { can, requireStaff, type Role } from "@/lib/staff";
import { logout } from "../account-actions";

export const metadata: Metadata = { title: "Staff", robots: { index: false } };

const groups: { title: string; links: (DeskLink & { role: Role })[] }[] = [
  {
    title: "Front desk", links: [
      { href: "/staff", label: "Today", role: "reception" },
      { href: "/staff/new", label: "Add a booking", role: "reception" },
      { href: "/staff/bookings", label: "Bookings", role: "reception" },
      { href: "/staff/availability", label: "Availability", role: "reception" },
    ],
  },
  {
    title: "Money", links: [
      { href: "/staff/sales", label: "Sales and tax", role: "manager" },
      { href: "/staff/charts", label: "Charts", role: "manager" },
      { href: "/staff/coupons", label: "Coupons", role: "manager" },
    ],
  },
  {
    title: "Hotel", links: [
      { href: "/staff/rooms", label: "Rooms and prices", role: "manager" },
      { href: "/staff/channels", label: "Travel sites", role: "manager" },
      { href: "/staff/team", label: "Staff accounts", role: "owner" },
      { href: "/staff/record", label: "Change record", role: "owner" },
    ],
  },
];

export default async function DeskLayout({ children }: { children: React.ReactNode }) {
  const me = await requireStaff();
  const allowed = groups.map(({ title, links }) => ({ title, links: links.filter((l) => can(me, l.role)).map(({ href, label }) => ({ href, label })) }));
  const item = "flex min-h-11 w-full items-center rounded-lg px-3 hover:bg-white/8";
  return (
    <div className="min-h-dvh lg:flex">
      <DeskMenu groups={allowed}>
        <Link href="/staff/account" className={item}><span className="min-w-0 truncate">{me.name}</span></Link>
        <Link href="/" className={item}>View the website</Link>
        <form action={logout}><button className={item}>Sign out</button></form>
      </DeskMenu>
      <main className="mx-auto w-full min-w-0 max-w-[82rem] px-5 py-8 lg:px-10 lg:py-10">{children}</main>
    </div>
  );
}
