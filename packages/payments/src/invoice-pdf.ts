import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { formatEuroCents } from "@privesauna/shared";

export type InvoiceDocumentType = "CUSTOMER_BOOKING" | "CREDIT_NOTE";

export interface InvoicePdfLine {
  description: string;
  quantity: number;
  subtotalCents: number;
  vatRateBps: number;
  vatCents: number;
  totalCents: number;
}

export interface InvoicePdfInput {
  documentType: InvoiceDocumentType;
  invoiceNumber: string;
  issuedAt: Date;
  issuerName: string;
  customerName: string;
  customerEmail: string;
  referenceLabel: string;
  referenceValue: string;
  lines: InvoicePdfLine[];
  subtotalCents: number;
  vatCents: number;
  totalCents: number;
}

const DOCUMENT_TITLE: Record<InvoiceDocumentType, string> = {
  CUSTOMER_BOOKING: "Factuur",
  CREDIT_NOTE: "Creditnota",
};

function formatDate(date: Date): string {
  return new Intl.DateTimeFormat("nl-NL", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Europe/Amsterdam",
  }).format(date);
}

/**
 * Renders a Dutch invoice or credit note. Amounts are passed in integer cents and
 * formatted only at the edge, so the PDF totals are always the stored totals.
 */
export async function renderInvoicePdf(input: InvoicePdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`${DOCUMENT_TITLE[input.documentType]} ${input.invoiceNumber}`);
  doc.setAuthor(input.issuerName);
  doc.setCreationDate(input.issuedAt);

  const page = doc.addPage([595.28, 841.89]);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.1, 0.1, 0.12);
  const muted = rgb(0.45, 0.45, 0.5);

  let y = 790;
  const text = (value: string, x: number, size = 10, font = regular, color = ink) => {
    page.drawText(value, { x, y, size, font, color });
  };

  text(input.issuerName, 50, 16, bold);
  y -= 30;
  text(DOCUMENT_TITLE[input.documentType], 50, 22, bold);
  text(input.invoiceNumber, 400, 12, bold);
  y -= 16;
  text(`Datum: ${formatDate(input.issuedAt)}`, 400, 10, regular, muted);
  y -= 50;

  text("Aan", 50, 9, bold, muted);
  y -= 14;
  text(input.customerName, 50, 11);
  y -= 14;
  text(input.customerEmail, 50, 10, regular, muted);
  y -= 14;
  text(`${input.referenceLabel}: ${input.referenceValue}`, 50, 10, regular, muted);
  y -= 50;

  page.drawRectangle({ x: 50, y: y - 4, width: 495, height: 18, color: rgb(0.93, 0.94, 0.96) });
  text("Omschrijving", 56, 9, bold);
  text("Aantal", 330, 9, bold);
  text("Excl. btw", 380, 9, bold);
  text("btw", 455, 9, bold);
  text("Totaal", 500, 9, bold);
  y -= 22;

  for (const line of input.lines) {
    text(line.description, 56, 10);
    text(String(line.quantity), 335, 10);
    text(formatEuroCents(line.subtotalCents), 380, 10);
    text(`${(line.vatRateBps / 100).toFixed(0)}%`, 455, 10);
    text(formatEuroCents(line.totalCents), 500, 10);
    y -= 18;
  }

  y -= 12;
  const summaryX = 380;
  const summary = (label: string, value: string, font = regular) => {
    page.drawText(label, { x: summaryX, y, size: 10, font, color: ink });
    page.drawText(value, { x: 500, y, size: 10, font, color: ink });
    y -= 16;
  };
  summary("Subtotaal excl. btw", formatEuroCents(input.subtotalCents));
  summary("btw", formatEuroCents(input.vatCents));
  summary("Totaal", formatEuroCents(input.totalCents), bold);

  page.drawText(
    input.documentType === "CREDIT_NOTE"
      ? "Deze creditnota verrekent een terugbetaling met de oorspronkelijke factuur."
      : "Bedankt voor je boeking bij EigenSauna.",
    { x: 50, y: 90, size: 9, font: regular, color: muted },
  );

  return doc.save();
}
