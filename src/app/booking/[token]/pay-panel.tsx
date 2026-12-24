"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { rupees } from "@/lib/format";
import { hotel } from "@/lib/hotel";

type Proof = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
type RazorpayOptions = Record<string, unknown> & { handler: (proof: Proof) => void };
declare global {
  interface Window { Razorpay?: new (options: RazorpayOptions) => { open(): void } }
}

type Props = {
  token: string; orderId: string; amountPaise: number; mode: "razorpay" | "demo"; razorpayKey: string;
  description: string; secondsLeft: number; prefill: { name: string; email: string; contact: string };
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
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<"ready" | "opening" | "checking">("ready");
  const [message, setMessage] = useState("");

  // When the hold runs out, let the server decide what the page should say.
  useEffect(() => {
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
    if (props.mode === "demo") return dialog.current?.showModal();
    setState("opening");
    try {
      await loadRazorpay();
      new window.Razorpay!({
        key: props.razorpayKey, order_id: props.orderId, amount: props.amountPaise, currency: "INR",
        name: hotel.name, description: props.description, prefill: props.prefill,
        theme: { color: "#1f1b5c" }, timeout: props.secondsLeft,
        handler: verify,
        modal: { ondismiss: () => { setState("ready"); setMessage("Payment wasn't completed. Your room is still held, so you can try again."); } },
      }).open();
    } catch {
      setState("ready");
      setMessage("The payment window didn't load. Check your connection or ad blocker and try again.");
    }
  }

  async function demo(succeeds: boolean) {
    dialog.current?.close();
    if (!succeeds) return setMessage("Payment wasn't completed. Your room is still held, so you can try again.");
    setState("checking");
    const response = await fetch("/api/payments/demo", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId: props.orderId }),
    });
    await verify(await response.json());
  }

  async function release() {
    await fetch(`/api/bookings/${props.token}/release`, { method: "POST" });
    router.push("/book");
  }

  return (
    <div className="mt-8">
      <button className="btn" onClick={pay} disabled={state !== "ready"}>
        {state === "checking" ? "Confirming your payment…" : state === "opening" ? "Opening payment…" : `Pay ${rupees(props.amountPaise)}`}
      </button>
      <p className="mt-4 text-muted">
        {props.mode === "demo" ? "Test mode: no real money moves." : "Pay by UPI, card or netbanking through Razorpay. We never see your card details."}
      </p>
      <div role="status">{message && <p className="mt-4 max-w-lg font-semibold">{message}</p>}</div>
      {state === "ready" && <button className="link mt-6" onClick={release}>Let this room go and start again</button>}

      {props.mode === "demo" && (
        <dialog ref={dialog} aria-labelledby="test-title" className="m-auto w-[min(26rem,92vw)] rounded-xl p-7 text-ink backdrop:bg-ink/60">
          <h2 id="test-title" className="text-2xl">Test payment</h2>
          <p className="mt-3">This stands in for Razorpay until its keys are added. Choose what should happen.</p>
          <div className="mt-6 grid gap-3">
            <button className="btn" onClick={() => demo(true)}>Payment succeeds</button>
            <button className="btn-plain" onClick={() => demo(false)}>Payment fails</button>
          </div>
        </dialog>
      )}
    </div>
  );
}
