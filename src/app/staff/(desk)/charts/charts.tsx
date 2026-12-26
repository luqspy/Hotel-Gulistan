"use client";

import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Month } from "@/lib/desk";
import { plural, rupees } from "@/lib/format";

// Two hues checked for colour blindness and for contrast on white.
const BLUE = "#2b86b8";
const AMBER = "#b9770e";
const text = { fill: "var(--color-muted)", fontSize: 13 };
const grid = <CartesianGrid vertical={false} stroke="var(--color-line)" />;
const compact = new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 });
const label = (month: string, long = false) => new Intl.DateTimeFormat("en-IN", { month: long ? "long" : "short", year: long ? "numeric" : "2-digit", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));

type Show = (value: number) => string;
type Series = { key: keyof Month; name: string; show: Show };

const tip = (show: Show, title: (v: string) => string = (v) => label(v, true)) => (
  <Tooltip
    cursor={{ fill: "var(--color-sand)", stroke: "var(--color-line)" }} isAnimationActive={false}
    labelFormatter={(v) => title(String(v))} formatter={(v) => show(Number(v))}
    contentStyle={{ border: "1px solid var(--color-line)", borderRadius: 3, color: "var(--color-ink)" }} labelStyle={{ fontWeight: 600 }} itemStyle={{ color: "var(--color-ink)" }}
  />
);
const months = <XAxis dataKey="month" tickFormatter={(v: string) => label(v)} tick={text} tickLine={false} axisLine={{ stroke: "var(--color-line)" }} minTickGap={12} />;
const amounts = (format?: (v: number) => string, domain?: [number, number]) => <YAxis tick={text} tickLine={false} axisLine={false} width={52} allowDecimals={false} tickFormatter={format} domain={domain} />;

function Card({ title, note, tall, table, empty, children }: { title: string; note: string; tall?: boolean; table: { head: string[]; rows: string[][] }; empty: boolean; children: React.ReactElement }) {
  return (
    <section className={`panel min-w-0 ${tall ? "lg:col-span-2" : ""}`}>
      <h2 className="text-2xl">{title}</h2>
      <p className="mt-1 text-muted">{note}</p>
      {empty ? <p className="mt-4 border-y border-line py-8">Nothing to show for this period yet.</p> : <div className={`mt-4 ${tall ? "h-80" : "h-64"}`}><ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer></div>}
      <details className="mt-2">
        <summary className="link py-1">Show as a table</summary>
        <table className="mt-2 w-full tabular-nums">
          <thead><tr>{table.head.map((h, i) => <th key={h} scope="col" className={`py-1 font-semibold ${i ? "text-right" : "text-left"}`}>{h}</th>)}</tr></thead>
          <tbody>{table.rows.map((r) => <tr key={r[0]} className="border-t border-line">{r.map((c, i) => (i ? <td key={i} className="py-1 text-right">{c}</td> : <th key={i} scope="row" className="py-1 text-left font-normal">{c}</th>))}</tr>)}</tbody>
        </table>
      </details>
    </section>
  );
}

export function Charts({ months: data, rooms }: { months: Month[]; rooms: { room: string; n: number }[] }) {
  const table = (...series: Series[]) => ({ head: ["Month", ...series.map((s) => s.name)], rows: data.map((m) => [label(m.month, true), ...series.map((s) => s.show(Number(m[s.key])))]) });
  const none = (...keys: (keyof Month)[]) => data.every((m) => keys.every((k) => !m[k]));
  const bookings: Show = (n) => plural(n, "booking");
  const percent: Show = (n) => `${n}%`;
  const plain: Show = String;
  const margin = { top: 8, right: 8, bottom: 0, left: 0 };

  return (
    <div className="mt-6 grid gap-5 lg:grid-cols-2">
      <Card tall title="Monthly revenue" note="Money received and kept, online and at the desk, by the day it was paid" empty={none("revenuePaise")} table={table({ key: "revenuePaise", name: "Revenue", show: rupees })}>
        <BarChart data={data} margin={margin}>
          {grid}{months}{amounts((v) => `₹${compact.format(v / 100)}`)}{tip(rupees)}
          <Bar dataKey="revenuePaise" name="Revenue" fill={BLUE} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </Card>
      <Card title="Bookings over time" note="By the day they were made, including any cancelled later" empty={none("bookings")} table={table({ key: "bookings", name: "Bookings", show: plain })}>
        <LineChart data={data} margin={margin}>
          {grid}{months}{amounts()}{tip(bookings)}
          <Line dataKey="bookings" name="Made" stroke={BLUE} strokeWidth={2} dot={{ r: 4, fill: BLUE, stroke: "#fff", strokeWidth: 2 }} activeDot={{ r: 6 }} isAnimationActive={false} />
        </LineChart>
      </Card>
      <Card title="Room occupancy" note="Share of room nights booked in each month" empty={none("occupancy")} table={table({ key: "occupancy", name: "Occupancy", show: percent })}>
        <AreaChart data={data} margin={margin}>
          {grid}{months}{amounts(percent, [0, 100])}{tip(percent)}
          <Area dataKey="occupancy" name="Booked" stroke={BLUE} strokeWidth={2} fill={BLUE} fillOpacity={0.1} isAnimationActive={false} />
        </AreaChart>
      </Card>
      <Card title="Full payment or advance" note="Website bookings only" empty={none("full", "advance")} table={table({ key: "full", name: "Paid in full", show: plain }, { key: "advance", name: "30% advance", show: plain })}>
        <BarChart data={data} margin={margin}>
          {grid}{months}{amounts()}{tip(bookings)}
          <Legend itemSorter={null} verticalAlign="top" align="left" iconType="square" iconSize={10} height={32} formatter={(name) => <span style={{ color: "var(--color-ink)" }}>{name}</span>} />
          <Bar dataKey="full" name="Paid in full" stackId="plan" fill={BLUE} stroke="#fff" maxBarSize={24} isAnimationActive={false} />
          <Bar dataKey="advance" name="30% advance" stackId="plan" fill={AMBER} stroke="#fff" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </Card>
      <Card title="Cancellations" note="By the day they were cancelled" empty={none("cancelled")} table={table({ key: "cancelled", name: "Cancelled", show: plain })}>
        <BarChart data={data} margin={margin}>
          {grid}{months}{amounts()}{tip((n) => plural(n, "cancellation"))}
          <Bar dataKey="cancelled" name="Cancelled" fill={BLUE} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </Card>
      <Card tall title="Bookings by room" note="Made in this period, including any cancelled later" empty={rooms.every((r) => !r.n)} table={{ head: ["Room", "Bookings"], rows: rooms.map((r) => [r.room, String(r.n)]) }}>
        <BarChart data={rooms} layout="vertical" margin={margin}>
          <CartesianGrid horizontal={false} stroke="var(--color-line)" />
          <XAxis type="number" allowDecimals={false} tick={text} tickLine={false} axisLine={false} />
          <YAxis type="category" dataKey="room" tick={text} tickLine={false} axisLine={{ stroke: "var(--color-line)" }} width={52} interval={0} />
          {tip(bookings, (v) => `Room ${v}`)}
          <Bar dataKey="n" name="Made" fill={BLUE} maxBarSize={24} radius={[0, 4, 4, 0]} isAnimationActive={false} />
        </BarChart>
      </Card>
    </div>
  );
}
