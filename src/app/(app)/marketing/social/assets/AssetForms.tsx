"use client";

import { submitForm } from "@/lib/form-submit";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveAssetAction, deleteAssetAction } from "@/lib/social-actions";
import { ASSET_KINDS } from "@/lib/social";
import { field, labelCls, primaryBtn, quietBtn } from "../styles";

export function AssetForm() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<string>("photo");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const def = ASSET_KINDS.find((k) => k.key === kind)!;
  if (!open) return <button onClick={() => setOpen(true)} className={primaryBtn}>Add asset</button>;
  return (
    <form
      onSubmit={submitForm((fd) => {
        setError(null);
        start(async () => {
          const res = await saveAssetAction(fd);
          if (res.error !== undefined) return setError(res.error);
          setOpen(false);
          router.refresh();
        });
      })}
      className="card p-5 grid grid-cols-1 sm:grid-cols-2 gap-4 w-full"
    >
      <label className="block">
        <span className={labelCls}>Kind</span>
        <select name="kind" className={field} value={kind} onChange={(e) => setKind(e.target.value)}>
          {ASSET_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
        </select>
      </label>
      <label className="block">
        <span className={labelCls}>Name</span>
        <input name="name" className={field} required placeholder={kind === "hashtags" ? "Nairobi printing tags" : kind === "caption" ? "Offer sign-off" : "Main logo, dark"} />
      </label>
      {def.file ? (
        <label className="block sm:col-span-2">
          <span className={labelCls}>File <span className="font-normal text-[var(--color-ink-400)]">(up to about 4 MB)</span></span>
          <input name="file" type="file" className={field} accept={kind === "video" ? "video/*" : kind === "document" ? undefined : "image/*"} required />
        </label>
      ) : (
        <label className="block sm:col-span-2">
          <span className={labelCls}>{kind === "link" ? "Link" : kind === "colour" ? "Hex code" : kind === "font" ? "Font name and where it's used" : "Text"}</span>
          {kind === "caption" || kind === "hashtags" ? (
            <textarea name="text" className={field + " min-h-[90px]"} required placeholder={kind === "hashtags" ? "#nairobi #printing #largeformat" : ""} />
          ) : (
            <input name="text" className={field} required placeholder={kind === "link" ? "https://drive.google.com/…" : kind === "colour" ? "#1F6FEB" : "Inter, headings and captions"} />
          )}
        </label>
      )}
      {error && <p className="text-[12.5px] text-[var(--color-bad)] sm:col-span-2">{error}</p>}
      <div className="flex gap-2 sm:col-span-2">
        <button className={primaryBtn} disabled={pending}>{pending ? "Saving…" : "Save asset"}</button>
        <button type="button" className={quietBtn} onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </form>
  );
}

export function DeleteAsset({ id }: { id: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button
        className="text-[11.5px] text-[var(--color-ink-400)] hover:text-[var(--color-bad)]"
        disabled={pending}
        onClick={() => {
          if (!confirm("Delete this asset? Posts that use it keep their text but lose the attachment.")) return;
          start(async () => {
            const res = await deleteAssetAction(id);
            if (res.error !== undefined) return setError(res.error);
            router.refresh();
          });
        }}
      >
        Delete
      </button>
      {error && <span className="text-[11px] text-[var(--color-bad)] block">{error}</span>}
    </>
  );
}

export function CopyText({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button className="text-[11.5px] text-[var(--color-ink-500)] hover:underline" onClick={() => { navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }}>
      {copied ? "Copied" : "Copy"}
    </button>
  );
}
