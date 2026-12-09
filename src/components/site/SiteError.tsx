"use client";

import { useEffect } from "react";
import Image from "next/image";
import { siteFontVars } from "./site-fonts";
import s from "./site.module.css";

/** Error screen in the public-site style, for the root and global error
 *  boundaries. Shows Next's digest as a reference: the same id is printed in
 *  the server logs next to the real error. */
export function SiteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  // Let Next's own redirect / not-found signals through so navigation works.
  if (
    error.message?.includes("NEXT_REDIRECT") ||
    error.digest?.includes("NEXT_REDIRECT") ||
    error.digest?.includes("NEXT_NOT_FOUND") ||
    // Kept from the old global error page, which passed this digest through too.
    error.digest?.includes("3567963413")
  ) {
    throw error;
  }
  useEffect(() => {
    console.error("Error boundary caught:", error);
  }, [error]);

  return (
    <div className={`${s.site} ${siteFontVars} ${s.errPage}`}>
      {/* Plain <a>, not <Link>: after an error, a full page load is the safe way home. */}
      <a href="/" className={s.logo} aria-label="Zeno home">
        <Image src="/site/zeno-mark.png" alt="" width={26} height={24} unoptimized />
        Zeno
      </a>
      <main className={s.statusPage}>
        <h1 className={s.pageH1}>
          Something <span className={s.accent}>broke</span> on our side.
        </h1>
        <p className={s.pageLead}>Try again. If it keeps happening, send us the reference below.</p>
        {error.digest && <code className={s.errRef}>Ref: {error.digest}</code>}
        <div className={s.statusCtas}>
          <button type="button" className={s.btn} onClick={() => reset()}>
            Try again
          </button>
          <a className={s.tlink} href="/">
            Go to the homepage
          </a>
        </div>
      </main>
    </div>
  );
}
