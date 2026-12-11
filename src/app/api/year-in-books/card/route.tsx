import { ImageResponse } from "next/og";
import { getAccess } from "@/lib/access";
import { canSeeOrgRecap, getOrgRecap, getPersonalRecap, personName, yearInBooksEnabled } from "@/lib/year-in-books";
import { orgStory, personalStory } from "@/components/year-in-books/build-story";

export const dynamic = "force-dynamic";

/**
 * Share card PNG. ?kind=org|personal &year= &card=0..2 &size=story|square &hide=1
 * Always the signed-in person's own recap; the org card only for owner and
 * admins. Org amounts appear only with hide=0; personal cards have no amounts.
 */
export async function GET(request: Request) {
  const access = await getAccess();
  if (!access) return new Response("Unauthorized", { status: 401 });
  if (!(await yearInBooksEnabled(access.orgId))) return new Response("Not found", { status: 404 });

  const q = new URL(request.url).searchParams;
  const year = Number(q.get("year"));
  if (!Number.isInteger(year) || year < 2000 || year > 3000) return new Response("Bad year", { status: 400 });
  const kind = q.get("kind") === "personal" ? "personal" : "org";
  const square = q.get("size") === "square";
  const hide = q.get("hide") !== "0";

  let story;
  if (kind === "org") {
    if (!canSeeOrgRecap(access)) return new Response("Not found", { status: 404 });
    const recap = await getOrgRecap(access.orgId, year);
    if (!recap) return new Response("Not found", { status: 404 });
    story = orgStory(recap, access.perms.has("financials"));
  } else {
    if (!access.isOwner && access.memberId === null) return new Response("Not found", { status: 404 });
    const recap = await getPersonalRecap(access.orgId, access.isOwner ? null : access.memberId, await personName(access), year);
    if (!recap) return new Response("Not found", { status: 404 });
    story = personalStory(recap);
  }
  const cards = story.share.cards;
  const card = cards[Math.max(0, Math.min(cards.length - 1, Number(q.get("card")) || 0))];

  const W = 1080, H = square ? 1080 : 1920, pad = square ? 80 : 96;
  const titleSize = square ? 96 : 120;
  return new ImageResponse(
    (
      <div style={{ width: W, height: H, display: "flex", flexDirection: "column", padding: pad, background: "#0B0B08", color: "#CFDC00", position: "relative", fontFamily: "sans-serif" }}>
        <div style={{ position: "absolute", top: 0, left: 0, width: W, height: H, display: "flex", backgroundImage: card.gradient, opacity: 0.85 }} />
        <div style={{ display: "flex", fontSize: 34, fontWeight: 600, opacity: 0.9 }}>{story.pill[0]}</div>
        <div style={{ display: "flex", flexDirection: "column", fontSize: titleSize, fontWeight: 700, letterSpacing: "-0.04em", lineHeight: 1.02, marginTop: 16 }}>
          <span>{card.title[0]}</span>
          <span>{card.title[1]}</span>
        </div>
        {card.feature && (
          <div style={{ display: "flex", marginTop: "auto", fontSize: square ? 80 : 104, fontWeight: 700, letterSpacing: "-0.04em", lineHeight: 1.05 }}>{card.feature}</div>
        )}
        <div style={{ display: "flex", flexDirection: "column", marginTop: card.feature ? 40 : "auto", gap: square ? 14 : 22 }}>
          {card.rows.map((r, k) => (
            <div key={k} style={{ display: "flex", justifyContent: "space-between", borderTop: "2px solid rgba(207,220,0,0.3)", paddingTop: square ? 14 : 22, fontSize: square ? 34 : 42 }}>
              <span style={{ opacity: 0.85 }}>{r.label}</span>
              <span style={{ fontWeight: 700 }}>{hide && r.hidden ? r.hidden : r.value}</span>
            </div>
          ))}
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: square ? 36 : 56, fontSize: 28, fontWeight: 700, letterSpacing: "0.04em" }}>
          <div style={{ width: 56, height: 56, borderRadius: 28, background: "#CFDC00", color: "#0B0B08", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 28 }}>Z</div>
          <span>ZENOBOOKS.CO.KE</span>
        </div>
      </div>
    ),
    { width: W, height: H, headers: { "Cache-Control": "private, no-store" } },
  );
}
