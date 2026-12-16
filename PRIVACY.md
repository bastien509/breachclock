# Breach Clock privacy policy

Last updated: 2026-12-16

Breach Clock is an Atlassian Forge app for Jira Service Management. It runs entirely on Atlassian's Forge platform. It has no servers of its own and sends no data outside Atlassian.

## What Breach Clock stores

All data is kept in Forge storage, inside your Atlassian site's app storage:

- **Incident facts and deadlines**: for each incident that has a Breach Clock, the issue key, the facts your team records (for example the time you became aware, or whether personal data is affected), the notices owed and when they were sent.
- **Who recorded what**: the Atlassian account ID of the person (or "rovo" for the Rovo agent) who recorded each fact or marked a notice as sent, with the time. This is the audit trail of decisions.
- **Organisation settings**: which laws apply, time zone, bank holidays and, if an admin picks them, the owner team for each law with its members' account IDs and display names, so escalation notes can @mention them.

Breach Clock does **not** store incident descriptions or comments, nor any personal data of the people affected by an incident.

## What Breach Clock reads

- Jira issues the signed-in person can see, to show the clocks on them and to check that person's edit permission.
- Atlassian Teams and their members, through Teamwork Graph, when a Jira admin picks owner teams, and the teams of an incident's assignee and reporter (its response team). The response team's names and account IDs are kept with the incident so alerts can reach them.

## What Breach Clock writes

- Internal notes (never shown on the customer portal) on incidents: escalation warnings and, on request, the decision timeline.
- Email notifications sent through Jira's own notification service when a deadline is close or overdue, to the incident's assignee, watchers and the people alerts are routed to.

## Retention and deletion

Data stays in your site's Forge storage while the app is installed. Uninstalling Breach Clock removes the app's storage, in line with Atlassian's Forge data retention rules.

## Contact

Questions or requests: open an issue at https://github.com/bastien509/breachclock/issues
