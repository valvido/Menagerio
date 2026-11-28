# The server's API

Everything goes through `/api`. Every call but `health`, `clock` and the scheduler's `timers/tick` carries `Authorization: Bearer <Supabase access token>`, and the sender is taken from the token, never from the body.

| Call | What it does |
|---|---|
| `POST /api/events` | The one write path. Takes one event and answers its outcome: replies, drafts, what changed. A retried id answers the stored outcome. `refused` says why nothing changed |
| `POST /api/session/guest` | Guest sign-in with booking code and last name. Five failed tries in 15 minutes answer 429 |
| `POST /api/help` | The *Can't get in?* chat, with an anonymous session: checks booking code and last name (signs the guest in on a match, same limit as sign-in), or with a phone or email hands the request to a person. Answers `signed_in` or `handed_to_person` |
| `GET /api/stay` | The signed-in guest's own stay: dates, door codes from check-in time, wifi, check-in steps |
| `POST /api/rules/:id/approve` · `/reject` | Guest Communication decides a learned Playbook rule |
| `GET /api/voice-token` | A single-use pass for one Gradium socket, for a signed-in guest. Limited per reservation |
| `GET /api/insights/overview` | The Overview's numbers from the event log, for admins |
| `GET /api/timers/tick` | One pass of the background work, for a scheduler that sends `CRON_SECRET`. Mounted only when that is set |
| `GET /api/clock` · `GET /api/health` | The server's time; liveness, and which adapter runs behind each partner seam (`adapters`: names only, never a key) |

The events: `guest.said` · `staff.said` · `staff.tookOver` · `staff.handedBack` · `draft.sent` · `draft.dismissed` · `staff.resolved` · `job.opened` · `job.changed` · `device.reported` · `partner.reported` · `time.passed` · `help.requested` (raised by the server only). Their exact shapes, and the outcome's, are in [src/domain/events/](../src/domain/events/). Reads do not go through the server: the web app reads Supabase directly, filtered by row-level security.

