"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { addTodo, toggleTodo, deleteTodo, addEvent, deleteEvent } from "@/lib/staff-actions";
import { fmtKESCompact, todayISO } from "@/lib/money";
import { Tooltip } from "./Tooltip";

/* ---------------- Income vs expense bar chart ---------------- */

export function IncomeExpenseChart({
  data,
}: {
  data: { label: string; incomeCents: number; expenseCents: number }[];
}) {
  const max = Math.max(1, ...data.flatMap((d) => [d.incomeCents, d.expenseCents]));
  return (
    <div className="card p-5 h-full flex flex-col">
      <div className="flex items-center justify-between mb-4">
        <div className="text-[13.5px] font-semibold">Income vs spending</div>
        <div className="flex items-center gap-4 text-[11px] text-[var(--color-ink-400)]">
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-0.5 rounded bg-[var(--color-accent-500)]" /> Income
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-3 border-t-2 border-dashed border-[#F5A623]" /> Spending
          </span>
        </div>
      </div>
      <LineDuo data={data} max={max} />
    </div>
  );
}

/** Two smooth lines (income solid, spending soft) over a dotted grid, with
 *  a marker on every month and a hover readout. */
function LineDuo({ data, max }: { data: { label: string; incomeCents: number; expenseCents: number }[]; max: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 600, H = 180, PX = 14, PT = 12, PB = 8;
  const x = (i: number) => PX + (data.length > 1 ? (i / (data.length - 1)) * (W - PX * 2) : (W - PX * 2) / 2);
  const y = (v: number) => PT + (1 - v / max) * (H - PT - PB);
  const path = (key: "incomeCents" | "expenseCents") => {
    const p = data.map((d, i) => [x(i), y(d[key])]);
    let s = `M${p[0]?.[0] ?? 0},${p[0]?.[1] ?? H}`;
    for (let i = 0; i < p.length - 1; i++) {
      const p0 = p[i - 1] ?? p[i], p1 = p[i], p2 = p[i + 1], p3 = p[i + 2] ?? p2;
      s += ` C${p1[0] + (p2[0] - p0[0]) / 6},${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6},${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]},${p2[1]}`;
    }
    return s;
  };
  const income = "var(--color-accent-500)";
  const spend = "#F5A623";
  return (
    <div className="flex-1 min-h-[10rem] flex flex-col">
      <div className="relative flex-1">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 w-full h-full overflow-visible" onMouseLeave={() => setHover(null)}>
          {[0.25, 0.5, 0.75, 1].map((f) => (
            <line key={f} x1={0} x2={W} y1={y(max * f)} y2={y(max * f)} stroke="currentColor" className="text-[var(--color-ink-300)]" strokeDasharray="1 5" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          ))}
          <line x1={0} x2={W} y1={y(0)} y2={y(0)} stroke="currentColor" className="text-[var(--color-ink-200)]" vectorEffect="non-scaling-stroke" />
          {data.length > 1 && <>
            <path d={path("expenseCents")} fill="none" stroke={spend} strokeOpacity=".75" strokeWidth="1.75" strokeDasharray="5 5" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            <path d={path("incomeCents")} fill="none" stroke={income} strokeWidth="2.25" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </>}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={PT} y2={H - PB} stroke="currentColor" className="text-[var(--color-ink-300)]" vectorEffect="non-scaling-stroke" />}
          {data.map((d, i) => (
            <g key={d.label}>
              <rect x={x(i) - (W / data.length) / 2} y={0} width={W / data.length} height={H} fill="transparent" onMouseEnter={() => setHover(i)}>
                <title>{`${d.label}: income ${fmtKESCompact(d.incomeCents)}, spending ${fmtKESCompact(d.expenseCents)}`}</title>
              </rect>
            </g>
          ))}
        </svg>
        {/* Markers in HTML so they stay round when the SVG stretches. */}
        {data.map((d, i) => (
          <div key={d.label} className="pointer-events-none">
            <span className="absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full border-[1.5px] bg-white" style={{ left: `${(x(i) / W) * 100}%`, top: `${(y(d.expenseCents) / H) * 100}%`, borderColor: spend }} />
            <span className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white transition-all ${hover === i ? "h-3.5 w-3.5" : "h-2.5 w-2.5"}`} style={{ left: `${(x(i) / W) * 100}%`, top: `${(y(d.incomeCents) / H) * 100}%`, background: income }} />
          </div>
        ))}
        {hover !== null && (
          <div className="absolute top-0 -translate-x-1/2 rounded-lg bg-white/90 px-2 py-1 text-[11px] shadow-sm whitespace-nowrap" style={{ left: `${Math.min(85, Math.max(15, (x(hover) / W) * 100))}%` }}>
            <span className="font-medium">{data[hover].label}</span>{" · "}
            <span className="tnum">{fmtKESCompact(data[hover].incomeCents)}</span>
            <span className="text-[var(--color-ink-400)]"> / {fmtKESCompact(data[hover].expenseCents)}</span>
          </div>
        )}
      </div>
      <div className="flex justify-between mt-2 px-1">
        {data.map((d) => <span key={d.label} className="text-[10.5px] text-[var(--color-ink-400)]">{d.label}</span>)}
      </div>
    </div>
  );
}

/* ---------------- Todo list ---------------- */

export interface TodoItem {
  id: number;
  title: string;
  done: boolean;
  dueDate: string | null;
}

export function TodoWidget({ todos }: { todos: TodoItem[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [title, setTitle] = useState("");
  const today = todayISO();

  return (
    <div className="card p-5">
      <div className="text-[13.5px] font-semibold mb-3">To-do</div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) return;
          const t = title;
          setTitle("");
          start(async () => {
            await addTodo(t);
            router.refresh();
          });
        }}
        className="flex gap-2 mb-3"
      >
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Add a task… e.g. File VAT by 20th"
          className="flex-1 rounded-lg border border-[var(--color-ink-200)] bg-white px-3 py-2 text-[13px] outline-none focus:border-[var(--color-accent-500)]"
        />
        <button
          disabled={pending}
          className="rounded-lg bg-[var(--color-accent-500)] hover:bg-[var(--color-accent-600)] text-white text-[13px] font-medium px-3"
        >
          Add
        </button>
      </form>
      <ul className="space-y-1 max-h-56 overflow-y-auto">
        {todos.map((t) => (
          <li key={t.id} className="group flex items-center gap-2.5 rounded-md px-1.5 py-1.5 hover:bg-[var(--color-ink-50)]">
            <input
              type="checkbox"
              checked={t.done}
              onChange={(e) =>
                start(async () => {
                  await toggleTodo(t.id, e.target.checked);
                  router.refresh();
                })
              }
              className="accent-[var(--color-accent-500)] shrink-0"
            />
            <span className={`flex-1 text-[13px] min-w-0 truncate ${t.done ? "line-through text-[var(--color-ink-400)]" : ""}`}>
              {t.title}
            </span>
            {t.dueDate && (
              <span className={`text-[11px] tnum shrink-0 ${!t.done && t.dueDate < today ? "text-[var(--color-bad)]" : "text-[var(--color-ink-400)]"}`}>
                {t.dueDate}
              </span>
            )}
            <Tooltip text="Delete task" className="shrink-0">
              <button
                onClick={() =>
                  start(async () => {
                    await deleteTodo(t.id);
                    router.refresh();
                  })
                }
                className="opacity-0 group-hover:opacity-100 text-[var(--color-ink-200)] hover:text-[var(--color-bad)]"
                aria-label="Delete task"
              >
                ×
              </button>
            </Tooltip>
          </li>
        ))}
        {todos.length === 0 && (
          <li className="text-[12.5px] text-[var(--color-ink-400)] px-1.5 py-3">
            Nothing yet — capture the small stuff before it becomes big stuff.
          </li>
        )}
      </ul>
    </div>
  );
}

/* ---------------- Calendar with events ---------------- */

export interface CalEvent {
  /** Composite string id (e.g. "evt-12", "doc-45") — unique across merged event sources. */
  id: string;
  title: string;
  date: string;
  color: string;
  /** Present for system-derived events (invoice/bill due dates, recurring runs) — makes the entry a link instead of plain text. */
  href?: string;
  /** Only manually-added calendar events are deletable. */
  deletable?: boolean;
  /** The underlying `events` table row id, needed for deleteEvent() — only set for manual events. */
  dbId?: number;
}

export function CalendarWidget({ events }: { events: CalEvent[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const today = todayISO();
  const [cursor, setCursor] = useState(() => today.slice(0, 7)); // YYYY-MM
  const [selected, setSelected] = useState<string>(today);
  const [title, setTitle] = useState("");

  const [year, month] = cursor.split("-").map(Number);
  const grid = useMemo(() => {
    const first = new Date(year, month - 1, 1);
    const lead = (first.getDay() + 6) % 7; // Monday-start
    const daysInMonth = new Date(year, month, 0).getDate();
    const cells: (string | null)[] = Array(lead).fill(null);
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push(`${cursor}-${String(d).padStart(2, "0")}`);
    }
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }, [cursor, year, month]);

  const eventDates = useMemo(() => {
    const m = new Map<string, CalEvent[]>();
    for (const e of events) {
      const list = m.get(e.date) ?? [];
      list.push(e);
      m.set(e.date, list);
    }
    return m;
  }, [events]);

  function moveMonth(delta: number) {
    const d = new Date(year, month - 1 + delta, 1);
    setCursor(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  }

  const monthLabel = new Date(year, month - 1, 1).toLocaleDateString("en-KE", {
    month: "long",
    year: "numeric",
  });
  const selectedEvents = eventDates.get(selected) ?? [];

  return (
    <div className="card p-5 h-full">
      <div className="flex items-center justify-between mb-3">
        <div className="text-[13.5px] font-semibold">Calendar</div>
        <div className="flex items-center gap-1 text-[13px]">
          <Tooltip text="Previous month">
            <button onClick={() => moveMonth(-1)} className="w-7 h-7 rounded-md hover:bg-[var(--color-ink-50)]" aria-label="Previous month">‹</button>
          </Tooltip>
          <span className="min-w-[120px] text-center text-[12.5px] font-medium">{monthLabel}</span>
          <Tooltip text="Next month">
            <button onClick={() => moveMonth(1)} className="w-7 h-7 rounded-md hover:bg-[var(--color-ink-50)]" aria-label="Next month">›</button>
          </Tooltip>
        </div>
      </div>

      <div className="grid grid-cols-7 text-center text-[10.5px] text-[var(--color-ink-400)] font-semibold uppercase tracking-wide mb-1">
        {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => (
          <div key={d}>{d}</div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-1 gap-x-0.5">
        {grid.map((date, i) => {
          if (!date) return <div key={i} />;
          const evs = eventDates.get(date) ?? [];
          const isToday = date === today;
          const isSelected = date === selected;
          return (
            <button
              key={i}
              onClick={() => setSelected(date)}
              className={`flex flex-col items-center gap-0.5 rounded-lg py-1 px-0.5 transition-colors ${
                isSelected ? "bg-[var(--color-accent-500)]/10" : "hover:bg-[var(--color-ink-50)]"
              }`}
            >
              <span
                className={`w-6 h-6 flex items-center justify-center rounded-full text-[12px] tnum ${
                  isSelected
                    ? "bg-[var(--color-accent-500)] text-white font-semibold"
                    : isToday
                    ? "border border-[var(--color-accent-500)] text-[var(--color-accent-700)] font-semibold"
                    : ""
                }`}
              >
                {Number(date.slice(8))}
              </span>
              <span className="flex flex-col items-stretch gap-[1px] w-full">
                {evs.slice(0, 2).map((e) => (
                  <span
                    key={e.id}
                    className="text-[7.5px] leading-[10px] font-semibold truncate px-[3px] rounded-[3px]"
                    style={{ background: `${e.color}1a`, color: e.color }}
                  >
                    {e.title}
                  </span>
                ))}
                {evs.length > 2 && (
                  <span className="text-[7.5px] leading-[10px] text-[var(--color-ink-400)] text-center">+{evs.length - 2}</span>
                )}
              </span>
            </button>
          );
        })}
      </div>

      {/* Selected day */}
      <div className="hairline-t mt-3 pt-3">
        <div className="text-[11.5px] text-[var(--color-ink-400)] mb-1.5">
          {new Date(selected).toLocaleDateString("en-KE", { weekday: "long", day: "numeric", month: "long" })}
        </div>
        <ul className="space-y-1 mb-2">
          {selectedEvents.map((e) => (
            <li key={e.id} className="group flex items-center gap-2 text-[12.5px]">
              <span className="w-2 h-2 rounded-full shrink-0" style={{ background: e.color }} />
              {e.href ? (
                <Link href={e.href} className="flex-1 min-w-0 truncate hover:underline" style={{ color: e.color }}>
                  {e.title}
                </Link>
              ) : (
                <span className="flex-1 min-w-0 truncate">{e.title}</span>
              )}
              {e.deletable && e.dbId != null && (
                <Tooltip text="Delete event">
                  <button
                    onClick={() =>
                      start(async () => {
                        await deleteEvent(e.dbId!);
                        router.refresh();
                      })
                    }
                    className="opacity-0 group-hover:opacity-100 text-[var(--color-ink-200)] hover:text-[var(--color-bad)]"
                    aria-label="Delete event"
                  >
                    ×
                  </button>
                </Tooltip>
              )}
            </li>
          ))}
          {selectedEvents.length === 0 && (
            <li className="text-[12px] text-[var(--color-ink-400)]">No events.</li>
          )}
        </ul>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!title.trim()) return;
            const t = title;
            setTitle("");
            start(async () => {
              await addEvent(t, selected);
              router.refresh();
            });
          }}
          className="flex gap-2"
        >
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={`Add event on ${selected.slice(8)}/${selected.slice(5, 7)}…`}
            className="flex-1 min-w-0 rounded-lg border border-[var(--color-ink-200)] bg-white px-3 py-1.5 text-[12.5px] outline-none focus:border-[var(--color-accent-500)]"
          />
          <button
            disabled={pending}
            className="rounded-lg bg-[var(--color-accent-500)] hover:bg-[var(--color-accent-600)] text-white text-[12.5px] font-medium px-3"
          >
            Add
          </button>
        </form>
      </div>
    </div>
  );
}
