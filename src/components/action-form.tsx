"use client";

import { startTransition, useActionState } from "react";
import type { FormState } from "@/app/staff/actions";

type Props = {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  submit: string;
  className?: string;
  footerClass?: string;
  plain?: boolean;
  confirm?: string;
  children?: React.ReactNode;
};

export function ActionForm({ action, submit, className, footerClass, plain, confirm, children }: Props) {
  const [state, run, busy] = useActionState(action, {});

  // Submitting by hand keeps what was typed when there is an error; <form action> would clear it.
  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (confirm && !window.confirm(confirm)) return;
    const form = new FormData(event.currentTarget);
    startTransition(() => run(form));
  }

  return (
    <form onSubmit={onSubmit} method="post" className={className}>
      {children}
      <div className={footerClass}>
        <button className={plain ? "link" : "btn"} disabled={busy}>{busy ? "Working…" : submit}</button>
        <p role="status" className={`[overflow-wrap:anywhere] font-semibold ${state.error || state.done ? "mt-2" : ""} ${state.error ? "text-danger" : "text-leaf"}`}>{state.error ?? state.done}</p>
      </div>
    </form>
  );
}
