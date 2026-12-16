"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { sendSmsBatchAction } from "@/lib/sms-campaign-actions";
import { primaryBtn, quietBtn } from "../social/styles";

export type SmsCounts = { sent: number; failed: number; unknown: number; pending: number; sending: number };

/** How long to wait when another tab (or a cut-off batch) holds rows in `sending`. */
const WAIT_MS = 3000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const n = (x: number) => x.toLocaleString("en-KE");

/**
 * Drives a campaign that's sending: calls `sendSmsBatchAction` batch after
 * batch while it stays "sending", showing progress as it goes. Each call
 * claims its own rows on the server, so a second tab running this too never
 * texts anyone twice; when this tab gets nothing (`claimed` 0) while rows are
 * still `sending` elsewhere, it waits and asks again.
 */
export function SendProgress({ id, total, initial, autoRun }: { id: number; total: number; initial: SmsCounts; autoRun: boolean }) {
  const router = useRouter();
  const [c, setC] = useState(initial);
  const [running, setRunning] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [finished, setFinished] = useState<string | null>(null);
  const runningRef = useRef(false);
  const stopRef = useRef(false);

  const loop = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    stopRef.current = false;
    setRunning(true); setError(null);
    try {
      while (!stopRef.current) {
        const r = await sendSmsBatchAction(id);
        if (r.error !== undefined) { setError(r.error); break; }
        setC({ sent: r.sent, failed: r.failed, unknown: r.unknown, pending: r.pending, sending: r.sending });
        if (r.status !== "sending") { setFinished(r.status); router.refresh(); break; }
        // Nothing claimed: another tab is mid-batch (or a batch was cut off
        // and becomes "unknown" after 5 minutes). Wait, then ask again.
        if (r.claimed === 0) { setWaiting(true); await sleep(WAIT_MS); continue; }
        setWaiting(false);
      }
    } catch {
      setError("Lost the connection. Nothing was sent twice; press Resume sending to carry on.");
    } finally {
      runningRef.current = false;
      setRunning(false); setWaiting(false);
    }
  }, [id, router]);

  useEffect(() => { if (autoRun) loop(); }, [autoRun, loop]);
  // Stop asking for batches once this view goes away. (Cleared again on
  // mount, so Strict Mode's mount-unmount-mount doesn't stop a running loop.)
  useEffect(() => {
    stopRef.current = false;
    return () => { stopRef.current = true; };
  }, []);
  // Closing the tab mid-send is safe (the rest waits for Resume), but warn anyway.
  useEffect(() => {
    if (!running) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [running]);

  const all = Math.max(total, c.sent + c.failed + c.unknown + c.pending + c.sending);
  const done = c.sent + c.failed + c.unknown;
  const pct = all ? Math.round((done / all) * 100) : 0;

  return (
    <div className="card p-5 max-w-2xl">
      <div className="flex items-baseline justify-between gap-3">
        <div className="text-[15px] font-semibold tnum">Sent {n(c.sent)} of {n(all)}</div>
        <div className="text-[12px] text-[var(--color-ink-500)] tnum">{pct}%</div>
      </div>
      <div className="mt-3 h-2 rounded-full bg-[var(--color-ink-100)] overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={all} aria-valuenow={done}>
        <div className="h-full bg-[var(--color-accent-500)] transition-[width] duration-500" style={{ width: `${pct}%` }} />
      </div>
      <dl className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-[12.5px]">
        <div><dt className="text-[var(--color-ink-500)]">Sent</dt><dd className="tnum font-medium">{n(c.sent)}</dd></div>
        <div><dt className="text-[var(--color-ink-500)]">Failed</dt><dd className={`tnum font-medium ${c.failed ? "text-[var(--color-bad)]" : ""}`}>{n(c.failed)}</dd></div>
        <div><dt className="text-[var(--color-ink-500)]">Unknown</dt><dd className={`tnum font-medium ${c.unknown ? "text-[var(--color-warn)]" : ""}`}>{n(c.unknown)}</dd></div>
        <div><dt className="text-[var(--color-ink-500)]">Still to send</dt><dd className="tnum font-medium">{n(c.pending + c.sending)}</dd></div>
      </dl>
      {c.unknown > 0 && <p className="mt-3 text-[12px] text-[var(--color-ink-500)]">Unknown: the SMS provider didn&apos;t answer, so these may have been delivered. They&apos;re not retried, so nobody gets the text twice.</p>}
      {waiting && <p className="mt-3 text-[12px] text-[var(--color-ink-500)]">Another batch is still going out (another tab, or one that was cut off). Waiting for it…</p>}
      {error && <p className="mt-3 text-[12.5px] text-[var(--color-bad)]">{error}</p>}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {running ? (
          <>
            <span className="text-[12.5px] text-[var(--color-ink-600)]">Sending in batches of 20. Keep this tab open.</span>
            <button type="button" className={quietBtn + " ml-auto"} onClick={() => { stopRef.current = true; }}>Pause</button>
          </>
        ) : finished ? (
          <span className="text-[12.5px] text-[var(--color-good)]">{finished === "failed" ? "Finished, but nothing was delivered." : "All sent."}</span>
        ) : (
          <>
            <button type="button" className={primaryBtn} onClick={loop}>Resume sending</button>
            <span className="text-[12px] text-[var(--color-ink-500)]">
              {n(c.pending + c.sending)} {c.pending + c.sending === 1 ? "person is" : "people are"} still waiting. Nobody already texted is texted again.
            </span>
          </>
        )}
      </div>
    </div>
  );
}
