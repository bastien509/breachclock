// Every deadline Breach Clock computes points back to the official text it comes from.
// Quotes were checked against these pages on 2026-12-10. Keep quotes short and exact.

export const SOURCES = {
  gdpr33: {
    law: 'GDPR Article 33(1)',
    url: 'https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32016R0679#art_33',
    quote: 'without undue delay and, where feasible, not later than 72 hours after having become aware of it',
  },
  gdpr34: {
    law: 'GDPR Article 34(1)',
    url: 'https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32016R0679#art_34',
    quote: 'the controller shall communicate the personal data breach to the data subject without undue delay',
  },
  gdpr83: {
    law: 'GDPR Article 83(4)',
    url: 'https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32016R0679#art_83',
    quote: 'up to 10 000 000 EUR, or in the case of an undertaking, up to 2 % of the total worldwide annual turnover',
  },
  nis2EarlyWarning: {
    law: 'NIS2 Directive Article 23(4)(a)',
    url: 'https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32022L2555#art_23',
    quote: 'within 24 hours of becoming aware of the significant incident, an early warning',
  },
  nis2Notification: {
    law: 'NIS2 Directive Article 23(4)(b)',
    url: 'https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32022L2555#art_23',
    quote: 'within 72 hours of becoming aware of the significant incident, an incident notification',
  },
  nis2Final: {
    law: 'NIS2 Directive Article 23(4)(d)',
    url: 'https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32022L2555#art_23',
    quote: 'a final report not later than one month after the submission of the incident notification',
  },
  doraInitial: {
    law: 'DORA RTS (EU) 2025/301 Article 5(1)(a)',
    url: 'https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32025R0301#art_5',
    quote: 'within four hours from the classification ... and no later than 24 hours from the moment the financial entity has become aware',
  },
  doraLate: {
    law: 'DORA RTS (EU) 2025/301 Article 5(2)',
    url: 'https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32025R0301#art_5',
    quote: 'shall submit the initial notification within four hours from the classification',
  },
  doraIntermediate: {
    law: 'DORA RTS (EU) 2025/301 Article 5(1)(b)',
    url: 'https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32025R0301#art_5',
    quote: 'at the latest within 72 hours from the submission of the initial notification',
  },
  doraFinal: {
    law: 'DORA RTS (EU) 2025/301 Article 5(1)(c)',
    url: 'https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32025R0301#art_5',
    quote: 'no later than one month after either the submission of the intermediate report, or ... the latest updated intermediate report',
  },
  doraWeekend: {
    law: 'DORA RTS (EU) 2025/301 Article 5(4)-(5)',
    url: 'https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32025R0301#art_5',
    quote: 'falls on a weekend day or a bank holiday ... may submit ... by noon of the next working day',
  },
  sec105: {
    law: 'SEC Form 8-K, General Instruction B.1 and Item 1.05',
    url: 'https://www.sec.gov/files/form8-k.pdf',
    quote: 'within four business days after the registrant determines that it has experienced a material cybersecurity incident',
  },
  secWeekend: {
    law: 'SEC Form 8-K, General Instruction B.1',
    url: 'https://www.sec.gov/files/form8-k.pdf',
    quote: 'the four business day period shall begin to run on, and include, the first business day thereafter',
  },
  secDelay: {
    law: 'SEC Form 8-K, Item 1.05(c)',
    url: 'https://www.sec.gov/files/form8-k.pdf',
    quote: 'may delay providing the disclosure ... for a time period specified by the Attorney General, up to 30 days',
  },
  hipaaIndividuals: {
    law: 'HIPAA 45 CFR 164.404(b)',
    url: 'https://www.ecfr.gov/current/title-45/subtitle-A/subchapter-C/part-164/subpart-D#p-164.404(b)',
    quote: 'without unreasonable delay and in no case later than 60 calendar days after discovery of a breach',
  },
  hipaaDiscovered: {
    law: 'HIPAA 45 CFR 164.404(a)(2)',
    url: 'https://www.ecfr.gov/current/title-45/subtitle-A/subchapter-C/part-164/subpart-D#p-164.404(a)(2)',
    quote: 'treated as discovered ... as of the first day on which such breach is known to the covered entity',
  },
  hipaaMedia: {
    law: 'HIPAA 45 CFR 164.406',
    url: 'https://www.ecfr.gov/current/title-45/subtitle-A/subchapter-C/part-164/subpart-D#p-164.406(a)',
    quote: 'more than 500 residents of a State or jurisdiction ... notify prominent media outlets',
  },
  hipaaHhsLarge: {
    law: 'HIPAA 45 CFR 164.408(b)',
    url: 'https://www.ecfr.gov/current/title-45/subtitle-A/subchapter-C/part-164/subpart-D#p-164.408(b)',
    quote: 'contemporaneously with the notice required by § 164.404(a)',
  },
  hipaaHhsSmall: {
    law: 'HIPAA 45 CFR 164.408(c)',
    url: 'https://www.ecfr.gov/current/title-45/subtitle-A/subchapter-C/part-164/subpart-D#p-164.408(c)',
    quote: 'not later than 60 days after the end of each calendar year',
  },
};
