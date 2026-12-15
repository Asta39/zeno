# Marketer & social media dashboard: feature proposal

Status: proposal, nothing built. Written 15 Dec 2026.

Sources: the current Zeno code (`src/lib/access.ts`, `campaigns`, `contacts`, `deals`, `activities`, the home dashboard), and the marketing skills installed during the SpineFit work: social, analytics, attribution, ads, conversion-tracking, lean-analytics, content-strategy, influencer-marketing, referrals, emails, sms, community-marketing, events, churn-prevention, lead-magnets, marketing-loops, ab-testing.

---

## 1. What a marketer can do today

Default permissions for the `marketer` role are `dashboard, contacts, campaigns, expense_claims, leave_requests`. In practice:

| Area | What exists |
|---|---|
| Contacts | Create and edit customers, free-text `source`, `assignedMemberId`, `nextFollowUpAt` ("Follow up due" list) |
| Groups | Customer groups, nested, many-to-many |
| Campaigns | Bulk SMS to one customer group: draft, send, per-recipient sent or failed |
| Activities | Notes, calls, emails, meetings on a contact |
| Home | Their assigned contacts, follow-ups due, campaigns sent |

The marketer has no pipeline access, no reports, and no money figures. That is why their KPI list is short: the only things Zeno records about marketing are "a contact was added" and "an SMS was sent". There is no record of what marketing cost, which campaign brought which customer, or what that customer went on to pay.

## 2. The idea that should shape everything

Zeno already owns the one thing every marketing tool lacks: **the real revenue**. Invoices, M-Pesa payments, the "Marketing & Advertisements" account (6050), cost centres on every journal line, and budgets are all already there.

HubSpot, Hootsuite and Meta Ads Manager guess at revenue. Zeno knows it. So the strongest version of this feature is not a Hootsuite clone. It is **the place where marketing spend and marketing effort meet actual paid invoices**, so the marketer can answer:

- "What did Instagram cost us, and what did the customers it brought actually pay?"
- "Which campaign paid for itself?"

The skills agree. Attribution says self-reported "How did you hear about us?" plus promo codes is the most honest attribution for small businesses with a lot of word of mouth, which describes our Kenyan SMEs. Influencer-marketing says to judge on "cost per qualified outcome and repeat value, not reach, likes, or EMV". Lean-analytics says to avoid vanity metrics.

Three building blocks unlock almost every KPI below:

1. **Source on every customer**, captured at the moment they become one.
2. **A campaign tag** on contacts, invoices, expenses and bills. It can reuse the cost-centre dimension already on `journal_lines`, so spend and revenue per campaign come straight from the ledger.
3. **A "Marketing money" permission**: the marketer sees marketing spend, attributed revenue, CAC and ROI, but not the bank balance, payroll or the full P&L.

---

## 3. Feature catalogue

Each item is tagged:

- **[L]** Ledger-native: computed from data Zeno already has, or will have once the building blocks exist.
- **[C]** Needs new capture in Zeno: forms, fields, manual entry.
- **[X]** Needs an external integration: Meta, TikTok, WhatsApp, Google.

### A. Foundations (do these first)

| Feature | Notes | Tag |
|---|---|---|
| Lead source picklist | Replace free-text `source` with an org-editable list (Instagram, TikTok, Facebook, WhatsApp, Referral, Walk-in, Google, Event, Influencer, Radio, Billboard, Other) plus a free-text detail field. Make it required on new customers. | C |
| "How did you hear about us?" | On the customer portal, invoice payment page and lead forms. Store both the picked option and the free text (attribution skill). | C |
| Campaigns as a dimension | A marketing campaign record (name, goal, channel(s), dates, budget, owner). Can be tagged on contacts, deals, invoices, expenses and bills, flowing into journal lines like cost centres do. | L |
| Promo codes | Code linked to a campaign, influencer or referrer; discount optional. Applied on invoices and quotes, so a redemption is a paid invoice, not a click. | L |
| Tracked links + QR codes | Short links (zeno.link/xyz) with UTM tags per post, creator or placement; click count, then lead form, then customer. QR codes for posters, events and packaging. | C |
| Marketing budget | Reuse `budgets` for account 6050 and per campaign: planned vs actual spend. | L |
| Permissions | New modules: `marketing` (hub), `marketing_financials` (spend, attributed revenue, ROI only), `social`. Give marketers `pipeline` by default, or a read-only view of it. | — |
| Consent & opt-out | Kenya Data Protection Act 2019: record marketing consent per contact and channel; handle STOP replies for SMS; suppression list; exclude opted-out contacts from every send. Needed before campaigns scale. | C |

### B. Campaign hub (grows the existing SMS campaigns)

- One campaign holds several channels: SMS (exists), email (Resend is already wired for receipts), WhatsApp Business **[X]**, and social posts.
- Audience builder: groups plus filters such as source, last purchase date, total spend band, location, tag or "never bought". Show the size before sending.
- Templates with merge fields (`{first_name}`, `{balance}` hidden for marketers, `{promo_code}`). SMS character and segment counter, cost estimate per send.
- Scheduling and send windows (no 10 pm SMS), test send to self.
- A/B test of the message: split the audience and compare redemptions or paid invoices, not clicks (ab-testing skill).
- Delivery reports, link clicks, opt-outs, replies.
- **Results tab per campaign:** spend, sent, delivered, clicks, leads, new customers, invoices, revenue collected, ROI. All but clicks are ledger-backed.
- Drip and nurture sequences: welcome series for new leads, post-purchase thank-you plus review request, win-back after 60 or 90 days of no purchase (emails and sms skills).

### C. Social media workspace

- **Accounts registry:** each brand profile (IG, TikTok, FB, LinkedIn, X, YouTube, WhatsApp channel) with handle, owner and goal.
- **Content calendar:** month, week and list views. Post card fields: platform(s), format (reel, carousel, story, post, thread, short), content pillar, caption, assets, link, campaign, status `idea → drafting → in review → approved → scheduled → posted`, assignee, due date.
- **Approval workflow:** the marketer drafts, the owner or admin approves or comments. Approved and posted history is kept.
- **Content pillars:** org-defined (social skill); the calendar shows the mix per month so one pillar doesn't take over.
- **Asset library:** brand logos, colours, fonts, approved photos and videos, reusable captions and hashtag sets. Per-platform caption limits and hashtag counts checked on the card (social skill, platform-limits).
- **Post performance logging:** reach, impressions, likes, comments, shares, saves, profile visits, link clicks, DMs and leads.
  - Phase 1: manual entry plus CSV import from Meta Business Suite and TikTok exports **[C]**.
  - Phase 3: API sync **[X]**.
- **Follower snapshots:** weekly follower count per account, giving growth-rate charts.
- **Best time and best format:** derived from logged posts, comparing like with like (same platform, format, organic or paid, post age), as the social skill requires.
- **Inbox of DM leads:** "Convert to lead" turns a DM or comment into a contact with source = that platform and post. This is the bridge from social to revenue.
- **Competitor watch:** manual log of competitor accounts, follower counts and notable posts or offers (competitors skill).
- **Publishing:** scheduled auto-posting is a later phase. Meta Graph API needs Business Verification and App Review; TikTok's Content Posting API needs an audit; the X API is paid. Until then, "Mark as posted" plus a pasted link is enough.

### D. Leads & funnel

- **Lead capture forms:** hosted form and link-in-bio page per org (`zeno.com/p/<slug>/join`), plus an embeddable widget. Each submission creates a contact with source, campaign, UTM and consent.
- **Lifecycle stages on contacts:** subscriber → lead → qualified → customer → repeat customer → advocate, and lapsed. "Customer" and "repeat" are set automatically from invoices **[L]**.
- **Lead scoring:** simple points for source, engagement (clicked, replied, attended) and fit fields; a hot-leads list.
- **Hand-off to sales:** "Send to pipeline" creates a deal and keeps the source and campaign on it, so won deals credit marketing.
- **Speed to lead:** time from lead created to first activity logged, per marketer.
- **Quiz or scorecard funnels** (scorecard-marketing skill), e.g. a "How healthy are your books?" quiz for Zeno's own marketing, or a style quiz for a salon client. Results page plus tier-based follow-up. Later phase.

### E. Influencers, partners & referrals

- **Creator directory:** handle, platform, followers, niche, rate card, past results, contact details.
- **Creator deals:** fee, deliverables, usage rights, dates, disclosure checklist (#ad), brief. Payment goes through a bill to 6050 tagged with the campaign, so cost is in the ledger automatically **[L]**.
- **Unique promo code and link per creator:** redemptions, new customers, revenue, cost per acquisition, repeat rate.
- **Customer referral programme:** each customer gets a code; the reward is posted as a credit note or discount; leaderboard. Metrics: active referrers, referral conversion, % of new customers from referrals (referrals skill).
- **Affiliates and agents:** commission percentage on paid invoices, auto-calculated and payable as a bill. Fits Kenyan sales agents well.

### F. Retention & customer marketing (all ledger-native)

- **RFM segments:** recency, frequency and monetary value from invoices. Champions, loyal, at risk, hibernating. One click to turn a segment into a campaign audience. Monetary bands can be shown as tiers so marketers never see amounts.
- **Win-back list:** customers with no invoice in N days, plus an automatic SMS or email with a code.
- **Birthday and anniversary messages:** customer birthday field, first-purchase anniversary.
- **Review and testimonial requests:** after an invoice is paid, send a Google review link; track requests sent vs reviews received (manual).
- **NPS or quick satisfaction survey** by SMS or email; score per segment and source.

### G. Events & activations

- An event record (launch, pop-up, expo, webinar, roadshow) with budget, cost (bills tagged), registrations, attendance, leads captured by QR, deals and revenue within 30, 60 or 90 days (events skill: "pipeline, not applause").

### H. Marketing KPI scorecard

Add a **Marketing** set to the KPI scorecard we just built (same period picker, comparison, variance and 12-month trend), plus a marketer home dashboard. Full list in section 4.

### I. AI marketing assistant (in-app)

The existing `marketing-assistant.ts` serves the public site. An in-app version could:

- Draft captions per platform and SMS copy that fits 160 characters, in the brand voice, with no AI tells (social and sms skills).
- Suggest an audience for a goal ("customers who bought twice last year but not since September").
- Send a **weekly marketing digest** (marketing-loops skill): what moved, which campaign paid back, follow-ups slipping, posts behind schedule. By email or in-app every Monday.
- Repurpose one idea into a reel script, carousel outline, SMS and WhatsApp status.

### J. Reports

Campaign performance, channel ROI, source → revenue, content performance (by pillar, format and platform), cohort retention by acquisition source, influencer ROI, referral programme, marketer activity (follow-ups on time, leads handled, speed to lead), marketing budget vs actual.

---

## 4. KPI library for marketers

Formulas follow the analytics skill's rule: rates divide matching closed windows. Group totals sum the counts and then divide; they never average per-post rates. "Needs" says which feature (section 3) must exist first. ★ marks KPIs that need `marketing_financials`.

### Acquisition

| KPI | Formula | Needs |
|---|---|---|
| New leads | contacts created as lead in period | now |
| Leads by source | count grouped by source | A: picklist |
| New customers | contacts with their first paid invoice in period | now **[L]** |
| Lead → customer conversion % | new customers from leads created in a window ÷ those leads | A |
| Time to first purchase | median days, lead created → first invoice | now |
| Speed to lead | median hours, lead created → first activity | now |
| Cost per lead ★ | marketing spend ÷ new leads | A: campaign tag |
| Customer acquisition cost (CAC) ★ | marketing spend ÷ new customers | A |
| CAC by channel ★ | channel spend ÷ customers from that source | A |

### Revenue & return

| KPI | Formula | Needs |
|---|---|---|
| Revenue from new customers ★ | paid invoices of first-time customers | now |
| Attributed revenue by source / campaign ★ | invoices of customers with that source or campaign | A |
| ROAS ★ | attributed revenue ÷ ad spend | A |
| Marketing ROI ★ | (attributed gross profit − spend) ÷ spend. Uses gross profit, not revenue, so it doesn't overstate returns. | A |
| Marketing spend % of revenue ★ | account 6050 ÷ revenue | now |
| First order value ★ | average first invoice | now |
| Promo code redemptions / revenue | invoices with code | A: codes |
| Budget used % ★ | actual 6050 ÷ budget | A: budget |

### Retention & loyalty (ledger-native)

| KPI | Formula | Needs |
|---|---|---|
| Repeat purchase rate | customers with ≥2 invoices ÷ customers | now |
| Customer retention rate | customers who bought in both the prior and the current period ÷ prior-period buyers | now |
| Lapsed customers | no invoice in 90 days | now |
| Win-back rate | lapsed customers who bought again ÷ lapsed contacted | B |
| Purchase frequency | invoices ÷ active customers | now |
| Customer lifetime value ★ | average revenue per customer × average lifespan (or gross-profit LTV) | now |
| LTV : CAC ★ | LTV ÷ CAC (healthy ≥ 3) | A |
| Retention by acquisition source | cohort curve per source | A |

### Messaging (SMS, email, WhatsApp)

| KPI | Formula | Needs |
|---|---|---|
| Messages sent / delivered % | from campaign_recipients | now (SMS) |
| Click-through rate | unique clicks ÷ delivered | A: links |
| Opt-out rate | opt-outs ÷ delivered | A: consent |
| Conversion rate | recipients who paid an invoice within N days ÷ delivered | B |
| Revenue per message ★ | attributed revenue ÷ delivered | B |
| Cost per send ★ | SMS cost ÷ sent | B |
| Email open / click rate | Resend events | B |

### Social media

| KPI | Formula | Needs |
|---|---|---|
| Followers & growth rate | (end − start) ÷ start, per account | C |
| Reach / impressions | logged or synced | C |
| Engagement rate | (likes + comments + shares + saves) ÷ impressions | C |
| Saves per 1,000 impressions | saves ÷ impressions × 1,000 | C |
| Shares per 1,000 impressions | shares ÷ impressions × 1,000 | C |
| Link clicks / profile visits | logged or tracked links | C |
| DM / comment leads | leads created from social | C |
| Social-sourced customers & revenue ★ | customers with a social source | A + C |
| Posting consistency | posts published ÷ posts planned | C |
| On-time publishing % | posted on or before the scheduled date | C |
| Top posts / pillars / formats | ranked by saves, shares or leads, not likes | C |

### Influencers & referrals

| KPI | Formula | Needs |
|---|---|---|
| Cost per acquisition per creator ★ | creator fee ÷ customers with their code | E |
| Creator ROI ★ | (attributed gross profit − fee) ÷ fee | E |
| Referral share of new customers | referred ÷ new customers | E |
| Active referrers | customers who referred in the last 30 days | E |

### Team & operations

| KPI | Formula | Needs |
|---|---|---|
| Follow-ups done on time % | completed by `nextFollowUpAt` ÷ due | now |
| Activities logged | calls, meetings, messages per marketer | now |
| Leads owned / converted per marketer | — | now |
| Approval turnaround | hours from "in review" to "approved" | C |

About 15 of these KPIs can be built **today** from existing data, with no new capture.

---

## 5. Suggested phasing

**Phase 1: Marketing meets the ledger (highest value, smallest build)**

- Source picklist plus "How did you hear about us?"
- Campaign records as a ledger dimension
- Promo codes
- `marketing_financials` permission
- Marketing group in the KPI scorecard (the "now" KPIs plus CAC and ROI)
- Marketer home dashboard
- RFM and win-back segments
- Pipeline access for marketers
- Consent and opt-out

**Phase 2: Social & campaign workspace**

- Content calendar with approvals, pillars and an asset library
- Manual and CSV post metrics, follower snapshots
- Tracked links and QR codes, lead forms and a link-in-bio page
- Email campaigns via Resend
- Drip sequences, A/B splits
- Campaign results tab, campaign and channel reports

**Phase 3: Integrations & automation**

- Meta (IG/FB) insights sync, then TikTok and LinkedIn
- WhatsApp Business API
- Scheduled publishing (after platform approvals)
- In-app AI assistant and weekly digest
- Influencer CRM, referral and affiliate programme
- Event module, quiz funnels

## 6. Risks and honest notes

- **Scope.** Phases 2 and 3 turn an accounting app into a marketing suite. Phase 1 is where Zeno has something competitors can't copy. If time is short, ship Phase 1 and integrate with existing schedulers (Meta Business Suite, Buffer) rather than rebuilding them.
- **Platform APIs** need business verification and app review (Meta) or an audit (TikTok). Expect weeks of lead time, and design so manual or CSV entry works without them.
- **Attribution is approximate.** Use first-touch source plus promo codes plus self-reported answers, label each, and don't present attributed revenue as exact. Customers with no source show as "Unknown", not dropped.
- **Privacy.** Marketers still must not see balances or individual invoice amounts unless `marketing_financials` is granted. Even then, show aggregates, not a customer's statement.
- **Data Protection Act / ODPC.** Bulk SMS without recorded consent and a working opt-out is a compliance risk for every org on Zeno, not just one.
