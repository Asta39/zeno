import Image from "next/image";
import Link from "next/link";
import { DEMO, TRIAL } from "./SiteShell";
import s from "./site.module.css";

/** Building blocks shared by the homepage and the module pages. */

export function Ctas({ night = false }: { night?: boolean }) {
  return (
    <div className={s.ctas}>
      <Link className={s.btn} href={DEMO} prefetch={false}>
        See it live
      </Link>
      <Link className={night ? `${s.tlink} ${s.tlinkNight}` : s.tlink} href={TRIAL}>
        Start 30-day free trial ›
      </Link>
    </div>
  );
}

type Device = { src: string; alt: string; kind: "mac" | "phone" };

/** priority: the hero's LCP image (preloaded, fetched first). eager: above the
 *  fold but not the LCP, so it loads now without competing with it. */
export function DeviceShot({
  src,
  alt,
  kind,
  priority = false,
  eager = false,
  sizes,
}: Device & { priority?: boolean; eager?: boolean; sizes?: string }) {
  const dims = kind === "mac" ? { width: 1800, height: 1630 } : { width: 900, height: 1778 };
  return (
    <Image
      className={kind === "mac" ? s.mac : s.phone}
      src={src}
      alt={alt}
      {...dims}
      priority={priority}
      fetchPriority={priority ? "high" : undefined}
      loading={priority || eager ? "eager" : undefined}
      sizes={sizes ?? (kind === "mac" ? "(min-width: 1024px) 640px, 92vw" : "(min-width: 1024px) 260px, 40vw")}
    />
  );
}

export function Feature({
  id,
  eyebrow,
  title,
  body,
  checks,
  flip = false,
  tinted = false,
  visual,
}: {
  id?: string;
  eyebrow: string;
  title: React.ReactNode;
  body: React.ReactNode;
  checks: [string, React.ReactNode][];
  flip?: boolean;
  tinted?: boolean;
  visual: React.ReactNode;
}) {
  return (
    <section id={id} className={`${s.feat} ${flip ? s.flip : ""} ${tinted ? s.tinted : ""}`}>
      <div className={s.featGrid}>
        <div className={s.featText} data-reveal>
          <p className={s.eyebrow}>{eyebrow}</p>
          <h2 className={s.h2}>{title}</h2>
          <p className={s.body}>{body}</p>
          <ul className={s.checks}>
            {checks.map(([b, rest]) => (
              <li key={b}>
                <span>
                  <b>{b}</b> {rest}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className={s.featVisual} data-reveal>
          {visual}
        </div>
      </div>
    </section>
  );
}

/** Top of a module page: eyebrow, headline, lead, the two actions and a
 *  MacBook below. */
export function PageHero({
  eyebrow,
  title,
  lead,
  shot,
  alt,
}: {
  eyebrow: string;
  title: React.ReactNode;
  lead: string;
  shot: string;
  alt: string;
}) {
  return (
    <section className={`${s.pageHead} ${s.wrap}`}>
      <p className={s.eyebrow}>{eyebrow}</p>
      <h1 className={s.pageH1}>{title}</h1>
      <p className={s.pageLead}>{lead}</p>
      <Ctas />
      <div className={s.modStage}>
        <DeviceShot kind="mac" src={shot} alt={alt} priority sizes="(min-width: 1180px) 1000px, 92vw" />
      </div>
    </section>
  );
}

/** "Also in …": a numbered index of the smaller features. */
export function AlsoGrid({ title, note, items }: { title: string; note?: string; items: [string, string][] }) {
  return (
    <section className={`${s.sec} ${s.secWhite}`}>
      <div className={s.wrap}>
        <div className={s.alsoHead} data-reveal>
          <h2 className={s.h2}>{title}</h2>
          {note && <p>{note}</p>}
        </div>
        <ol className={s.also}>
          {items.map(([t, d], i) => (
            <li key={t} className={s.alsoRow} data-reveal>
              <span className={`${s.alsoNum} ${s.num}`} aria-hidden>
                {String(i + 1).padStart(2, "0")}
              </span>
              <div>
                <h3>{t}</h3>
                <p>{d}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** Closing band on every module page. */
export function PageEnd({ title }: { title: React.ReactNode }) {
  return (
    <section className={s.final}>
      <div className={s.wrap} data-reveal>
        <h2 className={s.finalH}>{title}</h2>
        <p className={s.finalP}>
          Open a real company’s books, or see <Link className={s.inline} href="/pricing">pricing</Link>.
        </p>
        <Ctas />
      </div>
    </section>
  );
}
