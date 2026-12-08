"use client";

import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export function SignOutButton() {
  const router = useRouter();

  async function handleSignOut() {
    const supabase = createClient();
    // In the public demo every visitor shares one guest account, so a global
    // sign-out would end everyone's session. Sign out only this browser there.
    const inDemo = document.cookie.split("; ").some((c) => c.startsWith("zeno_demo="));
    await supabase.auth.signOut(inDemo ? { scope: "local" } : undefined);
    router.push("/login");
    router.refresh();
  }

  return (
    <button
      onClick={handleSignOut}
      className="text-[12px] text-[var(--color-ink-400)] hover:text-[var(--color-bad)] transition-colors"
      aria-label="Sign out"
    >
      Sign out
    </button>
  );
}
