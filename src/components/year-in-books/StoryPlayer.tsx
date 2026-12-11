"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { BG, startHeatField } from "./heat-field";
import type { BigNumber, Rich, Slide, Story } from "./types";
import "./year-in-books.css";
import { renderShareCard } from "./share-card";

/** **bold** → <b>. */
function R({ t }: { t: Rich }) {
  return (
    <>
      {t.split("**").map((part, k) => (k % 2 ? <b key={k}>{part}</b> : <Fragment key={k}>{part}</Fragment>))}
    </>
  );
}

function CountUp({ n, active, reduce }: { n: BigNumber; active: boolean; reduce: boolean }) {
  const [shown, setShown] = useState(0);
  const hasValue = "value" in n;
  const target = hasValue ? n.value : 0;
  useEffect(() => {
    if (!hasValue) return;
    if (!active || reduce) { setShown(target); return; }
    let raf = 0;
    const t0 = performance.now() + 450, dur = 1300;
    setShown(0);
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - t0) / dur));
      setShown(target * (1 - Math.pow(1 - t, 4)));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active, reduce, target, hasValue]);
  if (!hasValue) return <>{n.text}</>;
  const v = n.group ? Math.round(shown).toLocaleString("en-KE") : shown.toFixed(n.decimals ?? 0);
  return <>{n.prefix}<span className="yib-num">{v}</span>{n.suffix}</>;
}

const isSplit = (s: Slide) =>
  s.type === "list" || s.type === "pct" || s.type === "reveal" || (s.type === "big" && s.split !== false);

const d = (k: number) => ({ "--d": k } as React.CSSProperties);

export function StoryPlayer({ story }: { story: Story }) {
  const { slides } = story;
  const [i, setI] = useState(0);
  const [ci, setCi] = useState(0);
  const [hide, setHide] = useState(true);
  const [opened, setOpened] = useState(false);
  const [reduce, setReduce] = useState(false);
  const [sharing, setSharing] = useState<null | "download" | "share">(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fieldRef = useRef<ReturnType<typeof startHeatField>>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const iRef = useRef(0);
  iRef.current = i;
  const last = slides.length - 1;
  const cards = story.share.cards;

  const go = useCallback((n: number) => setI(Math.max(0, Math.min(slides.length - 1, n))), [slides.length]);

  // Background.
  useEffect(() => {
    const r = matchMedia("(prefers-reduced-motion: reduce)").matches;
    setReduce(r);
    if (!canvasRef.current) return;
    fieldRef.current = startHeatField(canvasRef.current, r);
    if (!fieldRef.current) rootRef.current?.classList.add("nogl");
    return () => fieldRef.current?.stop();
  }, []);

  useEffect(() => {
    const s = slides[i];
    const bg = BG[s.bg];
    fieldRef.current?.set(bg, isSplit(s));
    rootRef.current?.style.setProperty("--tc", bg.tc);
    setOpened(false);
    if (s.type === "reveal") {
      const t = setTimeout(() => setOpened(true), 2600);
      return () => clearTimeout(t);
    }
    if (s.type === "share") setCi(0);
  }, [i, slides]);

  // Keyboard, wheel and swipe.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const cur = iRef.current;
      if (slides[cur].type === "share" && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
        setCi((c) => Math.max(0, Math.min(cards.length - 1, c + (e.key === "ArrowRight" ? 1 : -1))));
        return;
      }
      if (slides[cur].type === "reveal" && e.key === "Enter") { setOpened(true); return; }
      if (["ArrowDown", "ArrowRight", "PageDown", " "].includes(e.key)) { e.preventDefault(); go(cur + 1); }
      if (["ArrowUp", "ArrowLeft", "PageUp"].includes(e.key)) { e.preventDefault(); go(cur - 1); }
    };
    let lock = 0, acc = 0;
    const onWheel = (e: WheelEvent) => {
      const now = performance.now();
      if (now < lock) return;
      acc += e.deltaY;
      if (Math.abs(acc) > 60) { go(iRef.current + Math.sign(acc)); acc = 0; lock = now + 900; }
    };
    let ts: [number, number, EventTarget | null] | null = null;
    const onStart = (e: TouchEvent) => { ts = [e.touches[0].clientX, e.touches[0].clientY, e.target]; };
    const onEnd = (e: TouchEvent) => {
      if (!ts) return;
      const dx = e.changedTouches[0].clientX - ts[0], dy = e.changedTouches[0].clientY - ts[1];
      const horiz = Math.abs(dx) > Math.abs(dy);
      const inCarousel = ts[2] instanceof Element && ts[2].closest(".yib-car");
      if (horiz && Math.abs(dx) > 50) {
        if (inCarousel) setCi((c) => Math.max(0, Math.min(cards.length - 1, c + (dx < 0 ? 1 : -1))));
        else go(iRef.current + (dx < 0 ? 1 : -1));
      } else if (!horiz && Math.abs(dy) > 50) go(iRef.current + (dy < 0 ? 1 : -1));
      ts = null;
    };
    addEventListener("keydown", onKey);
    addEventListener("wheel", onWheel, { passive: true });
    addEventListener("touchstart", onStart, { passive: true });
    addEventListener("touchend", onEnd);
    return () => {
      removeEventListener("keydown", onKey);
      removeEventListener("wheel", onWheel);
      removeEventListener("touchstart", onStart);
      removeEventListener("touchend", onEnd);
    };
  }, [go, slides, cards.length]);

  // Share carousel position.
  const lay = useCallback(() => {
    const track = trackRef.current;
    if (!track || !track.children.length) return;
    const w = (track.children[0] as HTMLElement).getBoundingClientRect().width + 22;
    const car = track.parentElement!.getBoundingClientRect().width;
    track.style.transform = `translateX(${car / 2 - w / 2 - ci * w + 11}px)`;
  }, [ci]);
  useLayoutEffect(() => { lay(); }, [lay, i]);
  useEffect(() => { addEventListener("resize", lay); return () => removeEventListener("resize", lay); }, [lay]);

  const cardHref = (k: number) => `${story.share.cardUrl}&card=${k}&hide=${hide ? 1 : 0}`;
  /** The card as a PNG: drawn here from the live field; the server's plainer version if WebGL is missing. */
  async function cardBlob(): Promise<Blob> {
    const drawn = await renderShareCard({
      card: cards[ci], index: ci, kicker: story.pill[0], footer: story.pill[1], hide, size: "story",
    }).catch(() => null);
    return drawn ?? (await fetch(cardHref(ci)).then((r) => r.blob()));
  }
  const fileName = () => `year-in-books-${ci + 1}.png`;
  function save(blob: Blob) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = fileName();
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  async function download() {
    setSharing("download");
    try { save(await cardBlob()); } finally { setSharing(null); }
  }
  async function share() {
    setSharing("share");
    try {
      const blob = await cardBlob();
      const file = new File([blob], fileName(), { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: story.share.kicker });
      else save(blob);
    } catch {
      // Cancelled share sheet: nothing to do.
    } finally {
      setSharing(null);
    }
  }

  return (
    <div className="yib" ref={rootRef}>
      <canvas className="yib-bg" ref={canvasRef} aria-hidden />
      <div className={`yib-shade ${isSplit(slides[i]) ? "on" : ""}`} aria-hidden />
      <div className="yib-grain" aria-hidden />
      <div className="yib-grain two" aria-hidden />

      <div className="yib-top">
        <button className="yib-round" onClick={() => go(i - 1)} disabled={i === 0} aria-label="Previous">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5M11 18l-6-6 6-6" /></svg>
        </button>
        <div className="yib-np"><span className="yib-eq"><i /><i /><i /></span>{story.pill[0]} <span>· {story.pill[1]}</span></div>
        <Link className="yib-round" href={story.backHref} aria-label="Close">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </Link>
      </div>

      {slides.map((s, k) => {
        const on = k === i;
        const cls = `yib-slide ${isSplit(s) ? "split" : ""} ${on ? "on" : ""} ${k < i ? "past" : ""} ${s.type === "reveal" && opened ? "opened" : ""}`;
        return (
          <section key={k} className={cls} aria-hidden={!on}>
            {s.type === "intro" && (
              <div className="yib-copy" style={{ maxWidth: "min(64vw, 560px)" }}>
                <p className="yib-p a" style={{ ...d(0), margin: "0 0 1.6vh" }}>{s.kicker}</p>
                <h1 className="yib-h a" style={d(1)}>{s.title}</h1>
                <p className="yib-p a" style={d(3)}><R t={s.body} /></p>
              </div>
            )}
            {s.type === "words" && (
              <div className="yib-copy">
                <h2 className="yib-h a" style={d(0)}>{s.title}</h2>
                {s.body && <p className="yib-p a" style={d(2)}><R t={s.body} /></p>}
              </div>
            )}
            {s.type === "big" && (
              <div className="yib-copy">
                {s.kick && <p className="yib-kick a" style={d(0)}>{s.kick}</p>}
                <div className="yib-big a" style={d(1)}><CountUp n={s.big} active={on} reduce={reduce} /></div>
                {s.after && <p className="yib-kick a" style={d(2)}>{s.after}</p>}
                {s.bars && (
                  <div className="yib-bars a" style={d(2)} aria-label={s.bars.label} role="img">
                    {s.bars.labels.map((l, b) => (
                      <span key={b} className={b === s.bars!.peak ? "peak" : ""} style={{ "--v": s.bars!.values[b] } as React.CSSProperties}><i />{l}</span>
                    ))}
                  </div>
                )}
                {s.chips && <p className="yib-chips a" style={d(2)}>{s.chips.map((c, b) => <span key={b}><R t={c} /></span>)}</p>}
                {s.counts && (
                  <ol className="yib-pct counts">
                    {s.counts.map((r, b) => <li key={b} style={d(3 + b)}><b>{r.value}</b><span>{r.label}</span></li>)}
                  </ol>
                )}
                {s.body && <p className="yib-p a" style={d(3)}><R t={s.body} /></p>}
              </div>
            )}
            {s.type === "list" && (
              <div className="yib-copy">
                <h2 className="yib-h a" style={d(0)}>{s.title}</h2>
                <ol className="yib-list">
                  {s.rows.map((r, b) => (
                    <li key={b} className="a" style={d(b + 1)}>
                      <b>{b + 1}</b>
                      <i className="yib-cv" style={{ "--c1": r.tile.c1, "--c2": r.tile.c2 } as React.CSSProperties}>{r.tile.initials}</i>
                      <span>{r.name}<em>{r.detail}</em></span>
                      {r.right ? <strong>{r.right}</strong> : <strong />}
                    </li>
                  ))}
                </ol>
              </div>
            )}
            {s.type === "pct" && (
              <div className="yib-copy">
                <p className="yib-kick a" style={d(0)}>{s.kick}</p>
                <ol className="yib-pct">
                  {s.rows.map((r, b) => <li key={b} style={d(b + 1)}><b>{r.value}</b><span>{r.label}</span></li>)}
                </ol>
              </div>
            )}
            {s.type === "reveal" && (
              <div className="yib-copy">
                <div className="a" style={d(0)}><p className="yib-kick">{s.kick}</p></div>
                <div className="a" style={d(1)}>
                  <div className="yib-big type yib-reveal" role="button" tabIndex={on ? 0 : -1} aria-label={opened ? s.answer : "Reveal"}
                    onClick={(e) => { e.stopPropagation(); setOpened(true); }}>
                    {s.answer}
                  </div>
                </div>
                <div className="a" style={d(2)}>
                  <p className="yib-p hint">Tap to reveal</p>
                  <p className="yib-p why"><R t={s.body} /></p>
                </div>
              </div>
            )}
            {s.type === "share" && (
              <>
                <h2 className="yib-h a" style={d(0)}>{story.share.kicker}</h2>
                <div className="yib-car a" style={d(1)}>
                  <div className="yib-track" ref={trackRef}>
                    {cards.map((c, b) => (
                      <div key={b} className={`yib-sc ${b === ci ? "cur" : ""}`} style={{ "--g": c.gradient } as React.CSSProperties} onClick={() => setCi(b)}>
                        <div className="k">{story.pill[0]}</div>
                        <div className="t">{c.title[0]}<br />{c.title[1]}</div>
                        {c.feature && <div className="t feature">{c.feature}</div>}
                        <ul style={c.feature ? { marginTop: 12 } : undefined}>
                          {c.rows.map((r, x) => (
                            <li key={x}>{r.label} <b>{hide && r.hidden ? r.hidden : r.value}</b></li>
                          ))}
                        </ul>
                        <div className="ft"><i>Z</i>ZENOBOOKS.CO.KE</div>
                      </div>
                    ))}
                  </div>
                  <div className="yib-dots">
                    {cards.map((_, b) => <i key={b} className={b === ci ? "cur" : ""} onClick={() => setCi(b)} />)}
                  </div>
                </div>
                <div className="a" style={d(2)}>
                  <div className="yib-shareRow">
                    <button className="yib-pill d" onClick={download} disabled={!!sharing}>{sharing === "download" ? "Preparing…" : "Download"}</button>
                    <button className="yib-pill w" onClick={share} disabled={!!sharing}>{sharing === "share" ? "Preparing…" : "Share this story"}</button>
                  </div>
                  {story.share.hideToggle && (
                    <button className={`yib-hideamt ${hide ? "on" : ""}`} onClick={() => setHide((h) => !h)} aria-pressed={hide}>
                      <span className="sw" />Hide amounts when sharing
                    </button>
                  )}
                  {story.share.note && <p className="yib-safe">{story.share.note}</p>}
                </div>
              </>
            )}
          </section>
        );
      })}

      <div className="yib-next">
        <span>{i === last ? "Again" : "Next"}</span>
        <button className="yib-round" onClick={() => go(i === last ? 0 : i + 1)} aria-label={i === last ? "Start again" : "Next"}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d={i === last ? "M4 12a8 8 0 1 0 2.5-5.8M4 4v4h4" : "M12 5v14M18 13l-6 6-6-6"} />
          </svg>
        </button>
      </div>
      <div className="yib-progress"><i style={{ width: `${((i + 1) / slides.length) * 100}%` }} /></div>
      <div className="yib-keys">↑ ↓ or scroll to move</div>
    </div>
  );
}
