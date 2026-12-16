import { withOrg } from "@/lib/org";
import { PageHeader } from "@/components/ui";
import { db, marketingAssets } from "@/db";
import { desc, eq } from "drizzle-orm";
import { ASSET_KINDS, assetKindLabel } from "@/lib/social";
import { marketingAccess } from "../../shared";
import { SocialNav } from "../shared";
import { AssetForm, DeleteAsset, CopyText } from "./AssetForms";

export const dynamic = "force-dynamic";

const size = (b: number | null) => (b === null ? "" : b > 1_000_000 ? `${(b / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1000))} KB`);

export default async function AssetLibraryPage() {
  const { access } = await marketingAccess();
  const assets = await withOrg(() => db.select().from(marketingAssets).where(eq(marketingAssets.orgId, access.orgId)).orderBy(desc(marketingAssets.id)));
  const groups = ASSET_KINDS.map((k) => ({ ...k, items: assets.filter((a) => a.kind === k.key) })).filter((g) => g.items.length);

  return (
    <>
      <PageHeader title="Asset library" subtitle="Logos, approved photos, brand colours, and captions and hashtags you reuse." />
      <SocialNav active="/marketing/social/assets" />
      <div className="mb-5"><AssetForm /></div>
      {groups.length === 0 && (
        <div className="card p-6 text-center text-[13px] text-[var(--color-ink-500)]">Nothing saved yet. Start with your logo, brand colours and a hashtag set: they'll show up as one-tap inserts on every post.</div>
      )}
      {groups.map((g) => (
        <section key={g.key} className="mb-6">
          <h2 className="text-[13px] font-semibold mb-2">{g.label} <span className="text-[var(--color-ink-400)] font-normal">({g.items.length})</span></h2>
          {g.file ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
              {g.items.map((a) => (
                <div key={a.id} className="card overflow-hidden">
                  <a href={a.url ?? "#"} target="_blank" rel="noopener noreferrer" className="block">
                    {a.mime?.startsWith("image/") ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={a.url!} alt={a.name} className="h-[110px] w-full object-cover bg-[var(--color-ink-50)]" />
                    ) : (
                      <div className="h-[110px] grid place-items-center bg-[var(--color-ink-50)] text-[12px] text-[var(--color-ink-400)]">{assetKindLabel(a.kind)}</div>
                    )}
                  </a>
                  <div className="px-2.5 py-2 text-[12px]">
                    <div className="truncate font-medium">{a.name}</div>
                    <div className="flex justify-between text-[11px] text-[var(--color-ink-400)]"><span>{size(a.bytes)}</span><DeleteAsset id={a.id} /></div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="card divide-y divide-[var(--color-ink-100)]">
              {g.items.map((a) => (
                <div key={a.id} className="px-4 py-3 flex items-start gap-3 text-[13px]">
                  {a.kind === "colour" && <span className="h-6 w-6 rounded-md shrink-0 border border-[var(--color-ink-100)]" style={{ background: a.textValue ?? undefined }} />}
                  <div className="flex-1 min-w-0">
                    <div className="font-medium">{a.name}</div>
                    {a.kind === "link" ? (
                      <a href={a.url!} target="_blank" rel="noopener noreferrer" className="text-[12px] underline break-all">{a.url}</a>
                    ) : (
                      <div className="text-[12px] text-[var(--color-ink-600)] whitespace-pre-wrap break-words">{a.textValue}</div>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <CopyText text={a.url ?? a.textValue ?? ""} />
                    <DeleteAsset id={a.id} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ))}
    </>
  );
}
