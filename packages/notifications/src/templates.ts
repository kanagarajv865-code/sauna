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

export function normalizeNotificationLocale(locale?: string | null): NotificationLocale {
  const normalized = locale?.trim().toLowerCase() ?? "";
  if (normalized === "en" || normalized.startsWith("en-") || normalized.startsWith("en_")) {
    return "en";
  }
  if (normalized === "de" || normalized.startsWith("de-") || normalized.startsWith("de_")) {
    return "de";
  }
  return "nl";
}

export function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n\0]+/g, " ").replace(/\s+/g, " ").trim();
}

export function sanitizeActionUrl(url?: string | null): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (!trimmed || /[\r\n\0]/.test(trimmed)) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return undefined;
    }
    return parsed.toString();
  } catch {
    return undefined;
  }
}

function toDateLocale(locale: NotificationLocale): "nl-NL" | "en-GB" | "de-DE" {
  if (locale === "en") return "en-GB";
  if (locale === "de") return "de-DE";
  return "nl-NL";
}

function toMoneyLocale(locale: NotificationLocale): "nl-NL" | "en-NL" | "de-DE" {
  if (locale === "en") return "en-NL";
  if (locale === "de") return "de-DE";
  return "nl-NL";
}

function formatStart(value: Date | string | undefined, locale: NotificationLocale): string {
  if (!value) return "-";
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? "-" : formatAmsterdamDateTime(d, toDateLocale(locale));
}

function formatMoney(cents: number | undefined, locale: NotificationLocale): string {
  if (typeof cents !== "number" || !Number.isSafeInteger(cents)) return "-";
  return formatEuroCents(cents, toMoneyLocale(locale));
}

function pickLocaleText(
  locale: NotificationLocale,
  texts: { nl: string; en: string; de: string },
): string {
  return texts[locale];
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
  const tagline = pickLocaleText(opts.locale, {
    nl: "Privé wellness in Nederland",
    en: "Private wellness in the Netherlands",
    de: "Private Wellness in den Niederlanden",
  });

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

  const safeCtaUrl = sanitizeActionUrl(opts.ctaUrl);
  const ctaHtml =
    opts.ctaLabel && safeCtaUrl
      ? `<p style="margin:24px 0;"><a href="${escapeHtml(
          safeCtaUrl,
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
      <div style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#D6C7B2;margin-top:4px;">${escapeHtml(tagline)}</div>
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
  const locale = normalizeNotificationLocale(rawLocale);
  const name =
    payload.recipientName?.trim() ||
    pickLocaleText(locale, { nl: "gast", en: "guest", de: "Gast" });
  const bookingNumber = payload.bookingNumber?.trim() || "-";
  const locationName =
    payload.locationName?.trim() ||
    pickLocaleText(locale, {
      nl: "EigenSauna locatie",
      en: "EigenSauna location",
      de: "EigenSauna Standort",
    });
  const suiteName =
    payload.suiteName?.trim() ||
    pickLocaleText(locale, {
      nl: "Privé wellness suite",
      en: "Private wellness suite",
      de: "Private Wellness-Suite",
    });
  const when = formatStart(payload.startUtc, locale);
  const totalFormatted = formatMoney(payload.totalCents, locale);
  const refundFormatted = formatMoney(payload.refundCents, locale);
  const netFormatted = formatMoney(payload.netCents, locale);
  const safeActionUrl = sanitizeActionUrl(payload.actionUrl);

  const greeting = pickLocaleText(locale, {
    nl: `Beste ${name},`,
    en: `Hello ${name},`,
    de: `Hallo ${name},`,
  });
  const footer = pickLocaleText(locale, {
    nl: "EigenSauna — Privé sauna & wellness in Nederland. Vragen over je reservering? Mail naar support@eigensauna.local.",
    en: "EigenSauna — Private wellness bookings across the Netherlands. Need help? Reply to support@eigensauna.local.",
    de: "EigenSauna — Private Wellness in den Niederlanden. Fragen? Schreiben Sie an support@eigensauna.local.",
  });

  const bookingNumberLabel = pickLocaleText(locale, {
    nl: "Boekingsnummer",
    en: "Booking number",
    de: "Buchungsnummer",
  });
  const locationLabel = pickLocaleText(locale, {
    nl: "Locatie",
    en: "Location",
    de: "Standort",
  });
  const dateTimeLabel = pickLocaleText(locale, {
    nl: "Datum & tijd",
    en: "Date & time",
    de: "Datum & Uhrzeit",
  });
  const startTimeLabel = pickLocaleText(locale, {
    nl: "Starttijd",
    en: "Start time",
    de: "Startzeit",
  });
  const reasonPrefix = pickLocaleText(locale, {
    nl: "Reden",
    en: "Reason",
    de: "Grund",
  });
  const reasonText = payload.reason?.trim() || null;

  let heading = "";
  let subject = "";
  let paragraphs: string[] = [];
  let details: Array<{ label: string; value: string }> = [];
  let ctaLabel: string | undefined;

  switch (templateKey) {
    case "BOOKING_CONFIRMED_GUEST": {
      subject = pickLocaleText(locale, {
        nl: `Boeking bevestigd: ${locationName} (${bookingNumber})`,
        en: `Booking confirmed: ${locationName} (${bookingNumber})`,
        de: `Buchung bestätigt: ${locationName} (${bookingNumber})`,
      });
      heading = pickLocaleText(locale, {
        nl: "Je privé sauna sessie is bevestigd",
        en: "Your private sauna session is confirmed",
        de: "Ihre private Wellness-Buchung ist bestätigt",
      });
      paragraphs = [
        pickLocaleText(locale, {
          nl: `Bedankt voor je reservering bij EigenSauna. Je privé wellness sessie bij ${locationName} staat definitief vast.`,
          en: `Thank you for booking via EigenSauna. Your private session at ${locationName} is confirmed.`,
          de: `Vielen Dank für Ihre Buchung bei EigenSauna. Ihr privater Aufenthalt bei ${locationName} ist bestätigt.`,
        }),
      ];
      details = [
        { label: bookingNumberLabel, value: bookingNumber },
        { label: locationLabel, value: locationName },
        { label: "Suite", value: suiteName },
        { label: dateTimeLabel, value: when },
        {
          label: pickLocaleText(locale, {
            nl: "Totaal (incl. btw)",
            en: "Total (incl. VAT)",
            de: "Gesamt (inkl. MwSt.)",
          }),
          value: totalFormatted,
        },
      ];
      ctaLabel = pickLocaleText(locale, {
        nl: "Bekijk je boeking",
        en: "View booking",
        de: "Buchung ansehen",
      });
      break;
    }

    case "BOOKING_CONFIRMED_PARTNER": {
      subject = pickLocaleText(locale, {
        nl: `Nieuwe EigenSauna boeking ${bookingNumber} — ${suiteName}`,
        en: `New EigenSauna booking ${bookingNumber} — ${suiteName}`,
        de: `Neue EigenSauna Buchung ${bookingNumber} — ${suiteName}`,
      });
      heading = pickLocaleText(locale, {
        nl: "Nieuwe bevestigde boeking ontvangen",
        en: "New confirmed booking received",
        de: "Neue bestätigte Buchung eingegangen",
      });
      paragraphs = [
        pickLocaleText(locale, {
          nl: `Er is zojuist een betaalde boeking binnengekomen voor ${suiteName} bij ${locationName}.`,
          en: `A guest has completed payment for ${suiteName} at ${locationName}.`,
          de: `Ein Gast hat eine Buchung für ${suiteName} bei ${locationName} bezahlt.`,
        }),
      ];
      details = [
        { label: bookingNumberLabel, value: bookingNumber },
        { label: "Suite", value: suiteName },
        { label: startTimeLabel, value: when },
        {
          label: pickLocaleText(locale, {
            nl: "Bruto bedrag",
            en: "Gross amount",
            de: "Bruttobetrag",
          }),
          value: totalFormatted,
        },
      ];
      ctaLabel = pickLocaleText(locale, {
        nl: "Open partnerportaal",
        en: "Open partner portal",
        de: "Partnerportal öffnen",
      });
      break;
    }

    case "BOOKING_CANCELLED_GUEST": {
      subject = pickLocaleText(locale, {
        nl: `Boeking geannuleerd: ${bookingNumber}`,
        en: `Booking cancelled: ${bookingNumber}`,
        de: `Buchung storniert: ${bookingNumber}`,
      });
      heading = pickLocaleText(locale, {
        nl: "Je boeking is geannuleerd",
        en: "Your booking has been cancelled",
        de: "Ihre Buchung wurde storniert",
      });
      paragraphs = [
        pickLocaleText(locale, {
          nl: `Je reservering ${bookingNumber} bij ${locationName} is geannuleerd.`,
          en: `Your reservation ${bookingNumber} at ${locationName} has been cancelled.`,
          de: `Ihre Buchung ${bookingNumber} bei ${locationName} wurde storniert.`,
        }),
        ...(reasonText ? [`${reasonPrefix}: ${reasonText}`] : []),
      ];
      details = [
        { label: bookingNumberLabel, value: bookingNumber },
        { label: locationLabel, value: locationName },
        {
          label: pickLocaleText(locale, {
            nl: "Terugbetaling",
            en: "Refund",
            de: "Erstattung",
          }),
          value: refundFormatted,
        },
      ];
      break;
    }

    case "BOOKING_CANCELLED_PARTNER": {
      subject = pickLocaleText(locale, {
        nl: `Boeking geannuleerd: ${bookingNumber} (${suiteName})`,
        en: `Booking cancelled: ${bookingNumber} (${suiteName})`,
        de: `Buchung storniert: ${bookingNumber} (${suiteName})`,
      });
      heading = pickLocaleText(locale, {
        nl: "Boeking geannuleerd & tijdslot vrijgegeven",
        en: "Reservation cancelled & slot released",
        de: "Buchung storniert & Zeitfenster freigegeben",
      });
      paragraphs = [
        pickLocaleText(locale, {
          nl: `Boeking ${bookingNumber} voor ${suiteName} is geannuleerd. Het tijdslot is direct weer beschikbaar gesteld.`,
          en: `Booking ${bookingNumber} for ${suiteName} was cancelled and the time slot has been released.`,
          de: `Die Buchung ${bookingNumber} für ${suiteName} wurde storniert und das Zeitfenster freigegeben.`,
        }),
        ...(reasonText ? [`${reasonPrefix}: ${reasonText}`] : []),
      ];
      details = [
        { label: bookingNumberLabel, value: bookingNumber },
        { label: "Suite", value: suiteName },
        {
          label: pickLocaleText(locale, {
            nl: "Oorspronkelijke start",
            en: "Original start",
            de: "Ursprünglicher Beginn",
          }),
          value: when,
        },
      ];
      break;
    }

    case "BOOKING_REMINDER_24H": {
      subject = pickLocaleText(locale, {
        nl: `Morgen is het zover: privé sauna bij ${locationName}`,
        en: `Tomorrow: your private sauna at ${locationName}`,
        de: `Morgen: Ihr privater Wellness-Termin bei ${locationName}`,
      });
      heading = pickLocaleText(locale, {
        nl: "Tot morgen bij je privé wellness sessie",
        en: "See you tomorrow for your private wellness session",
        de: "Bis morgen zu Ihrer privaten Wellness-Auszeit",
      });
      paragraphs = [
        pickLocaleText(locale, {
          nl: `Een vriendelijke herinnering dat je reservering bij ${locationName} (${suiteName}) morgen start.`,
          en: `Just a friendly reminder that your session at ${locationName} (${suiteName}) starts tomorrow.`,
          de: `Eine kurze Erinnerung: Ihr Aufenthalt bei ${locationName} (${suiteName}) beginnt morgen.`,
        }),
      ];
      details = [
        { label: bookingNumberLabel, value: bookingNumber },
        {
          label: locationLabel,
          value: `${locationName}${payload.city ? ` (${payload.city})` : ""}`,
        },
        { label: dateTimeLabel, value: when },
      ];
      ctaLabel = pickLocaleText(locale, {
        nl: "Bekijk details",
        en: "Booking details",
        de: "Buchungsdetails",
      });
      break;
    }

    case "BOOKING_REMINDER_2H": {
      subject = pickLocaleText(locale, {
        nl: `Over 2 uur: je sessie bij ${locationName}`,
        en: `In 2 hours: ${locationName} (${suiteName})`,
        de: `In 2 Stunden: ${locationName} (${suiteName})`,
      });
      heading = pickLocaleText(locale, {
        nl: "Je privé sauna start over 2 uur",
        en: "Your private sauna starts in 2 hours",
        de: "Ihre private Sauna startet in 2 Stunden",
      });
      paragraphs = [
        pickLocaleText(locale, {
          nl: `Alles wordt klaargemaakt voor je aankomst bij ${locationName}. Alvast veel ontspanning gewenst!`,
          en: `Everything is being prepared for your arrival at ${locationName}.`,
          de: `Alles wird für Ihre Ankunft bei ${locationName} vorbereitet.`,
        }),
      ];
      details = [
        { label: "Suite", value: suiteName },
        { label: startTimeLabel, value: when },
      ];
      break;
    }

    case "REVIEW_INVITE": {
      subject = pickLocaleText(locale, {
        nl: `Hoe was je bezoek aan ${locationName}?`,
        en: `How was your visit to ${locationName}?`,
        de: `Wie war Ihr Besuch bei ${locationName}?`,
      });
      heading = pickLocaleText(locale, {
        nl: "Deel je geverifieerde ervaring",
        en: "Share your verified experience",
        de: "Teilen Sie Ihre verifizierte Bewertung",
      });
      paragraphs = [
        pickLocaleText(locale, {
          nl: `We hopen dat je hebt genoten van ${suiteName} bij ${locationName}. Jouw geverifieerde review helpt andere gasten bij hun keuze.`,
          en: `We hope you enjoyed ${suiteName} at ${locationName}. Leave a short verified review to help other guests.`,
          de: `Wir hoffen, Sie haben ${suiteName} bei ${locationName} genossen. Hinterlassen Sie eine kurze Bewertung.`,
        }),
      ];
      ctaLabel = pickLocaleText(locale, {
        nl: "Schrijf een review",
        en: "Write review",
        de: "Bewertung schreiben",
      });
      break;
    }

    case "CONFLICT_ALERT": {
      subject = pickLocaleText(locale, {
        nl: `[Actie vereist] Kalenderconflict op ${suiteName}`,
        en: `[Action required] Calendar conflict on ${suiteName}`,
        de: `[Aktion erforderlich] Kalenderkonflikt bei ${suiteName}`,
      });
      heading = pickLocaleText(locale, {
        nl: "Extern kalenderconflict gedetecteerd",
        en: "External calendar conflict detected",
        de: "Externer Kalenderkonflikt erkannt",
      });
      paragraphs = [
        payload.conflictSummary?.trim() ||
          pickLocaleText(locale, {
            nl: "Er is een overlap gedetecteerd tussen een externe agenda-afspraak en een EigenSauna boeking.",
            en: "An overlap was detected between an external calendar event and an EigenSauna booking.",
            de: "Es wurde eine Überschneidung zwischen einem externen Kalendertermin und einer EigenSauna-Buchung erkannt.",
          }),
      ];
      details = [
        { label: "Suite", value: suiteName },
        { label: bookingNumberLabel, value: bookingNumber },
      ];
      ctaLabel = pickLocaleText(locale, {
        nl: "Bekijk conflict",
        en: "Review conflict",
        de: "Konflikt prüfen",
      });
      break;
    }

    case "PARTNER_LOCATION_APPROVED": {
      subject = pickLocaleText(locale, {
        nl: `Goedgekeurd: ${locationName} staat nu live op EigenSauna`,
        en: `Approved: ${locationName} is now live on EigenSauna`,
        de: `Freigegeben: ${locationName} ist jetzt live auf EigenSauna`,
      });
      heading = pickLocaleText(locale, {
        nl: "Je locatie is goedgekeurd",
        en: "Your location has been approved",
        de: "Ihr Standort wurde freigegeben",
      });
      paragraphs = [
        pickLocaleText(locale, {
          nl: `Goed nieuws! ${locationName} is goedgekeurd door het EigenSauna-team en direct boekbaar op het platform.`,
          en: `Great news! ${locationName} has been approved by the EigenSauna team and is now visible to guests.`,
          de: `Gute Nachrichten! ${locationName} wurde vom EigenSauna-Team freigegeben und ist nun sichtbar.`,
        }),
      ];
      ctaLabel = pickLocaleText(locale, {
        nl: "Ga naar partnerportaal",
        en: "Go to partner portal",
        de: "Zum Partnerportal",
      });
      break;
    }

    case "PARTNER_LOCATION_REJECTED": {
      subject = pickLocaleText(locale, {
        nl: `Aanpassingen nodig voor ${locationName} op EigenSauna`,
        en: `Update needed for ${locationName} on EigenSauna`,
        de: `Änderungen erforderlich für ${locationName}`,
      });
      heading = pickLocaleText(locale, {
        nl: "Je locatie heeft nog enkele aanpassingen nodig",
        en: "Your location needs adjustments before going live",
        de: "Ihr Standort benötigt Anpassungen",
      });
      const notePrefix = pickLocaleText(locale, {
        nl: "Toelichting",
        en: "Details",
        de: "Hinweis",
      });
      paragraphs = [
        pickLocaleText(locale, {
          nl: `Ons team heeft ${locationName} beoordeeld en vraagt om enkele aanvullingen voordat de locatie live gaat.`,
          en: `Our moderation team reviewed ${locationName} and requested updates before publication.`,
          de: `Unser Moderationsteam hat ${locationName} geprüft und bittet um Anpassungen.`,
        }),
        ...(reasonText ? [`${notePrefix}: ${reasonText}`] : []),
      ];
      ctaLabel = pickLocaleText(locale, {
        nl: "Bewerk locatie",
        en: "Edit location",
        de: "Standort bearbeiten",
      });
      break;
    }

    case "PAYOUT_STATEMENT": {
      const period = payload.payoutPeriodLabel?.trim();
      const periodSuffix = period ? ` ${period}` : "";
      subject = pickLocaleText(locale, {
        nl: `Uitbetalingsoverzicht${periodSuffix} — ${netFormatted}`,
        en: `Payout statement${periodSuffix} — ${netFormatted}`,
        de: `Auszahlungsbeleg${periodSuffix} — ${netFormatted}`,
      });
      heading = pickLocaleText(locale, {
        nl: "Je EigenSauna uitbetaling is verwerkt",
        en: "Your EigenSauna payout has been processed",
        de: "Ihre EigenSauna Auszahlung wurde verarbeitet",
      });
      const partnerName =
        payload.partnerTradeName?.trim() ||
        pickLocaleText(locale, {
          nl: "je organisatie",
          en: "your organization",
          de: "Ihr Unternehmen",
        });
      paragraphs = [
        pickLocaleText(locale, {
          nl: `De netto uitbetaling voor ${partnerName} is verwerkt.`,
          en: `The net payout for ${partnerName} has been marked as paid.`,
          de: `Die Nettoauszahlung für ${partnerName} wurde als bezahlt markiert.`,
        }),
      ];
      details = [
        {
          label: pickLocaleText(locale, {
            nl: "Periode",
            en: "Period",
            de: "Zeitraum",
          }),
          value: period || "-",
        },
        {
          label: pickLocaleText(locale, {
            nl: "Netto uitbetaald",
            en: "Net paid",
            de: "Netto ausgezahlt",
          }),
          value: netFormatted,
        },
        {
          label: pickLocaleText(locale, {
            nl: "SEPA referentie",
            en: "SEPA reference",
            de: "SEPA-Referenz",
          }),
          value: payload.sepaReference?.trim() || "-",
        },
      ];
      ctaLabel = pickLocaleText(locale, {
        nl: "Bekijk financiën",
        en: "View finances",
        de: "Finanzen ansehen",
      });
      break;
    }
  }

  const sanitizedSubject = sanitizeHeaderValue(subject);

  const textSections: string[] = [greeting, paragraphs.join("\n\n")];
  if (details.length > 0) {
    textSections.push(details.map((d) => `${d.label}: ${d.value}`).join("\n"));
  }
  if (safeActionUrl) {
    textSections.push(`${ctaLabel ?? "Link"}: ${safeActionUrl}`);
  }
  textSections.push(footer);

  const html = wrapHtmlEmail({
    locale,
    heading,
    greeting,
    paragraphs,
    details,
    ...(ctaLabel && safeActionUrl ? { ctaLabel, ctaUrl: safeActionUrl } : {}),
    footer,
  });

  return {
    subject: sanitizedSubject,
    text: textSections.filter((s) => s.length > 0).join("\n\n").trim(),
    html,
  };
}
