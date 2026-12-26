"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { saveCart } from "@/components/cart";
import { readCart } from "@/lib/cart";
import { rupees } from "@/lib/format";
import { hotel } from "@/lib/hotel";

type Proof = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
type RazorpayOptions = Record<string, unknown> & { handler: (proof: Proof) => void };
declare global {
  interface Window { Razorpay?: new (options: RazorpayOptions) => { open(): void; on(event: "payment.failed", then: (result: { error?: { description?: string } }) => void): void } }
}

type Props = {
  /** No order yet when paying a balance: it is opened when the guest presses Pay. */
  token: string; orderId?: string; amountPaise: number; testMode: boolean; failure?: string | null; razorpayKey: string;
  /** What to put back in the cart if the guest lets the rooms go. */
  cart: string; description: string; secondsLeft?: number; prefill: { name: string; email: string; contact: string };
};

function loadRazorpay() {
  return new Promise<void>((resolve, reject) => {
    if (window.Razorpay) return resolve();
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => resolve();
    script.onerror = () => { script.remove(); reject(new Error("blocked")); };
    document.head.append(script);
  });
}

export function PayPanel(props: Props) {
  const router = useRouter();
  const [state, setState] = useState<"ready" | "opening" | "checking">("ready");
  const [message, setMessage] = useState(props.failure ? `Your last payment failed. ${props.failure} You can try again.` : "");
  const dismissed = props.secondsLeft === undefined ? "Payment wasn't completed. You can try again." : "Payment wasn't completed. Your booking is still held, so you can try again.";

  // When the hold runs out, let the server decide what the page should say.
  useEffect(() => {
    if (props.secondsLeft === undefined) return;
    const timer = setTimeout(() => router.refresh(), (props.secondsLeft + 1) * 1000);
    return () => clearTimeout(timer);
  }, [props.secondsLeft, router]);

  async function verify(proof: Proof) {
    setState("checking");
    setMessage("");
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        const response = await fetch("/api/payments/verify", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(proof),
        });
        if (response.status === 200) return router.refresh();
      } catch { /* Connection dropped: try again. */ }
      await new Promise((r) => setTimeout(r, 2500));
    }
    setMessage(`We're still waiting for your bank. Please don't pay again. Reload this page in a minute, or call ${hotel.phones[0].label}.`);
  }

  async function pay() {
    setMessage("");
    setState("opening");
    let due = { orderId: props.orderId ?? "", amountPaise: props.amountPaise };
    if (!props.orderId) {
      try {
        const response = await fetch(`/api/bookings/${props.token}/balance`, { method: "POST" });
        const result = await response.json();
        if (response.status === 409) return router.refresh(); // Already paid, perhaps in another tab.
        if (!response.ok) throw new Error(result.error);
        due = result;
      } catch (error) {
        setState("ready");
        return setMessage(error instanceof Error && error.message ? error.message : "We couldn't start the payment. Please try again.");
      }
    }
    try {
      await loadRazorpay();
      let reason = "";
      const checkout = new window.Razorpay!({
        key: props.razorpayKey, order_id: due.orderId, amount: due.amountPaise, currency: "INR",
        name: hotel.name, description: props.description, prefill: props.prefill,
        theme: { color: "#23211e" }, ...(props.secondsLeft === undefined ? {} : { timeout: props.secondsLeft }),
        handler: verify,
        modal: { ondismiss: () => { setState("ready"); setMessage(reason ? `Your last payment failed. ${reason} You can try again.` : dismissed); } },
      });
      // Razorpay's window shows this too and lets the guest try again there. Kept for when they close it.
      checkout.on("payment.failed", ({ error }) => { reason = error?.description ?? "The bank refused it."; });
      checkout.open();
    } catch {
      setState("ready");
      setMessage("The payment window didn't load. Check your connection or ad blocker and try again.");
    }
  }

  async function release() {
    await fetch(`/api/bookings/${props.token}/release`, { method: "POST" });
    const cart = readCart(props.cart);
    if (cart) saveCart(cart);
    router.push("/cart");
  }

  return (
    <div className="mt-8">
      <button className="btn" onClick={pay} disabled={state !== "ready"}>
        {state === "checking" ? "Confirming your payment…" : state === "opening" ? "Opening payment…" : `Pay ${rupees(props.amountPaise)}`}
      </button>
      <p className="mt-4 text-muted">
        {props.testMode ? "Razorpay test mode: no real money moves." : "Pay by UPI, card or netbanking through Razorpay. We never see your card details."}
      </p>
      <div role="status">{message && <p className="mt-4 max-w-lg font-semibold">{message}</p>}</div>
      {state === "ready" && props.secondsLeft !== undefined && <button className="link mt-6" onClick={release}>Go back and change the booking</button>}
    </div>
  );
}
