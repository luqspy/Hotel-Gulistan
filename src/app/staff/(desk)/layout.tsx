import type { Metadata } from "next";
import Link from "next/link";
import { requireStaff } from "@/lib/staff";
import { logout } from "../actions";

export const metadata: Metadata = { title: "Staff", robots: { index: false } };

export default async function DeskLayout({ children }: { children: React.ReactNode }) {
  await requireStaff();
  return (
    <>
      <header className="bg-ink text-white">
        <div className="shell flex flex-wrap items-center gap-x-7 gap-y-2 py-4 font-semibold">
          <Link href="/staff" className="hover:underline">Bookings</Link>
          <Link href="/staff/new" className="hover:underline">Add a booking</Link>
          <Link href="/staff/rooms" className="hover:underline">Rooms and prices</Link>
          <Link href="/staff/coupons" className="hover:underline">Coupons</Link>
          <Link href="/" className="hover:underline sm:ml-auto">View site</Link>
          <form action={logout}><button className="hover:underline">Sign out</button></form>
        </div>
      </header>
      <main className="shell py-10">{children}</main>
    </>
  );
}
