"use client";

import { SiteError } from "@/components/site/SiteError";

/** Last resort: the root layout itself failed, so this renders its own
 *  <html>. Same screen as the root error boundary. */
export default function GlobalError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0 }}>
        <SiteError {...props} />
      </body>
    </html>
  );
}
