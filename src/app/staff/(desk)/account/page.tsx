import { ActionForm } from "@/components/action-form";
import { MIN_PASSWORD, requireStaff } from "@/lib/staff";
import { changePassword } from "../../account-actions";

export default async function Account() {
  const me = await requireStaff();
  return (
    <>
      <h1 className="text-4xl">{me.name}</h1>
      <p className="mt-2 break-all text-muted">{me.email}</p>
      <section className="panel mt-8 max-w-lg">
      <h2 className="text-2xl">Change your password</h2>
      <ActionForm action={changePassword} submit="Change password" className="mt-4 grid max-w-sm gap-4">
        <input type="hidden" name="username" value={me.email} autoComplete="username" />
        <label className="font-semibold">Current password<input className="field mt-1 font-normal" type="password" name="current" autoComplete="current-password" required /></label>
        <label className="font-semibold">New password, {MIN_PASSWORD}+ characters<input className="field mt-1 font-normal" type="password" name="password" autoComplete="new-password" minLength={MIN_PASSWORD} maxLength={200} required /></label>
      </ActionForm>
      </section>
    </>
  );
}
