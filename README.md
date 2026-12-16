# Breach Clock

**Every legal clock a security incident starts, inside the Jira incident itself.**

When a breach is reported, the first hours decide everything. GDPR gives 72 hours from the moment you became aware. DORA can give 4. The SEC counts business days from the day you decide the breach is material. HIPAA counts calendar days from discovery. Each law starts its clock at a different moment, and teams usually track them in a spreadsheet while they fight the incident.

Breach Clock is an Atlassian Forge app for Jira Service Management. It records the moments that start each clock (who knew, when, and what was decided), works out which notices are owed, to whom and by when, and keeps every countdown in the incident where the team already works.

**Demo video (3 min):** [youtube.com/watch?v=9je5kf9sz8I](https://www.youtube.com/watch?v=9je5kf9sz8I)

> Built for [Codegeist 2026](https://codegeist2026.devpost.com/), category *Apps for Specialized Industries*.
> Breach Clock helps teams track deadlines. It is not legal advice: confirm every notice with your counsel.

## What makes it different

- **See an answer's effect before you give it.** Under every open question the panel shows what each answer would do: "No: stops 2 NIS2 notices", "High: starts GDPR: Tell the people affected". Hovering an answer fades the notices it would stop. Rovo and MCP get the same preview through `preview-fact`, which saves nothing.
- **Unknown never silently stops a clock.** "Not sure" keeps a clock running until someone rules the law out, and the panel says why.
- **A record a regulator can read.** Every decision is stored with who made it, when, and which notices it started or stopped. One click posts that timeline on the incident as an internal note (the record GDPR Article 33(5) asks for); Rovo and MCP read it with `get-timeline`.
- **DORA done properly.** Initial, intermediate and final reports, including the weekend and bank holiday relief of RTS 2025/301 Article 5(4) and the entity types that do not get it.
- **The right people hear about it, in time.** Every five minutes Breach Clock checks every running clock. It warns in the last quarter of a clock and never less than 2 hours ahead (DORA's 4-hour notice is warned 2 hours before), then again when overdue. Each alert is an internal comment that @mentions the people responsible, plus an email from Jira.
- **Teamwork Graph knows who is responding.** For every incident, Breach Clock reads the Atlassian teams of the assignee and reporter from Teamwork Graph and shows the response team in the panel. Alerts go to the owner team an admin chose for each law, or to this response team when none is set.
- **No silent guess about when you knew.** A clock starts when the ticket is created, but teams often knew earlier. Until someone confirms or corrects the awareness time, the panel asks, the Rovo agent asks, and every alert says the deadline may be earlier.
- **Deadlines come from plain rules, never from AI**, and every one cites the official article with a short quote.

## Status

Running on a Jira Service Management test site (Forge development environment) since 2026-12-16.

| Part | State |
| --- | --- |
| Deadline engine (GDPR, NIS2, DORA, SEC 8-K, HIPAA) | **Done**, tested |
| Incident panel, checklist-first design | **Working in Jira** |
| What-if preview under every question | **Working in Jira** |
| Sidebar glance on every incident (no click needed) | **Working in Jira** |
| Decision timeline, posted as an internal note | **Working in Jira** |
| Admin page: which laws apply, time zone, bank holidays | **Working in Jira** |
| Clock starts when an incident is created (trigger), with an "is this when you became aware?" check | **Working in Jira** |
| Escalation every five minutes (warning at the last quarter and at least 2 hours ahead, then overdue): internal note with @mentions, plus a Jira email | **Working in Jira**: seen firing on 2026-12-16 |
| Teamwork Graph response team on every incident (teams of the assignee and reporter, with members) | **Working in Jira** |
| Rovo agent + actions (`get-obligations`, `preview-fact`, `record-fact`, `mark-sent`, `get-timeline`) | **Working in Jira**; Rovo asks the person to confirm every write |
| Teamwork Graph owner routing: an owner team per law, chosen by a Jira admin from their Atlassian teams, shown on every notice and @mentioned in alerts | **Working in Jira** |
| MCP server (`rovo:mcp`) exposing the same actions | Deployed |

![Breach Clock panel on a Jira Service Management incident](docs/img/panel-in-jira.jpg)

*Breach Clock on incident INC-1 in Jira Service Management. The clock started when the incident was created.*

![What-if preview](docs/img/what-if-preview.jpg)

*Hovering "No" on the NIS2 question: the two NIS2 notices it would stop fade and are struck through, before anything is saved.*

![Sidebar glance](docs/img/sidebar-glance-in-jira.jpg)

*The sidebar glance on every incident: next deadline, open notices, and a nudge when questions are still open.*

![Escalation notes](docs/img/escalation-internal-notes.jpg)

*Escalation alerts on a test incident whose awareness time was moved back 56 hours: one overdue notice and two in their warning window, posted as internal notes.*

![Rovo agent recording a DORA classification](docs/img/rovo-agent-in-jira.jpg)

*The Breach Clock Rovo agent after recording "classified as major at 03:30 UTC": the DORA initial notification is now due at 07:30 UTC, 4 hours later, with the article cited. When a time in the future was given by mistake, the server refused it and the agent explained why.*

## How it works

```mermaid
flowchart LR
  A[JSM incident created or updated] --> B[Facts recorded<br/>aware at, who, data types,<br/>major? material? people affected]
  B --> C[Deadline engine<br/>plain rules, no AI]
  C --> D[Obligations<br/>what, to whom, by when,<br/>official source + quote]
  D --> E[Incident panel<br/>checklist + countdowns]
  D --> F[Rovo agent<br/>drafts the notices]
  D --> G[MCP tools<br/>for other AI clients]
  H[Teamwork Graph<br/>response team + owner team per law] --> E
  H --> I[Alerts every 5 min<br/>@mentions + Jira email]
  D --> I
```

The engine decides deadlines with plain rules, never with AI. AI only drafts and explains. If a fact is not known yet (is personal data involved? is it major?), the clock runs anyway and says why: a clock you can stop is safer than a deadline you never saw.

## What the engine knows

Every rule was checked against the official text on 2026-12-10, and every result links to it with a short exact quote.

| Law | Notice | Deadline | Clock starts |
| --- | --- | --- | --- |
| GDPR Art. 33 | Supervisory authority | 72 hours | Becoming aware |
| GDPR Art. 34 | People affected (high risk) | Without undue delay | Becoming aware |
| NIS2 Art. 23(4) | Early warning / notification / final report | 24 h / 72 h / 1 month | Becoming aware / notification sent |
| DORA RTS 2025/301 Art. 5 | Initial / intermediate / final | 4 h from major classification, max 24 h from awareness / 72 h / 1 month | Classification / previous report |
| SEC Form 8-K Item 1.05 | EDGAR filing | 4 business days | Materiality decision |
| HIPAA 45 CFR 164.404-408 | Individuals, media (>500 in a state), HHS | 60 days; HHS yearly log under 500 | Discovery |

Details the engine handles:

- DORA: a deadline on a weekend or bank holiday moves to noon of the next working day, except for initial and intermediate reports of credit institutions, central counterparties, trading venues and NIS2 entities (Art. 5(4)-(5)).
- DORA: classified as major after 24 hours means 4 hours from classification (Art. 5(2)).
- SEC: an event on a weekend or holiday starts the count on, and includes, the first business day after it. US federal holidays are computed, including observed days. Attorney General delays can be recorded.
- One-month deadlines keep the local wall-clock time and clamp to shorter months (Jan 31 becomes Feb 28).

Not included yet: NY DFS 23 NYCRR 500.17. Its official text could not be checked, so it stays out until it is.

## Tests

```
npm install
npm test
```

Measured on 2026-12-16: **63 tests, 0 failures.**

- Exact cases taken from the legal texts (for example, SEC: determined Saturday 2026-12-12, due Thursday 2026-12-17).
- Property-based tests with [fast-check](https://github.com/dubzzz/fast-check), 2,000 random dates per rule: SEC dates match a slow day-by-day reference and always land on a business day; DORA initial reports are never due after the 24-hour cap when classified in time; weekend relief only ever applies to non-working days and lands at noon on a working day.
- Incident state tests: every input is validated (unknown facts, future times, bad numbers are refused), every change lands in the audit trail, mark sent / undo start and stop the right clocks, and escalation comments fire once per level and again only when a deadline moves. A property test runs 500 random action sequences.
- What-if tests: a preview always equals what recording the answer really does, and a preview never changes stored state.
- Timeline tests: each decision carries the notices it changed, entries stay in time order, and plain words replace status codes.
- Owner tests: only real team ids are accepted, and only teams the admin can see in Teamwork Graph.
- Alert tests: DORA's 4-hour notice is warned with 2 hours left and a five-minute check never jumps straight to overdue; alerts go to the owner team, else the Teamwork Graph response team, plus the assignee, at most five people; the awareness time stays "not confirmed" until someone confirms or corrects it.
- Mutation checks: each rule boundary was broken on purpose (71 hours instead of 72, the SEC weekend rule, DORA late classification, HIPAA at exactly 500 people) to confirm a test fails.

## Security

- Every write checks, as the signed-in person, that they can edit the Jira issue; the organisation profile can only be changed by a Jira admin. These checks run on the server, not in the browser.
- Only incident facts, deadlines and account ids are stored, in Forge storage. No incident text, no personal data of the people affected.
- Escalation and timeline notes are Jira Service Management internal notes, never shown to customers on the portal. Alert emails go through Jira's own notification service to the assignee, watchers and the routed team.
- Teamwork Graph is read as the signed-in person, so the response team only shows teams that person can see.
- Error messages never include Jira responses or stack traces. The panel builds every element with text nodes, so incident data cannot inject markup.

## License

MIT
