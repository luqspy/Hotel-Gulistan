import { and, asc, count, eq } from "drizzle-orm";
import { ActionForm } from "@/components/action-form";
import { getDb } from "@/db";
import { rooms, roomTypes } from "@/db/schema";
import { ChannelError, channelsReady, readRoomTypes } from "@/lib/beds24";
import { channelName, channelState } from "@/lib/channels";
import { formatDate } from "@/lib/dates";
import { siteUrl } from "@/lib/env";
import { formatMoment, plural } from "@/lib/format";
import { can, requireStaff } from "@/lib/staff";
import { connectChannels, matchTypes, syncNow } from "../../actions";

const out = (href: string, label: string) => <a className="link" href={href} target="_blank" rel="noreferrer">{label}</a>;

/** Every step, in the order that keeps rooms from being sold twice on the way. */
function Steps({ hook }: { hook: string }) {
  const steps: [string, React.ReactNode][] = [
    ["Open a Beds24 account", <>Sign up at {out("https://beds24.com", "beds24.com")}. It has a free trial, then a monthly price for each room and each link.</>],
    ["Add your rooms there", "Make one room type for each of yours, with the same number of rooms, and set prices in rupees. Beds24 sends its own prices to the travel sites, so set those with their commission in mind."],
    ["Make a code", <>In Beds24, open {out("https://beds24.com/control3.php?pagetype=apiv2", "Marketplace, API")} and make an invite code. Allow reading and writing bookings, bookings with personal details, and reading properties.</>],
    ["Swap the code for a key", "An owner pastes the code on this page. Put the key it gives you into Vercel as BEDS24_REFRESH_TOKEN, and redeploy."],
    ["Match your rooms", "Come back here and choose which Beds24 room each type is. Rooms already taken are then closed there."],
    ["Turn on instant updates", <>In Beds24, open Settings, Properties, Access, and enter this address as the booking webhook: <code className="break-all font-semibold">{hook}</code></>],
    ["Booking.com", "In its extranet, open Account, Connectivity provider, search for Beds24 and accept. Then, in Beds24, open Channel manager, Booking.com, enter your hotel ID, match the rooms and import existing bookings."],
    ["Agoda", "In its extranet, ask to be connected to Beds24. Then, in Beds24, open Channel manager, Agoda, enter your hotel ID and match the rooms."],
    ["Goibibo", "Ask your Goibibo manager to connect you to Beds24, and whether that covers MakeMyTrip. Then, in Beds24, open Channel manager, Goibibo, enter the key and hotel ID, and match the rooms. Existing bookings aren't imported, so add those here by hand."],
  ];
  return <ol className="mt-4 grid list-decimal gap-4 pl-6 marker:font-semibold">{steps.map(([title, text]) => <li key={title} className="max-w-2xl pl-1"><strong>{title}.</strong> {text}</li>)}</ol>;
}

export default async function Channels() {
  const me = await requireStaff("manager");
  const db = await getDb();
  const ready = channelsReady();
  const [{ sync, problems }, types, theirs] = await Promise.all([
    channelState(db),
    db.select({ id: roomTypes.id, name: roomTypes.name, channelRoomId: roomTypes.channelRoomId, n: count(rooms.id) }).from(roomTypes)
      .leftJoin(rooms, and(eq(rooms.typeId, roomTypes.id), eq(rooms.active, true), eq(rooms.removed, false)))
      .where(and(eq(roomTypes.hall, false), eq(roomTypes.removed, false))).groupBy(roomTypes.id).orderBy(asc(roomTypes.sort)),
    ready ? readRoomTypes().catch((error) => { if (error instanceof ChannelError) return error.message; throw error; }) : [],
  ]);
  const list = typeof theirs === "string" ? [] : theirs;
  const matched = types.some((t) => t.channelRoomId);
  const wrongMoney = list.find((r) => r.currency && r.currency !== "INR");

  return (
    <>
      <h1 className="text-4xl">Travel sites</h1>
      <p className="mt-3 max-w-2xl">Booking.com, Agoda and Goibibo don&apos;t connect to a single hotel&apos;s website. Beds24, a paid service, connects to all of them, and this website connects to Beds24. A room booked in one place is then closed in the others, usually within a minute or two.</p>

      {problems.length > 0 && (
        <section className="panel mt-8">
          <h2 className="text-2xl">Check these bookings</h2>
          <ul className="mt-3 divide-y divide-line">
            {problems.map((p) => (
              <li key={p.id} className="py-4">
                <p><strong>{p.guestName}</strong> · {channelName(p.channel)}{p.reference && ` ${p.reference}`} · {formatDate(p.checkIn)} to {formatDate(p.checkOut)}{p.phone && ` · ${p.phone}`}</p>
                <p className="mt-1 max-w-2xl font-semibold text-danger">{p.problem}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="panel mt-8">
        <h2 className="text-2xl">Connection</h2>
        {!ready ? (
          <>
            <p className="mt-2 max-w-xl">Not connected yet. Follow the steps below.</p>
            {can(me, "owner") && (
              <ActionForm action={connectChannels} submit="Get the key" className="mt-5 grid max-w-xl gap-4">
                <label className="font-semibold">Invite code from Beds24<input className="field mt-1 font-normal" name="code" autoComplete="off" required /></label>
              </ActionForm>
            )}
          </>
        ) : (
          <>
            {sync?.error && <p role="alert" className="mt-2 max-w-xl font-semibold text-danger">The last update didn&apos;t work. {sync.error}</p>}
            <p className="mt-2">{sync?.workedAt ? `Last updated ${formatMoment(sync.workedAt)}.` : "Not updated yet."}{!matched && " No rooms are matched, so travel sites don't know about bookings made here."}</p>
            <ActionForm action={syncNow} submit="Update now" className="mt-4" />
          </>
        )}
      </section>

      {ready && (
        <section className="panel mt-5">
          <h2 className="text-2xl">Match your rooms</h2>
          {typeof theirs === "string" ? <p className="mt-2 font-semibold text-danger">{theirs}</p> : !list.length ? <p className="mt-2">Beds24 has no rooms yet. Add them there first.</p> : (
            <ActionForm action={matchTypes} submit="Save" className="mt-4 grid max-w-2xl gap-5">
              {wrongMoney && <p className="font-semibold text-danger">Beds24 is set to {wrongMoney.currency}. Change it to INR, or prices of travel site bookings will be wrong here.</p>}
              {types.map((t) => {
                const there = list.find((r) => r.id === t.channelRoomId);
                return (
                  <label key={t.id} className="font-semibold">{t.name}, {plural(t.n, "room")} here
                    <select className="field mt-1 font-normal" name={t.id} defaultValue={there ? there.id : ""}>
                      <option value="">Not sold on travel sites</option>
                      {list.map((r) => <option key={r.id} value={r.id}>{r.name || r.id}, {plural(r.qty, "room")}</option>)}
                    </select>
                    {there && there.qty !== t.n && <span className="mt-1 block text-danger">Beds24 has {there.qty}. Make the numbers the same, or {there.qty > t.n ? "a room may be sold twice" : "travel sites sell fewer than you have"}.</span>}
                  </label>
                );
              })}
            </ActionForm>
          )}
        </section>
      )}

      <details className="panel mt-5" open={!matched}>
        <summary className="font-display text-2xl">How to connect, step by step</summary>
        <Steps hook={`${siteUrl()}/api/channels/sync`} />
        <p className="mt-5 max-w-2xl">Before you import existing bookings, check whether staff already typed some of them in here. Cancel the typed copy, or that guest takes two rooms.</p>
      </details>
    </>
  );
}
