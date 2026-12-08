"use client";

import { ReportChart } from "@/components/ReportCharts";

type Stats = {
  incomeTrend: { label: string; incomeCents: number }[];
  paymentModes: { mode: string; amountCents: number }[];
  topCustomers: { name: string; amountCents: number }[];
};

export function SalesDashboardCharts({ stats }: { stats: Stats }) {
  const income = stats.incomeTrend.map((t) => ({ name: t.label, value: t.incomeCents / 100 }));
  const modes = stats.paymentModes.map((p) => ({
    name: p.mode.charAt(0).toUpperCase() + p.mode.slice(1).replace("_", " "),
    value: p.amountCents / 100,
  }));
  const customers = stats.topCustomers.map((c) => ({ name: c.name, value: c.amountCents / 100 }));

  return (
    <div className="mb-8 grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div className="lg:col-span-3">
        <ReportChart title="Income, last 6 months" kind="line" data={income} height={280} />
      </div>
      <ReportChart title="How customers paid this year" kind="pie" data={modes} />
      <div className="lg:col-span-2">
        <ReportChart title="Top customers this year" kind="bar" data={customers} />
      </div>
    </div>
  );
}
