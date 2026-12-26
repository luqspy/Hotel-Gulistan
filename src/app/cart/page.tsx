import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Page } from "@/components/site";
import { getDb } from "@/db";
import { CART_COOKIE, readCart } from "@/lib/cart";
import { availability, getExtras } from "@/lib/catalogue";
import { today } from "@/lib/dates";
import { paymentsReady } from "@/lib/payments";
import { robotCheckOn } from "@/lib/robot-check";
import { readStay } from "@/lib/stay-params";
import { Checkout } from "./checkout";

export const metadata: Metadata = { title: "Your cart", robots: { index: false } };

export default async function CartPage() {
  const cookie = (await cookies()).get(CART_COOKIE)?.value ?? "";
  const db = await getDb();
  const [types, extras] = await Promise.all([availability(db, readStay({}, readCart(cookie)).stay), getExtras(db)]);
  return (
    <Page>
      <div className="shell min-h-[60vh] py-10 md:py-14">
        <h1 className="text-4xl md:text-5xl">Your cart</h1>
        <Checkout
          today={today()} first={cookie} types={types} extras={extras}
          payable={paymentsReady()} siteKey={robotCheckOn() ? process.env.TURNSTILE_SITE_KEY : undefined}
        />
      </div>
    </Page>
  );
}
