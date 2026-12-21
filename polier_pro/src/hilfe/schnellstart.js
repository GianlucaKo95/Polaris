// Schnellstart je Rolle: Grundlage für den Hilfe-Bereich und den geführten
// Start beim ersten Login (lib/ersteSchritte.js).
//
// schritt: { id, titel, text, ziel?, pruefen?, kapitel? }
//   ziel    – wohin „Zeigen“ führt: { seite } = Büro-Seite (cockpit, baustellen,
//             kalkulation, planung, fristen, finanzen, lohn, stammdaten,
//             einstellungen …), optional mit tab; { tab } = Reiter einer
//             Baustelle (aufgaben, stempeln, tagebuch …).
//   pruefen – Kennung einer automatischen Prüfung (lib/ersteSchritte.js);
//             ohne sie hakt die Person den Schritt selbst ab.
//   kapitel – Überschrift im Handbuch, auf die „Anleitung“ springt.

const APP_INSTALLIEREN = {
  id: "app", titel: "Polaris aufs Handy holen",
  text: "Polaris im Browser öffnen und „Zum Startbildschirm hinzufügen“ wählen: iPhone im Teilen-Menü von Safari, Android im Menü von Chrome. Danach startet Polaris wie eine App.",
  kapitel: "Handy und Rechner",
};
const PROFIL = {
  id: "profil", titel: "Profil prüfen",
  text: "Unter Mein Profil Name und Telefonnummer prüfen. Ist eine PIN vorgeschrieben, legt ihr sie beim ersten Start fest.",
  ziel: { tab: "profil", seite: "profil" }, pruefen: "profil",
};

export const SCHNELLSTART = {
  administrator: {
    titel: "Schnellstart für Administratoren",
    intro: "In etwa einer Stunde ist eure Firma arbeitsfähig. Diese fünf Schritte zuerst, alles Weitere kann warten.",
    schritte: [
      { id: "firma", titel: "Firmendaten vervollständigen",
        text: "Einstellungen › Unternehmen: Steuernummer oder USt-IdNr., Bankverbindung, Ansprechpartner und Logo. Diese Angaben stehen auf Angeboten und Rechnungen.",
        ziel: { seite: "einstellungen", tab: "firmen" }, pruefen: "firma", kapitel: "Unternehmen vervollständigen" },
      { id: "mittellohn", titel: "Mittellohn und Zuschläge festlegen",
        text: "Stammdaten › Lohn & Geräte: Lohngruppen, Sozialkosten und Lohnnebenkosten. Daraus rechnet Polaris den Mittellohn für jede Kalkulation.",
        ziel: { seite: "stammdaten" }, pruefen: "mittellohn", kapitel: "Stammdaten anlegen" },
      { id: "stammpositionen", titel: "Stammpositionen übernehmen",
        text: "Stammdaten › Stammpositionen › Importieren: GAEB-Datei oder Excel aus eurem bisherigen Programm wählen. Die Vorschau zeigt vor dem Übernehmen, was neu ist.",
        ziel: { seite: "stammdaten" }, pruefen: "stammpositionen", kapitel: "Stammdaten anlegen" },
      { id: "nutzer", titel: "Mitarbeiter einladen",
        text: "Einstellungen › Nutzer › Einladung erstellen: Rolle wählen, Vorarbeiter und Facharbeiter gleich einer Kolonne zuordnen, Link per Messenger oder QR-Code weitergeben.",
        ziel: { seite: "einstellungen", tab: "nutzer" }, kapitel: "Mitarbeiter einladen" },
      { id: "baustelle", titel: "Erste Baustelle anlegen",
        text: "Cockpit › Neue Baustelle: Name, Anschrift, Auftraggeber und Zeitraum eintragen und einen Polier zuweisen. Die Baustelle erscheint sofort in seiner App. Neue Baustellen legt nur die Geschäftsführung an; wer die Firma registriert hat, ist Administrator und Geschäftsführer zugleich.",
        ziel: { seite: "baustellen" }, pruefen: "baustelle", kapitel: "Erste Baustelle" },
    ],
    tipps: [
      "Mit Single Sign-on treten Mitarbeiter mit eurer Firmen-E-Mail-Domain automatisch bei. Einzurichten in der Kalkulation unter Gesellschaften & Rechte.",
      "KI-Funktionen laufen über euren eigenen Schlüssel beim KI-Anbieter. Ohne Schlüssel funktioniert alles andere ganz normal.",
      "Als Administrator verwaltet ihr Nutzer, Unternehmen und Stammdaten. Unter Einstellungen › Nutzer legt „Arbeitet auf Baustellen als“ fest, ob ein Administrator zusätzlich als Geschäftsführer, Bauleiter oder Polier arbeitet.",
    ],
  },

  geschaeftsfuehrer: {
    titel: "Schnellstart für die Geschäftsführung",
    intro: "Das Cockpit zeigt jeden Morgen, wo es brennt. Diese Schritte machen euch in einer halben Stunde vertraut.",
    schritte: [
      { id: "cockpit", titel: "Cockpit lesen",
        text: "Das Cockpit zeigt laufende Baustellen mit Leistungsstand, gestempelte gegen kalkulierte Stunden, Angebote, die auf Freigabe warten, und überfällige Forderungen. Ein Klick auf eine Zeile öffnet die Baustelle.",
        ziel: { seite: "cockpit" }, kapitel: "Cockpit" },
      { id: "freigaben", titel: "Angebote freigeben",
        text: "Unter Angebote zeigt eine Zahl, wie viele Angebote auf eure Freigabe warten. Angebot öffnen, prüfen und freigeben; erst dann darf es verschickt werden.",
        ziel: { seite: "angebote" }, kapitel: "Angebot abgeben" },
      { id: "controlling", titel: "Controlling einer Baustelle öffnen",
        text: "Kalkulation › Projekt öffnen › Reiter Controlling: Soll, Ist und Prognose je Kostenart. Einmal im Monat meldet die Bauleitung die Leistung, danach stimmt die Prognose.",
        ziel: { seite: "kalkulation" }, kapitel: "Monatliche Leistungsmeldung" },
      { id: "finanzen", titel: "Offene Posten ansehen",
        text: "Finanzen: Ausgangsrechnungen, Eingangsrechnungen und Mahnungen auf einen Blick.",
        ziel: { seite: "finanzen" }, kapitel: "Finanzen" },
      PROFIL,
    ],
    tipps: [
      "Die Konzernsicht in der Kalkulation fasst alle Gesellschaften zusammen.",
      "Ab welcher Summe ein Angebot eure Freigabe braucht, legt der Administrator unter Stammdaten › Freigaberegeln fest.",
    ],
  },

  bauleiter: {
    titel: "Schnellstart für die Bauleitung",
    intro: "Ihr steuert die Baustellen im Büro: Planung, Kalkulation, Abrechnung und Fristen. So kommt ihr in den ersten Tagen in den Takt.",
    schritte: [
      { id: "baustellen", titel: "Eigene Baustellen prüfen",
        text: "Unter Baustellen jede Baustelle öffnen und prüfen, ob Zeitraum, Auftraggeber und Polier stimmen. Fehlt eine, legt sie die Geschäftsführung an.",
        ziel: { seite: "baustellen" }, pruefen: "baustelle", kapitel: "Eine Baustelle im Büro" },
      { id: "planung", titel: "Woche planen",
        text: "Planung: Kolonnen und Geräte je Kalenderwoche den Baustellen zuordnen. Konflikte wie Urlaub, fällige Prüfungen oder einen anderen Einsatzort markiert Polaris.",
        ziel: { seite: "planung" }, kapitel: "Planung und Disposition" },
      { id: "lv", titel: "Leistungsverzeichnis einlesen",
        text: "Kalkulation › Projekte › „Neues Projekt“, dann im Reiter LV & Kalkulation „Importieren“: GAEB-Datei vom Auftraggeber oder Excel. Danach kalkuliert ihr Position für Position.",
        ziel: { seite: "kalkulation" }, kapitel: "Leistungsverzeichnis importieren" },
      { id: "fristen", titel: "Fristen im Blick behalten",
        text: "Sicherheiten & Fristen zeigt alle Fristen aus Verträgen und Schriftverkehr. Was in den nächsten Tagen fällig wird, steht oben.",
        ziel: { seite: "fristen" }, kapitel: "Fristen aller Projekte" },
      { id: "abschnitte", titel: "Gemeldete Abschnitte übernehmen",
        text: "Baustelle › Abschnitte: Was der Polier fertig gemeldet hat, übernehmt ihr ins Aufmaß oder lehnt es mit Begründung ab.",
        ziel: { tab: "abschnitte" }, kapitel: "Abschnitte fertig melden" },
    ],
    tipps: [
      "Behinderungen und Mehrkosten sofort im Schriftverkehr anzeigen: Polaris rechnet die Fristen und erinnert daran.",
      "Einmal im Monat die Leistung melden, sonst stimmt die Prognose im Controlling nicht.",
    ],
  },

  polier: {
    titel: "Schnellstart für Poliere",
    intro: "Alles, was ihr auf der Baustelle braucht, liegt in der App. Diese Schritte dauern zusammen eine Viertelstunde.",
    schritte: [
      APP_INSTALLIEREN,
      { id: "aufgaben", titel: "Aufgaben der Baustelle ansehen",
        text: "Unten Aufgaben: die Liste eurer Baustelle. Fertige Aufgaben abhaken; der Fortschritt unter „Baustelle“ rechnet sich daraus.",
        ziel: { tab: "aufgaben" }, kapitel: "Aufgaben" },
      { id: "stempeln", titel: "Einstempeln",
        text: "Auf „Heute“ „Einstempeln“ tippen, Baustelle und Tätigkeit wählen. Pause und Ausstempeln gehen direkt auf „Heute“.",
        ziel: { tab: "stempeln" }, kapitel: "Stempeln" },
      { id: "tagebuch", titel: "Ersten Bautagesbericht schreiben",
        text: "Unten Tagebuch oder das orange Plus › Bautagebuch-Eintrag. Schneller mit „Bericht diktieren“: frei sprechen, Polaris verteilt es auf die Felder. Wetter und Datum trägt Polaris selbst ein.",
        ziel: { tab: "tagebuch" }, kapitel: "Bautagebuch" },
      { id: "regie", titel: "Regiebericht kennenlernen",
        text: "Orange Plus › Regiebericht: Stundenlohnarbeiten erfassen und direkt auf dem Handy oder per Link vom Auftraggeber unterschreiben lassen.",
        ziel: { tab: "regie" }, kapitel: "Regieberichte (Stundenlohnarbeiten)" },
    ],
    tipps: [
      "Was nicht im Bautagebuch steht, ist nicht passiert: Behinderungen und Anordnungen am selben Tag notieren, mit Foto.",
      "Ohne Netz: Tagesberichte werden gespeichert und später übertragen. Alles andere braucht eine Verbindung.",
      "Am Rechner öffnet sich die Büroansicht: Baustellen, Angebote, Planung, Stunden und Geräte. Ein schnelles Angebot für den Kunden vor Ort geht auch dort.",
      "Einträge der Bauleitung oder Geschäftsführung im Tagebuch und in Angeboten könnt ihr lesen, aber nicht ändern.",
    ],
  },

  vorarbeiter: {
    titel: "Schnellstart für Vorarbeiter",
    intro: "Ihr führt eine Kolonne: stempeln, Aufgaben, Lieferungen und Unterweisungen. In zehn Minuten seid ihr startklar.",
    schritte: [
      APP_INSTALLIEREN,
      { id: "kolonne", titel: "Für die Kolonne stempeln",
        text: "Auf „Heute“ › „Für die Kolonne stempeln“: Baustelle und Tätigkeit wählen, alle Mitarbeiter eurer Kolonne werden auf einmal gebucht.",
        ziel: { tab: "stempeln" }, kapitel: "Stempeln" },
      { id: "aufgaben", titel: "Aufgaben abhaken",
        text: "Unten Aufgaben: Aufgabe abhaken oder antippen und Fotos anhängen. Die Bauleitung bestätigt eure Fertigmeldung.",
        ziel: { tab: "aufgaben" }, kapitel: "Aufgaben" },
      { id: "wareneingang", titel: "Lieferung bestätigen",
        text: "Orange Plus › Lieferung bestätigen: Bestellung wählen, gelieferte Menge eintragen, Lieferschein fotografieren. Preise seht ihr dabei nicht.",
        ziel: { tab: "wareneingang" }, kapitel: "Wareneingang" },
      { id: "unterweisung", titel: "Unterweisung durchführen",
        text: "Orange Plus › Unterweisung oder Gefährdung: Thema wählen, Teilnehmer aus der Kolonne übernehmen, jeder unterschreibt auf dem Handy.",
        ziel: { tab: "sicherheit" }, kapitel: "Arbeitsschutz auf der Baustelle" },
    ],
    tipps: ["Lieferscheine immer fotografieren: Damit prüft das Büro später die Rechnung."],
  },

  facharbeiter: {
    titel: "Schnellstart für Facharbeiter",
    intro: "Ihr braucht nur drei Dinge: einstempeln, Aufgaben abhaken, Urlaub beantragen.",
    schritte: [
      APP_INSTALLIEREN,
      PROFIL,
      { id: "stempeln", titel: "Einstempeln",
        text: "Auf „Heute“ „Einstempeln“ tippen, Baustelle und Tätigkeit wählen. Pause und Ausstempeln gehen direkt auf „Heute“.",
        ziel: { tab: "stempeln" }, kapitel: "Stempeln" },
      { id: "aufgaben", titel: "Aufgaben abhaken",
        text: "Unten Aufgaben: fertige Aufgaben abhaken, bei Mängeln mit Foto. Die Bauleitung bestätigt eure Meldung.",
        ziel: { tab: "aufgaben" }, kapitel: "Aufgaben" },
      { id: "abwesenheit", titel: "Urlaub beantragen",
        text: "Oben rechts euer Kürzel › Abwesenheit: Urlaub beantragen. Das Büro entscheidet darüber und sieht ihn sofort in der Planung. Krankmeldungen trägt das Büro ein.",
        ziel: { tab: "abwesenheiten", seite: "abwesenheiten" } },
    ],
    tipps: [],
  },
};

export const schnellstartFuer = rolle => SCHNELLSTART[rolle] || SCHNELLSTART.facharbeiter;
