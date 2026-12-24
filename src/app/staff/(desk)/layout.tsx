import type { Metadata } from "next";
import Link from "next/link";
import { can, requireStaff, type Role } from "@/lib/staff";
import { logout } from "../account-actions";

export const metadata: Metadata = { title: "Staff", robots: { index: false } };

const pages: { href: string; label: string; role: Role }[] = [
  { href: "/staff", label: "Dashboard", role: "reception" },
  { href: "/staff/bookings", label: "Bookings", role: "reception" },
  { href: "/staff/availability", label: "Availability", role: "reception" },
  { href: "/staff/rooms", label: "Rooms and prices", role: "manager" },
  { href: "/staff/coupons", label: "Coupons", role: "manager" },
  { href: "/staff/charts", label: "Charts", role: "manager" },
  { href: "/staff/team", label: "Staff accounts", role: "owner" },
  { href: "/staff/record", label: "Change record", role: "owner" },
];

export default async function DeskLayout({ children }: { children: React.ReactNode }) {
  const me = await requireStaff();
  return (
    <>
      <header className="bg-ink text-white">
        <div className="shell flex flex-wrap items-center gap-x-6 py-2 font-semibold">
          <nav aria-label="Staff" className="flex flex-wrap gap-x-6">
            {pages.filter((p) => can(me, p.role)).map((p) => <Link key={p.href} href={p.href} className="tap whitespace-nowrap">{p.label}</Link>)}
          </nav>
          <div className="flex flex-wrap gap-x-6 lg:ml-auto">
            <Link href="/staff/account" className="tap text-butter">{me.name}</Link>
            <Link href="/" className="tap">View site</Link>
            <form action={logout}><button className="tap">Sign out</button></form>
          </div>
        </div>
      </header>
      <main className="shell py-10">{children}</main>
    </>
  );
}
