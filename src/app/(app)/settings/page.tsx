import { getOrg } from "@/lib/org";
import { requirePerm } from "@/lib/guard";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/supabase/server";
import { db, org, paymentGateways } from "@/db";
import { eq, and } from "drizzle-orm";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { AppIcon, type AppIconName } from "@/components/AppIcon";

const SETTINGS_LINKS: { href: string; title: string; desc: string; icon: AppIconName }[] = [
  { href: "/settings/billing", title: "Plan & billing", desc: "Your Zeno plan, limits and upgrades", icon: "card" },
  { href: "/settings/payments", title: "Payment gateways", desc: "M-Pesa Daraja and Kopo Kopo", icon: "wallet" },
  { href: "/settings/sms", title: "SMS receipts", desc: "Text a receipt link after each payment", icon: "chat" },
  { href: "/settings/portal", title: "Customer portal", desc: "QR code for customers' receipts", icon: "lock" },
  { href: "/settings/knowledge-base", title: "Knowledge base", desc: "Articles for your client portal", icon: "book" },
];
import { PageHeader } from "@/components/ui";
import { OrgProfileForm } from "@/components/OrgProfileForm";
import { SettingsNav } from "./SettingsNav";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  await requirePerm("settings");
  const o = await getOrg();
  const user = await getUser();
  if (!user) redirect("/login");


  if (!o) redirect("/onboarding");

  const connectedGateways = await db
    .select({ gatewayId: paymentGateways.gatewayId })
    .from(paymentGateways)
    .where(and(eq(paymentGateways.orgId, o.id), eq(paymentGateways.enabled, true)));
  const GATEWAY_NAMES: Record<string, string> = { mpesa_daraja: "M-Pesa Daraja", kopokopo: "Kopo Kopo" };
  const gatewayOptions = connectedGateways.map((g) => ({ id: g.gatewayId, name: GATEWAY_NAMES[g.gatewayId] || g.gatewayId }));

  return (
    <>
      <PageHeader
        title="Settings"
        subtitle="Your business profile, documents and how Zeno works for you."
      />

      {/* Other settings pages: first thing you see, one tap away. */}
      <nav aria-label="Other settings" className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3 mb-8">
        {SETTINGS_LINKS.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            className="card group flex flex-col gap-3 p-4 transition-transform hover:-translate-y-0.5 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent-500)]"
          >
            <div className="flex items-center justify-between">
              <AppIcon name={l.icon} size={34} />
              <ChevronRight aria-hidden size={16} className="text-[var(--color-ink-300)] transition-all group-hover:translate-x-0.5 group-hover:text-[var(--color-ink-600)]" />
            </div>
            <span>
              <span className="block text-[13.5px] text-[var(--color-ink-900)]">{l.title}</span>
              <span className="block text-[11.5px] leading-snug text-[var(--color-ink-500)] mt-0.5">{l.desc}</span>
            </span>
          </Link>
        ))}
      </nav>

      <div className="grid grid-cols-1 lg:grid-cols-[220px_minmax(0,1fr)] gap-6 items-start">
        <aside className="hidden lg:block sticky top-20 space-y-4">
          <SettingsNav />
          <div className="card p-4 text-[11.5px] leading-relaxed text-[var(--color-ink-500)]">
            <div className="flex items-center gap-2 mb-2 text-[12.5px] text-[var(--color-ink-900)]">
              <AppIcon name="flag" size={20} />
              Kenya defaults
            </div>
            <p>VAT 16%, 0% and exempt, set per line.</p>
            <p className="mt-1">Customer WHT is tracked as a KRA receivable.</p>
            <p className="mt-1">File VAT on iTax by the 20th. Prep lives under Reports.</p>
          </div>
        </aside>
        <div className="min-w-0 max-w-3xl">
      <OrgProfileForm
        initial={{
          name: o.name,
          kraPin: o.kraPin,
          vatRegistered: o.vatRegistered,
          address: o.address,
          phone: o.phone,
          email: o.email,
          website: o.website,
          invoicePrefix: o.invoicePrefix,
          invoiceTemplate: o.invoiceTemplate,
          quoteTemplate: o.quoteTemplate,
          logoUrl: o.logoUrl,
          brandColor: o.brandColor,
          customDocumentColumnName: o.customDocumentColumnName,
          documentFooterText: o.documentFooterText,
          paymentInfoText: o.paymentInfoText,
          termsText: o.termsText,
          dataSegregation: o.dataSegregation,
          requireBillApproval: o.requireBillApproval,
          accountantApprovalLimitCents: o.accountantApprovalLimitCents,
          approvalRequestPhone: o.approvalRequestPhone,
          accountantNotifyPhone: o.accountantNotifyPhone,
          restrictIssuedInvoiceEdit: o.restrictIssuedInvoiceEdit,
          issuedInvoiceEditRoles: o.issuedInvoiceEditRoles,
          expenseClaimPayoutLimitCents: o.expenseClaimPayoutLimitCents,
          expenseClaimPayoutGatewayId: o.expenseClaimPayoutGatewayId,
          billPayoutGatewayId: o.billPayoutGatewayId,
          timeTrackingEnabled: o.timeTrackingEnabled,
          itemGroupsEnabled: o.itemGroupsEnabled,
          customerGroupsEnabled: o.customerGroupsEnabled,
          bomEnabled: o.bomEnabled,
          blockInsufficientStock: o.blockInsufficientStock,
          nextInvoiceNo: o.nextInvoiceNo,
          nextQuoteNo: o.nextQuoteNo,
          userId: o.userId,
        }}
        gatewayOptions={gatewayOptions}
      />
        </div>
      </div>
    </>
  );
}
