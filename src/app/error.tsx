"use client";

import { SiteError } from "@/components/site/SiteError";

/** Catches errors in public pages and in route layouts (e.g. the admin or app
 *  layout) before they fall through to the global error page. */
export default function RootError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return <SiteError {...props} />;
}
