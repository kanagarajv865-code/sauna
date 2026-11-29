import type { NotificationTemplateKey } from "@privesauna/db";
import { formatAmsterdamDateTime, formatEuroCents } from "@privesauna/shared";

export type NotificationLocale = "nl" | "en" | "de";

export interface NotificationTemplatePayload {
  recipientName?: string | null;
  bookingNumber?: string;
  locationName?: string;
  suiteName?: string;
  city?: string;
  startUtc?: Date | string;
  endUtc?: Date | string;
  guestCount?: number;
  totalCents?: number;
  refundCents?: number;
  reason?: string | null;
  partnerTradeName?: string;
  payoutPeriodLabel?: string;
  netCents?: number;
  sepaReference?: string | null;
  conflictSummary?: string;
  actionUrl?: string;
}

export interface RenderedNotificationEmail {
  subject: string;
  text: string;
  html: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normalizeLocale(locale?: string | null): NotificationLocale {
  if (locale === "en" || locale === "de") return locale;
  return "nl";
}

function formatStart(value?: Date | string): string {
  if (!value) return "-";
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? "-" : formatAmsterdamDateTime(d);
}

function wrapHtmlEmail(opts: {
  locale: NotificationLocale;
  heading: string;
  greeting: string;
  paragraphs: string[];
  details?: Array<{ label: string; value: string }>;
  ctaLabel?: string;
  ctaUrl?: string;
  footer: string;
}): string {
  const detailsRows = (opts.details ?? [])
    .map(
      (row) =>
        `<tr><td style="padding:6px 0;color:#66605A;font-size:13px;width:40%;">${escapeHtml(
          row.label,
        )}</td><td style="padding:6px 0;color:#1E1D1B;font-size:13px;font-weight:600;font-variant-numeric:tabular-nums;">${escapeHtml(
          row.value,
        )}</td></tr>`,
    )
    .join("");

  const bodyHtml = opts.paragraphs
    .map(
      (p) =>
        `<p style="margin:0 0 14px;color:#2E2B27;font-size:15px;line-height:1.6;">${escapeHtml(
          p,
        )}</p>`,
    )
    .join("");

  const ctaHtml =
    opts.ctaLabel && opts.ctaUrl
      ? `<p style="margin:24px 0;"><a href="${escapeHtml(
          opts.ctaUrl,
        )}" style="display:inline-block;background:#8F6B46;color:#FAF7F2;text-decoration:none;padding:12px 22px;border-radius:999px;font-size:14px;font-weight:600;">${escapeHtml(
          opts.ctaLabel,
        )}</a></p>`
      : "";

  return `<!doctype html>
<html lang="${opts.locale}">
<head><meta charset="utf-8" /><title>${escapeHtml(opts.heading)}</title></head>
<body style="margin:0;padding:24px;background:#FAF7F2;font-family:'Plus Jakarta Sans','Avenir Next','Trebuchet MS',sans-serif;">
  <div style="max-width:580px;margin:0 auto;background:#FFFFFF;border:1px solid #E8DFD3;border-radius:16px;overflow:hidden;">
    <div style="background:#1E1D1B;color:#FAF7F2;padding:22px 28px;">
      <div style="font-family:'Fraunces',Georgia,'Times New Roman',serif;font-size:24px;letter-spacing:-0.02em;">EigenSauna</div>
      <div style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#D6C7B2;margin-top:4px;">Privé wellness in Nederland</div>
    </div>
    <div style="padding:28px;">
      <h1 style="margin:0 0 14px;font-family:'Fraunces',Georgia,'Times New Roman',serif;font-size:24px;line-height:1.2;letter-spacing:-0.02em;color:#1E1D1B;">${escapeHtml(
        opts.heading,
      )}</h1>
      <p style="margin:0 0 14px;color:#2E2B27;font-size:15px;">${escapeHtml(opts.greeting)}</p>
      ${bodyHtml}
      ${
        detailsRows
          ? `<table style="width:100%;border-collapse:collapse;border-top:1px solid #EFE7DC;border-bottom:1px solid #EFE7DC;margin:18px 0;">${detailsRows}</table>`
          : ""
      }
      ${ctaHtml}
    </div>
    <div style="padding:16px 28px;background:#F6F1E9;color:#66605A;font-size:12px;line-height:1.5;">
      ${escapeHtml(opts.footer)}
    </div>
  </div>
</body>
</html>`;
}

export function renderNotificationTemplate(
  templateKey: NotificationTemplateKey,
  rawLocale: string | null | undefined,
  payload: NotificationTemplatePayload,
): RenderedNotificationEmail {
  const locale = normalizeLocale(rawLocale);
  const name = payload.recipientName?.trim() || (locale === "nl" ? "gast" : locale === "de" ? "Gast" : "guest");
  const bookingNumber = payload.bookingNumber ?? "-";
  const locationName = payload.locationName ?? "EigenSauna locatie";
  const suiteName = payload.suiteName ?? "Privé wellness suite";
  const when = formatStart(payload.startUtc);
  const totalFormatted =
    typeof payload.totalCents === "number" ? formatEuroCents(payload.totalCents) : "-";
  const refundFormatted =
    typeof payload.refundCents === "number" ? formatEuroCents(payload.refundCents) : "-";
  const netFormatted =
    typeof payload.netCents === "number" ? formatEuroCents(payload.netCents) : "-";

  const greeting =
    locale === "en" ? `Hello ${name},` : locale === "de" ? `Hallo ${name},` : `Beste ${name},`;
  const footer =
    locale === "en"
      ? "EigenSauna — Private wellness bookings across the Netherlands. Need help? Reply to support@eigensauna.local."
      : locale === "de"
        ? "EigenSauna — Private Wellness in den Niederlanden. Fragen? Schreiben Sie an support@eigensauna.local."
        : "EigenSauna — Privé sauna & wellness in Nederland. Vragen over je reservering? Mail naar support@eigensauna.local.";

  let heading = "";
  let subject = "";
  let paragraphs: string[] = [];
  let details: Array<{ label: string; value: string }> = [];
  let ctaLabel: string | undefined;

  switch (templateKey) {
    case "BOOKING_CONFIRMED_GUEST": {
      subject =
        locale === "en"
          ? `Booking confirmed: ${locationName} (${bookingNumber})`
          : locale === "de"
            ? `Buchung bestätigt: ${locationName} (${bookingNumber})`
            : `Boeking bevestigd: ${locationName} (${bookingNumber})`;
      heading =
        locale === "en"
          ? "Your private sauna session is confirmed"
          : locale === "de"
            ? "Ihre private Wellness-Buchung ist bestätigt"
            : "Je privé sauna sessie is bevestigd";
      paragraphs = [
        locale === "en"
          ? `Thank you for booking via EigenSauna. Your private session at ${locationName} is confirmed.`
          : locale === "de"
            ? `Vielen Dank für Ihre Buchung bei EigenSauna. Ihr privater Aufenthalt bei ${locationName} ist bestätigt.`
            : `Bedankt voor je reservering bij EigenSauna. Je privé wellness sessie bij ${locationName} staat definitief vast.`,
      ];
      details = [
        { label: locale === "en" ? "Booking number" : locale === "de" ? "Buchungsnummer" : "Boekingsnummer", value: bookingNumber },
        { label: locale === "en" ? "Location" : locale === "de" ? "Standort" : "Locatie", value: locationName },
        { label: "Suite", value: suiteName },
        { label: locale === "en" ? "Date & time" : locale === "de" ? "Datum & Uhrzeit" : "Datum & tijd", value: when },
        { label: locale === "en" ? "Total (incl. VAT)" : locale === "de" ? "Gesamt (inkl. MwSt.)" : "Totaal (incl. btw)", value: totalFormatted },
      ];
      ctaLabel = locale === "en" ? "View booking" : locale === "de" ? "Buchung ansehen" : "Bekijk je boeking";
      break;
    }

    case "BOOKING_CONFIRMED_PARTNER": {
      subject =
        locale === "en"
          ? `New EigenSauna booking ${bookingNumber} — ${suiteName}`
          : locale === "de"
            ? `Neue EigenSauna Buchung ${bookingNumber} — ${suiteName}`
            : `Nieuwe EigenSauna boeking ${bookingNumber} — ${suiteName}`;
      heading =
        locale === "en"
          ? "New confirmed booking received"
          : locale === "de"
            ? "Neue bestätigte Buchung eingegangen"
            : "Nieuwe bevestigde boeking ontvangen";
      paragraphs = [
        locale === "en"
          ? `A guest has completed payment for ${suiteName} at ${locationName}.`
          : locale === "de"
            ? `Ein Gast hat eine Buchung für ${suiteName} bei ${locationName} bezahlt.`
            : `Er is zojuist een betaalde boeking binnengekomen voor ${suiteName} bij ${locationName}.`,
      ];
      details = [
        { label: "Boekingsnummer", value: bookingNumber },
        { label: "Suite", value: suiteName },
        { label: "Starttijd", value: when },
        { label: "Bruto bedrag", value: totalFormatted },
      ];
      ctaLabel = locale === "en" ? "Open partner portal" : locale === "de" ? "Partnerportal öffnen" : "Open partnerportaal";
      break;
    }

    case "BOOKING_CANCELLED_GUEST": {
      subject =
        locale === "en"
          ? `Booking cancelled: ${bookingNumber}`
          : locale === "de"
            ? `Buchung storniert: ${bookingNumber}`
            : `Boeking geannuleerd: ${bookingNumber}`;
      heading =
        locale === "en"
          ? "Your booking has been cancelled"
          : locale === "de"
            ? "Ihre Buchung wurde storniert"
            : "Je boeking is geannuleerd";
      paragraphs = [
        locale === "en"
          ? `Your reservation ${bookingNumber} at ${locationName} has been cancelled.`
          : locale === "de"
            ? `Ihre Buchung ${bookingNumber} bei ${locationName} wurde storniert.`
            : `Je reservering ${bookingNumber} bij ${locationName} is geannuleerd.`,
        ...(payload.reason ? [`Reden: ${payload.reason}`] : []),
      ];
      details = [
        { label: "Boekingsnummer", value: bookingNumber },
        { label: "Locatie", value: locationName },
        { label: "Terugbetaling", value: refundFormatted },
      ];
      break;
    }

    case "BOOKING_CANCELLED_PARTNER": {
      subject =
        locale === "en"
          ? `Booking cancelled: ${bookingNumber} (${suiteName})`
          : locale === "de"
            ? `Buchung storniert: ${bookingNumber} (${suiteName})`
            : `Boeking geannuleerd: ${bookingNumber} (${suiteName})`;
      heading =
        locale === "en"
          ? "Reservation cancelled & slot released"
          : locale === "de"
            ? "Buchung storniert & Zeitfenster freigegeben"
            : "Boeking geannuleerd & tijdslot vrijgegeven";
      paragraphs = [
        locale === "en"
          ? `Booking ${bookingNumber} for ${suiteName} was cancelled and the time slot has been released.`
          : locale === "de"
            ? `Die Buchung ${bookingNumber} für ${suiteName} wurde storniert und das Zeitfenster freigegeben.`
            : `Boeking ${bookingNumber} voor ${suiteName} is geannuleerd. Het tijdslot is direct weer beschikbaar gesteld.`,
      ];
      details = [
        { label: "Boekingsnummer", value: bookingNumber },
        { label: "Suite", value: suiteName },
        { label: "Oorspronkelijke start", value: when },
      ];
      break;
    }

    case "BOOKING_REMINDER_24H": {
      subject =
        locale === "en"
          ? `Tomorrow: your private sauna at ${locationName}`
          : locale === "de"
            ? `Morgen: Ihr privater Wellness-Termin bei ${locationName}`
            : `Morgen is het zover: privé sauna bij ${locationName}`;
      heading =
        locale === "en"
          ? "See you tomorrow for your private wellness session"
          : locale === "de"
            ? "Bis morgen zu Ihrer privaten Wellness-Auszeit"
            : "Tot morgen bij je privé wellness sessie";
      paragraphs = [
        locale === "en"
          ? `Just a friendly reminder that your session at ${locationName} (${suiteName}) starts tomorrow.`
          : locale === "de"
            ? `Eine kurze Erinnerung: Ihr Aufenthalt bei ${locationName} (${suiteName}) beginnt morgen.`
            : `Een vriendelijke herinnering dat je reservering bij ${locationName} (${suiteName}) morgen start.`,
      ];
      details = [
        { label: "Boekingsnummer", value: bookingNumber },
        { label: "Locatie", value: `${locationName}${payload.city ? ` (${payload.city})` : ""}` },
        { label: "Datum & tijd", value: when },
      ];
      ctaLabel = locale === "en" ? "Booking details" : locale === "de" ? "Buchungsdetails" : "Bekijk details";
      break;
    }

    case "BOOKING_REMINDER_2H": {
      subject =
        locale === "en"
          ? `In 2 hours: ${locationName} (${suiteName})`
          : locale === "de"
            ? `In 2 Stunden: ${locationName} (${suiteName})`
            : `Over 2 uur: je sessie bij ${locationName}`;
      heading =
        locale === "en"
          ? "Your private sauna starts in 2 hours"
          : locale === "de"
            ? "Ihre private Sauna startet in 2 Stunden"
            : "Je privé sauna start over 2 uur";
      paragraphs = [
        locale === "en"
          ? `Everything is being prepared for your arrival at ${locationName}.`
          : locale === "de"
            ? `Alles wird für Ihre Ankunft bei ${locationName} vorbereitet.`
            : `Alles wordt klaargemaakt voor je aankomst bij ${locationName}. Alvast veel ontspanning gewenst!`,
      ];
      details = [
        { label: "Suite", value: suiteName },
        { label: "Starttijd", value: when },
      ];
      break;
    }

    case "REVIEW_INVITE": {
      subject =
        locale === "en"
          ? `How was your visit to ${locationName}?`
          : locale === "de"
            ? `Wie war Ihr Besuch bei ${locationName}?`
            : `Hoe was je bezoek aan ${locationName}?`;
      heading =
        locale === "en"
          ? "Share your verified experience"
          : locale === "de"
            ? "Teilen Sie Ihre verifizierte Bewertung"
            : "Deel je geverifieerde ervaring";
      paragraphs = [
        locale === "en"
          ? `We hope you enjoyed ${suiteName} at ${locationName}. Leave a short verified review to help other guests.`
          : locale === "de"
            ? `Wir hoffen, Sie haben ${suiteName} bei ${locationName} genossen. Hinterlassen Sie eine kurze Bewertung.`
            : `We hopen dat je hebt genoten van ${suiteName} bij ${locationName}. Jouw geverifieerde review helpt andere gasten bij hun keuze.`,
      ];
      ctaLabel = locale === "en" ? "Write review" : locale === "de" ? "Bewertung schreiben" : "Schrijf een review";
      break;
    }

    case "CONFLICT_ALERT": {
      subject =
        locale === "en"
          ? `[Action required] Calendar conflict on ${suiteName}`
          : locale === "de"
            ? `[Aktion erforderlich] Kalenderkonflikt bei ${suiteName}`
            : `[Actie vereist] Kalenderconflict op ${suiteName}`;
      heading =
        locale === "en"
          ? "External calendar conflict detected"
          : locale === "de"
            ? "Externer Kalenderkonflikt erkannt"
            : "Extern kalenderconflict gedetecteerd";
      paragraphs = [
        payload.conflictSummary ??
          "Er is een overlap gedetecteerd tussen een externe agenda-afspraak en een EigenSauna boeking.",
      ];
      details = [
        { label: "Suite", value: suiteName },
        { label: "Boekingsnummer", value: bookingNumber },
      ];
      ctaLabel = "Bekijk conflict";
      break;
    }

    case "PARTNER_LOCATION_APPROVED": {
      subject =
        locale === "en"
          ? `Approved: ${locationName} is now live on EigenSauna`
          : locale === "de"
            ? `Freigegeben: ${locationName} ist jetzt live auf EigenSauna`
            : `Goedgekeurd: ${locationName} staat nu live op EigenSauna`;
      heading =
        locale === "en"
          ? "Your location has been approved"
          : locale === "de"
            ? "Ihr Standort wurde freigegeben"
            : "Je locatie is goedgekeurd";
      paragraphs = [
        locale === "en"
          ? `Great news! ${locationName} has been approved by the EigenSauna team and is now visible to guests.`
          : locale === "de"
            ? `Gute Nachrichten! ${locationName} wurde vom EigenSauna-Team freigegeben und ist nun sichtbar.`
            : `Goed nieuws! ${locationName} is goedgekeurd door het EigenSauna-team en direct boekbaar op het platform.`,
      ];
      ctaLabel = "Ga naar partnerportaal";
      break;
    }

    case "PARTNER_LOCATION_REJECTED": {
      subject =
        locale === "en"
          ? `Update needed for ${locationName} on EigenSauna`
          : locale === "de"
            ? `Änderungen erforderlich für ${locationName}`
            : `Aanpassingen nodig voor ${locationName} op EigenSauna`;
      heading =
        locale === "en"
          ? "Your location needs adjustments before going live"
          : locale === "de"
            ? "Ihr Standort benötigt Anpassungen"
            : "Je locatie heeft nog enkele aanpassingen nodig";
      paragraphs = [
        locale === "en"
          ? `Our moderation team reviewed ${locationName} and requested updates before publication.`
          : locale === "de"
            ? `Unser Moderationsteam hat ${locationName} geprüft und bittet um Anpassungen.`
            : `Ons team heeft ${locationName} beoordeeld en vraagt om enkele aanvullingen voordat de locatie live gaat.`,
        ...(payload.reason ? [`Toelichting: ${payload.reason}`] : []),
      ];
      ctaLabel = "Bewerk locatie";
      break;
    }

    case "PAYOUT_STATEMENT": {
      subject =
        locale === "en"
          ? `Payout statement ${payload.payoutPeriodLabel ?? ""} — ${netFormatted}`
          : locale === "de"
            ? `Auszahlungsbeleg ${payload.payoutPeriodLabel ?? ""} — ${netFormatted}`
            : `Uitbetalingsoverzicht ${payload.payoutPeriodLabel ?? ""} — ${netFormatted}`;
      heading =
        locale === "en"
          ? "Your EigenSauna payout has been processed"
          : locale === "de"
            ? "Ihre EigenSauna Auszahlung wurde verarbeitet"
            : "Je EigenSauna uitbetaling is verwerkt";
      paragraphs = [
        locale === "en"
          ? `The net payout for ${payload.partnerTradeName ?? "your organization"} has been marked as paid.`
          : locale === "de"
            ? `Die Nettoauszahlung für ${payload.partnerTradeName ?? "Ihr Unternehmen"} wurde als bezahlt markiert.`
            : `De netto uitbetaling voor ${payload.partnerTradeName ?? "je organisatie"} is verwerkt.`,
      ];
      details = [
        { label: "Periode", value: payload.payoutPeriodLabel ?? "-" },
        { label: "Netto uitbetaald", value: netFormatted },
        { label: "SEPA referentie", value: payload.sepaReference ?? "-" },
      ];
      ctaLabel = "Bekijk financiën";
      break;
    }
  }

  const textLines = [
    greeting,
    "",
    ...paragraphs,
    "",
    ...details.map((d) => `${d.label}: ${d.value}`),
    ...(payload.actionUrl ? ["", `${ctaLabel ?? "Link"}: ${payload.actionUrl}`] : []),
    "",
    footer,
  ];

  const html = wrapHtmlEmail({
    locale,
    heading,
    greeting,
    paragraphs,
    details,
    ...(ctaLabel && payload.actionUrl ? { ctaLabel, ctaUrl: payload.actionUrl } : {}),
    footer,
  });

  return {
    subject,
    text: textLines.join("\n").trim(),
    html,
  };
}
