/** Homepage FAQ. Rendered on the page and reused verbatim for the FAQPage
 *  JSON-LD in src/app/page.tsx, so the schema never says anything the page doesn't. */
export const SITE_FAQS: { q: string; a: string }[] = [
  {
    q: "Will the M-Pesa prompt work with my till or paybill?",
    a: "Yes. Zeno works with your own paybill or till through M-Pesa Daraja or Kopo Kopo, and we connect it for you during the trial.",
  },
  {
    q: "What does it cost?",
    a: "A one-time price of KSh 50,000 to KSh 100,000 depending on the modules you pick, plus KSh 1,000 per staff member a month. Pay by M-Pesa. Try it free for 30 days first.",
  },
  {
    q: "Does Zeno issue KRA eTIMS invoices?",
    a: "Not yet. Our eTIMS integration is built but not switched on. Until it is, issue your eTIMS invoices through KRA's own eTIMS tools. If that's a must for you today, ask us where it stands before you buy.",
  },
  {
    q: "I run everything on Excel. Is moving hard?",
    a: "Import your customers and items from Excel. We help you set up in the first week, free.",
  },
  {
    q: "What if I stop paying?",
    a: "Your books stay intact and you can export everything, any time.",
  },
];
