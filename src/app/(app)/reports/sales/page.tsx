import { AppIcon, type AppIconName } from "@/components/AppIcon";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/ui";
import { salesDashboardStats } from "@/lib/reports";
import { SalesDashboardCharts } from "./SalesDashboardCharts";
import { withOrg } from "@/lib/org";

export const dynamic = "force-dynamic";

const reportCards = [
  { href: "/reports/sales/invoices", title: "Invoices Report", desc: "Detailed view of all generated invoices.", icon: "file" },
  { href: "/reports/sales/items", title: "Items Report", desc: "Sales grouped by items/services sold.", icon: "package" },
  { href: "/reports/sales/payments", title: "Payments Received", desc: "All payments recorded against sales.", icon: "dollar" },
  { href: "/reports/sales/credit-notes", title: "Credit Notes Report", desc: "History of credit notes issued.", icon: "activity" },
  { href: "/reports/sales/estimates", title: "Estimates Report", desc: "Summary of estimates and quotes.", icon: "file-pen" },
  { href: "/reports/sales/customers", title: "Customers Report", desc: "Sales performance grouped by customer.", icon: "users" },
  { href: "/reports/sales/customer-groups", title: "Customer Groups Report", desc: "Sales split by customer segment.", icon: "puzzle" },
  { href: "/reports/sales/item-groups", title: "Item Groups Report", desc: "Sales split by item category.", icon: "tag" },
  { href: "/reports/sales/profitability", title: "Customer Profitability", desc: "Revenue less tagged costs, ranked by margin.", icon: "trending-up" },
];

export default async function SalesDashboard() {
  const today = new Date().toISOString().slice(0, 10);
  const stats = await withOrg(() => salesDashboardStats(today));

  return (
    <div className="pb-10 pt-2">
      <div className="flex items-center gap-4 mb-6">
        <Link href="/reports" className="btn-secondary px-3 py-1.5 text-xs text-[var(--color-ink-600)]">
          &larr; Back to Reports
        </Link>
      </div>

      <PageHeader title="Sales Overview" subtitle="High-level charts and detailed sales reports" />

      <SalesDashboardCharts stats={stats} />

      {/* Report Links Grid */}
      <div className="mb-6">
        <h2 className="text-[13px] font-medium text-[var(--color-ink-500)] mb-3">Detailed reports</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {reportCards.map((report) => (
            <Link key={report.href} href={report.href} className="card p-4 transition-all hover:-translate-y-0.5 group flex items-center">
              <div className="flex items-start gap-3.5 flex-1 min-w-0">
                <AppIcon name={report.icon as AppIconName} size={40} />
                <div>
                  <h3 className="text-[14px] font-semibold text-[var(--color-ink-900)] mb-1 group-hover:text-[var(--color-accent)] transition-colors">
                    {report.title}
                  </h3>
                  <p className="text-[12.5px] text-[var(--color-ink-500)]">
                    {report.desc}
                  </p>
                </div>
              </div>
              <ChevronRight size={16} className="ml-2 shrink-0 text-[var(--color-ink-300)] group-hover:text-[var(--color-ink-500)] transition-colors" />
            </Link>
          ))}
        </div>
      </div>
      
    </div>
  );
}
