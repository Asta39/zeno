"use client";

import { useEffect, useRef } from "react";
import { BG, startHeatField } from "./heat-field";

/**
 * The story's live heat field behind the Home banner: the revenue slide's
 * heat blobs, drawn as a whole 16:9 frame (feathered at the edges) and set
 * right of the words, so shapes, contour bands and colours match the story
 * instead of being stretched into a smear across a wide strip.
 */
export function BannerField() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const field = startHeatField(canvas, matchMedia("(prefers-reduced-motion: reduce)").matches, "element", 0.9, 0.9);
    if (!field) { canvas.style.display = "none"; return; }
    field.set({ ...BG.blobsAmber, w: [1, 0, 0.4, 1.15], p: [0.5, 0.45, 0.2, 0.3] }, false);
    const io = new IntersectionObserver(([e]) => field.pause(!e.isIntersecting));
    io.observe(canvas);
    const onVis = () => field.pause(document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => { io.disconnect(); document.removeEventListener("visibilitychange", onVis); field.stop(); };
  }, []);
  return (
    <>
      {/* a whole story frame, sized off the banner's height and centred on its right side */}
      <div aria-hidden className="absolute left-[62%] top-1/2 aspect-video h-[200%] -translate-x-1/2 -translate-y-1/2 [mask-image:radial-gradient(closest-side,#000_55%,transparent)] max-sm:left-[100%] max-sm:h-[150%]">
        <canvas ref={ref} className="h-full w-full blur-[0.6px]" />
      </div>
      {/* keeps the words on near-black, like the story's split slides */}
      <div aria-hidden className="absolute inset-0 bg-[linear-gradient(90deg,rgba(8,8,6,.85)_0%,rgba(8,8,6,.35)_32%,transparent_50%)] max-sm:bg-[linear-gradient(90deg,rgba(8,8,6,.85)_0%,rgba(8,8,6,.6)_45%,transparent_75%)]" />
      <div aria-hidden className="yib-banner-grain absolute inset-[-50%] opacity-90 mix-blend-overlay" />
      <div aria-hidden className="yib-banner-grain absolute inset-[-50%] opacity-30 mix-blend-screen [background-size:150px]" />
    </>
  );
}
