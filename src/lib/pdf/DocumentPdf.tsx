/* eslint-disable jsx-a11y/alt-text */
import React from "react";
import { Document, Page, Text, View, Image, StyleSheet, Link } from "@react-pdf/renderer";
import { fmtKES } from "@/lib/money";
import { TAX_CLASSES, type TaxClass } from "@/lib/tax";
import { displayDocument } from "@/lib/doc-display";
import { fmtMoney } from "@/lib/currency";

/**
 * Branded PDF for invoices, quotes and credit notes.
 * Branding comes from the org record: logoUrl + brandColor.
 * Layout follows the KRA eTIMS tax-invoice requirements (PINs, per-class
 * VAT breakdown, CU number, verification QR).
 */

export interface PdfOrg {
  invoiceTemplate?: string | null;
  quoteTemplate?: string | null;
  name: string;
  kraPin?: string | null;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  website?: string | null;
  logoUrl?: string | null;
  brandColor: string;
  customDocumentColumnName?: string | null;
  documentFooterText?: string | null;
  paymentInfoText?: string | null;
  termsText?: string | null;
}

export interface PdfLine {
  /** Catalog item name, when the line came from one. */
  itemName?: string | null;
  description: string;
  qty: number;
  unitPriceCents: number;
  taxClass: string;
  taxRateBp: number;
  netCents: number;
  taxCents: number;
  grossCents: number;
  discountPct?: number | null;
  fxUnitPriceCents?: number | null;
  customColumnValue?: string | null;
  isHeading?: boolean;
}

export interface PdfDoc {
  type: string;
  number: string;
  date: string;
  dueDate?: string | null;
  status: string;
  notes?: string | null;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  paidCents: number;
  taxInclusive?: boolean;
  discountType?: string | null;
  discountValue?: number;
  currency?: string | null;
  fxRate?: number | null;
  cuInvoiceNumber?: string | null;
  cuSerial?: string | null;
  createdByName?: string | null;
  createdByRole?: string | null;
}

export interface PdfContact {
  displayName: string;
  address?: string | null;
  city?: string | null;
  kraPin?: string | null;
}

const titles: Record<string, string> = {
  invoice: "TAX INVOICE",
  quote: "QUOTATION",
  credit_note: "CREDIT NOTE",
  expense: "EXPENSE",
  bill: "BILL",
  purchase_order: "PURCHASE ORDER",
};

/** Status badge shown near the top of every PDF — label + color, per doc type and payment state. */
function statusBadge(doc: PdfDoc): { label: string; color: string } | null {
  const today = new Date().toISOString().slice(0, 10);
  const isPayable = ["invoice", "bill", "expense"].includes(doc.type);

  if (doc.status === "void") return { label: "VOID", color: "#86868b" };
  if (doc.status === "declined") return { label: "DECLINED", color: "#c0392b" };
  if (doc.status === "accepted") return { label: "ACCEPTED", color: "#1f8a4c" };
  if (doc.status === "draft") return { label: "DRAFT", color: "#86868b" };
  if (doc.status === "paid") return { label: "PAID", color: "#1f8a4c" };
  if (doc.status === "partial") return { label: "PARTIALLY PAID", color: "#b8860b" };
  if (doc.status === "open") {
    if (isPayable) {
      if (doc.dueDate && doc.dueDate < today) return { label: "OVERDUE", color: "#c0392b" };
      return { label: "UNPAID", color: "#c0392b" };
    }
    if (doc.type === "quote") return { label: "AWAITING RESPONSE", color: "#b8860b" };
    return { label: "OPEN", color: "#b8860b" };
  }
  return null;
}

function StatusBadgeText({ doc, style }: { doc: PdfDoc; style?: Record<string, unknown> }) {
  const badge = statusBadge(doc);
  if (!badge) return null;
  return <Text style={{ fontFamily: "Helvetica-Bold", marginTop: 2, color: badge.color, ...(style || {}) }}>{badge.label}</Text>;
}

const roleLabels: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  accountant: "Accountant",
  sales: "Sales",
  hr: "HR",
  inventory: "Inventory",
  staff: "Staff",
};

/** "Sales Agent" line — who on staff created this document, shown next to the doc number/date. */
function CreatedByLine({ doc, style }: { doc: PdfDoc; style?: Record<string, unknown> }) {
  if (!doc.createdByName) return null;
  const roleLabel = doc.createdByRole ? roleLabels[doc.createdByRole] || doc.createdByRole : null;
  return (
    <Text style={{ fontSize: 8, color: "#6e6e73", marginTop: 2, ...(style || {}) }}>
      Sales Agent: {doc.createdByName}{roleLabel ? ` (${roleLabel})` : ""}
    </Text>
  );
}

const dateLabels: Record<string, string> = {
  invoice: "Invoice Date",
  quote: "Quote Date",
  bill: "Bill Date",
  credit_note: "Credit Note Date",
  purchase_order: "PO Date",
  expense: "Expense Date",
};

const billToLabels: Record<string, string> = {
  quote: "Quote for",
  purchase_order: "Quote for",
  expense: "Expense for",
};

/**
 * Item name on top, description beneath it.
 *
 * Picking a catalog item seeds the description with the item's name, which the
 * user then usually replaces with the specifics ("1.2 by 2.1m") — so printing
 * the description alone loses what was actually sold. When the two are still
 * identical, or the line was typed freehand with no item behind it, only one
 * line is printed so nothing reads as duplicated.
 */
function DescCell({ line, s }: { line: PdfLine; s: ReturnType<typeof makeStyles> }) {
  const name = line.itemName?.trim();
  const desc = line.description?.trim();
  const showBoth = !!name && !!desc && name.toLowerCase() !== desc.toLowerCase();

  return (
    <View style={s.cDesc}>
      <Text style={showBoth ? s.itemName : undefined}>{name || desc}</Text>
      {showBoth && <Text style={s.itemDesc}>{desc}</Text>}
    </View>
  );
}

function billToLabel(type: string): string {
  return billToLabels[type] || "Bill To";
}

function makeStyles(brand: string) {
  return StyleSheet.create({
    page: { paddingTop: 42, paddingLeft: 42, paddingRight: 42, paddingBottom: 140, fontSize: 9.5, fontFamily: "Helvetica", color: "#1d1d1f" },
    headerRow: { flexDirection: "row", justifyContent: "space-between" },
    logo: { maxWidth: 130, maxHeight: 52, objectFit: "contain", objectPosition: "left", marginBottom: 12 },
    orgName: { fontSize: 10.5, fontFamily: "Helvetica-Bold", marginBottom: 3 },
    muted: { color: "#6e6e73", marginTop: 2 },
    link: { color: brand, marginTop: 2, textDecoration: "underline" },
    docTitle: { fontSize: 19, fontFamily: "Helvetica-Bold", color: brand, textAlign: "right" },
    metaRight: { textAlign: "right", marginTop: 4, lineHeight: 1.5 },
    billTo: { marginTop: 26 },
    sectionLabel: {
      fontSize: 7.5,
      color: "#6e6e73",
      textTransform: "uppercase",
      letterSpacing: 0.8,
      marginBottom: 4,
    },
    bold: { fontFamily: "Helvetica-Bold" },
    table: { marginTop: 22 },
    thRow: {
      flexDirection: "row",
      backgroundColor: brand,
      paddingVertical: 6,
      paddingHorizontal: 4,
      marginBottom: 2,
      borderRadius: 4,
    },
    th: { fontSize: 7.5, fontFamily: "Helvetica-Bold", color: "#ffffff", textTransform: "uppercase", letterSpacing: 0.6 },
    tr: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: "#e8e8ed", paddingVertical: 5.5, paddingHorizontal: 4 },
    cNum: { width: "5%" },
    cDesc: { width: "35%", paddingRight: 6 },
    cDescShrunk: { width: "25%", paddingRight: 6 },
    itemName: { fontFamily: "Helvetica-Bold" },
    itemDesc: { color: "#6e6e73", fontSize: 8.5, marginTop: 1.5 },
    cCustom: { width: "15%", paddingRight: 6 },
    cQty: { width: "10%", textAlign: "right" },
    cPrice: { width: "17%", textAlign: "right" },
    cVat: { width: "13%", textAlign: "center" },
    cAmount: { width: "20%", textAlign: "right" },
    bottomRow: { flexDirection: "row", justifyContent: "space-between", marginTop: 18, gap: 24 },
    // Left column shrinks and wraps instead of running under the totals.
    vatCol: { flex: 1, flexShrink: 1, minWidth: 0 },
    totals: { width: 200 },
    totalLine: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2.5 },
    grandTotal: {
      flexDirection: "row",
      justifyContent: "space-between",
      borderTopWidth: 1.4,
      borderTopColor: brand,
      marginTop: 4,
      paddingTop: 5,
    },
    grandText: { fontSize: 12, fontFamily: "Helvetica-Bold", color: brand },
    docFooterText: {
      marginTop: 24,
      paddingTop: 12,
      borderTopWidth: 0.5,
      borderTopColor: "#e8e8ed",
      fontSize: 8,
      color: "#1d1d1f",
      lineHeight: 1.4,
    },
    docFooterHeading: {
      fontSize: 9.5,
      fontFamily: "Helvetica-Bold",
      textTransform: "uppercase",
      letterSpacing: 0.6,
      marginBottom: 4,
    },
    docFooterBody: {
      fontSize: 9.5,
      fontFamily: "Helvetica-Bold",
      lineHeight: 1.4,
    },
    footer: {
      position: "absolute",
      bottom: 36,
      left: 42,
      right: 42,
      borderTopWidth: 0.5,
      borderTopColor: "#d2d2d7",
      paddingTop: 10,
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "flex-end",
    },
    demoTag: { color: "#b45309", fontFamily: "Helvetica-Bold", fontSize: 7.5, marginTop: 3 },
    qr: { width: 76, height: 76 },
  });
}

export function DocumentPdf({
  org,
  doc,
  contact,
  lines,
  qrDataUrl,
}: {
  org: PdfOrg;
  doc: PdfDoc;
  contact?: PdfContact | null;
  lines: PdfLine[];
  qrDataUrl?: string | null;
}) {
  const s = makeStyles(org.brandColor || "#0f766e");
  // A quote's dueDate is how long the offer stands, not when payment is due.
  const isQuote = doc.type === "quote";

  let template = "default";
  if (doc.type === "invoice") template = org.invoiceTemplate || "default";
  else if (doc.type === "quote") template = org.quoteTemplate || "default";
  // "default", "classic", "modern", "bold"
  // Each line's own amount (after its line discount); the whole-document
  // discount is listed under the totals instead of shrinking every line.
  // Everything shown in the document's own currency (KES unless chosen
  // otherwise); the KES figures stay in the books and the VAT note below.
  const discounts = displayDocument(
    { taxInclusive: !!doc.taxInclusive, discountType: doc.discountType ?? null, discountValue: doc.discountValue ?? 0, currency: doc.currency, fxRate: doc.fxRate },
    lines.map((l) => ({ ...l, discountPct: l.discountPct ?? 0 })),
  );
  const foreignDoc = discounts.currency !== "KES";
  const m = (c: number) => fmtMoney(c, discounts.currency);
  const lineShown = (l: PdfLine) => discounts.line({ ...l, discountPct: l.discountPct ?? 0 }).grossCents;
  const linePrice = (l: PdfLine) => discounts.line({ ...l, discountPct: l.discountPct ?? 0 }).unitPriceCents;
  const byClass = new Map<string, { net: number; tax: number }>();
  if (foreignDoc) {
    for (const [cls, v] of Object.entries(discounts.byClass)) byClass.set(cls, { net: v!.netCents, tax: v!.taxCents });
  } else {
    for (const l of lines) {
      const b = byClass.get(l.taxClass) ?? { net: 0, tax: 0 };
      b.net += l.netCents;
      b.tax += l.taxCents;
      byClass.set(l.taxClass, b);
    }
  }

  return (
    <Document title={`${doc.number} — ${org.name}`}>
      <Page size="A4" style={s.page}>
        {/* Backgrounds */}
        {template === "beige" && <View fixed style={{ position: "absolute", top: -100, left: -100, width: 1000, height: 1500, backgroundColor: "#faf9f5", zIndex: -1 }} />}
        {template === "pastel" && <View fixed style={{ position: "absolute", top: -100, left: -100, width: 1000, height: 1500, backgroundColor: org.brandColor || "#0f766e", opacity: 0.05, zIndex: -1 }} />}

        {/* Header — split view: seller info left, doc title/bill-to/dates stacked right */}
        {template === "default" && (
          <View style={s.headerRow}>
            <View style={{ maxWidth: 260 }}>
              {org.logoUrl ? <Image style={s.logo} src={org.logoUrl} /> : null}
              <Text style={s.orgName}>{org.name}</Text>
              {org.address ? <Text style={s.muted}>{org.address}</Text> : null}
              {org.phone ? <Text style={s.muted}>{org.phone}</Text> : null}
              {org.email ? <Text style={s.muted}>{org.email}</Text> : null}
              {org.kraPin ? (
                <Text style={{ marginTop: 6 }}>
                  KRA PIN: <Text style={s.bold}>{org.kraPin}</Text>
                </Text>
              ) : null}
            </View>
            <View style={{ alignItems: "flex-end" }}>
              <Text style={s.docTitle}>{titles[doc.type] ?? doc.type.toUpperCase()}</Text>
              <Text style={{ fontSize: 10, fontFamily: "Helvetica-Bold", textAlign: "right", marginTop: 4 }}># {doc.number}</Text>
              <StatusBadgeText doc={doc} style={{ textAlign: "right", marginTop: 3 }} />

              <View style={{ alignItems: "flex-end", marginTop: 18 }}>
                <Text style={[s.sectionLabel, { textAlign: "right", marginBottom: 3 }]}>{billToLabel(doc.type)}</Text>
                <Text style={s.bold}>{contact?.displayName ?? "Walk-in customer"}</Text>
                {contact?.address ? <Text style={[s.muted, { textAlign: "right" }]}>{contact.address}</Text> : null}
                {contact?.city ? <Text style={[s.muted, { textAlign: "right" }]}>{contact.city}</Text> : null}
                {contact?.kraPin ? (
                  <Text style={{ textAlign: "right", marginTop: 3 }}>
                    Buyer PIN: <Text style={s.bold}>{contact.kraPin}</Text>
                  </Text>
                ) : null}
              </View>

              <View style={{ alignItems: "flex-end", marginTop: 16, lineHeight: 1.5 }}>
                <Text style={{ textAlign: "right" }}>{dateLabels[doc.type] || "Date"}: {doc.date}</Text>
                {doc.dueDate ? <Text style={{ textAlign: "right", marginTop: 2 }}>{isQuote ? "Valid until" : "Due Date"}: {doc.dueDate}</Text> : null}
                <CreatedByLine doc={doc} style={{ textAlign: "right", marginTop: 2 }} />
              </View>
            </View>
          </View>
        )}

        {template === "accent" && (
          <View style={{ marginBottom: 30 }}>
            {/* Header block */}
            <View style={{ backgroundColor: org.brandColor || "#2d2d2d", padding: 30, flexDirection: "row", justifyContent: "space-between", marginHorizontal: -42, marginTop: -42, paddingHorizontal: 42 }}>
               <View style={{ maxWidth: 220 }}>
                 {org.logoUrl ? <Image style={s.logo} src={org.logoUrl} /> : null}
                 <Text style={[s.orgName, { color: "#ffffff" }]}>{org.name}</Text>
                 {org.kraPin ? <Text style={{ marginTop: 3, color: "#ffffff", opacity: 0.8, fontSize: 8 }}>KRA PIN: {org.kraPin}</Text> : null}
               </View>
               <View>
                 <Text style={{ fontSize: 24, fontFamily: "Helvetica-Bold", color: "#ffffff", textAlign: "right" }}>{titles[doc.type] ?? doc.type.toUpperCase()}</Text>
                 <Text style={{ textAlign: "right", color: "#ffffff", opacity: 0.8, marginTop: 4, fontSize: 9 }}>No: {doc.number}</Text>
               </View>
            </View>
            {/* Accent line */}
            <View style={{ height: 4, backgroundColor: "#2d2d2d", marginHorizontal: -42 }} />
            
            <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 24 }}>
               <View>
                 <Text style={[s.docTitle, { textAlign: "left", fontSize: 9, color: "#1d1d1f", marginBottom: 4, textTransform: "uppercase" }]}>From:</Text>
                 <Text style={s.bold}>{org.name}</Text>
                 {org.address ? <Text style={s.muted}>{org.address}</Text> : null}
                 {org.phone ? <Text style={s.muted}>{org.phone}</Text> : null}
                 {org.email ? <Text style={s.muted}>{org.email}</Text> : null}
               </View>
               <View style={{ textAlign: "right", lineHeight: 1.5 }}>
                 <Text>Date: {doc.date}</Text>
                 {doc.dueDate ? <Text>{isQuote ? "Valid until" : "Due"}: {doc.dueDate}</Text> : null}
                 <StatusBadgeText doc={doc} />
                 <CreatedByLine doc={doc} />
               </View>
            </View>
          </View>
        )}

        {template === "minimalist" && (
          <View style={{ marginBottom: 12 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", borderBottomWidth: 1, borderBottomColor: "#e8e8ed", paddingBottom: 24 }}>
              <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
                {org.logoUrl ? (
                   <Image style={{ width: 50, height: 50, borderRadius: 25, objectFit: "cover" }} src={org.logoUrl} />
                ) : (
                   <View style={{ width: 50, height: 50, borderRadius: 25, backgroundColor: "#1d1d1f", alignItems: "center", justifyContent: "center" }}>
                     <Text style={{ color: "#ffffff", fontSize: 20, fontFamily: "Helvetica-Bold" }}>{org.name.charAt(0)}</Text>
                   </View>
                )}
                <View>
                  <Text style={{ fontSize: 12, fontFamily: "Helvetica-Bold" }}>{org.name}</Text>
                  {org.kraPin ? <Text style={{ marginTop: 2, fontSize: 8 }}>KRA PIN: {org.kraPin}</Text> : null}
                </View>
              </View>
              <View>
                <Text style={{ fontSize: 28, fontFamily: "Helvetica", textAlign: "right", letterSpacing: 1, textTransform: "lowercase" }}>{doc.type}</Text>
              </View>
            </View>
            <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 16 }}>
               <View>
                 <Text style={s.sectionLabel}>Office</Text>
                 {org.address ? <Text style={s.muted}>{org.address}</Text> : null}
                 {org.phone ? <Text style={s.muted}>{org.phone}</Text> : null}
                 {org.email ? <Text style={s.muted}>{org.email}</Text> : null}
               </View>
               <View style={{ textAlign: "right", lineHeight: 1.5 }}>
                 <Text>No: <Text style={s.bold}>{doc.number}</Text></Text>
                 <Text>Date: {doc.date}</Text>
                 {doc.dueDate ? <Text>{isQuote ? "Valid until" : "Due"}: {doc.dueDate}</Text> : null}
                 <StatusBadgeText doc={doc} />
                 <CreatedByLine doc={doc} />
               </View>
            </View>
          </View>
        )}

        {template === "beige" && (
          <View style={{ marginBottom: 12 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
              <View>
                 {org.logoUrl ? <Image style={[s.logo, { marginBottom: 0 }]} src={org.logoUrl} /> : <Text style={[s.orgName, { fontSize: 12 }]}>{org.name}</Text>}
              </View>
              <Text style={[s.docTitle, { color: org.brandColor }]}>{titles[doc.type] ?? doc.type.toUpperCase()}</Text>
            </View>
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
               <View>
                 <Text style={s.bold}>{org.name}</Text>
                 {org.address ? <Text style={s.muted}>{org.address}</Text> : null}
                 {org.phone ? <Text style={s.muted}>{org.phone}</Text> : null}
                 {org.email ? <Text style={s.muted}>{org.email}</Text> : null}
                 {org.kraPin ? <Text style={{ marginTop: 3 }}>KRA PIN: <Text style={s.bold}>{org.kraPin}</Text></Text> : null}
               </View>
               <View style={s.metaRight}>
                 <Text>No: <Text style={s.bold}>{doc.number}</Text></Text>
                 <Text>Date: {doc.date}</Text>
                 {doc.dueDate ? <Text>{isQuote ? "Valid until" : "Due"}: {doc.dueDate}</Text> : null}
                 <StatusBadgeText doc={doc} />
                 <CreatedByLine doc={doc} />
               </View>
            </View>
            <View style={{ height: 1, backgroundColor: "#1d1d1f", marginTop: 20 }} />
          </View>
        )}

        {template === "sleek" && (
          <View style={{ marginBottom: 12, marginTop: 10 }}>
             <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 20 }}>
               <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                 {org.logoUrl ? <Image style={{ width: 30, height: 30, objectFit: "contain" }} src={org.logoUrl} /> : <View style={{ width: 16, height: 16, backgroundColor: "#1d1d1f" }} />}
                 <Text style={[s.orgName, { fontSize: 11 }]}>{org.name}</Text>
               </View>
               <View>
                 <Text style={{ fontSize: 20, fontFamily: "Helvetica-Bold", letterSpacing: 2 }}>{titles[doc.type] ?? doc.type.toUpperCase()}</Text>
                 <Text style={{ fontSize: 8, textAlign: "right", marginTop: 4 }}>DATE: {doc.date} | NO: {doc.number}</Text>
                 <StatusBadgeText doc={doc} style={{ fontSize: 8, textAlign: "right" }} />
                 <CreatedByLine doc={doc} style={{ textAlign: "right" }} />
               </View>
             </View>
             <View style={{ flexDirection: "row", justifyContent: "space-between", backgroundColor: "#f5f5f7", padding: 10 }}>
               <View>
                 <Text style={[s.sectionLabel, { marginBottom: 4 }]}>From</Text>
                 {org.address ? <Text style={s.muted}>{org.address}</Text> : null}
                 {org.phone ? <Text style={s.muted}>{org.phone}</Text> : null}
                 {org.email ? <Text style={s.muted}>{org.email}</Text> : null}
                 {org.kraPin ? <Text style={{ marginTop: 2, fontSize: 8 }}>KRA PIN: {org.kraPin}</Text> : null}
               </View>
             </View>
          </View>
        )}

        {template === "pastel" && (
          <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 12 }}>
            <View style={{ maxWidth: 260 }}>
              {org.logoUrl ? <Image style={s.logo} src={org.logoUrl} /> : null}
              <Text style={[s.orgName, { color: org.brandColor, fontSize: 11 }]}>{org.name}</Text>
              {org.address ? <Text style={s.muted}>{org.address}</Text> : null}
              {org.phone ? <Text style={s.muted}>{org.phone}</Text> : null}
              {org.email ? <Text style={s.muted}>{org.email}</Text> : null}
              {org.kraPin ? <Text style={{ marginTop: 3 }}>KRA PIN: <Text style={s.bold}>{org.kraPin}</Text></Text> : null}
            </View>
            <View>
              <Text style={[s.docTitle, { color: "#1d1d1f", fontSize: 24 }]}>{titles[doc.type] ?? doc.type.toUpperCase()}</Text>
              <Text style={{ textAlign: "right", fontSize: 10, color: org.brandColor, marginTop: 4, fontFamily: "Helvetica-Bold" }}>{doc.date}</Text>
              <View style={s.metaRight}>
                <Text>No: <Text style={s.bold}>{doc.number}</Text></Text>
                {doc.dueDate ? <Text>{isQuote ? "Valid until" : "Due"}: {doc.dueDate}</Text> : null}
                <StatusBadgeText doc={doc} />
                <CreatedByLine doc={doc} />
              </View>
            </View>
          </View>
        )}

        {/* Bill to — folded into the split header for "default"; other templates keep it as its own block */}
        {template !== "default" && (
          <View style={s.billTo}>
            <Text style={s.sectionLabel}>{billToLabel(doc.type)}</Text>
            <Text style={s.bold}>{contact?.displayName ?? "Walk-in customer"}</Text>
            {contact?.address ? <Text style={s.muted}>{contact.address}</Text> : null}
            {contact?.city ? <Text style={s.muted}>{contact.city}</Text> : null}
            {contact?.kraPin ? (
              <Text>
                Buyer PIN: <Text style={s.bold}>{contact.kraPin}</Text>
              </Text>
            ) : null}
          </View>
        )}

        {/* Line items */}
        <View style={s.table}>
          {(() => {
            const isTinted = template === "pastel" || template === "beige";
            const isMinimal = template === "minimalist" || template === "sleek";
            const thStyle = {
              backgroundColor: isMinimal ? "#f5f5f7" : org.brandColor || "#0f766e",
              color: isMinimal ? "#1d1d1f" : "#ffffff",
            };
            return (
              <View style={[s.thRow, { backgroundColor: thStyle.backgroundColor }]}>
                <Text style={[s.th, s.cNum, { color: thStyle.color }]}>#</Text>
                <Text style={[s.th, s.cDesc, { color: thStyle.color }]}>Description</Text>
                <Text style={[s.th, s.cQty, { color: thStyle.color }]}>Qty</Text>
                <Text style={[s.th, s.cPrice, { color: thStyle.color }]}>Unit price</Text>
                <Text style={[s.th, s.cVat, { color: thStyle.color }]}>VAT</Text>
                <Text style={[s.th, s.cAmount, { color: thStyle.color }]}>Amount</Text>
              </View>
            );
          })()}
          {(() => {
            if (org.customDocumentColumnName && !lines.some((l) => l.isHeading)) {
              const grouped = new Map<string, typeof lines>();
              for (const l of lines) {
                const cat = l.customColumnValue || "Uncategorized";
                if (!grouped.has(cat)) grouped.set(cat, []);
                grouped.get(cat)!.push(l);
              }
              const isTinted = template === "pastel" || template === "beige";
              const isMinimal = template === "minimalist" || template === "sleek";
              
              const thBg = isMinimal ? "#f5f5f7" : (isTinted ? org.brandColor : org.brandColor);
              const thText = isMinimal ? "#1d1d1f" : "#ffffff";
              
              const elements = [];
              let seq = 0;
              for (const [cat, catLines] of grouped.entries()) {
                elements.push(
                  <View key={`cat-${cat}`} style={[s.tr, { backgroundColor: "#f5f5f7", borderBottom: "0.5px solid #d2d2d7" }]} wrap={false}>
                    <Text style={{ width: "100%", fontSize: 9, fontWeight: "bold", paddingHorizontal: 6, paddingVertical: 4 }}>{cat}</Text>
                  </View>
                );
                for (const l of catLines) {
                  seq++;
                  elements.push(
                    <View style={s.tr} key={`line-${cat}-${l.description}-${l.qty}-${elements.length}`} wrap={false}>
                      <Text style={s.cNum}>{seq}</Text>
                      <DescCell line={l} s={s} />
                      <Text style={s.cQty}>{l.qty}</Text>
                      <Text style={s.cPrice}>{m(linePrice(l))}</Text>
                      <Text style={s.cVat}>
                        {TAX_CLASSES[l.taxClass as TaxClass]?.etimsCode ?? ""} ({(l.taxRateBp / 100).toFixed(0)}%)
                      </Text>
                      <Text style={s.cAmount}>{m(lineShown(l))}</Text>
                    </View>
                  );
                }
              }
              return <>{elements}</>;
            }

            let seq = 0;
            return lines.map((l, i) => {
              if (l.isHeading) {
                return (
                  <View key={i} style={[s.tr, { backgroundColor: "#f5f5f7", borderBottom: "0.5px solid #d2d2d7" }]} wrap={false}>
                    <Text style={{ width: "100%", fontSize: 9, fontWeight: "bold", paddingHorizontal: 6, paddingVertical: 4 }}>{l.description}</Text>
                  </View>
                );
              }
              seq++;
              return (
                <View style={s.tr} key={i} wrap={false}>
                  <Text style={s.cNum}>{seq}</Text>
                  <DescCell line={l} s={s} />
                  <Text style={s.cQty}>{l.qty}</Text>
                  <Text style={s.cPrice}>{m(linePrice(l))}</Text>
                  <Text style={s.cVat}>
                    {TAX_CLASSES[l.taxClass as TaxClass]?.etimsCode ?? ""} ({(l.taxRateBp / 100).toFixed(0)}%)
                  </Text>
                  <Text style={s.cAmount}>{m(lineShown(l))}</Text>
                </View>
              );
            });
          })()}
        </View>

        {/* VAT summary + totals */}
        <View style={s.bottomRow}>
          <View style={s.vatCol}>
            <Text style={s.sectionLabel}>VAT summary</Text>
            {[...byClass.entries()].map(([cls, v]) => (
              <Text key={cls} style={{ paddingVertical: 1.5 }}>
                {TAX_CLASSES[cls as TaxClass]?.label ?? cls}: {m(v.net)} · VAT {m(v.tax)}
              </Text>
            ))}
            {foreignDoc && (
              <View style={{ paddingTop: 4 }}>
                <Text style={s.muted}>Exchange rate: 1 {discounts.currency} = KSh {discounts.rate}</Text>
                <Text style={s.muted}>In KES: VAT {fmtKES(doc.taxCents)} · Total {fmtKES(doc.totalCents)}</Text>
              </View>
            )}
          </View>
          <View style={s.totals}>
            {discounts.hasDiscount && (
              <View style={s.totalLine}>
                <Text style={s.muted}>{doc.taxInclusive ? "Subtotal (incl. VAT)" : "Subtotal"}</Text>
                <Text>{m(discounts.grossBeforeDiscountsCents)}</Text>
              </View>
            )}
            {discounts.lineDiscountCents > 0 && (
              <View style={s.totalLine}>
                <Text style={s.muted}>Line discounts</Text>
                <Text>− {m(discounts.lineDiscountCents)}</Text>
              </View>
            )}
            {discounts.documentDiscountCents > 0 && (
              <View style={s.totalLine}>
                <Text style={s.muted}>{discounts.documentDiscountLabel}</Text>
                <Text>− {m(discounts.documentDiscountCents)}</Text>
              </View>
            )}
            <View style={s.totalLine}>
              <Text style={s.muted}>{discounts.hasDiscount ? "Subtotal before VAT" : "Subtotal"}</Text>
              <Text>{m(foreignDoc ? discounts.subtotalCents : doc.subtotalCents)}</Text>
            </View>
            <View style={s.totalLine}>
              <Text style={s.muted}>VAT</Text>
              <Text>{m(foreignDoc ? discounts.taxCents : doc.taxCents)}</Text>
            </View>
            <View style={s.grandTotal}>
              <Text style={s.grandText}>Total</Text>
              <Text style={s.grandText}>{m(foreignDoc ? discounts.totalCents : doc.totalCents)}</Text>
            </View>
            {doc.paidCents > 0 ? (
              <>
                <View style={s.totalLine}>
                  <Text style={{ color: "#1f8a4c" }}>Paid</Text>
                  <Text style={{ color: "#1f8a4c" }}>−{m(discounts.fromKes(doc.paidCents))}</Text>
                </View>
                <View style={s.totalLine}>
                  <Text style={s.bold}>Balance due</Text>
                  <Text style={s.bold}>{m(foreignDoc ? discounts.totalCents - discounts.fromKes(doc.paidCents) : doc.totalCents - doc.paidCents)}</Text>
                </View>
              </>
            ) : null}
          </View>
        </View>

        {/* Notes */}
        {["invoice", "quote", "credit_note"].includes(doc.type) && doc.notes ? (
          <View style={{ marginTop: 20 }}>
            <Text style={s.sectionLabel}>Notes</Text>
            <Text style={s.muted}>{doc.notes}</Text>
          </View>
        ) : null}

        {/* Payment info + Terms & Conditions — bold headings, normal-weight body.
            Not on quotes: a quotation isn't a payment request, so how-to-pay
            details and payment terms there are premature (accountant request). */}
        {["invoice", "credit_note"].includes(doc.type) && (org.paymentInfoText || org.termsText) ? (
          <View style={s.docFooterText}>
            {org.termsText ? (
              <View>
                <Text style={s.docFooterHeading}>Terms &amp; Conditions</Text>
                <Text style={s.docFooterBody}>{org.termsText}</Text>
              </View>
            ) : null}
            {org.paymentInfoText ? (
              <View style={{ marginTop: org.termsText ? 10 : 0 }}>
                <Text style={s.docFooterHeading}>Payment Information</Text>
                <Text style={[s.docFooterBody, s.bold]}>{org.paymentInfoText}</Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {/* Footer: eTIMS + QR */}
        <View style={s.footer} fixed>
          <View>
            {doc.type === "invoice" && doc.cuSerial ? (
              <>
                <Text style={s.muted}>CU Serial: {doc.cuSerial}</Text>
                <Text>
                  CU Invoice No: <Text style={s.bold}>{doc.cuInvoiceNumber ?? "—"}</Text>
                </Text>
                <Text style={s.demoTag}>DEMO: simulated control unit — not a fiscal document</Text>
              </>
            ) : (
              <Text style={s.muted}>{org.name}</Text>
            )}
            {org.website ? (
              <Link src={org.website} style={s.link}>
                {org.website.replace(/^https?:\/\//i, "")}
              </Link>
            ) : null}
          </View>
          {qrDataUrl ? (
            <View>
              <Image style={s.qr} src={qrDataUrl} />
              <Text style={[s.muted, { fontSize: 6.5, textAlign: "center", marginTop: 2 }]}>
                Scan to verify with KRA
              </Text>
            </View>
          ) : null}
        </View>
      </Page>
    </Document>
  );
}
