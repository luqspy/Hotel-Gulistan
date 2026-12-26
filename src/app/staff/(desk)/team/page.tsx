import { asc } from "drizzle-orm";
import { ActionForm } from "@/components/action-form";
import { getDb } from "@/db";
import { staff, type Staff } from "@/db/schema";
import { MIN_PASSWORD, requireStaff, type Role } from "@/lib/staff";
import { addStaff, updateStaff } from "../../account-actions";

const roles: Record<Role, string> = {
  reception: "Reception: bookings and desk payments",
  manager: "Manager: also refunds, rooms, prices, coupons, charts and Excel",
  owner: "Owner: also staff accounts and the change record",
};
const RoleField = ({ value }: { value?: Role }) => (
  <label className="font-semibold">Role<select className="field mt-1 font-normal" name="role" defaultValue={value ?? "reception"}>{Object.entries(roles).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
);
const PasswordField = ({ label, required }: { label: string; required?: boolean }) => (
  <label className="font-semibold">{label}<input className="field mt-1 font-normal" type="password" name="password" autoComplete="new-password" minLength={MIN_PASSWORD} maxLength={200} required={required} /></label>
);

function Person({ person: p }: { person: Staff }) {
  return (
    <ActionForm action={updateStaff} submit="Save" footerClass="sm:col-span-2" className="grid max-w-3xl items-end gap-5 py-5 sm:grid-cols-2">
      <input type="hidden" name="id" value={p.id} />
      <RoleField value={p.role} />
      <PasswordField label="New password (optional)" />
      <label className="flex min-h-12 items-center gap-3 font-semibold"><input type="checkbox" name="active" defaultChecked={p.active} className="size-5" />Can sign in</label>
    </ActionForm>
  );
}

export default async function Team() {
  const me = await requireStaff("owner");
  const people = await (await getDb()).select().from(staff).orderBy(asc(staff.name));
  return (
    <>
      <h1 className="text-4xl">Staff accounts</h1>
      <p className="mt-3 max-w-xl">Give each person their own account, so the change record shows who did what. When someone leaves, untick &ldquo;Can sign in&rdquo; and they are signed out at once.</p>
      <div className="mt-8 divide-y divide-line rounded-xl border border-line bg-white px-5 sm:px-7">
        {people.map((p) => {
          const line = <><strong>{p.name}</strong> · {p.email} · {p.role}{!p.active && " · can't sign in"}</>;
          return p.id === me.id ? <p key={p.id} className="break-words py-4">{line} · you</p> : <details key={p.id}><summary className="break-words py-4">{line}</summary><Person person={p} /></details>;
        })}
      </div>
      <section className="panel mt-5">
      <h2 className="text-2xl">Add someone</h2>
      <ActionForm key={people.length} action={addStaff} submit="Add account" footerClass="sm:col-span-2" className="mt-3 grid max-w-3xl gap-5 sm:grid-cols-2">
        <label className="font-semibold">Name<input className="field mt-1 font-normal" name="name" autoComplete="off" minLength={2} maxLength={80} required /></label>
        <label className="font-semibold">Email<input className="field mt-1 font-normal" type="email" name="email" autoComplete="off" required /></label>
        <RoleField />
        <PasswordField label={`First password, ${MIN_PASSWORD}+ characters`} required />
      </ActionForm>
      </section>
    </>
  );
}
