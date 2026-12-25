"use client";

import { startTransition, useActionState } from "react";
import { enterCode, sendCode } from "../actions";

export function SignIn({ next }: { next: string }) {
  const [asked, ask, asking] = useActionState(sendCode, {});
  const [tried, tryCode, trying] = useActionState(enterCode, {});

  // Submitting by hand keeps what was typed when there is an error.
  const by = (run: (form: FormData) => void) => (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    startTransition(() => run(form));
  };

  return (
    <>
      <form onSubmit={by(ask)} method="post" className="mt-7 grid gap-4">
        <label className="font-semibold">Email you booked with<input className="field mt-1 font-normal" name="email" type="email" autoComplete="email" required maxLength={200} /></label>
        <button className={asked.sentTo ? "btn-plain justify-self-start" : "btn justify-self-start"} disabled={asking}>{asking ? "Sending…" : asked.sentTo ? "Send a new code" : "Send me a code"}</button>
        <p role="status" className={`font-semibold ${asked.error ? "text-danger" : "text-leaf"}`}>
          {asked.error ?? (asked.sentTo && `If there's a booking under ${asked.sentTo}, a code is on its way. Enter it here, in this browser. Check your spam folder too.`)}
        </p>
      </form>
      {asked.sentTo && (
        <form onSubmit={by(tryCode)} method="post" className="mt-4 grid gap-4 border-t border-line pt-7">
          <input type="hidden" name="email" value={asked.sentTo} />
          <input type="hidden" name="next" value={next} />
          <label className="font-semibold">Eight-digit code<input className="field mt-1 text-xl font-normal tracking-widest" name="code" inputMode="numeric" autoComplete="one-time-code" required maxLength={10} autoFocus /></label>
          <button className="btn justify-self-start" disabled={trying}>{trying ? "Checking…" : "See my bookings"}</button>
          <p role="alert" className="font-semibold text-danger">{tried.error}</p>
        </form>
      )}
    </>
  );
}
