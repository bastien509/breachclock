// Breach Clock deadline engine.
//
// Plain rules, no AI: given what is known about an incident, it decides which legal notices are
// owed, to whom, and by when. Every result carries the official text it comes from. When a fact
// is unknown, the engine starts the clock anyway and says so, because a clock you can stop is
// safer than a deadline you never saw.

import { SOURCES } from './sources.js';
import {
  toDate, addHours, addCalendarMonths, civilDate, zonedInstant, addCivilDays,
  businessDayChecker, isUsBusinessDay, nextBusinessDayOnOrAfter, isWeekend, civilKey,
} from './calendar.js';

const US_TZ = 'America/New_York';

/** Obligation ids, stable across versions: they key the submissions map and the UI. */
export const OBLIGATIONS = {
  GDPR_SA: 'gdpr-supervisory-authority',
  GDPR_SUBJECTS: 'gdpr-data-subjects',
  NIS2_EARLY: 'nis2-early-warning',
  NIS2_NOTIFICATION: 'nis2-incident-notification',
  NIS2_FINAL: 'nis2-final-report',
  DORA_INITIAL: 'dora-initial-notification',
  DORA_INTERMEDIATE: 'dora-intermediate-report',
  DORA_FINAL: 'dora-final-report',
  SEC_8K: 'sec-8k-item-1-05',
  HIPAA_INDIVIDUALS: 'hipaa-individuals',
  HIPAA_MEDIA: 'hipaa-media',
  HIPAA_HHS: 'hipaa-hhs',
};

const iso = (d) => (d ? toDate(d).toISOString() : null);
const minDate = (a, b) => (toDate(a) <= toDate(b) ? toDate(a) : toDate(b));

function endOfCivilDay(c, timeZone) {
  return zonedInstant(c, 23, 59, 59, timeZone);
}

/**
 * DORA Article 5(4): when a time limit falls on a weekend day or a bank holiday in the
 * Member State, the report may be sent by noon of the next working day.
 */
function doraGrace(dueAt, timeZone, bankHolidays) {
  const isWorking = businessDayChecker(() => new Set(), bankHolidays);
  const c = civilDate(dueAt, timeZone);
  if (isWorking(c)) return null;
  const next = nextBusinessDayOnOrAfter(addCivilDays(c, 1), isWorking);
  return zonedInstant(next, 12, 0, 0, timeZone);
}

/**
 * SEC Form 8-K General Instruction B.1: four business days after the event. If the event
 * happens on a Saturday, Sunday or holiday, the period begins on, and includes, the first
 * business day after it.
 */
export function secDueDate(determinedAt, { cutoff = [17, 30, 0], extraClosed = [] } = {}) {
  const isBusiness = extraClosed.length
    ? (() => { const extra = businessDayChecker(() => new Set(), extraClosed); return (c) => isUsBusinessDay(c) && extra(c); })()
    : isUsBusinessDay;
  const event = civilDate(determinedAt, US_TZ);
  let day;
  let counted;
  if (isBusiness(event)) {
    day = event;
    counted = 0;
  } else {
    day = nextBusinessDayOnOrAfter(event, isBusiness);
    counted = 1;
  }
  while (counted < 4) {
    day = addCivilDays(day, 1);
    if (isBusiness(day)) counted += 1;
  }
  return zonedInstant(day, cutoff[0], cutoff[1], cutoff[2], US_TZ);
}

function statusOf(ob, submittedAt, now) {
  if (submittedAt) {
    const limit = ob.graceUntil || ob.dueAt;
    return limit && toDate(submittedAt) > toDate(limit) ? 'done_late' : 'done';
  }
  if (ob.waitingFor) return 'waiting';
  if (!ob.dueAt) return 'asap';
  const limit = toDate(ob.graceUntil || ob.dueAt);
  return toDate(now) > limit ? 'overdue' : 'running';
}

/**
 * @param {object} incident
 * @param {string} incident.awareAt ISO time the organisation became aware (the legal start).
 * @param {object} [incident.profile] who the organisation is (set once by an admin).
 * @param {object} [incident.facts] what is known about this incident.
 * @param {object} [incident.submissions] obligation id -> ISO time the notice was sent.
 * @param {Date|string} [now]
 * @returns {{ obligations: object[], skipped: object[], nextDue: object|null }}
 */
export function computeObligations(incident, now = new Date()) {
  if (!incident || !incident.awareAt) throw new Error('awareAt is required: it starts every clock');
  const awareAt = toDate(incident.awareAt);
  const p = incident.profile || {};
  const f = incident.facts || {};
  const sub = incident.submissions || {};
  const tz = p.timeZone || 'UTC';
  const bankHolidays = p.bankHolidays || [];
  const out = [];
  const skipped = [];

  const push = (ob) => {
    const full = {
      notes: [],
      graceUntil: null,
      waitingFor: null,
      ...ob,
      dueAt: iso(ob.dueAt),
      graceUntil: iso(ob.graceUntil),
      startEvent: ob.startEvent ? { ...ob.startEvent, at: iso(ob.startEvent.at) } : null,
    };
    full.submittedAt = sub[full.id] ? iso(sub[full.id]) : null;
    full.status = statusOf(full, full.submittedAt, now);
    const limit = full.graceUntil || full.dueAt;
    full.msLeft = limit && !full.submittedAt ? toDate(limit) - toDate(now) : null;
    out.push(full);
  };

  // ---------------------------------------------------------------- GDPR
  if (!p.gdprController) {
    skipped.push({ regime: 'GDPR', reason: 'Your organisation is not set up as a GDPR controller.' });
  } else if (f.personalData === false) {
    skipped.push({ regime: 'GDPR', reason: 'No personal data is affected.' });
  } else if (f.riskToIndividuals === 'unlikely') {
    skipped.push({
      regime: 'GDPR',
      reason: 'Recorded as unlikely to result in a risk to people. Article 33(5) still requires you to document the breach.',
    });
  } else {
    const notes = [];
    if (f.personalData == null) notes.push('Personal data not confirmed yet. The clock runs until you rule it out.');
    if (f.riskToIndividuals == null) notes.push('Risk to people not assessed yet. The clock runs until you assess it.');
    push({
      id: OBLIGATIONS.GDPR_SA,
      regime: 'GDPR',
      title: 'Notify the supervisory authority',
      recipient: 'Lead supervisory authority',
      startEvent: { label: 'Became aware', at: awareAt },
      dueAt: addHours(awareAt, 72),
      source: SOURCES.gdpr33,
      penalty: SOURCES.gdpr83,
      notes: [...notes, 'If late, Article 33(1) requires the reasons for the delay.'],
    });
    if (f.riskToIndividuals === 'high') {
      push({
        id: OBLIGATIONS.GDPR_SUBJECTS,
        regime: 'GDPR',
        title: 'Tell the people affected',
        recipient: 'Data subjects',
        startEvent: { label: 'Assessed as high risk', at: awareAt },
        dueAt: null,
        source: SOURCES.gdpr34,
        notes: ['No fixed hour limit: "without undue delay".'],
      });
    }
  }

  // ---------------------------------------------------------------- NIS2
  if (!p.nis2Entity) {
    skipped.push({ regime: 'NIS2', reason: 'Your organisation is not set up as an essential or important entity.' });
  } else if (f.nis2Significant === false) {
    skipped.push({ regime: 'NIS2', reason: 'Recorded as not a significant incident.' });
  } else {
    const notes = f.nis2Significant == null
      ? ['Significance not decided yet. The clock runs until you decide.']
      : [];
    notes.push('NIS2 is a directive: check your Member State law for any stricter national rule.');
    push({
      id: OBLIGATIONS.NIS2_EARLY,
      regime: 'NIS2',
      title: 'Send the early warning',
      recipient: 'CSIRT or competent authority',
      startEvent: { label: 'Became aware', at: awareAt },
      dueAt: addHours(awareAt, 24),
      source: SOURCES.nis2EarlyWarning,
      notes,
    });
    push({
      id: OBLIGATIONS.NIS2_NOTIFICATION,
      regime: 'NIS2',
      title: 'Send the incident notification',
      recipient: 'CSIRT or competent authority',
      startEvent: { label: 'Became aware', at: awareAt },
      dueAt: addHours(awareAt, p.nis2TrustService ? 24 : 72),
      source: SOURCES.nis2Notification,
      notes: p.nis2TrustService ? ['Trust service provider: 24 hours instead of 72.'] : [],
    });
    const notifiedAt = sub[OBLIGATIONS.NIS2_NOTIFICATION];
    push({
      id: OBLIGATIONS.NIS2_FINAL,
      regime: 'NIS2',
      title: 'Send the final report',
      recipient: 'CSIRT or competent authority',
      startEvent: notifiedAt ? { label: 'Incident notification sent', at: notifiedAt } : null,
      dueAt: notifiedAt ? addCalendarMonths(notifiedAt, 1, tz) : null,
      waitingFor: notifiedAt ? null : 'Starts when the incident notification is sent.',
      source: SOURCES.nis2Final,
    });
  }

  // ---------------------------------------------------------------- DORA
  if (!p.doraFinancialEntity) {
    skipped.push({ regime: 'DORA', reason: 'Your organisation is not set up as a financial entity under DORA.' });
  } else {
    // Article 5(5): no weekend relief for initial and intermediate reports of these entities.
    const strict = Boolean(p.doraStrictEntity || p.nis2Entity);
    const classifiedAt = f.doraMajorClassifiedAt ? toDate(f.doraMajorClassifiedAt) : null;
    const awarePlus24 = addHours(awareAt, 24);
    if (f.doraMajor === false) {
      skipped.push({ regime: 'DORA', reason: 'Classified as not a major ICT-related incident.' });
    } else if (!classifiedAt) {
      push({
        id: OBLIGATIONS.DORA_INITIAL,
        regime: 'DORA',
        title: 'Send the initial notification',
        recipient: 'Competent authority',
        startEvent: null,
        dueAt: null,
        waitingFor: 'Starts when you classify the incident as major.',
        source: SOURCES.doraInitial,
        notes: [`If you classify it as major before ${awarePlus24.toISOString()}, the hard stop is 24 hours from awareness.`],
      });
    } else {
      const late = classifiedAt > awarePlus24;
      const dueAt = late ? addHours(classifiedAt, 4) : minDate(addHours(classifiedAt, 4), awarePlus24);
      const grace = strict ? null : doraGrace(dueAt, tz, bankHolidays);
      push({
        id: OBLIGATIONS.DORA_INITIAL,
        regime: 'DORA',
        title: 'Send the initial notification',
        recipient: 'Competent authority',
        startEvent: { label: 'Classified as major', at: classifiedAt },
        dueAt,
        graceUntil: grace,
        source: late ? SOURCES.doraLate : SOURCES.doraInitial,
        notes: [
          late
            ? 'Classified more than 24 hours after awareness: 4 hours from classification.'
            : 'The earlier of 4 hours from classification and 24 hours from awareness.',
          ...(grace ? ['Falls on a weekend or bank holiday: allowed until noon of the next working day.'] : []),
          ...(strict ? ['No weekend relief for your entity type (Article 5(5)).'] : []),
        ],
      });
    }
    const initialAt = sub[OBLIGATIONS.DORA_INITIAL];
    if (f.doraMajor !== false) {
      const interDue = initialAt ? addHours(initialAt, 72) : null;
      push({
        id: OBLIGATIONS.DORA_INTERMEDIATE,
        regime: 'DORA',
        title: 'Send the intermediate report',
        recipient: 'Competent authority',
        startEvent: initialAt ? { label: 'Initial notification sent', at: initialAt } : null,
        dueAt: interDue,
        graceUntil: interDue && !strict ? doraGrace(interDue, tz, bankHolidays) : null,
        waitingFor: initialAt ? null : 'Starts when the initial notification is sent.',
        source: SOURCES.doraIntermediate,
      });
      const interAt = sub[OBLIGATIONS.DORA_INTERMEDIATE];
      const finalDue = interAt ? addCalendarMonths(interAt, 1, tz) : null;
      push({
        id: OBLIGATIONS.DORA_FINAL,
        regime: 'DORA',
        title: 'Send the final report',
        recipient: 'Competent authority',
        startEvent: interAt ? { label: 'Latest intermediate report sent', at: interAt } : null,
        dueAt: finalDue,
        // Article 5(5) only removes the relief for initial and intermediate reports.
        graceUntil: finalDue ? doraGrace(finalDue, tz, bankHolidays) : null,
        waitingFor: interAt ? null : 'Starts when the intermediate report is sent.',
        source: SOURCES.doraFinal,
      });
    }
  }

  // ---------------------------------------------------------------- SEC
  if (!p.secRegistrant) {
    skipped.push({ regime: 'SEC', reason: 'Your organisation is not set up as an SEC registrant.' });
  } else if (f.secMaterial === false) {
    skipped.push({ regime: 'SEC', reason: 'Determined not material.' });
  } else if (!f.secMaterialDeterminedAt) {
    push({
      id: OBLIGATIONS.SEC_8K,
      regime: 'SEC',
      title: 'File Form 8-K Item 1.05',
      recipient: 'U.S. Securities and Exchange Commission (EDGAR)',
      startEvent: null,
      dueAt: null,
      waitingFor: 'Starts when you determine the incident is material.',
      source: SOURCES.sec105,
    });
  } else {
    let dueAt = secDueDate(f.secMaterialDeterminedAt);
    const delay = Number(f.secAttorneyGeneralDelayDays || 0);
    const notes = ['Target set at 17:30 ET on the last business day, to leave room for EDGAR filing hours.'];
    if (delay > 0) {
      dueAt = addCivilDaysKeepingTime(dueAt, delay, US_TZ);
      notes.push(`Delayed ${delay} days at the written request of the U.S. Attorney General.`);
    }
    push({
      id: OBLIGATIONS.SEC_8K,
      regime: 'SEC',
      title: 'File Form 8-K Item 1.05',
      recipient: 'U.S. Securities and Exchange Commission (EDGAR)',
      startEvent: { label: 'Determined material', at: f.secMaterialDeterminedAt },
      dueAt,
      source: SOURCES.sec105,
      notes,
    });
  }

  // ---------------------------------------------------------------- HIPAA
  if (!p.hipaaCoveredEntity) {
    skipped.push({ regime: 'HIPAA', reason: 'Your organisation is not set up as a HIPAA covered entity.' });
  } else if (f.phi === false) {
    skipped.push({ regime: 'HIPAA', reason: 'No unsecured protected health information is affected.' });
  } else {
    const discoveredAt = toDate(f.hipaaDiscoveredAt || awareAt);
    const day60 = endOfCivilDay(addCivilDays(civilDate(discoveredAt, US_TZ), 60), US_TZ);
    const notes = f.phi == null ? ['Protected health information not confirmed yet. The clock runs until you rule it out.'] : [];
    const start = { label: 'Discovered', at: discoveredAt };
    push({
      id: OBLIGATIONS.HIPAA_INDIVIDUALS,
      regime: 'HIPAA',
      title: 'Notify the individuals affected',
      recipient: 'Affected individuals',
      startEvent: start,
      dueAt: day60,
      source: SOURCES.hipaaIndividuals,
      notes: [...notes, '60 days is the outer limit: the rule asks for no unreasonable delay.'],
    });
    if (Number(f.maxResidentsInOneState || 0) > 500) {
      push({
        id: OBLIGATIONS.HIPAA_MEDIA,
        regime: 'HIPAA',
        title: 'Notify prominent media outlets',
        recipient: 'Media serving the affected state',
        startEvent: start,
        dueAt: day60,
        source: SOURCES.hipaaMedia,
      });
    }
    const count = Number(f.affectedIndividuals || 0);
    if (count >= 500 || f.affectedIndividuals == null) {
      push({
        id: OBLIGATIONS.HIPAA_HHS,
        regime: 'HIPAA',
        title: 'Notify the HHS Secretary',
        recipient: 'U.S. Department of Health and Human Services',
        startEvent: start,
        dueAt: day60,
        source: SOURCES.hipaaHhsLarge,
        notes: f.affectedIndividuals == null ? ['Number affected unknown: treated as 500 or more until you count.'] : [],
      });
    } else {
      const yearEnd = { y: civilDate(discoveredAt, US_TZ).y, m: 12, d: 31 };
      push({
        id: OBLIGATIONS.HIPAA_HHS,
        regime: 'HIPAA',
        title: 'Log it and report to HHS',
        recipient: 'U.S. Department of Health and Human Services',
        startEvent: start,
        dueAt: endOfCivilDay(addCivilDays(yearEnd, 60), US_TZ),
        source: SOURCES.hipaaHhsSmall,
        notes: ['Fewer than 500 people: report in the yearly log.'],
      });
    }
  }

  const open = out.filter((o) => (o.status === 'running' || o.status === 'overdue') && o.dueAt);
  open.sort((a, b) => toDate(a.graceUntil || a.dueAt) - toDate(b.graceUntil || b.dueAt));
  return { obligations: out, skipped, nextDue: open[0] || null };
}

function addCivilDaysKeepingTime(instant, days, timeZone) {
  const c = civilDate(instant, timeZone);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(toDate(instant));
  const get = (t) => Number(parts.find((x) => x.type === t).value);
  return zonedInstant(addCivilDays(c, days), get('hour'), get('minute'), get('second'), timeZone);
}

export { civilKey, isWeekend };
