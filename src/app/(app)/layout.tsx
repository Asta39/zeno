import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { getUser } from "@/lib/supabase/server";
import { getAccessCached, MODULES } from "@/lib/access";
import { Sidebar } from "@/components/Sidebar";
import { PersistentSidebarProvider } from "@/components/motion/persistent-sidebar-provider";
import { NotificationBell } from "@/components/NotificationBell";
import { GlobalSearch } from "@/components/GlobalSearch";
import { InstallPrompt } from "@/components/InstallPrompt";
import { ImpersonationBanner } from "@/components/ImpersonationBanner";
import { AiAssistantPill } from "@/components/AiAssistantPill";
import { getEntitlements } from "@/lib/billing-server";
import { getDailyBrief } from "@/lib/ai/brief";
import { db, announcements, teamAnnouncements } from "@/db";
import { eq, desc, and } from "drizzle-orm";
import Link from "next/link";
import { TeamAnnouncementBanner } from "@/components/TeamAnnouncementBanner";
import { BannerStack } from "@/components/BannerStack";
import { BlurProvider } from "@/components/BlurContext";
import { BlurToggleSwitch } from "@/components/BlurToggleSwitch";
import { BlurScope } from "@/components/BlurScope";
import { BackButton } from "@/components/BackButton";
import { StaleBuildBanner } from "@/components/StaleBuildBanner";
import { DemoTour } from "@/components/DemoTour";
import { isDemoGuest, demoTourDocs } from "@/lib/demo";
import { DEMO_INVOICE_COOKIE, visitorTourInvoice } from "@/lib/demo-tour";
import { Suspense } from "react";
import { LockedScreen } from "@/components/billing/LockedScreen";
import { getPlatformSettings } from "@/lib/platform-settings";

// Fail a stuck request after 60s instead of Vercel's 300s default, so one
// slow database moment can't pin users on a spinner for five minutes.
export const maxDuration = 60;

const roleLabels: Record<string, string> = {
  admin: "Admin",
  accountant: "Accountant",
  sales: "Sales",
  hr: "HR",
  inventory: "Inventory",
  staff: "Staff",
};

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getUser();
  if (!user) redirect("/login");

  const cookieStore = await cookies();
  const isImpersonating = !!cookieStore.get("impersonated_org_id")?.value;

  if (user.email && !isImpersonating) {
    const { isSuperAdmin } = await import("@/lib/super-admin");
    if (await isSuperAdmin(user.email)) {
      redirect("/admin");
    }
  }

  const access = await getAccessCached();
  // Signed in but neither owner nor staff — needs onboarding
  if (!access || !access.orgRow.name) redirect("/onboarding");

  const ents = await getEntitlements(access.orgRow.id);

  // A trial org that hasn't seen the welcome screen yet (fresh signup —
  // existing pre-trial-system orgs already carry a non-null value here, or
  // are billingStatus "active" so ents.status is never "trial" for them)
  // gets routed there before ever landing on the dashboard.
  if (ents.status === "trial" && !access.orgRow.trialWelcomeSeenAt) {
    redirect("/welcome-trial");
  }

  // Hard lock: trial ran out without the admin activating the org, or the
  // admin explicitly suspended it. Every route is blocked — render a
  // standalone notice instead of the app shell, for every role (not just
  // roles with "settings" permission, since this must never depend on
  // per-user permissions the way a normal page gate would).
  if (ents.status === "locked") {
    const trialEnded = ents.lockReason === "trial_ended";
    const { perStaffMonthlyFeeCents } = await getPlatformSettings();
    return (
      <LockedScreen
        orgName={access.orgRow.name ?? ""}
        trialEnded={trialEnded}
        trialEndsAt={ents.trialEndsAt}
        modulePreference={access.orgRow.modulePreference ?? null}
        memberName={access.memberName}
        phone={access.orgRow.phone ?? ""}
        email={access.orgRow.email || user.email || ""}
        perStaffFeeKes={perStaffMonthlyFeeCents / 100}
      />
    );
  }

  const demoGuest = isDemoGuest(access);
  const tourDocs = demoTourDocs();
  // The tour follows this visitor's own invoice (src/lib/demo-tour.ts).
  const tourInvoice = demoGuest
    ? await visitorTourInvoice(cookieStore.get(DEMO_INVOICE_COOKIE)?.value).catch(() => null)
    : null;
  const planBadgeText = ents.status === "trial" ? `Trial · ${ents.trialDaysLeft}d left` : "Active";
  const [announcement, brief, pinnedTeamAnnouncements] = await Promise.all([
    db.select().from(announcements).where(eq(announcements.active, true)).orderBy(desc(announcements.createdAt)).limit(1).then((r) => r[0]),
    getDailyBrief(access).catch(() => null),
    db
      .select({ id: teamAnnouncements.id, title: teamAnnouncements.title, body: teamAnnouncements.body, color: teamAnnouncements.color })
      .from(teamAnnouncements)
      .where(and(eq(teamAnnouncements.orgId, access.orgId), eq(teamAnnouncements.pinned, true)))
      .orderBy(desc(teamAnnouncements.createdAt)),
  ]);

  return (
    <>
      <BannerStack>
        {announcement && (
          <div className={`no-print h-9 flex items-center justify-center px-4 text-center text-[12.5px] font-medium md:h-auto md:py-2 ${
            announcement.tone === "warn" ? "bg-amber-100 text-amber-900" : "bg-[var(--color-accent-500)] text-white"
          }`}>
            <span className="truncate">{announcement.message}</span>
          </div>
        )}
        <TeamAnnouncementBanner announcements={pinnedTeamAnnouncements} />
        {isImpersonating && <ImpersonationBanner orgName={access.orgRow.name} />}
        {demoGuest && (
          <Suspense fallback={null}>
            <DemoTour quoteId={tourDocs.quoteId} invoiceId={tourInvoice?.id ?? tourDocs.invoiceId} invoiceNumber={tourInvoice?.number ?? null} />
          </Suspense>
        )}
      </BannerStack>
      <PersistentSidebarProvider storageKey="zeno-sidebar-app" className="min-h-screen">
        <InstallPrompt />
        <Sidebar
          orgName={access.orgRow.name}
          orgEmail={user.email}
          logoUrl={access.orgRow.logoUrl}
          perms={MODULES.map((m) => m.key).filter((k) => access.perms.has(k))}
          roleLabel={access.isOwner ? "Owner" : roleLabels[access.role]}
          isAdmin={access.isOwner || access.role === "admin"}
          timeTrackingEnabled={access.orgRow.timeTrackingEnabled}
          topOffsetPx={announcement ? 36 : 0}
          crmEnabled={access.orgRow.crmEnabled}
          accountingEnabled={access.orgRow.accountingEnabled}
          payrollEnabled={access.orgRow.payrollEnabled}
        />
        <BlurProvider>
        <main className="flex-1 min-w-0 flex flex-col h-screen overflow-y-auto">
          <div
            className="md:hidden shrink-0 no-print"
            style={{ height: `calc(var(--mobile-banner-offset, ${announcement ? 36 : 0}px) + 76px)` }}
          />
          <div className="sticky top-[calc(var(--mobile-banner-offset,0px)+76px)] md:top-0 z-30 bg-white/80 backdrop-blur-md border-b border-[var(--color-ink-100)] px-4 py-3 md:py-0 md:px-8 md:h-14 flex items-center justify-between no-print gap-4">
            <div className="flex-1 hidden md:flex items-center gap-2 max-w-[190px]">
              <BackButton />
              {!demoGuest && <Link
                href="/settings/billing"
                className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-full transition-colors ${
                  ents.status === "trial"
                    ? "bg-amber-50 text-amber-700 hover:bg-amber-100"
                    : "bg-[var(--color-accent-100)] text-[var(--color-accent-700)] hover:bg-[var(--color-accent-200)]"
                }`}
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={ents.status === "trial" ? "M12 8v4m0 4h.01M10.29 3.86l-7.12 12.3A2 2 0 004.88 19h14.24a2 2 0 001.71-2.84l-7.12-12.3a2 2 0 00-3.42 0z" : "M5 13l4 4L19 7"} /></svg>
                {planBadgeText}
              </Link>}
            </div>
            <div className="flex-1 flex items-center gap-2 max-w-md mx-auto md:hidden">
              <BackButton />
              <div className="flex-1 min-w-0">
                <GlobalSearch />
              </div>
              <BlurToggleSwitch />
              <NotificationBell orgId={access.orgId} memberId={access.memberId} variant="inline" />
            </div>
            <div className="hidden md:block flex-1 max-w-md mx-auto">
              <GlobalSearch />
            </div>
            <div className="flex-1 hidden md:flex items-center justify-end gap-3 max-w-[240px]">
              <BlurToggleSwitch withLabel />
              <NotificationBell orgId={access.orgId} memberId={access.memberId} variant="inline" />
            </div>
          </div>
          <div className="px-4 py-6 md:px-8 md:py-7 max-w-[1200px] w-full mx-auto flex-1 flex flex-col">
            <BlurScope>{children}</BlurScope>
          </div>
        </main>
        </BlurProvider>
      </PersistentSidebarProvider>
      <StaleBuildBanner />
      {!demoGuest && <AiAssistantPill initialBriefCount={brief?.count ?? 0} />}
    </>
  );
}
