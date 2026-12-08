"use client";
import { errMsg } from "@/lib/err-msg";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  issueDocument,
  voidDoc,
  voidInvoiceToDraftAction,
  deleteDraftDoc,
  markQuote,
  convertQuoteToInvoice,
  recordPayment,
  createCreditNoteFromInvoice,
  approveSpendAction,
  rejectSpendAction,
} from "@/lib/actions";
import { convertPoToBill } from "@/lib/actions";
import { requestPaymentAction, payOutAction } from "@/lib/payments/actions";
import { fmtKES, parseKES, todayISO } from "@/lib/money";
import { isStaleServerActionError, STALE_ACTION_MESSAGE } from "@/lib/stale-action";

const btn =
  "rounded-lg text-[13px] font-medium px-4 py-2 transition-colors disabled:opacity-50";
const primary = `${btn} bg-[var(--color-accent-500)] hover:bg-[var(--color-accent-600)] text-white`;
const secondary = `${btn} border border-[var(--color-ink-200)] bg-white hover:bg-[var(--color-ink-50)]`;
const danger = `${btn} text-[var(--color-bad)] hover:bg-red-50`;

/** Method → bank-account `kind` this app already uses for bank accounts
 *  (bank | mpesa | cash). Cheque/card have no dedicated kind — default them
 *  to a real bank account rather than leaving the picker on whatever
 *  happens to sort first. */
const METHOD_TO_KIND: Record<string, string> = {
  mpesa: "mpesa",
  pochi: "mpesa",
  bank: "bank",
  cash: "cash",
  cheque: "bank",
  card: "bank",
};

const LIST_HREF: Record<string, string> = {
  invoice: "/sales/invoices",
  quote: "/sales/quotes",
  credit_note: "/sales/credit-notes",
  bill: "/purchases/bills",
  purchase_order: "/purchases/orders",
  expense: "/purchases/expenses",
};

function bestBankIdForMethod(banks: { id: number; kind?: string; label?: string }[], method: string): number | "" {
  const wantKind = METHOD_TO_KIND[method];
  // Pochi la Biashara shares the "mpesa" kind with a regular M-Pesa till —
  // kind alone can't tell them apart, so prefer a name match first.
  if (method === "pochi") {
    const named = banks.find((b) => b.label?.toLowerCase().includes("pochi"));
    if (named) return named.id;
  }
  const match = banks.find((b) => b.kind === wantKind);
  return match?.id ?? banks[0]?.id ?? "";
}

export function DocActions({
  doc,
  bankAccounts,
  printHref,
  gateways,
  preferredGatewayId,
  contactPhone,
  canApprove,
  canEditIssuedInvoice,
  canPayout,
  poLines,
  whtSuggestionCents,
}: {
  doc: {
    id: number;
    type: string;
    status: string;
    totalCents: number;
    paidCents: number;
    creditedCents?: number;
    payoutDestinationType?: string | null;
    payoutDestination?: string | null;
    payoutAccountNumber?: string | null;
  };
  bankAccounts: { id: number; label: string; kind?: string }[];
  printHref?: string;
  gateways?: { id: string; name: string }[];
  /** org.billPayoutGatewayId — pre-selects this gateway in the payout
   *  dropdown when the org has more than one connected, instead of
   *  whichever one happened to sort first. */
  preferredGatewayId?: string | null;
  contactPhone?: string;
  canApprove?: boolean;
  /** For invoices: whether the current viewer is allowed to edit this
   *  specific issued (open, unpaid) invoice, per org.restrictIssuedInvoiceEdit
   *  — computed server-side in DocDetail.tsx. Draft invoices ignore this
   *  entirely (always editable by anyone who can reach this page). */
  canEditIssuedInvoice?: boolean;
  /** Whether this viewer can actually send a gateway payout (server-side
   *  requirePerm("can_payout") check mirrored here) — without this, the
   *  button showed for everyone and only failed after they'd filled in the
   *  whole form and clicked Confirm, which read as "payment won't initiate"
   *  rather than "you need this permission granted". */
  canPayout?: boolean;
  poLines?: { id: number; description: string; qty: number; billedQty: number }[];
  /** Invoices to a KRA withholding agent: the 2% withholding VAT still
   *  expected (computed server-side from the VAT-able lines, less WHT already
   *  recorded). Null for everyone else. */
  whtSuggestionCents?: number | null;
}) {
  const [rejectNote, setRejectNote] = useState("");
  const [showReject, setShowReject] = useState(false);
  const gatewayConnected = gateways && gateways.length > 0;
  const router = useRouter();
  const [pending, start] = useTransition();
  const [showPay, setShowPay] = useState(false);
  // Invoices: "amount" is what actually arrived (net of WHT); received + WHT
  // is what clears off the invoice. It used to be the gross cleared, so
  // typing the net received plus the WHT left the invoice "partial" by
  // exactly the WHT and under-stated the bank line by it too.
  const balanceDue = doc.totalCents - doc.paidCents;
  const initialWht = doc.type === "invoice" ? Math.min(whtSuggestionCents ?? 0, Math.max(0, balanceDue)) : 0;
  const [amount, setAmount] = useState(((balanceDue - initialWht) / 100).toFixed(2));
  const [amountTouched, setAmountTouched] = useState(false);
  const [wht, setWht] = useState((initialWht / 100).toFixed(2));
  const [method, setMethod] = useState("mpesa");
  // Defaulting to bankAccounts[0] regardless of `method` meant selecting
  // "M-Pesa" here didn't necessarily point the actual ledger account at the
  // M-Pesa till — whichever account happened to sort first won, silently.
  const [bankId, setBankId] = useState<number | "">(() => bestBankIdForMethod(bankAccounts, "mpesa"));
  const [reference, setReference] = useState("");
  const [error, setError] = useState<string | null>(null);

  // Gateway states
  const [showRequestPayment, setShowRequestPayment] = useState(false);
  const [showPayout, setShowPayout] = useState(false);
  const [gwId, setGwId] = useState(
    () => gateways?.find((g) => g.id === preferredGatewayId)?.id || gateways?.[0]?.id || ""
  );
  // The vendor's payout destination captured at bill creation (itself
  // autofilled from the vendor's saved payout details, and carried over
  // from a converted PO) takes priority — falling back to the vendor's
  // generic phone number meant this modal always ignored it and made the
  // admin retype the till/paybill/number that was already on file.
  const [gwPhone, setGwPhone] = useState(doc.payoutDestination || contactPhone || "");
  const [gwAmount, setGwAmount] = useState(((doc.totalCents - doc.paidCents) / 100).toFixed(2));
  const [gwDestType, setGwDestType] = useState<"phone" | "till" | "paybill">(
    (doc.payoutDestinationType as "phone" | "till" | "paybill" | null) || "phone"
  );
  const [gwAccountNo, setGwAccountNo] = useState(doc.payoutAccountNumber || "");

  // PO → bill conversion (partial receipt)
  const [showConvertPo, setShowConvertPo] = useState(false);
  const remainingPoLines = (poLines ?? []).map((l) => ({ ...l, remaining: l.qty - l.billedQty }));
  const [poQtys, setPoQtys] = useState<Record<number, string>>(() =>
    Object.fromEntries(remainingPoLines.map((l) => [l.id, String(l.remaining)]))
  );

  const run = (fn: () => Promise<any>) => {
    setError(null);
    start(async () => {
      try {
        const res = await fn();
        if (res && typeof res === "object" && "error" in res) {
          setError(res.error);
        } else {
          router.refresh();
        }
      } catch (e) {
        setError(isStaleServerActionError(e) ? STALE_ACTION_MESSAGE : errMsg(e, "Failed"));
      }
    });
  };

  const isQuote = doc.type === "quote";
  const payable =
    ["invoice", "bill"].includes(doc.type) && ["open", "partial"].includes(doc.status);

  const inputCls =
    "rounded-lg border border-[var(--color-ink-200)] bg-white px-3 py-2 text-[13px] outline-none focus:border-[var(--color-accent-500)]";

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {doc.status === "draft" && (
          <button className={primary} disabled={pending} onClick={() => run(() => issueDocument(doc.id))}>
            {isQuote ? "Mark as sent" : "Issue"}
          </button>
        )}
        {["bill", "expense"].includes(doc.type) && doc.status === "pending_approval" && canApprove && !showReject && (
          <>
            <button className={primary} disabled={pending} onClick={() => run(() => approveSpendAction(doc.id))}>
              Approve &amp; post
            </button>
            <button className={danger} disabled={pending} onClick={() => setShowReject(true)}>
              Reject
            </button>
          </>
        )}
        {["bill", "expense"].includes(doc.type) && doc.status === "pending_approval" && !canApprove && (
          <span className="text-[13px] text-[var(--color-ink-500)]">Waiting for an eligible approver to review this document.</span>
        )}
        {(
          (doc.type === "quote" && ["draft", "open"].includes(doc.status)) ||
          (doc.type === "invoice" && (doc.status === "draft" || (doc.status === "open" && doc.paidCents === 0 && canEditIssuedInvoice)))
        ) && (
          <button className={secondary} disabled={pending} onClick={() => router.push(`/sales/${doc.type === "quote" ? "quotes" : "invoices"}/${doc.id}/edit`)}>
            Edit
          </button>
        )}
        {/* Bills stay editable until money goes against them; POs until any of it is billed. */}
        {((doc.type === "bill" &&
          (["draft", "pending_approval"].includes(doc.status) || (doc.status === "open" && doc.paidCents === 0 && (doc.creditedCents ?? 0) === 0))) ||
          (doc.type === "purchase_order" && ["draft", "open"].includes(doc.status))) && (
          <button className={secondary} disabled={pending} onClick={() => router.push(`/purchases/${doc.type === "bill" ? "bills" : "orders"}/${doc.id}/edit`)}>
            Edit
          </button>
        )}
        {payable && (
          <button className={primary} disabled={pending} onClick={() => setShowPay((v) => !v)} title="Records a payment already made elsewhere — sends no money">
            Record payment
          </button>
        )}
        {payable && doc.type === "invoice" && gatewayConnected && (
          <button className={primary} disabled={pending} onClick={() => setShowRequestPayment((v) => !v)}>
            Request via Gateway (STK)
          </button>
        )}
        {payable && ["bill", "expense"].includes(doc.type) && gatewayConnected && canPayout && (
          <button className={primary} disabled={pending} onClick={() => setShowPayout((v) => !v)}>
            Pay via Gateway
          </button>
        )}
        {payable && ["bill", "expense"].includes(doc.type) && gatewayConnected && !canPayout && (
          <span className="text-[12px] text-[var(--color-ink-400)]">
            Gateway payouts aren't enabled for your role — ask an admin to grant "Gateway Payouts" in Staff &amp; Roles.
          </span>
        )}
        {isQuote && doc.status === "open" && (
          <>
            <button className={secondary} disabled={pending} onClick={() => run(() => markQuote(doc.id, "accepted"))}>
              Accepted ✓
            </button>
            <button className={secondary} disabled={pending} onClick={() => run(() => markQuote(doc.id, "declined"))}>
              Declined
            </button>
          </>
        )}
        {isQuote && ["open", "accepted"].includes(doc.status) && (
          <button
            className={secondary}
            disabled={pending}
            onClick={() =>
              run(async () => {
                const id = await convertQuoteToInvoice(doc.id);
                router.push(`/sales/invoices/${id}`);
              })
            }
          >
            Convert to invoice →
          </button>
        )}
        {doc.type === "invoice" && ["open", "partial", "paid"].includes(doc.status) && (
          <>
            <button
              className={secondary}
              disabled={pending}
              title="Copies every line at its full amount"
              onClick={() =>
                start(async () => {
                  const id = await createCreditNoteFromInvoice(doc.id);
                  router.push(`/sales/credit-notes/${id}`);
                })
              }
            >
              Full credit note
            </button>
            <button
              className={secondary}
              disabled={pending}
              title="Pick your own lines/amount, linked back to this invoice"
              onClick={() => router.push(`/sales/credit-notes/new?invoice=${doc.id}`)}
            >
              Partial credit note →
            </button>
          </>
        )}
        {doc.type === "purchase_order" && ["open", "partial"].includes(doc.status) && (
          <button className={secondary} disabled={pending} onClick={() => setShowConvertPo((v) => !v)}>
            Convert to bill →
          </button>
        )}
        {["invoice", "quote", "credit_note", "expense", "bill", "purchase_order"].includes(doc.type) && doc.status !== "draft" && (
          <>
            <a href={`/api/pdf/${doc.id}`} target="_blank" className={secondary}>
              View PDF
            </a>
            <a href={`/api/pdf/${doc.id}?download=1`} className={secondary}>
              Download PDF
            </a>
          </>
        )}
        {printHref && doc.status !== "draft" && (
          <a href={printHref} target="_blank" className={secondary}>
            Print
          </a>
        )}
        {/* The one exception to "no Void on invoices" below: an issued invoice
            that's still awaiting payment (open, nothing paid or credited yet)
            hasn't settled anything a customer could dispute — reverse the
            journal entry and FIFO stock exactly like a real void, then hand
            it back as an editable draft instead of a terminal void, so a
            wrong invoice can just be fixed and reissued. */}
        {doc.type === "invoice" && doc.status === "open" && doc.paidCents === 0 && (doc.creditedCents ?? 0) === 0 && (
          <button
            className={danger}
            disabled={pending}
            title="Reverses the posted journal entry and stock movement, then reopens this as a draft"
            onClick={() => {
              if (!confirm("Void this invoice back to draft? This reverses it in the books precisely — the journal entry and any stock movement are undone — and reopens it for editing.")) return;
              run(() => voidInvoiceToDraftAction(doc.id));
            }}
          >
            Void to draft
          </button>
        )}
        {/* Void is not offered on invoices — an issued invoice is a fiscal
            document; reverse it with a credit note, or write it off from the
            Aging report. It's also not offered on an accepted quote — once a
            customer has accepted, the quote is a settled record (the only
            further action is converting it to an invoice above); voiding it
            would erase that decision rather than reverse a mistake. A
            converted quote has already produced its invoice, so voiding the
            quote at that point does nothing useful either — the invoice is
            the real document now. Other quote states (draft, open, declined)
            and other document types still use Void as their reversal path. */}
        {doc.type !== "invoice" &&
          !(isQuote && (doc.status === "accepted" || doc.status === "converted" || doc.status === "merged")) &&
          doc.status !== "void" &&
          doc.status !== "draft" &&
          doc.status !== "pending_approval" && (
          <button className={danger} disabled={pending} onClick={() => run(() => voidDoc(doc.id))}>
            Void
          </button>
        )}
        {/* A draft never posted anything — nothing to reverse, so this is a
            real delete, not a Void. Only offered while still a draft; once
            issued, use Void (or a Credit Note for an invoice) instead. */}
        {doc.status === "draft" && (
          <button
            className={danger}
            disabled={pending}
            onClick={() => {
              if (!confirm("Delete this draft? This can't be undone.")) return;
              setError(null);
              start(async () => {
                try {
                  await deleteDraftDoc(doc.id);
                  router.push(LIST_HREF[doc.type] || "/");
                } catch (e) {
                  setError(isStaleServerActionError(e) ? STALE_ACTION_MESSAGE : errMsg(e, "Failed"));
                }
              });
            }}
          >
            Delete draft
          </button>
        )}
      </div>

      {showReject && (
        <div className="card p-4 flex flex-wrap items-end gap-3 border-red-200 bg-red-50/50">
          <label className="block flex-1 min-w-[240px]">
            <span className="text-[12px] font-medium text-[var(--color-ink-600)]">Reason (shown to whoever submitted it)</span>
            <input
              className={inputCls + " w-full mt-1"}
              value={rejectNote}
              onChange={(e) => setRejectNote(e.target.value)}
              placeholder="e.g. Wrong vendor account, please fix and resubmit"
            />
          </label>
          <button
            className={danger}
            disabled={pending}
            onClick={() => run(async () => { await rejectSpendAction(doc.id, rejectNote); setShowReject(false); })}
          >
            {pending ? "Rejecting…" : "Confirm rejection"}
          </button>
          <button className={secondary} disabled={pending} onClick={() => setShowReject(false)}>Cancel</button>
        </div>
      )}

      {showConvertPo && (
        <div className="card p-4 space-y-3">
          <p className="text-[12.5px] text-[var(--color-ink-600)]">
            Bill only part of an order by lowering a line's quantity below what's remaining — the rest stays open on this PO to bill later.
          </p>
          <div className="rounded-lg border border-[var(--color-ink-100)] overflow-x-auto">
            <table className="w-full min-w-[420px]">
              <thead className="hairline-b">
                <tr className="text-[11.5px] uppercase tracking-wide text-[var(--color-ink-400)]">
                  <th className="text-left px-3 py-2 font-semibold">Line</th>
                  <th className="text-right px-3 py-2 font-semibold">Remaining</th>
                  <th className="text-right px-3 py-2 font-semibold w-28">Bill now</th>
                </tr>
              </thead>
              <tbody>
                {remainingPoLines.map((l) => (
                  <tr key={l.id} className="hairline-t">
                    <td className="px-3 py-2 text-[13px]">{l.description}</td>
                    <td className="px-3 py-2 text-[13px] text-right tnum">{l.remaining}</td>
                    <td className="px-2 py-1.5">
                      <input
                        className={inputCls + " w-full text-right"}
                        value={poQtys[l.id] ?? ""}
                        onChange={(e) => setPoQtys((q) => ({ ...q, [l.id]: e.target.value }))}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center gap-3">
            <button
              className={primary}
              disabled={pending}
              onClick={() =>
                run(async () => {
                  const lineQtys: Record<number, number> = {};
                  for (const l of remainingPoLines) {
                    lineQtys[l.id] = parseFloat(poQtys[l.id] ?? "0") || 0;
                  }
                  const id = await convertPoToBill(doc.id, lineQtys);
                  router.push(`/purchases/bills/${id}`);
                })
              }
            >
              {pending ? "Converting…" : "Create bill"}
            </button>
            <button className={secondary} disabled={pending} onClick={() => setShowConvertPo(false)}>Cancel</button>
          </div>
        </div>
      )}

      {showPay && (
        <div className="card p-4 grid grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <label className="block">
            <span className="text-[12px] font-medium text-[var(--color-ink-600)]">{doc.type === "invoice" ? "Amount received (KSh)" : "Amount (KSh)"}</span>
            <input
              className={inputCls + " w-full mt-1"}
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                setAmountTouched(true);
              }}
            />
          </label>
          {doc.type === "invoice" && (
            <label className="block">
              <span className="text-[12px] font-medium text-[var(--color-ink-600)]">WHT withheld (KSh)</span>
              <input
                className={inputCls + " w-full mt-1"}
                value={wht}
                onChange={(e) => {
                  setWht(e.target.value);
                  // Keep a full settlement by default: received follows the
                  // WHT until the user types their own received amount.
                  if (!amountTouched) {
                    const w = parseKES(e.target.value) || 0;
                    setAmount((Math.max(0, balanceDue - w) / 100).toFixed(2));
                  }
                }}
              />
            </label>
          )}
          <label className="block">
            <span className="text-[12px] font-medium text-[var(--color-ink-600)]">Method</span>
            <select
              className={inputCls + " w-full mt-1"}
              value={method}
              onChange={(e) => {
                const nextMethod = e.target.value;
                setMethod(nextMethod);
                // Keep "Into account" pointed at the account that actually
                // matches the method — otherwise picking M-Pesa here while
                // "Into account" silently stayed on some other bank account
                // posted the payment to the wrong ledger account entirely.
                setBankId(bestBankIdForMethod(bankAccounts, nextMethod));
              }}
            >
              <option value="mpesa">M-Pesa</option>
              <option value="pochi">Pochi la Biashara</option>
              <option value="bank">Bank transfer</option>
              <option value="cash">Cash</option>
              <option value="cheque">Cheque</option>
              <option value="card">Card</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[12px] font-medium text-[var(--color-ink-600)]">Into account</span>
            <select
              className={inputCls + " w-full mt-1"}
              value={bankId}
              onChange={(e) => setBankId(e.target.value ? Number(e.target.value) : "")}
            >
              {bankAccounts.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-[12px] font-medium text-[var(--color-ink-600)]">Reference</span>
            <input
              className={inputCls + " w-full mt-1"}
              placeholder="M-Pesa code…"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
            />
          </label>
          <div className="col-span-full flex items-center gap-3">
            <button
              className={primary}
              disabled={pending}
              onClick={() =>
                run(async () => {
                  const amt = parseKES(amount);
                  const whtC = doc.type === "invoice" ? parseKES(wht) || 0 : 0;
                  if (!amt || amt <= 0) throw new Error("Enter a valid amount");
                  if (whtC < 0) throw new Error("WHT can't be negative");
                  await recordPayment({
                    direction: doc.type === "invoice" ? "in" : "out",
                    documentId: doc.id,
                    date: todayISO(),
                    // Gross cleared off the invoice = received + withheld.
                    amountCents: amt + whtC,
                    whtCents: whtC,
                    method,
                    bankAccountId: bankId === "" ? null : bankId,
                    reference: reference || undefined,
                  });
                  setShowPay(false);
                })
              }
            >
              {pending ? "Saving…" : `Record ${fmtKES(parseKES(amount) || 0)}`}
            </button>
            <span className="text-[12px] text-[var(--color-ink-400)]">
              Balance due: {fmtKES(balanceDue)}
              {doc.type === "invoice" && (
                <>
                  {" · "}Clears {fmtKES((parseKES(amount) || 0) + (parseKES(wht) || 0))} (received + WHT)
                  {whtSuggestionCents
                    ? " · 2% withholding VAT filled in — this customer is a withholding agent"
                    : " · If the customer withheld tax, enter the WHT — it counts as paid."}
                </>
              )}
            </span>
          </div>
        </div>
      )}

      {showRequestPayment && (
        <div className="card p-4 grid grid-cols-2 lg:grid-cols-4 gap-3 items-end border-[var(--color-accent-200)] bg-[var(--color-accent-50)]/50">
          {(gateways?.length || 0) > 1 && (
            <label className="block">
              <span className="text-[12px] font-medium text-[var(--color-ink-600)]">Gateway</span>
              <select className={inputCls + " w-full mt-1"} value={gwId} onChange={(e) => setGwId(e.target.value)}>
                {gateways?.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </label>
          )}
          <label className="block">
            <span className="text-[12px] font-medium text-[var(--color-ink-600)]">Customer Phone</span>
            <input className={inputCls + " w-full mt-1"} placeholder="2547..." value={gwPhone} onChange={(e) => setGwPhone(e.target.value)} />
          </label>
          <label className="block">
            <span className="text-[12px] font-medium text-[var(--color-ink-600)]">Amount (KSh)</span>
            <input className={inputCls + " w-full mt-1"} value={gwAmount} onChange={(e) => setGwAmount(e.target.value)} />
          </label>
          <div className="col-span-full flex items-center gap-3">
            <button
              className={primary}
              disabled={pending}
              onClick={() =>
                run(async () => {
                  const amt = parseKES(gwAmount);
                  if (!amt || amt <= 0) throw new Error("Enter a valid amount");
                  if (!gwPhone) throw new Error("Enter phone number");
                  if (!gwId) throw new Error("No gateway selected");
                  const res = await requestPaymentAction(doc.id, gwPhone, amt, gwId);
                  if (res && "error" in res && res.error) throw new Error(res.error);
                  setShowRequestPayment(false);
                  if (res && "demo" in res && res.demo) {
                    // Demo company: the payment was simulated and is already applied.
                    window.dispatchEvent(new CustomEvent("zeno-demo-paid"));
                    router.refresh();
                    return;
                  }
                  alert("Payment request sent to customer's phone!");
                })
              }
            >
              {pending ? "Sending…" : "Send STK Push"}
            </button>
          </div>
        </div>
      )}

      {showPayout && (
        <div className="card p-4 grid grid-cols-2 lg:grid-cols-4 gap-3 items-end border-[var(--color-accent-200)] bg-[var(--color-accent-50)]/50">
          {(gateways?.length || 0) > 1 && (
            <label className="block">
              <span className="text-[12px] font-medium text-[var(--color-ink-600)]">Gateway</span>
              <select className={inputCls + " w-full mt-1"} value={gwId} onChange={(e) => setGwId(e.target.value)}>
                {gateways?.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </label>
          )}
          <label className="block">
            <span className="text-[12px] font-medium text-[var(--color-ink-600)]">Destination Type</span>
            <select className={inputCls + " w-full mt-1"} value={gwDestType} onChange={(e) => setGwDestType(e.target.value as any)}>
              <option value="phone">Mobile Number (B2C)</option>
              <option value="till">Till Number (Buy Goods)</option>
              <option value="paybill">Paybill Number</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[12px] font-medium text-[var(--color-ink-600)]">Destination (Phone/Till/Paybill)</span>
            <input className={inputCls + " w-full mt-1"} value={gwPhone} onChange={(e) => setGwPhone(e.target.value)} />
          </label>
          {gwDestType === "paybill" && (
            <label className="block">
              <span className="text-[12px] font-medium text-[var(--color-ink-600)]">Account Number</span>
              <input className={inputCls + " w-full mt-1"} value={gwAccountNo} onChange={(e) => setGwAccountNo(e.target.value)} placeholder="Account at the paybill" />
            </label>
          )}
          <label className="block">
            <span className="text-[12px] font-medium text-[var(--color-ink-600)]">Amount (KSh)</span>
            <input className={inputCls + " w-full mt-1"} value={gwAmount} onChange={(e) => setGwAmount(e.target.value)} />
          </label>
          <div className="col-span-full flex items-center gap-3">
            <button
              className={primary}
              disabled={pending}
              onClick={() =>
                run(async () => {
                  if (!confirm("Are you sure you want to send this payout? Real money will be moved immediately.")) return;
                  const amt = parseKES(gwAmount);
                  if (!amt || amt <= 0) throw new Error("Enter a valid amount");
                  if (!gwPhone) throw new Error("Enter destination");
                  if (!gwId) throw new Error("No gateway selected");
                  if (gwDestType === "paybill" && !gwAccountNo.trim()) throw new Error("Enter the account number for the paybill");
                  const res = await payOutAction(doc.id, gwPhone, gwDestType, amt, gwId, gwAccountNo.trim() || undefined);
                  if (res && "error" in res && res.error) throw new Error(res.error);
                  setShowPayout(false);
                  alert("Payout dispatched — it will be recorded once the gateway confirms the transfer.");
                })
              }
            >
              {pending ? "Processing…" : "Confirm Payout"}
            </button>
          </div>
        </div>
      )}
      {error && (
        <div className="text-[13px] text-[var(--color-bad)] flex items-center gap-2">
          {error}
          {error === STALE_ACTION_MESSAGE && (
            <button onClick={() => window.location.reload()} className="underline font-medium shrink-0">
              Refresh
            </button>
          )}
        </div>
      )}
    </div>
  );
}
