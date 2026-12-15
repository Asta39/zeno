import { PageHeader } from "@/components/ui";
import { marketingAccess } from "../../shared";
import { EmailNav } from "../shared";
import { DomainForm, DomainCheck } from "../EmailForms";

export const dynamic = "force-dynamic";

type Rec = { record: string; name: string; type: string; value: string; status: string; priority: number | null };
const STATUS: Record<string, { label: string; tone: string }> = {
  verified: { label: "Verified", tone: "good" },
  pending: { label: "Waiting for DNS", tone: "warn" },
  not_started: { label: "Waiting for DNS", tone: "warn" },
  partially_verified: { label: "Partly verified", tone: "warn" },
  partially_failed: { label: "Some records failed", tone: "bad" },
  failed: { label: "Failed", tone: "bad" },
};

export default async function SendingDomainPage() {
  const { access } = await marketingAccess();
  const o = access.orgRow;
  const canEdit = access.isOwner || access.perms.has("settings");
  let records: Rec[] = [];
  try { records = o.emailDomainRecords ? JSON.parse(o.emailDomainRecords) : []; } catch { records = []; }
  const st = o.emailDomainStatus ? STATUS[o.emailDomainStatus] ?? { label: o.emailDomainStatus, tone: "warn" } : null;

  return (
    <>
      <PageHeader title="Sending domain" subtitle="Marketing email goes out from your own domain, so it reaches inboxes and customers recognise you." />
      <EmailNav active="/marketing/email/domain" />
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)] gap-5 items-start">
        {canEdit ? (
          <DomainForm verified={o.emailDomainStatus === "verified"} initial={{ domain: o.emailDomain ?? "", fromName: o.emailFromName ?? o.name, fromLocal: o.emailFromLocal ?? "hello", replyTo: o.emailReplyTo ?? "" }} />
        ) : (
          <div className="card p-5 text-[13px] text-[var(--color-ink-600)]">
            {o.emailDomain ? <>Sending as <b>{o.emailFromLocal ?? "hello"}@{o.emailDomain}</b>.</> : "No sending domain yet."} The owner, or someone with Settings access, can change this.
          </div>
        )}
        <div className="space-y-4">
          {o.emailDomain && st && (
            <div className="card p-5">
              <div className="flex items-center gap-2 text-[14px] font-semibold">
                <span className="h-2 w-2 rounded-full" style={{ background: `var(--color-${st.tone})` }} />
                {o.emailDomain}: {st.label}
              </div>
              {o.emailDomainStatus !== "verified" && (
                <p className="text-[12.5px] text-[var(--color-ink-600)] mt-1">
                  Add these records where your domain is managed (for .co.ke domains that's usually your host's cPanel, Truehost, Safaricom or Cloudflare), then press Check now. Whoever set up your website can do it in five minutes.
                </p>
              )}
              {records.length > 0 && (
                <div className="overflow-x-auto mt-4">
                  <table className="w-full min-w-[640px] text-[12px]">
                    <thead>
                      <tr className="text-[11px] text-[var(--color-ink-500)]">
                        <th className="text-left font-semibold py-2 pr-3">Type</th>
                        <th className="text-left font-semibold py-2 pr-3">Name / host</th>
                        <th className="text-left font-semibold py-2 pr-3">Value</th>
                        <th className="text-left font-semibold py-2 pr-3">Priority</th>
                        <th className="text-left font-semibold py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {records.map((r, i) => (
                        <tr key={i} className="hairline-t align-top">
                          <td className="py-2 pr-3 font-medium">{r.type}</td>
                          <td className="py-2 pr-3 font-mono break-all">{r.name}</td>
                          <td className="py-2 pr-3 font-mono break-all max-w-[360px]">{r.value}</td>
                          <td className="py-2 pr-3">{r.priority ?? ""}</td>
                          <td className="py-2">{r.status === "verified" ? "✓" : r.status === "failed" ? "Failed" : "Waiting"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="mt-4"><DomainCheck canRemove={canEdit} /></div>
            </div>
          )}
          <div className="card p-5 text-[12.5px] text-[var(--color-ink-600)] space-y-1.5">
            <div className="text-[13px] font-semibold text-[var(--color-ink-900)]">How Zeno keeps your email out of spam</div>
            <p>Only customers who ticked “send me offers” get marketing email. Unknown and opted-out contacts are skipped.</p>
            <p>Every email has an unsubscribe link and a one-click unsubscribe button in Gmail and Apple Mail. Unsubscribing stops SMS too.</p>
            <p>Your domain's records prove the email really comes from you, which Gmail and Yahoo now require for bulk email.</p>
          </div>
        </div>
      </div>
    </>
  );
}
