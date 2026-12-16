# Breach Clock

**Every legal clock a security incident starts, inside the Jira incident itself.**

When a breach is reported, the first hours decide everything. GDPR gives 72 hours from the moment you became aware. DORA can give 4. The SEC counts business days from the day you decide the breach is material. HIPAA counts calendar days from discovery. Each law starts its clock at a different moment, and teams usually track them in a spreadsheet while they fight the incident.

Breach Clock is an Atlassian Forge app for Jira Service Management. It records the moments that start each clock (who knew, when, and what was decided), works out which notices are owed, to whom and by when, and keeps every countdown in the incident where the team already works.

> Built for [Codegeist 2026](https://codegeist2026.devpost.com/), category *Apps for Specialized Industries*.
> Breach Clock helps teams track deadlines. It is not legal advice: confirm every notice with your counsel.

## Status

Running on a Jira Service Management test site (Forge development environment) since 2026-12-16.

| Part | State |
| --- | --- |
| Deadline engine (GDPR, NIS2, DORA, SEC 8-K, HIPAA) | **Done**, tested |
| Incident panel, checklist-first design | **Working in Jira** |
| Admin page: which laws apply, time zone, bank holidays | **Working in Jira** |
| Clock starts when an incident is created (trigger) | **Working in Jira** |
| Rovo agent + actions (`get-obligations`, `record-fact`, `mark-sent`) | **Working in Jira**; Rovo asks the person to confirm every write |
| MCP server (`rovo:mcp`) exposing the same actions | Deployed; not yet tested from an outside MCP client |
| Hourly escalation comments (last quarter of a clock, and overdue) | Deployed and unit tested; not yet seen firing in Jira |
| Teamwork Graph owner lookup | Planned |

![Breach Clock panel on a Jira Service Management incident](docs/img/panel-in-jira.jpg)

*Breach Clock on incident INC-1 in Jira Service Management. The clock started when the incident was created.*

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
  H[Teamwork Graph<br/>team that owns the service] --> E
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

Measured on 2026-12-15: **40 tests, 0 failures.**

- Exact cases taken from the legal texts (for example, SEC: determined Saturday 2026-12-12, due Thursday 2026-12-17).
- Property-based tests with [fast-check](https://github.com/dubzzz/fast-check), 2,000 random dates per rule: SEC dates match a slow day-by-day reference and always land on a business day; DORA initial reports are never due after the 24-hour cap when classified in time; weekend relief only ever applies to non-working days and lands at noon on a working day.
- Incident state tests: every input is validated (unknown facts, future times, bad numbers are refused), every change lands in the audit trail, mark sent / undo start and stop the right clocks, and escalation comments fire once per level and again only when a deadline moves. A property test runs 500 random action sequences.
- Mutation checks: each rule boundary was broken on purpose (71 hours instead of 72, the SEC weekend rule, DORA late classification, HIPAA at exactly 500 people) to confirm a test fails.

## Security

- Every write checks, as the signed-in person, that they can edit the Jira issue; the organisation profile can only be changed by a Jira admin. These checks run on the server, not in the browser.
- Only incident facts, deadlines and account ids are stored, in Forge storage. No incident text, no personal data of the people affected.
- Error messages never include Jira responses or stack traces. The panel builds every element with text nodes, so incident data cannot inject markup.

## License

MIT
