import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Page } from "@/components/site";
import { getDb } from "@/db";
import { currentCustomer } from "@/lib/customer";
import { hotel } from "@/lib/hotel";
import { SignIn } from "./sign-in";

export const dynamic = "force-dynamic"; // Never built ahead: it depends on who is signed in.
export const metadata: Metadata = { title: "My bookings", robots: { index: false }, referrer: "no-referrer" };

export default async function Login({ searchParams }: PageProps<"/account/login">) {
  if (await currentCustomer(await getDb())) redirect("/account");
  const { next } = await searchParams;
  return (
    <Page>
      <div className="shell min-h-[60vh] py-14 md:py-20">
        <div className="max-w-md">
          <h1 className="text-4xl md:text-5xl">My bookings</h1>
          <p className="mt-4 text-lg">See your bookings, pay a balance or download your receipts. We&apos;ll email you a code, so there&apos;s no password to remember.</p>
          <SignIn next={typeof next === "string" ? next : ""} />
          <p className="mt-8 text-muted">Booked by phone or can&apos;t get in? Call <a className="link" href={hotel.phones[0].href}>{hotel.phones[0].label}</a>.</p>
        </div>
      </div>
    </Page>
  );
}
