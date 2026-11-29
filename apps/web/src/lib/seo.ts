import crypto from "node:crypto";
import { buildLocalizedUrl } from "../i18n/urls";

export type SeoLocale = "nl" | "en" | "de";

export interface RegionHighlight {
  title: string;
  body: string;
}

export interface RegionFaqItem {
  question: string;
  answer: string;
}

export interface RegionLocalizedCopy {
  headline: string;
  headlineAccent: string;
  metaTitle: string;
  metaDescription: string;
  intro: string;
  editorialHeading: string;
  editorialLead: string;
  editorialBody: string;
  highlights: readonly [RegionHighlight, RegionHighlight, RegionHighlight];
  faqs: readonly RegionFaqItem[];
}

export interface RegionLandingSpec {
  slug: string;
  name: string;
  kind: "city" | "province" | "region";
  province: string;
  lat: number;
  lng: number;
  radiusKm: number;
  /** Default Dutch headline retained for backward compatibility. */
  headline: string;
  /** Default Dutch meta description retained for backward compatibility. */
  metaDescription: string;
  /** Default Dutch intro retained for backward compatibility. */
  intro: string;
  nearbySlugs: readonly string[];
  recommendedFacilities: readonly string[];
  copy: Record<SeoLocale, RegionLocalizedCopy>;
}

export function normalizeSeoLocale(locale: string): SeoLocale {
  if (locale === "en" || locale === "de") return locale;
  return "nl";
}

export const DUTCH_SEO_REGIONS: readonly RegionLandingSpec[] = [
  {
    slug: "amsterdam",
    name: "Amsterdam",
    kind: "city",
    province: "Noord-Holland",
    lat: 52.3676,
    lng: 4.9041,
    radiusKm: 35,
    headline: "Privé sauna in Amsterdam & omgeving",
    metaDescription:
      "Vergelijk en boek een luxe privé sauna in Amsterdam en omstreken met live beschikbaarheid en transparante all-in prijzen via EigenSauna.",
    intro:
      "Even ontsnappen aan de drukte van de stad? Bekijk direct boekbare privé wellness suites rond Amsterdam met Finse sauna, jacuzzi en volledige privacy.",
    nearbySlugs: ["utrecht", "zuid-holland", "veluwe"],
    recommendedFacilities: ["finse_sauna", "jacuzzi", "stoombad", "romantisch", "luxe"],
    copy: {
      nl: {
        headline: "Privé sauna in Amsterdam",
        headlineAccent: "in alle rust, midden in de Randstad",
        metaTitle: "Privé sauna in Amsterdam & omgeving — Live boeken | EigenSauna",
        metaDescription:
          "Vergelijk en boek een luxe privé sauna in Amsterdam en omstreken met live beschikbaarheid, 30 min schoonmaakbuffer en transparante all-in prijzen via EigenSauna.",
        intro:
          "Even ontsnappen aan de drukte van de stad? Bekijk direct boekbare privé wellness suites rond Amsterdam met Finse sauna, jacuzzi en volledige privacy.",
        editorialHeading: "Stille wellness suites rond Amsterdam en Amstelland",
        editorialLead:
          "Wie een privé sauna in Amsterdam zoekt, wil de stad even volledig loslaten zonder eerst een uur te reizen. Rond de grachtengordel, Amsterdam-Noord, Amstelveen en het Gooi vind je besloten suites waar je het volledige wellness-domein voor jezelf hebt.",
        editorialBody:
          "Via EigenSauna zie je per suite de actuele live agenda, inclusief alle faciliteiten zoals Finse cederhoutsauna, regendouche, stoomcabine of verwarmde jacuzzi. Tussen elke reservering wordt automatisch minimaal 30 minuten schoonmaaktijd ingepland, en de getoonde prijs is altijd een heldere all-in prijs inclusief 21% BTW.",
        highlights: [
          {
            title: "Stadsstudio's & groene rand",
            body: "Kies tussen intieme boetieksuites dicht bij het centrum of ruim opgezette privé spa's in Amstelveen, Haarlem en Zaandam met eigen parkeerplek.",
          },
          {
            title: "Directe avond- en weekendtijden",
            body: "Populaire vrijdag- en zaterdagavondslots zijn live inzichtelijk op suite-niveau — zonder eerst te hoeven bellen of wachten op goedkeuring.",
          },
          {
            title: "Volledig besloten & transparant",
            body: "100% privé voor jouw gezelschap, gegarandeerde schoonmaakbuffer tussen gasten en direct betalen via iDEAL of creditcard zonder verborgen toeslagen.",
          },
        ],
        faqs: [
          {
            question: "Wat kost een privé sauna in Amsterdam gemiddeld?",
            answer:
              "De meeste privé wellness suites rond Amsterdam starten rond €95 tot €145 voor 2 uur voor 2 personen, inclusief 21% BTW en schoonmaak. Op EigenSauna zie je vooraf exact de all-in totaalprijs.",
          },
          {
            question: "Kan ik vandaag nog een privé sauna in Amsterdam boeken?",
            answer:
              "Ja. Via het filter 'Vandaag beschikbaar' bekijk je uitsluitend suites in en rond Amsterdam met directe vrije tijdslots op de huidige dag.",
          },
          {
            question: "Zijn privé sauna's rond Amsterdam goed bereikbaar met OV of auto?",
            answer:
              "Binnen de ring zijn veel stadsstudio's direct bereikbaar met tram of metro. Net buiten de stad — zoals in Amstelveen, Haarlem of Diemen — beschikken locaties vaak over gratis parkeergelegenheid voor de deur.",
          },
        ],
      },
      en: {
        headline: "Private sauna in Amsterdam",
        headlineAccent: "quiet luxury in the heart of the Randstad",
        metaTitle: "Private sauna in Amsterdam & surroundings — Live booking | EigenSauna",
        metaDescription:
          "Compare and book a private sauna suite in Amsterdam and nearby with real-time availability, 30-min hygiene buffers, and all-in VAT pricing on EigenSauna.",
        intro:
          "Ready to step away from the pace of the city? Explore instantly bookable private wellness suites around Amsterdam with Finnish saunas, hot tubs, and complete privacy.",
        editorialHeading: "Secluded wellness suites across Amsterdam and Amstelland",
        editorialLead:
          "Booking a private sauna in Amsterdam lets you leave city noise behind without a long commute. From intimate boutique studios near the canals and Amsterdam-Noord to spacious retreats in Amstelveen and Haarlem, every suite is reserved exclusively for your party.",
        editorialBody:
          "EigenSauna connects directly to each partner's live suite calendar so you see genuine open time slots for Finnish cedar saunas, steam rooms, and heated jacuzzis. Every stay includes at least a 30-minute cleaning buffer and transparent all-in pricing including 21% Dutch VAT.",
        highlights: [
          {
            title: "Boutique city & leafy suburbs",
            body: "Choose intimate urban sanctuaries near central transit or larger private spas in Amstelveen, Haarlem, and Zaandam with on-site parking.",
          },
          {
            title: "Real-time evening & weekend slots",
            body: "See genuine Friday and Saturday availability at the individual suite level with instant confirmation — no phone requests or waiting.",
          },
          {
            title: "100% private, all-in pricing",
            body: "Zero shared spaces, mandatory cleaning intervals between stays, and secure iDEAL or card checkout with no hidden surcharges.",
          },
        ],
        faqs: [
          {
            question: "How much does a private sauna in Amsterdam cost?",
            answer:
              "Most private wellness suites around Amsterdam start between €95 and €145 for a 2-hour session for two guests, including 21% VAT and cleaning. EigenSauna always shows the exact total upfront.",
          },
          {
            question: "Can I book a private sauna in Amsterdam for today?",
            answer:
              "Yes. Use the 'Available today' filter to browse suites around Amsterdam with confirmed open time slots today.",
          },
          {
            question: "Are Amsterdam private saunas easy to reach by public transit or car?",
            answer:
              "Inner-ring studios are reachable by tram or metro, while venues just outside the center in Amstelveen, Diemen, or Haarlem typically offer private parking.",
          },
        ],
      },
      de: {
        headline: "Privatsauna in Amsterdam",
        headlineAccent: "entspannte Ruhe mitten in der Randstad",
        metaTitle: "Privatsauna in Amsterdam & Umgebung — Live buchen | EigenSauna",
        metaDescription:
          "Vergleiche und buche eine exklusive Privatsauna in Amsterdam und Umgebung mit Live-Verfügbarkeit, 30 Min. Reinigungspuffer und Komplettpreisen bei EigenSauna.",
        intro:
          "Kurz dem Trubel der Stadt entfliehen? Entdecke direkt buchbare private Wellness-Suiten rund um Amsterdam mit finnischer Sauna, Whirlpool und voller Privatsphäre.",
        editorialHeading: "Ruhige Wellness-Suiten rund um Amsterdam und Amstelland",
        editorialLead:
          "Wer eine Privatsauna in Amsterdam sucht, wünscht sich echte Erholung ohne lange Anfahrt. Rund um den Grachtengürtel, Amsterdam-Noord, Amstelveen und Haarlem findest du diskrete Suiten exklusiv für deine Begleitung.",
        editorialBody:
          "Auf EigenSauna siehst du den echten Live-Kalender jeder einzelnen Suite mit finnischer Sauna, Dampfbad oder beheiztem Whirlpool. Zwischen allen Buchungen liegen mindestens 30 Minuten Reinigungszeit, und jeder angezeigte Preis enthält bereits 21 % MwSt.",
        highlights: [
          {
            title: "Stadtstudios & grünes Umland",
            body: "Wähle zwischen stilvollen Boutique-Suiten nahe dem Zentrum oder großzügigen Privatsaunen in Amstelveen, Haarlem und Zaandam mit Parkplatz.",
          },
          {
            title: "Live-Zeiten für Abend & Wochenende",
            body: "Beliebte Freitag- und Samstagstermine sind direkt pro Suite einsehbar und sofort online buchbar — ohne telefonische Rückfrage.",
          },
          {
            title: "100 % privat & transparente Preise",
            body: "Keine fremden Gäste, garantierte Reinigungszeit zwischen Aufenthalten und sichere Zahlung per iDEAL oder Kreditkarte ohne versteckte Gebühren.",
          },
        ],
        faqs: [
          {
            question: "Was kostet eine Privatsauna in Amsterdam im Durchschnitt?",
            answer:
              "Die meisten privaten Wellness-Suiten rund um Amsterdam beginnen bei etwa 95 € bis 145 € für 2 Stunden für 2 Personen inkl. 21 % MwSt. und Reinigung.",
          },
          {
            question: "Kann ich heute noch eine Privatsauna in Amsterdam buchen?",
            answer:
              "Ja. Mit dem Filter 'Heute verfügbar' siehst du ausschließlich Suiten rund um Amsterdam mit sofort freien Zeitfenstern am heutigen Tag.",
          },
          {
            question: "Wie gut sind Privatsaunen in Amsterdam erreichbar?",
            answer:
              "Zentrumsnahe Studios erreichst du bequem mit Straßenbahn oder Metro; Standorte in Amstelveen, Haarlem oder Diemen bieten oft kostenfreie Parkplätze vor Ort.",
          },
        ],
      },
    },
  },
  {
    slug: "rotterdam",
    name: "Rotterdam",
    kind: "city",
    province: "Zuid-Holland",
    lat: 51.9244,
    lng: 4.4777,
    radiusKm: 35,
    headline: "Privé sauna in Rotterdam & Zuid-Holland",
    metaDescription:
      "Ontdek privé sauna suites in Rotterdam en omgeving. Live tijdslots, geen verborgen kosten en direct online gereserveerd via EigenSauna.",
    intro:
      "Van romantische wellness suites met hottub tot moderne privé spa's in de regio Rotterdam. Zie direct welke tijdslots vandaag of dit weekend vrij zijn.",
    nearbySlugs: ["zuid-holland", "utrecht", "noord-brabant"],
    recommendedFacilities: ["finse_sauna", "jacuzzi", "zwembad", "buiten", "luxe"],
    copy: {
      nl: {
        headline: "Privé sauna in Rotterdam",
        headlineAccent: "moderne architectuur & beschutte spa's",
        metaTitle: "Privé sauna in Rotterdam & Rijnmond — Direct boeken | EigenSauna",
        metaDescription:
          "Ontdek privé sauna suites in Rotterdam en omgeving. Live tijdslots, geen verborgen kosten en direct online gereserveerd via EigenSauna.",
        intro:
          "Van romantische wellness suites met hottub tot moderne privé spa's in de regio Rotterdam. Zie direct welke tijdslots vandaag of dit weekend vrij zijn.",
        editorialHeading: "Privé wellness langs de Maas en in Rijnmond",
        editorialLead:
          "De regio Rotterdam staat bekend om ruim opgezette, hedendaagse privé spa's met strakke materialen, royale verwarmde zwembaden en besloten buitentuinen. Ook net buiten de stad — richting Schiedam, Capelle, Barendrecht en Delft — boek je eenvoudig een rustige suite.",
        editorialBody:
          "Op EigenSauna vergelijk je locaties in Rotterdam direct op faciliteiten, geverifieerde beoordelingen en actuele beschikbaarheid per suite. Elke boeking wordt direct bevestigd, inclusief 30 minuten schoonmaakbuffer en heldere annuleringsvoorwaarden.",
        highlights: [
          {
            title: "Ruime suites met zwembad & jacuzzi",
            body: "In Rijnmond bieden diverse privé sauna's een verwarmd binnenzwembad, ruime whirlpool en loungegedeelte voor 2 tot 6 gasten.",
          },
          {
            title: "Makkelijk parkeren nabij A15, A16 & A20",
            body: "Veel locaties rond Rotterdam, Barendrecht en Capelle liggen gunstig aan de ring met discrete, kosteloze parkeerplaatsen.",
          },
          {
            title: "Heldere all-in prijzen & directe bevestiging",
            body: "Geen onverwachte energietoeslagen of betaalkosten bij het afrekenen — je ziet direct het definitieve bedrag inclusief 21% BTW.",
          },
        ],
        faqs: [
          {
            question: "Welke faciliteiten hebben privé sauna's in Rotterdam?",
            answer:
              "Veel suites in Rotterdam en omstreken combineren een Finse sauna met een jacuzzi of verwarmd zwembad, infraroodstralers, stoomcabine en een privé rustruimte.",
          },
          {
            question: "Kan ik een privé sauna in Rotterdam met meer dan 2 personen boeken?",
            answer:
              "Ja. Gebruik op de zoekpagina het gastenfilter om suites rond Rotterdam te vinden die ruimte bieden voor 3, 4 of meer personen; eventuele toeslagen per extra gast worden direct berekend.",
          },
          {
            question: "Hoe werkt annuleren bij een reservering in Rotterdam?",
            answer:
              "Elke locatie toont vooraf duidelijk welk annuleringsbeleid geldt (flexibel, gemiddeld of strikt), zodat je voor het afrekenen precies weet waar je aan toe bent.",
          },
        ],
      },
      en: {
        headline: "Private sauna in Rotterdam",
        headlineAccent: "contemporary design & secluded spas",
        metaTitle: "Private sauna in Rotterdam & South Holland — Live booking | EigenSauna",
        metaDescription:
          "Discover private sauna suites in Rotterdam and surroundings. Real-time slots, zero hidden fees, and instant online confirmation on EigenSauna.",
        intro:
          "From intimate suites with a hot tub to contemporary private spas across the Rotterdam area. Check live openings for today or this weekend right away.",
        editorialHeading: "Private wellness along the Maas and Rijnmond",
        editorialLead:
          "The Rotterdam region is home to generously proportioned modern private spas featuring architectural finishes, heated indoor pools, and sheltered courtyards. Nearby hubs like Schiedam, Barendrecht, Capelle, and Delft expand your options within a short drive.",
        editorialBody:
          "EigenSauna lets you compare Rotterdam suites by facilities, verified guest scores, and live calendar openings. Every booking is confirmed immediately with a guaranteed 30-minute cleaning buffer and transparent cancellation terms.",
        highlights: [
          {
            title: "Spacious pools & heated hot tubs",
            body: "Many Rijnmond suites combine a Finnish sauna with a heated indoor pool, spacious whirlpool, and private lounge for 2 to 6 guests.",
          },
          {
            title: "Discreet access via ring motorways",
            body: "Venues around Rotterdam, Barendrecht, and Capelle are easy to reach via the A15, A16, and A20 with private parking right outside.",
          },
          {
            title: "Upfront all-in pricing",
            body: "No surprise energy or payment fees at checkout — you see the exact all-in price including 21% VAT before you reserve.",
          },
        ],
        faqs: [
          {
            question: "What facilities are common in Rotterdam private saunas?",
            answer:
              "Suites in the Rotterdam region commonly pair a Finnish sauna with a hot tub or heated pool, infrared panels, a steam cabin, and a dedicated relaxation lounge.",
          },
          {
            question: "Can I book a private sauna in Rotterdam for a small group?",
            answer:
              "Yes. Filter by guest count in search to find suites accommodating 3 to 6 guests; any extra-guest pricing is calculated transparently upfront.",
          },
          {
            question: "What are the cancellation terms for Rotterdam venues?",
            answer:
              "Every venue displays its exact policy (Flexible, Moderate, or Strict) directly on the listing and before checkout.",
          },
        ],
      },
      de: {
        headline: "Privatsauna in Rotterdam",
        headlineAccent: "moderne Architektur & diskrete Spas",
        metaTitle: "Privatsauna in Rotterdam & Südholland — Live buchen | EigenSauna",
        metaDescription:
          "Entdecke private Sauna-Suiten in Rotterdam und Umgebung. Live-Zeitfenster, keine versteckten Kosten und sofortige Bestätigung über EigenSauna.",
        intro:
          "Von romantischen Wellness-Suiten mit Whirlpool bis hin zu modernen Privat-Spas im Raum Rotterdam. Sieh sofort, welche Zeiten heute oder am Wochenende frei sind.",
        editorialHeading: "Private Wellness an der Maas und in Rijnmond",
        editorialLead:
          "Die Region Rotterdam bietet großzügige, modern gestaltete Privatsaunen mit klaren Linien, beheizten Innenpools und geschützten Außenbereichen — auch im direkten Umfeld rund um Schiedam, Barendrecht, Capelle und Delft.",
        editorialBody:
          "Auf EigenSauna vergleichst du Standorte in Rotterdam nach Ausstattung, verifizierten Bewertungen und echter Live-Verfügbarkeit pro Suite. Jede Buchung wird sofort bestätigt, inklusive 30 Minuten Reinigungspuffer.",
        highlights: [
          {
            title: "Großzügige Suiten mit Pool & Whirlpool",
            body: "Viele Suiten in Rijnmond verbinden eine finnische Sauna mit beheiztem Pool, Whirlpool und privater Lounge für 2 bis 6 Gäste.",
          },
          {
            title: "Bequeme Anfahrt über A15, A16 & A20",
            body: "Standorte rund um Rotterdam, Barendrecht und Capelle liegen verkehrsgünstig am Stadtring mit diskreten Parkmöglichkeiten.",
          },
          {
            title: "Klare Endpreise ohne Zuschläge",
            body: "Keine unerwarteten Energie- oder Buchungsgebühren — du siehst den vollständigen Endpreis inkl. 21 % MwSt. direkt vor der Buchung.",
          },
        ],
        faqs: [
          {
            question: "Welche Ausstattung bieten Privatsaunen in Rotterdam?",
            answer:
              "Viele Suiten in Rotterdam kombinieren eine finnische Sauna mit Whirlpool oder beheiztem Pool, Infrarotkabine, Dampfbad und eigenem Ruhebereich.",
          },
          {
            question: "Kann man eine Privatsauna in Rotterdam für mehr als 2 Personen buchen?",
            answer:
              "Ja. Über den Gästefilter findest du Suiten für 3 bis 6 Personen; etwaige Aufpreise pro weiterem Gast werden vorab transparent berechnet.",
          },
          {
            question: "Wie flexibel sind die Stornierungsbedingungen in Rotterdam?",
            answer:
              "Jeder Standort weist sein Stornierungsmodell (Flexibel, Moderat oder Strikt) klar auf der Detailseite und vor der Zahlung aus.",
          },
        ],
      },
    },
  },
  {
    slug: "utrecht",
    name: "Utrecht",
    kind: "city",
    province: "Utrecht",
    lat: 52.0907,
    lng: 5.1214,
    radiusKm: 35,
    headline: "Privé sauna in Utrecht & Midden-Nederland",
    metaDescription:
      "Boek jouw privé sauna in Utrecht met directe bevestiging en transparante tarieven op EigenSauna.",
    intro:
      "Centraal gelegen en makkelijk bereikbaar: ontdek rustige privé sauna locaties rond Utrecht met stoomcabine, infrarood en ruime schoonmaakbuffers tussen sessies.",
    nearbySlugs: ["amsterdam", "veluwe", "rotterdam"],
    recommendedFacilities: ["finse_sauna", "jacuzzi", "stoombad", "infrarood", "buiten"],
    copy: {
      nl: {
        headline: "Privé sauna in Utrecht",
        headlineAccent: "centraal, groen en volledig besloten",
        metaTitle: "Privé sauna in Utrecht & Midden-Nederland — Live boeken | EigenSauna",
        metaDescription:
          "Boek jouw privé sauna in Utrecht en op de Utrechtse Heuvelrug met live beschikbaarheid, directe bevestiging en all-in prijzen op EigenSauna.",
        intro:
          "Centraal gelegen en makkelijk bereikbaar: ontdek rustige privé sauna locaties rond Utrecht met stoomcabine, infrarood en ruime schoonmaakbuffers tussen sessies.",
        editorialHeading: "Natuurlijke rust rond Utrecht en de Heuvelrug",
        editorialLead:
          "Dankzij de centrale ligging is Utrecht ideaal als je vanuit verschillende delen van Nederland wilt afspreken voor een ontspannen wellnessmoment. Van verzorgde stadslocaties tot landelijke privé sauna's richting Zeist, Bilthoven, Amersfoort en de Utrechtse Heuvelrug.",
        editorialBody:
          "Elke locatie op EigenSauna toont rechtstreeks de openstaande tijdslots per suite. Kies de gewenste sessieduur (van 2 uur tot een uitgebreide middag of overnachting), voeg optionele badjassen of een opgietarrangement toe en ontvang direct je bevestiging.",
        highlights: [
          {
            title: "Centraal bereikbaar voor heel Nederland",
            body: "Binnen 30 tot 45 minuten bereikbaar vanuit Amsterdam, Rotterdam, Arnhem en Den Bosch via A2, A12 en A27.",
          },
          {
            title: "Cederhout, stoom & buitentuinen",
            body: "Suites rond de Heuvelrug en Vechtstreek combineren Finse sauna's en infrarood vaak met beschutte tuinen of koude dompelbaden.",
          },
          {
            title: "Gegarandeerde hygiëne & kalmte",
            body: "Standaard minimaal 30 minuten schoonmaaktijd tussen opeenvolgende reserveringen en uitsluitend geverifieerde beoordelingen van eerdere gasten.",
          },
        ],
        faqs: [
          {
            question: "Zijn er privé sauna's op de Utrechtse Heuvelrug en rond Zeist?",
            answer:
              "Ja. Onze zoekstraal van 35 km rond Utrecht omvat naast de stad Utrecht ook locaties in de richting van Zeist, Bilthoven, Amersfoort, Nieuwegein en de Heuvelrug.",
          },
          {
            question: "Hoelang duurt een gemiddelde privé sauna sessie in Utrecht?",
            answer:
              "De meeste gasten kiezen voor 2 of 3 uur. Op elke locatiepagina kies je direct per suite uit de beschikbare blokken en zie je meteen het bijbehorende all-in tarief.",
          },
          {
            question: "Zijn handdoeken en badjassen standaard inbegrepen?",
            answer:
              "Dat verschilt per locatie en wordt helder per suite vermeld. Optionele badjassen-, slippers- of theepakketten kun je direct tijdens het boeken bijbestellen.",
          },
        ],
      },
      en: {
        headline: "Private sauna in Utrecht",
        headlineAccent: "central, leafy, and completely private",
        metaTitle: "Private sauna in Utrecht & Central Netherlands — Live booking | EigenSauna",
        metaDescription:
          "Book your private sauna in Utrecht and near the Utrechtse Heuvelrug with real-time confirmation and transparent all-in rates on EigenSauna.",
        intro:
          "Centrally located and effortless to reach: explore calm private sauna venues around Utrecht with steam rooms, infrared cabins, and generous cleaning buffers.",
        editorialHeading: "Natural calm around Utrecht and the Heuvelrug ridge",
        editorialLead:
          "Utrecht's central position makes it the easiest meeting point in the Netherlands for a restorative wellness escape. Explore intimate urban studios alongside peaceful retreats toward Zeist, Bilthoven, Amersfoort, and the wooded Utrechtse Heuvelrug.",
        editorialBody:
          "Every venue on EigenSauna displays live suite-level openings. Select your preferred session length, add optional robes or wellness extras, and receive instant confirmation with transparent 21% VAT pricing.",
        highlights: [
          {
            title: "Central access across the country",
            body: "Reachable within 30 to 45 minutes from Amsterdam, Rotterdam, Arnhem, and Den Bosch via the A2, A12, and A27.",
          },
          {
            title: "Cedar saunas, steam & garden plunges",
            body: "Suites near the Heuvelrug and Vecht river often pair Finnish and infrared saunas with sheltered gardens or cold plunge pools.",
          },
          {
            title: "Guaranteed hygiene & calm",
            body: "Every suite enforces at least a 30-minute cleaning buffer between visits and publishes verified post-stay reviews only.",
          },
        ],
        faqs: [
          {
            question: "Does the Utrecht region include the Utrechtse Heuvelrug and Zeist?",
            answer:
              "Yes. Our 35 km Utrecht search radius covers both the city of Utrecht and surrounding wellness venues toward Zeist, Bilthoven, Amersfoort, and the Heuvelrug.",
          },
          {
            question: "How long is a typical private sauna session in Utrecht?",
            answer:
              "Most guests book 2 to 3 hours. Each location page lets you pick from live duration blocks per suite with exact upfront pricing.",
          },
          {
            question: "Are towels and bathrobes included?",
            answer:
              "Inclusions vary per partner and are stated clearly on every suite page. Optional robe, slipper, or tea packages can be added during checkout.",
          },
        ],
      },
      de: {
        headline: "Privatsauna in Utrecht",
        headlineAccent: "zentral, naturnah und völlig ungestört",
        metaTitle: "Privatsauna in Utrecht & Mittelniederlande — Live buchen | EigenSauna",
        metaDescription:
          "Buche deine Privatsauna in Utrecht und am Utrechtse Heuvelrug mit sofortiger Bestätigung und transparenten Endpreisen bei EigenSauna.",
        intro:
          "Zentral gelegen und schnell erreichbar: Entdecke ruhige Privatsaunen rund um Utrecht mit Dampfbad, Infrarot und großzügigem Reinigungspuffer.",
        editorialHeading: "Natürliche Ruhe rund um Utrecht und den Heuvelrug",
        editorialLead:
          "Durch die zentrale Lage ist Utrecht ideal für eine entspannte Auszeit aus allen Teilen der Niederlande. Wähle zwischen gepflegten Stadt-Suiten und grünen Rückzugsorten Richtung Zeist, Bilthoven, Amersfoort und Utrechtse Heuvelrug.",
        editorialBody:
          "Jeder Standort auf EigenSauna zeigt die echten freien Zeitfenster pro Suite. Wähle einfach deine gewünschte Dauer, ergänze auf Wunsch Bademäntel oder Aufguss-Sets und erhalte sofort deine Buchungsbestätigung.",
        highlights: [
          {
            title: "Zentral aus dem ganzen Land erreichbar",
            body: "Über A2, A12 und A27 in 30 bis 45 Minuten aus Amsterdam, Rotterdam, Arnheim und Den Bosch erreichbar.",
          },
          {
            title: "Zedernholz, Dampf & geschützte Gärten",
            body: "Suiten nahe dem Heuvelrug verbinden finnische Sauna und Infrarot häufig mit privaten Gärten oder Tauchbecken.",
          },
          {
            title: "Garantierte Hygiene & Ruhe",
            body: "Mindestens 30 Minuten Reinigungszeit zwischen aufeinanderfolgenden Buchungen sowie ausschließlich verifizierte Gästebewertungen.",
          },
        ],
        faqs: [
          {
            question: "Umfasst die Region Utrecht auch den Utrechtse Heuvelrug und Zeist?",
            answer:
              "Ja. Der 35-km-Radius rund um Utrecht deckt neben der Stadt Utrecht auch Standorte Richtung Zeist, Bilthoven, Amersfoort und Heuvelrug ab.",
          },
          {
            question: "Wie lange dauert eine Privatsauna-Sitzung in Utrecht?",
            answer:
              "Die meisten Gäste buchen 2 oder 3 Stunden. Auf jeder Standortseite wählst du direkt pro Suite die verfügbare Dauer zum transparenten Komplettpreis.",
          },
          {
            question: "Sind Handtücher und Bademäntel im Preis enthalten?",
            answer:
              "Das hängt vom jeweiligen Partner ab und steht transparent auf jeder Suite-Seite. Optionale Bademantel- oder Teepakete lassen sich direkt hinzubuchen.",
          },
        ],
      },
    },
  },
  {
    slug: "eindhoven",
    name: "Eindhoven",
    kind: "city",
    province: "Noord-Brabant",
    lat: 51.4416,
    lng: 5.4697,
    radiusKm: 35,
    headline: "Privé sauna in Eindhoven & Noord-Brabant",
    metaDescription:
      "Reserveer eenvoudig een privé sauna in Eindhoven en Brabant via EigenSauna met realtime beschikbaarheid.",
    intro:
      "Brabantse gastvrijheid gecombineerd met complete privacy. Bekijk actuele beschikbaarheid voor privé sauna's en wellness suites rond Eindhoven.",
    nearbySlugs: ["noord-brabant", "gelderland", "rotterdam"],
    recommendedFacilities: ["finse_sauna", "jacuzzi", "buiten", "overnachting", "romantisch"],
    copy: {
      nl: {
        headline: "Privé sauna in Eindhoven",
        headlineAccent: "Brabantse warmte & volledige privacy",
        metaTitle: "Privé sauna in Eindhoven & Kempen — Live boeken | EigenSauna",
        metaDescription:
          "Reserveer eenvoudig een privé sauna in Eindhoven en de Brabantse Kempen via EigenSauna met realtime beschikbaarheid en all-in prijzen.",
        intro:
          "Brabantse gastvrijheid gecombineerd met complete privacy. Bekijk actuele beschikbaarheid voor privé sauna's en wellness suites rond Eindhoven.",
        editorialHeading: "Sfeervolle privé spa's in Eindhoven en de Kempen",
        editorialLead:
          "Rond Eindhoven, Veldhoven, Best, Geldrop en de groene Kempen vind je opvallend warme, gastvrije privé sauna suites. Van intieme bosrandlocaties met houtgestookte of Finse sauna tot moderne wellness suites met ruime whirlpool en overnachtingsmogelijkheid.",
        editorialBody:
          "Met EigenSauna zie je direct welke suites rond Eindhoven vandaag, morgen of dit weekend vrij zijn. Geen aanvraagformulieren die dagen blijven liggen: je kiest je tijdslot, ziet direct de all-in prijs inclusief 21% BTW en krijgt meteen toegang tot alle aankomstinstructies.",
        highlights: [
          {
            title: "Scherpe tarieven & ruime opzet",
            body: "In regio Eindhoven krijg je vaak royale suites met tuin, jacuzzi en ruime relaxruimte tegen een aantrekkelijk all-in tarief.",
          },
          {
            title: "Ideaal voor weekendjes & overnachting",
            body: "Combineer een bezoek aan de Kempen of het centrum van Eindhoven met een uitgebreide avond- of overnachtingssuite.",
          },
          {
            title: "Direct vanuit NL & België bereikbaar",
            body: "Gunstig gelegen nabij de A2 en A67, met zowel iDEAL als Bancontact direct ondersteund bij het afrekenen.",
          },
        ],
        faqs: [
          {
            question: "Kan ik bij privé sauna's rond Eindhoven betalen met Bancontact en iDEAL?",
            answer:
              "Ja. EigenSauna ondersteunt direct iDEAL, Bancontact en creditcard — handig voor zowel Nederlandse als Belgische gasten in de grensregio rond Eindhoven.",
          },
          {
            question: "Zijn er privé sauna's met overnachting nabij Eindhoven?",
            answer:
              "Ja, filter op 'Overnachting' in de regio Eindhoven om privé wellness suites te ontdekken waar je na je saunasessie rustig kunt blijven slapen.",
          },
          {
            question: "Hoe ver van tevoren moet ik boeken in Eindhoven?",
            answer:
              "Voor doordeweekse middagen en avonden zijn er vaak op dezelfde dag nog live tijdslots beschikbaar. Voor vrijdag- en zaterdagavond raden we aan 1 tot 2 weken vooruit te kijken.",
          },
        ],
      },
      en: {
        headline: "Private sauna in Eindhoven",
        headlineAccent: "Brabant hospitality & complete seclusion",
        metaTitle: "Private sauna in Eindhoven & Brabant — Live booking | EigenSauna",
        metaDescription:
          "Easily reserve a private sauna in Eindhoven and North Brabant via EigenSauna with real-time availability and all-in pricing.",
        intro:
          "Warm Brabant hospitality paired with total privacy. Browse real-time openings for private saunas and wellness suites around Eindhoven.",
        editorialHeading: "Welcoming private spas in Eindhoven and De Kempen",
        editorialLead:
          "Around Eindhoven, Veldhoven, Best, Geldrop, and the forested Kempen area, you will find inviting private sauna suites ranging from tranquil woodland hideaways to sleek contemporary spas with hot tubs and overnight stays.",
        editorialBody:
          "EigenSauna shows live suite availability around Eindhoven with zero request delays. Pick your time slot, review the upfront all-in price including 21% VAT, and receive immediate booking confirmation.",
        highlights: [
          {
            title: "Generous suites & strong value",
            body: "Venues around Eindhoven often pair spacious suites, garden terraces, and jacuzzis with attractive transparent all-in rates.",
          },
          {
            title: "Made for restorative weekends",
            body: "Pair a day in Eindhoven or the Kempen woods with a long evening session or an overnight private wellness stay.",
          },
          {
            title: "Easy access from NL & Belgium",
            body: "Conveniently situated near the A2 and A67, with seamless iDEAL, Bancontact, and card checkout.",
          },
        ],
        faqs: [
          {
            question: "Can I pay with Bancontact or iDEAL for Eindhoven bookings?",
            answer:
              "Yes. EigenSauna supports iDEAL, Bancontact, and major cards — ideal for both Dutch and Belgian visitors around Eindhoven.",
          },
          {
            question: "Are overnight private sauna suites available near Eindhoven?",
            answer:
              "Yes. Use the 'Overnight stay' filter for Eindhoven to explore suites where you can stay the night after your wellness session.",
          },
          {
            question: "How far ahead should I reserve in Eindhoven?",
            answer:
              "Weekday sessions frequently have same-day openings, while Friday and Saturday evenings are best reserved one to two weeks ahead.",
          },
        ],
      },
      de: {
        headline: "Privatsauna in Eindhoven",
        headlineAccent: "Brabanter Herzlichkeit & volle Ruhe",
        metaTitle: "Privatsauna in Eindhoven & Nordbrabant — Live buchen | EigenSauna",
        metaDescription:
          "Buche ganz einfach eine Privatsauna in Eindhoven und Brabant über EigenSauna mit Live-Verfügbarkeit und Komplettpreisen.",
        intro:
          "Brabanter Gastfreundschaft vereint mit absoluter Privatsphäre. Entdecke aktuelle freie Zeiten für Privatsaunen und Wellness-Suiten rund um Eindhoven.",
        editorialHeading: "Atmosphärische Privat-Spas in Eindhoven und den Kempen",
        editorialLead:
          "Rund um Eindhoven, Veldhoven, Best, Geldrop und die grüne Region De Kempen erwarten dich besonders herzliche, großzügige Privatsauna-Suiten — vom ruhigen Rückzugsort am Waldrand bis zur modernen Suite mit Whirlpool und Übernachtung.",
        editorialBody:
          "Über EigenSauna siehst du sofort, welche Suiten rund um Eindhoven heute oder am Wochenende frei sind. Du wählst dein Zeitfenster, siehst den Endpreis inkl. 21 % MwSt. und erhältst deine Bestätigung umgehend.",
        highlights: [
          {
            title: "Großzügige Suiten & faires Preisniveau",
            body: "Im Raum Eindhoven bieten viele Standorte geräumige Suiten mit Garten, Whirlpool und Lounge zu attraktiven Komplettpreisen.",
          },
          {
            title: "Perfekt für Wochenenden & Übernachtung",
            body: "Verbinde einen Ausflug nach Eindhoven oder in die Kempen mit einer ausgiebigen Abend-Session oder Übernachtung.",
          },
          {
            title: "Schnell erreichbar aus NL, BE & DE",
            body: "Günstig an A2 und A67 gelegen — mit direkter Zahlung per iDEAL, Bancontact und Kreditkarte.",
          },
        ],
        faqs: [
          {
            question: "Welche Zahlungsmethoden funktionieren für Buchungen in Eindhoven?",
            answer:
              "EigenSauna unterstützt iDEAL, Bancontact und Kreditkarte — ideal für Gäste aus den Niederlanden, Belgien und Deutschland.",
          },
          {
            question: "Gibt es rund um Eindhoven Privatsaunen mit Übernachtung?",
            answer:
              "Ja. Mit dem Filter 'Übernachtung' findest du private Wellness-Suiten rund um Eindhoven, in denen du direkt übernachten kannst.",
          },
          {
            question: "Wie früh sollte ich eine Privatsauna in Eindhoven reservieren?",
            answer:
              "Unter der Woche sind oft noch am selben Tag freie Zeitfenster verfügbar; für Freitag- und Samstagabende empfiehlt sich eine Buchung 1 bis 2 Wochen im Voraus.",
          },
        ],
      },
    },
  },
  {
    slug: "veluwe",
    name: "Veluwe",
    kind: "region",
    province: "Gelderland",
    lat: 52.2112,
    lng: 5.8333,
    radiusKm: 45,
    headline: "Privé sauna op de Veluwe",
    metaDescription:
      "Ontspan midden in het groen: boek een privé sauna op de Veluwe met buitensauna, dompelbad of jacuzzi via EigenSauna.",
    intro:
      "Combineer een wandeling door de bossen met een besloten wellness-sessie op de Veluwe. Alle locaties bieden realtime beschikbaarheid en directe online betaling.",
    nearbySlugs: ["gelderland", "utrecht", "amsterdam"],
    recommendedFacilities: ["buiten", "finse_sauna", "jacuzzi", "overnachting", "romantisch"],
    copy: {
      nl: {
        headline: "Privé sauna op de Veluwe",
        headlineAccent: "midden tussen boslucht, hout en stilte",
        metaTitle: "Privé sauna op de Veluwe — Bos, buitensauna & rust | EigenSauna",
        metaDescription:
          "Ontspan midden in het groen: boek een privé sauna op de Veluwe met buitensauna, dompelbad of jacuzzi met live beschikbaarheid via EigenSauna.",
        intro:
          "Combineer een wandeling door de bossen met een besloten wellness-sessie op de Veluwe. Alle locaties bieden realtime beschikbaarheid en directe online betaling.",
        editorialHeading: "Buitenwellness en diepe stilte op de Veluwe",
        editorialLead:
          "Nergens in Nederland voelt een privé sauna zo natuurlijk als op de Veluwe. Rond Apeldoorn, Ermelo, Putten, Garderen en Ede wisselen geurige Finse buitensauna's, warme hottubs onder de bomen en koude dompelbaden elkaar af in volledige stilte.",
        editorialBody:
          "EigenSauna brengt de mooiste besloten wellnesslocaties op de Veluwe samen met realtime suite-agenda's. Boek direct voor na een boswandeling of kies een suite met overnachting — altijd inclusief gegarandeerde schoonmaakbuffer en heldere all-in prijs.",
        highlights: [
          {
            title: "Buitensauna's & beschutte bostuinen",
            body: "Koel na een opgieting af in de frisse boslucht, onder een buitendouche of in een verwarmde buitenjacuzzi met volledig vrij zicht op groen.",
          },
          {
            title: "Perfect na wandelen of fietsen",
            body: "Plan eenvoudig een middag- of vroege avondronde rond Apeldoorn, Putten, Otterlo of Ede na een tocht over de heide.",
          },
          {
            title: "Direct bevestigd, zonder verrassingen",
            body: "Live beschikbaarheid per suite, 30 minuten verplichte schoonmaaktijd en transparante all-in tarieven inclusief 21% BTW.",
          },
        ],
        faqs: [
          {
            question: "Waar op de Veluwe vind ik privé sauna's met buitengedeelte?",
            answer:
              "Rond Apeldoorn, Putten, Ermelo, Garderen en Ede liggen diverse locaties met een volledig afgeschermde bostuin, buitensauna of buitenjacuzzi. Gebruik het filter 'Buiten' om ze direct te bekijken.",
          },
          {
            question: "Kan ik een privé sauna op de Veluwe boeken met overnachting?",
            answer:
              "Ja. Meerdere Veluwse wellness suites bieden avond- én overnachtingsarrangementen zodat je ongestoord wakker wordt in het groen.",
          },
          {
            question: "Zijn privé sauna's op de Veluwe het hele jaar geopend?",
            answer:
              "Zeker. Juist in de herfst en winter zijn verwarmde buitenjacuzzi's en houtgestookte of Finse sauna's op de Veluwe extra populair.",
          },
        ],
      },
      en: {
        headline: "Private sauna in the Veluwe",
        headlineAccent: "surrounded by forest air, cedar, and stillness",
        metaTitle: "Private sauna in the Veluwe — Forest outdoor spas | EigenSauna",
        metaDescription:
          "Unwind in nature: book a private sauna in the Veluwe with an outdoor sauna, plunge pool, or hot tub and live availability via EigenSauna.",
        intro:
          "Pair a walk through the woods with a secluded wellness session in the Veluwe. Every venue offers real-time suite availability and instant online confirmation.",
        editorialHeading: "Outdoor wellness and deep stillness in the Veluwe",
        editorialLead:
          "Nowhere in the Netherlands does a private sauna feel closer to nature than in the Veluwe. Around Apeldoorn, Putten, Ermelo, Garderen, and Ede, aromatic cedar saunas, outdoor hot tubs beneath the trees, and cold plunges await in complete seclusion.",
        editorialBody:
          "EigenSauna brings together the finest private Veluwe sanctuaries with live suite calendars. Reserve an afternoon slot after a hike or pick an overnight wellness cabin — always backed by a 30-minute cleaning buffer and all-in VAT pricing.",
        highlights: [
          {
            title: "Outdoor saunas & private woodland gardens",
            body: "Step straight from a hot sauna into crisp forest air, an outdoor rain shower, or a steaming garden hot tub in total privacy.",
          },
          {
            title: "Ideal after hiking or cycling",
            body: "Book an effortless late-afternoon or evening unwind near Apeldoorn, Otterlo, Putten, or Ede after exploring the heathlands.",
          },
          {
            title: "Instant confirmation, zero surprises",
            body: "Live suite calendars, mandatory 30-minute cleaning buffers, and transparent all-in pricing including 21% VAT.",
          },
        ],
        faqs: [
          {
            question: "Which Veluwe private saunas offer an outdoor garden or hot tub?",
            answer:
              "Venues near Apeldoorn, Putten, Ermelo, Garderen, and Ede frequently feature secluded woodland gardens with outdoor saunas or hot tubs. Filter by 'Outdoor' to view them directly.",
          },
          {
            question: "Can I stay overnight at a private sauna in the Veluwe?",
            answer:
              "Yes. Several Veluwe suites offer overnight wellness stays so you can wake up surrounded by forest calm.",
          },
          {
            question: "Are Veluwe outdoor private saunas open year-round?",
            answer:
              "Yes — autumn and winter are especially popular for steaming outdoor jacuzzis and hot Finnish saunas under clear forest skies.",
          },
        ],
      },
      de: {
        headline: "Privatsauna in der Veluwe",
        headlineAccent: "zwischen Waldluft, Zedernholz und Stille",
        metaTitle: "Privatsauna in der Veluwe — Wald, Außensauna & Ruhe | EigenSauna",
        metaDescription:
          "Entspanne mitten im Grünen: Buche eine Privatsauna in der Veluwe mit Außensauna, Tauchbecken oder Whirlpool live über EigenSauna.",
        intro:
          "Verbinde einen Waldspaziergang mit einer exklusiven Wellness-Auszeit in der Veluwe. Alle Standorte bieten Live-Verfügbarkeit und sofortige Online-Buchung.",
        editorialHeading: "Outdoor-Wellness und tiefe Ruhe in der Veluwe",
        editorialLead:
          "Nirgendwo in den Niederlanden fühlt sich eine Privatsauna so naturnah an wie in der Veluwe. Rund um Apeldoorn, Putten, Ermelo, Garderen und Ede erwarten dich duftende finnische Außensaunen, warme Whirlpools unter Bäumen und erfrischende Tauchbecken.",
        editorialBody:
          "EigenSauna bündelt ausgewählte private Wellness-Refugien in der Veluwe mit Echtzeit-Kalendern pro Suite. Buche direkt nach einer Wanderung oder wähle eine Suite mit Übernachtung — immer mit 30 Min. Reinigungspuffer und transparenten Komplettpreisen.",
        highlights: [
          {
            title: "Außensaunen & geschützte Waldgärten",
            body: "Kühle dich nach dem Saunagang an der frischen Waldluft, unter einer Außendusche oder im beheizten Garten-Whirlpool ganz ungestört ab.",
          },
          {
            title: "Ideal nach Wander- oder Radtouren",
            body: "Plane entspannt eine Nachmittags- oder Abend-Session rund um Apeldoorn, Otterlo, Putten oder Ede nach einer Tour durch die Heide.",
          },
          {
            title: "Sofort bestätigt ohne Überraschungen",
            body: "Live-Kalender pro Suite, garantierte 30 Minuten Reinigungszeit und transparente Gesamtpreise inkl. 21 % MwSt.",
          },
        ],
        faqs: [
          {
            question: "Wo in der Veluwe gibt es Privatsaunen mit Außenbereich?",
            answer:
              "Rund um Apeldoorn, Putten, Ermelo, Garderen und Ede bieten mehrere Standorte vollständig geschützte Gärten mit Außensauna oder Außen-Whirlpool.",
          },
          {
            question: "Kann man eine Privatsauna in der Veluwe mit Übernachtung buchen?",
            answer:
              "Ja. Mehrere Suiten in der Veluwe lassen sich auch für eine erholsame Wellness-Übernachtung im Grünen reservieren.",
          },
          {
            question: "Sind die Privatsaunen in der Veluwe ganzjährig geöffnet?",
            answer:
              "Ja — gerade im Herbst und Winter sind dampfende Außen-Whirlpools und heiße finnische Saunen in der Veluwe besonders beliebt.",
          },
        ],
      },
    },
  },
  {
    slug: "zuid-holland",
    name: "Zuid-Holland",
    kind: "province",
    province: "Zuid-Holland",
    lat: 52.0116,
    lng: 4.3571,
    radiusKm: 45,
    headline: "Privé sauna in Zuid-Holland",
    metaDescription:
      "Alle privé sauna suites in Zuid-Holland op één plek. Vergelijk faciliteiten, geverifieerde reviews en live tijdslots op EigenSauna.",
    intro:
      "Van kust tot polder: vergelijk privé wellness locaties in heel Zuid-Holland op faciliteiten, prijs en actuele beschikbaarheid.",
    nearbySlugs: ["rotterdam", "amsterdam", "utrecht"],
    recommendedFacilities: ["finse_sauna", "jacuzzi", "zwembad", "stoombad", "luxe"],
    copy: {
      nl: {
        headline: "Privé sauna in Zuid-Holland",
        headlineAccent: "van Noordzeekust tot groene polder",
        metaTitle: "Privé sauna in Zuid-Holland — Den Haag, Leiden & Rotterdam | EigenSauna",
        metaDescription:
          "Alle privé sauna suites in Zuid-Holland op één plek. Vergelijk Den Haag, Leiden, Delft en Rotterdam op faciliteiten, reviews en live tijdslots.",
        intro:
          "Van kust tot polder: vergelijk privé wellness locaties in heel Zuid-Holland op faciliteiten, prijs en actuele beschikbaarheid.",
        editorialHeading: "Privé wellness door heel Zuid-Holland",
        editorialLead:
          "Of je nu kiest voor een uitwaaidag aan zee bij Scheveningen of Noordwijk, een intieme suite rond Leiden en Delft of een royale privé spa bij Rotterdam en Zoetermeer: Zuid-Holland biedt het breedste aanbod privé sauna's van Nederland.",
        editorialBody:
          "Op EigenSauna filter je heel Zuid-Holland in één oogopslag op zwembad, jacuzzi, infrarood of directe beschikbaarheid vandaag. Zo voorkom je eindeloos bellen langs losse websites en boek je direct een geverifieerde suite met all-in prijs.",
        highlights: [
          {
            title: "Kust, stad en Groene Hart",
            body: "Combineer strand en duinen rond Den Haag en Noordwijk met een verwarmde privé spa, of kies rust in het Groene Hart en rond Gouda.",
          },
          {
            title: "Groot aanbod zwembad- & luxe suites",
            body: "Zuid-Holland kent veel complete wellness suites met zowel Finse sauna, Turks stoombad als verwarmd binnenzwembad.",
          },
          {
            title: "Altijd live tijdslots & 21% BTW inclusief",
            body: "Elke getoonde tijd is direct reserveerbaar op suite-niveau met 30 minuten schoonmaakbuffer en heldere annuleringsregels.",
          },
        ],
        faqs: [
          {
            question: "Welke steden vallen onder privé sauna Zuid-Holland?",
            answer:
              "De provinciepagina bestrijkt een straal van 45 km rond Den Haag en Delft, inclusief Rotterdam, Leiden, Zoetermeer, Gouda, Noordwijk en Dordrecht.",
          },
          {
            question: "Zijn er privé sauna's met zwembad in Zuid-Holland?",
            answer:
              "Ja. Via het faciliteitenfilter 'Zwembad' zie je direct alle Zuid-Hollandse suites met een eigen verwarmd binnenzwembad of plunge pool.",
          },
          {
            question: "Hoe weet ik zeker dat mijn reservering echt exclusief is?",
            answer:
              "Elke boeking op EigenSauna reserveert de volledige suite in onze live agenda, inclusief automatische schoonmaakbuffer zodat er nooit overlap ontstaat.",
          },
        ],
      },
      en: {
        headline: "Private sauna in South Holland",
        headlineAccent: "from the North Sea coast to tranquil polders",
        metaTitle: "Private sauna in South Holland — The Hague, Leiden & Rotterdam | EigenSauna",
        metaDescription:
          "All private sauna suites in South Holland in one place. Compare The Hague, Leiden, Delft, and Rotterdam by facilities, verified reviews, and live slots.",
        intro:
          "From coast to polder: compare private wellness venues across South Holland by facilities, upfront pricing, and live availability.",
        editorialHeading: "Private wellness across South Holland",
        editorialLead:
          "Whether you are unwinding after a breezy walk along the coast near Scheveningen or Noordwijk, seeking an intimate studio around Leiden and Delft, or booking a spacious private spa near Rotterdam, South Holland offers the broadest selection in the Netherlands.",
        editorialBody:
          "EigenSauna lets you filter the entire province at once by pool, hot tub, infrared sauna, or same-day openings — with instant suite-level confirmation and all-in pricing.",
        highlights: [
          {
            title: "Coast, historic cities & Green Heart",
            body: "Pair dunes and beaches around The Hague and Noordwijk with a heated private spa, or unwind quietly in the Green Heart near Gouda.",
          },
          {
            title: "Rich choice of pool & luxury suites",
            body: "South Holland features complete private wellness suites combining Finnish saunas, steam rooms, and heated indoor pools.",
          },
          {
            title: "Live slots & all-in 21% VAT pricing",
            body: "Every displayed time is genuinely bookable at suite level with a 30-minute hygiene buffer and transparent cancellation terms.",
          },
        ],
        faqs: [
          {
            question: "Which cities are included in South Holland?",
            answer:
              "This provincial guide covers a 45 km radius centered around The Hague and Delft, including Rotterdam, Leiden, Zoetermeer, Gouda, Noordwijk, and Dordrecht.",
          },
          {
            question: "Can I find private saunas with a swimming pool in South Holland?",
            answer:
              "Yes. Use the 'Pool' filter to list South Holland suites equipped with a private heated indoor pool or plunge pool.",
          },
          {
            question: "How is complete privacy guaranteed?",
            answer:
              "Each reservation locks the entire suite in our live calendar together with a mandatory cleaning buffer, preventing overlaps or shared access.",
          },
        ],
      },
      de: {
        headline: "Privatsauna in Südholland",
        headlineAccent: "von der Nordseeküste bis ins Grüne Herz",
        metaTitle: "Privatsauna in Südholland — Den Haag, Leiden & Rotterdam | EigenSauna",
        metaDescription:
          "Alle Privatsauna-Suiten in Südholland an einem Ort. Vergleiche Den Haag, Leiden, Delft und Rotterdam nach Ausstattung, Bewertungen und Live-Zeiten.",
        intro:
          "Von der Küste bis zum Polder: Vergleiche private Wellness-Standorte in ganz Südholland nach Ausstattung, Preis und aktueller Verfügbarkeit.",
        editorialHeading: "Private Wellness in ganz Südholland",
        editorialLead:
          "Ob nach einem Spaziergang an der Nordsee bei Scheveningen oder Noordwijk, in einer charmanten Suite rund um Leiden und Delft oder in einem großzügigen Privat-Spa bei Rotterdam: Südholland bietet die größte Vielfalt des Landes.",
        editorialBody:
          "Auf EigenSauna filterst du die gesamte Provinz mit einem Klick nach Pool, Whirlpool, Infrarot oder heutiger Verfügbarkeit — mit sofortiger Bestätigung und klaren Komplettpreisen.",
        highlights: [
          {
            title: "Küste, Städte & Grünes Herz",
            body: "Verbinde Strand und Dünen rund um Den Haag und Noordwijk mit einer warmen Privatsauna oder entspanne ruhig rund um Gouda.",
          },
          {
            title: "Große Auswahl an Pool- & Luxus-Suiten",
            body: "Südholland punktet mit komplett ausgestatteten Suiten samt finnischer Sauna, Dampfbad und beheiztem Innenpool.",
          },
          {
            title: "Echte Live-Zeiten inkl. 21 % MwSt.",
            body: "Jedes angezeigte Zeitfenster ist direkt pro Suite buchbar — inklusive 30 Minuten Reinigungspuffer und klaren Stornierungsregeln.",
          },
        ],
        faqs: [
          {
            question: "Welche Städte gehören zur Region Südholland?",
            answer:
              "Der 45-km-Radius rund um Den Haag und Delft umfasst unter anderem Rotterdam, Leiden, Zoetermeer, Gouda, Noordwijk und Dordrecht.",
          },
          {
            question: "Gibt es in Südholland Privatsaunen mit eigenem Pool?",
            answer:
              "Ja. Mit dem Filter 'Pool' siehst du direkt alle südhollandischen Suiten mit privatem beheiztem Innenpool.",
          },
          {
            question: "Ist meine Buchung garantiert exklusiv?",
            answer:
              "Ja. Jede Reservierung sperrt die gesamte Suite direkt im Live-Kalender inklusive automatischem Reinigungspuffer ohne Überschneidungen.",
          },
        ],
      },
    },
  },
  {
    slug: "gelderland",
    name: "Gelderland",
    kind: "province",
    province: "Gelderland",
    lat: 52.0452,
    lng: 5.8718,
    radiusKm: 50,
    headline: "Privé sauna in Gelderland",
    metaDescription:
      "Vind en boek een privé sauna in Gelderland via EigenSauna. Direct inzicht in vrije tijdslots en geverifieerde gastenreviews.",
    intro:
      "Geniet van volledige rust in Gelderse privé wellness suites met Finse sauna, infrarood, zwembad of bubbelbad.",
    nearbySlugs: ["veluwe", "utrecht", "noord-brabant"],
    recommendedFacilities: ["buiten", "finse_sauna", "jacuzzi", "infrarood", "overnachting"],
    copy: {
      nl: {
        headline: "Privé sauna in Gelderland",
        headlineAccent: "ruimte, natuur en landelijke sereniteit",
        metaTitle: "Privé sauna in Gelderland — Arnhem, Nijmegen & Achterhoek | EigenSauna",
        metaDescription:
          "Vind en boek een privé sauna in Gelderland via EigenSauna. Direct inzicht in vrije tijdslots rond Arnhem, Nijmegen, de Veluwe en de Achterhoek.",
        intro:
          "Geniet van volledige rust in Gelderse privé wellness suites met Finse sauna, infrarood, zwembad of bubbelbad.",
        editorialHeading: "Van Veluwe en Arnhem tot Nijmegen en de Achterhoek",
        editorialLead:
          "Gelderland biedt ruimte die je direct voelt zodra je aankomt. Tussen Arnhem, Nijmegen, de Veluwezoom en de Betuwe liggen rustige, kleinschalige privé sauna's met vrij uitzicht, natuurlijke materialen en volop privacy.",
        editorialBody:
          "Vergelijk Gelderse locaties op EigenSauna rechtstreeks op actuele beschikbaarheid, faciliteiten en geverifieerde reviews. Je reserveert direct op suite-niveau met 30 minuten schoonmaakbuffer en transparante all-in prijzen inclusief 21% BTW.",
        highlights: [
          {
            title: "Natuurlijke ligging & veel privacy",
            body: "Veel Gelderse suites liggen landelijk of aan de bosrand met eigen oprijlaan, buitenjacuzzi en ongestoorde rust.",
          },
          {
            title: "Arnhem, Nijmegen, Betuwe & Veluwe",
            body: "Met een ruime straal van 50 km vind je snel de best passende privé sauna in heel Oost- en Midden-Gelderland.",
          },
          {
            title: "Ideaal voor langere sessies",
            body: "Boek moeiteloos 3 of 4 uur of een complete wellness-overnachting tegen heldere all-in tarieven zonder verborgen kosten.",
          },
        ],
        faqs: [
          {
            question: "Welke delen van Gelderland vallen in deze regio?",
            answer:
              "De 50 km straal rond Midden-Gelderland bestrijkt Arnhem, Nijmegen, Apeldoorn, Ede, Wageningen, de Veluwe en grote delen van de Betuwe en Achterhoek.",
          },
          {
            question: "Zijn privé sauna's in Gelderland geschikt voor een romantisch weekend?",
            answer:
              "Zeker. Veel locaties in Gelderland combineren een privé buitensauna of hottub met een rustige landelijke omgeving en optionele arrangementen of overnachting.",
          },
          {
            question: "Hoe snel ontvang ik mijn boekingsbevestiging?",
            answer:
              "Direct na betaling ontvang je per e-mail je definitieve bevestiging met adres, aankomstinstructies en btw-factuur.",
          },
        ],
      },
      en: {
        headline: "Private sauna in Gelderland",
        headlineAccent: "open landscapes, woods, and unhurried calm",
        metaTitle: "Private sauna in Gelderland — Arnhem, Nijmegen & Veluwe | EigenSauna",
        metaDescription:
          "Find and book a private sauna in Gelderland via EigenSauna. Live openings and verified guest reviews around Arnhem, Nijmegen, and the Veluwe.",
        intro:
          "Experience deep calm in Gelderland's private wellness suites with Finnish saunas, infrared cabins, pools, or bubbling hot tubs.",
        editorialHeading: "From Arnhem and the Veluwe to Nijmegen and the Betuwe",
        editorialLead:
          "Gelderland offers breathing room you feel the moment you arrive. Between Arnhem, Nijmegen, Veluwezoom, and the river orchards of the Betuwe, intimate private saunas pair natural wood and stone with serene rural views.",
        editorialBody:
          "Compare Gelderland sanctuaries on EigenSauna by live suite calendar, facilities, and verified guest ratings — always with a 30-minute cleaning buffer and upfront 21% VAT pricing.",
        highlights: [
          {
            title: "Countryside calm & private drives",
            body: "Many Gelderland suites sit along forest edges or quiet lanes with private parking, outdoor hot tubs, and complete seclusion.",
          },
          {
            title: "Arnhem, Nijmegen, Betuwe & Veluwe",
            body: "A generous 50 km search radius brings together top-rated private saunas across central and eastern Gelderland.",
          },
          {
            title: "Unhurried sessions & overnight stays",
            body: "Reserve 3-hour escapes or overnight retreats with clear all-in rates and zero checkout surprises.",
          },
        ],
        faqs: [
          {
            question: "Which areas of Gelderland are covered here?",
            answer:
              "Our 50 km radius spans Arnhem, Nijmegen, Apeldoorn, Ede, Wageningen, the Veluwe, and much of the Betuwe and Achterhoek.",
          },
          {
            question: "Are Gelderland private saunas great for a romantic getaway?",
            answer:
              "Yes. Many venues pair outdoor saunas or hot tubs with peaceful green surroundings, romantic packages, and optional overnight stays.",
          },
          {
            question: "When will I receive confirmation?",
            answer:
              "Immediately after checkout you receive your instant confirmation email with arrival details and VAT invoice.",
          },
        ],
      },
      de: {
        headline: "Privatsauna in Gelderland",
        headlineAccent: "Weite, Natur und ländliche Gelassenheit",
        metaTitle: "Privatsauna in Gelderland — Arnheim, Nimwegen & Veluwe | EigenSauna",
        metaDescription:
          "Finde und buche eine Privatsauna in Gelderland über EigenSauna. Live-Zeiten und verifizierte Bewertungen rund um Arnheim, Nimwegen und die Veluwe.",
        intro:
          "Genieße vollkommene Ruhe in privaten Wellness-Suiten in Gelderland mit finnischer Sauna, Infrarot, Pool oder Whirlpool.",
        editorialHeading: "Von Arnheim und der Veluwe bis Nimwegen und Betuwe",
        editorialLead:
          "Gelderland schenkt Ruhe, die man sofort spürt — und liegt zudem angenehm nah an der deutschen Grenze. Zwischen Arnheim, Nimwegen, Veluwezoom und der Betuwe laden diskrete Privatsaunen mit Naturmaterialien und viel Raum zum Abschalten ein.",
        editorialBody:
          "Vergleiche Standorte in Gelderland auf EigenSauna nach Live-Verfügbarkeit, Ausstattung und verifizierten Bewertungen — inklusive 30 Minuten Reinigungspuffer und Komplettpreisen inkl. 21 % MwSt.",
        highlights: [
          {
            title: "Naturnahe Lage & hohe Privatsphäre",
            body: "Viele Suiten liegen ländlich oder am Waldrand mit privater Zufahrt, Außen-Whirlpool und völliger Ungestörtheit.",
          },
          {
            title: "Kurz hinter der deutschen Grenze",
            body: "Arnheim, Nimwegen, Apeldoorn und die Achterhoek sind vom Niederrhein und Ruhrgebiet aus schnell erreichbar.",
          },
          {
            title: "Ideal für längere Auszeiten",
            body: "Buche entspannt 3 bis 4 Stunden oder eine Wellness-Übernachtung zu transparenten Endpreisen ohne versteckte Zuschläge.",
          },
        ],
        faqs: [
          {
            question: "Welche Orte in Gelderland deckt diese Seite ab?",
            answer:
              "Der 50-km-Radius umfasst Arnheim, Nimwegen, Apeldoorn, Ede, Wageningen, die Veluwe sowie große Teile der Betuwe und Achterhoek.",
          },
          {
            question: "Eignet sich Gelderland für ein romantisches Wellness-Wochenende?",
            answer:
              "Ja. Viele Privatsaunen in Gelderland verbinden Außensauna oder Whirlpool mit ruhiger Natur, Arrangements und Übernachtungsoption.",
          },
          {
            question: "Wann erhalte ich meine Buchungsbestätigung?",
            answer:
              "Sofort nach Abschluss der Zahlung erhältst du deine Bestätigung samt Anreisehinweisen und Rechnung per E-Mail.",
          },
        ],
      },
    },
  },
  {
    slug: "noord-brabant",
    name: "Noord-Brabant",
    kind: "province",
    province: "Noord-Brabant",
    lat: 51.5719,
    lng: 5.0672,
    radiusKm: 50,
    headline: "Privé sauna in Noord-Brabant",
    metaDescription:
      "Reserveer jouw privé sauna in Noord-Brabant met directe bevestiging en heldere annuleringsvoorwaarden op EigenSauna.",
    intro:
      "Ontdek de mooiste privé sauna's van Noord-Brabant met heldere all-in prijzen inclusief btw en zonder verrassingen achteraf.",
    nearbySlugs: ["eindhoven", "rotterdam", "gelderland"],
    recommendedFacilities: ["finse_sauna", "jacuzzi", "zwembad", "buiten", "overnachting"],
    copy: {
      nl: {
        headline: "Privé sauna in Noord-Brabant",
        headlineAccent: "bourgondische gastvrijheid & besloten luxe",
        metaTitle: "Privé sauna in Noord-Brabant — Breda, Tilburg, Den Bosch & Eindhoven | EigenSauna",
        metaDescription:
          "Reserveer jouw privé sauna in Noord-Brabant rond Breda, Tilburg, Den Bosch en Eindhoven met live beschikbaarheid en heldere all-in prijzen.",
        intro:
          "Ontdek de mooiste privé sauna's van Noord-Brabant met heldere all-in prijzen inclusief btw en zonder verrassingen achteraf.",
        editorialHeading: "Ruim opgezette privé sauna's in heel Noord-Brabant",
        editorialLead:
          "Van Breda en Tilburg tot 's-Hertogenbosch en Eindhoven staat Noord-Brabant bekend om warme gastvrijheid, royale privé spa's en een uitstekende prijs-kwaliteitverhouding. Veel locaties liggen rustig aan de rand van bossen of polders met alle comfort voor een zorgeloze sessie.",
        editorialBody:
          "Met EigenSauna zie je in één overzicht welke Brabantse suites live beschikbaar zijn. Vergelijk faciliteiten zoals verwarmd zwembad, jacuzzi, Finse sauna of overnachting en reken veilig af met iDEAL, Bancontact of creditcard.",
        highlights: [
          {
            title: "Breda, Tilburg, Den Bosch & Eindhoven",
            body: "Eén provinciaal overzicht met een ruime straal van 50 km zodat je eenvoudig de rustigste of best beoordeelde suite kiest.",
          },
          {
            title: "Gunstig voor Nederland én Vlaanderen",
            body: "Dicht bij de Belgische grens gelegen en direct te betalen met zowel iDEAL als Bancontact.",
          },
          {
            title: "Transparant beleid & schoonmaakbuffer",
            body: "Standaard minimaal 30 minuten schoonmaaktijd tussen gasten, heldere annuleringsvoorwaarden en all-in prijzen inclusief 21% BTW.",
          },
        ],
        faqs: [
          {
            question: "Welke steden vallen onder privé sauna Noord-Brabant?",
            answer:
              "De 50 km straal rond Midden-Brabant omvat Tilburg, Breda, 's-Hertogenbosch, Eindhoven, Oisterwijk, Waalwijk en Roosendaal.",
          },
          {
            question: "Kan ik een Brabantse privé sauna cadeau doen?",
            answer:
              "Ja. Een EigenSauna cadeaubon is 2 jaar geldig en direct inwisselbaar bij elke aangesloten privé sauna in Noord-Brabant en de rest van Nederland.",
          },
          {
            question: "Zijn extra gasten of arrangementen direct online bij te boeken?",
            answer:
              "Zeker. Tijdens het kiezen van je suite en tijdslot stel je eenvoudig het aantal gasten en eventuele extra's zoals badjassen of borrelplanken in.",
          },
        ],
      },
      en: {
        headline: "Private sauna in North Brabant",
        headlineAccent: "warm hospitality & spacious private luxury",
        metaTitle: "Private sauna in North Brabant — Breda, Tilburg, Den Bosch & Eindhoven | EigenSauna",
        metaDescription:
          "Reserve your private sauna in North Brabant around Breda, Tilburg, Den Bosch, and Eindhoven with instant confirmation and clear all-in pricing.",
        intro:
          "Explore the finest private saunas in North Brabant with transparent all-in pricing including VAT and zero checkout surprises.",
        editorialHeading: "Generous private spas across North Brabant",
        editorialLead:
          "From Breda and Tilburg to 's-Hertogenbosch and Eindhoven, North Brabant is loved for warm hospitality, spacious private wellness suites, and outstanding value. Many venues sit peacefully near woodlands or countryside lanes.",
        editorialBody:
          "EigenSauna brings live availability across Brabant into one calm view. Filter for heated pools, hot tubs, Finnish saunas, or overnight stays and check out seamlessly with iDEAL, Bancontact, or card.",
        highlights: [
          {
            title: "Breda, Tilburg, Den Bosch & Eindhoven",
            body: "One provincial guide spanning a 50 km radius so you can compare top-rated private suites across Brabant effortlessly.",
          },
          {
            title: "Convenient for NL & Flanders",
            body: "Close to the Belgian border with both iDEAL and Bancontact supported natively at checkout.",
          },
          {
            title: "Clear terms & guaranteed hygiene",
            body: "Minimum 30-minute cleaning buffers between stays, upfront cancellation terms, and all-in pricing including 21% VAT.",
          },
        ],
        faqs: [
          {
            question: "Which cities are included in North Brabant?",
            answer:
              "Our 50 km central Brabant radius covers Tilburg, Breda, 's-Hertogenbosch, Eindhoven, Oisterwijk, Waalwijk, and Roosendaal.",
          },
          {
            question: "Can I gift a private sauna experience in North Brabant?",
            answer:
              "Yes. EigenSauna gift vouchers are valid for 2 years and redeemable at every partner venue across North Brabant and the Netherlands.",
          },
          {
            question: "Can I add extra guests or wellness packages online?",
            answer:
              "Yes. Select your guest count and optional extras like robes or refreshment platters directly when reserving your slot.",
          },
        ],
      },
      de: {
        headline: "Privatsauna in Nordbrabant",
        headlineAccent: "herzliche Gastfreundschaft & diskreter Luxus",
        metaTitle: "Privatsauna in Nordbrabant — Breda, Tilburg, Den Bosch & Eindhoven | EigenSauna",
        metaDescription:
          "Reserviere deine Privatsauna in Nordbrabant rund um Breda, Tilburg, Den Bosch und Eindhoven mit sofortiger Bestätigung bei EigenSauna.",
        intro:
          "Entdecke die schönsten Privatsaunen in Nordbrabant mit klaren Komplettpreisen inkl. MwSt. und ohne versteckte Gebühren.",
        editorialHeading: "Großzügige Privatsaunen in ganz Nordbrabant",
        editorialLead:
          "Von Breda und Tilburg bis 's-Hertogenbosch und Eindhoven steht Nordbrabant für herzliche Gastfreundschaft, geräumige Wellness-Suiten und ein starkes Preis-Leistungs-Verhältnis in ruhiger, grüner Umgebung.",
        editorialBody:
          "Auf EigenSauna siehst du alle live verfügbaren Suiten in Nordbrabant auf einen Blick. Vergleiche beheizten Pool, Whirlpool, finnische Sauna oder Übernachtung und zahle sicher per iDEAL, Bancontact oder Kreditkarte.",
        highlights: [
          {
            title: "Breda, Tilburg, Den Bosch & Eindhoven",
            body: "Ein provinzweiter Überblick im 50-km-Radius für den schnellen Vergleich der am besten bewerteten Suiten.",
          },
          {
            title: "Bequem im Dreiländereck NL / BE / DE",
            body: "Schnell erreichbar entlang der Hauptachsen mit direkter Unterstützung für iDEAL, Bancontact und Kreditkarte.",
          },
          {
            title: "Klare Regeln & Reinigungspuffer",
            body: "Mindestens 30 Minuten Reinigungszeit zwischen Gästen, transparente Stornierungsregeln und Endpreise inkl. 21 % MwSt.",
          },
        ],
        faqs: [
          {
            question: "Welche Städte umfasst die Region Nordbrabant?",
            answer:
              "Der 50-km-Radius deckt Tilburg, Breda, 's-Hertogenbosch, Eindhoven, Oisterwijk, Waalwijk und Roosendaal ab.",
          },
          {
            question: "Kann ich eine Privatsauna in Nordbrabant verschenken?",
            answer:
              "Ja. EigenSauna-Geschenkgutscheine sind 2 Jahre gültig und bei allen teilnehmenden Privatsaunen in Nordbrabant und den gesamten Niederlanden einlösbar.",
          },
          {
            question: "Lassen sich weitere Gäste oder Extras direkt online hinzubuchen?",
            answer:
              "Ja. Bei der Auswahl deines Zeitfensters wählst du bequem die Gästezahl sowie optionale Extras wie Bademäntel oder Arrangements aus.",
          },
        ],
      },
    },
  },
];

export const SEO_LOCALES = ["nl", "en", "de"] as const;
export const DEFAULT_SEO_LOCALE = "nl";

export function findSeoRegion(slug: string): RegionLandingSpec | null {
  const normalized = slug.trim().toLowerCase();
  return DUTCH_SEO_REGIONS.find((r) => r.slug === normalized) ?? null;
}

export function getLocalizedRegionContent(
  region: RegionLandingSpec,
  locale: string,
): RegionLocalizedCopy {
  const normalized = normalizeSeoLocale(locale);
  return region.copy[normalized];
}

export function getRelatedSeoRegions(
  region: RegionLandingSpec,
  limit = 3,
): RegionLandingSpec[] {
  const related: RegionLandingSpec[] = [];
  for (const slug of region.nearbySlugs) {
    if (slug === region.slug) continue;
    const match = findSeoRegion(slug);
    if (match && !related.some((r) => r.slug === match.slug)) {
      related.push(match);
    }
    if (related.length >= limit) break;
  }
  return related;
}

export function buildOrganizationJsonLd(baseUrl: string) {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "EigenSauna",
    url: cleanBase,
    description:
      "De beste privé sauna voor de beste prijs, eenvoudig online geboekt in Nederland.",
  };
}

export function buildWebSiteJsonLd(baseUrl: string, locale: string = DEFAULT_SEO_LOCALE) {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "EigenSauna",
    url: buildLocalizedUrl(baseUrl, locale),
    potentialAction: {
      "@type": "SearchAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: `${buildLocalizedUrl(baseUrl, locale, "/zoeken")}?q={search_term_string}`,
      },
      "query-input": "required name=search_term_string",
    },
  };
}

export function buildLocalBusinessJsonLd(input: {
  baseUrl: string;
  locale: string;
  slug: string;
  name: string;
  description: string;
  city: string;
  postcode: string;
  addressLine1: string;
  latitude: number | null;
  longitude: number | null;
  ratingAvg: number | null;
  reviewCount: number;
  minPriceCents: number | null;
  imageUrl?: string | null;
}) {
  return {
    "@context": "https://schema.org",
    "@type": "HealthAndBeautyBusiness",
    name: input.name,
    url: buildLocalizedUrl(input.baseUrl, input.locale, `/sauna/${input.slug}`),
    description: input.description,
    ...(input.imageUrl ? { image: input.imageUrl } : {}),
    priceRange:
      input.minPriceCents !== null && input.minPriceCents > 0
        ? `€${Math.round(input.minPriceCents / 100)}+`
        : "€€",
    address: {
      "@type": "PostalAddress",
      streetAddress: input.addressLine1,
      postalCode: input.postcode,
      addressLocality: input.city,
      addressCountry: "NL",
    },
    ...(input.latitude !== null && input.longitude !== null
      ? {
          geo: {
            "@type": "GeoCoordinates",
            latitude: input.latitude,
            longitude: input.longitude,
          },
        }
      : {}),
    ...(input.ratingAvg !== null && input.reviewCount > 0
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: Math.round(input.ratingAvg * 10) / 10,
            reviewCount: input.reviewCount,
            bestRating: 5,
            worstRating: 1,
          },
        }
      : {}),
  };
}

export function buildRegionCollectionJsonLd(input: {
  baseUrl: string;
  locale: string;
  slug: string;
  name: string;
  description: string;
  locations: ReadonlyArray<{
    slug: string;
    name: string;
    city: string;
    minPriceCents: number | null;
    ratingAvg: number;
    reviewCount: number;
  }>;
}) {
  const locale = normalizeSeoLocale(input.locale);
  const pageUrl = buildLocalizedUrl(input.baseUrl, locale, `/regio/${input.slug}`);
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: input.name,
    description: input.description,
    url: pageUrl,
    inLanguage: locale,
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: input.locations.length,
      itemListElement: input.locations.map((loc, idx) => {
        const locUrl = buildLocalizedUrl(input.baseUrl, locale, `/sauna/${loc.slug}`);
        return {
          "@type": "ListItem",
          position: idx + 1,
          url: locUrl,
          item: {
            "@type": "HealthAndBeautyBusiness",
            name: loc.name,
            url: locUrl,
            priceRange:
              loc.minPriceCents !== null && loc.minPriceCents > 0
                ? `€${Math.round(loc.minPriceCents / 100)}+`
                : "€€",
            address: {
              "@type": "PostalAddress",
              addressLocality: loc.city,
              addressCountry: "NL",
            },
            ...(loc.reviewCount > 0
              ? {
                  aggregateRating: {
                    "@type": "AggregateRating",
                    ratingValue: Math.round(loc.ratingAvg * 10) / 10,
                    reviewCount: loc.reviewCount,
                    bestRating: 5,
                    worstRating: 1,
                  },
                }
              : {}),
          },
        };
      }),
    },
  };
}

export function buildBreadcrumbJsonLd(items: Array<{ name: string; url: string }>) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      item: item.url,
    })),
  };
}

export function buildFaqJsonLd(faqs: ReadonlyArray<{ question: string; answer: string }>) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((faq) => ({
      "@type": "Question",
      name: faq.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: faq.answer,
      },
    })),
  };
}

export function computePromoDiscountCents(input: {
  subtotalCents: number;
  discountType: "PERCENT_BPS" | "FIXED_CENTS";
  value: number;
  minSubtotalCents: number;
}): { eligible: boolean; discountCents: number; finalCents: number; reason?: string } {
  const subtotal = Number.isFinite(input.subtotalCents)
    ? Math.max(0, Math.floor(input.subtotalCents + 0.5))
    : 0;
  const minSubtotal = Number.isFinite(input.minSubtotalCents)
    ? Math.max(0, Math.floor(input.minSubtotalCents + 0.5))
    : 0;

  if (subtotal < minSubtotal) {
    return {
      eligible: false,
      discountCents: 0,
      finalCents: subtotal,
      reason: `Minimale besteding van €${(minSubtotal / 100).toFixed(2)} vereist.`,
    };
  }

  const rawValue = Number.isFinite(input.value) ? Math.max(0, Math.round(input.value)) : 0;
  const rawDiscount =
    input.discountType === "PERCENT_BPS"
      ? Math.floor((subtotal * Math.min(10_000, rawValue)) / 10_000 + 0.5)
      : rawValue;
  const discountCents = Math.min(subtotal, Math.max(0, rawDiscount));
  return {
    eligible: true,
    discountCents,
    finalCents: subtotal - discountCents,
  };
}

export function generateVoucherCode(): string {
  const bytes = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `ES-CADEAU-${bytes.slice(0, 4)}-${bytes.slice(4, 8)}`;
}

export function generateReferralCode(seedName?: string): string {
  const cleanPrefix = (seedName ?? "")
    .normalize("NFKD")
    .replace(/[^a-zA-Z]/g, "")
    .slice(0, 4)
    .toUpperCase();
  const suffix = crypto.randomBytes(3).toString("hex").toUpperCase();
  return cleanPrefix.length >= 2 ? `ES-REF-${cleanPrefix}-${suffix}` : `ES-REF-${suffix}`;
}
