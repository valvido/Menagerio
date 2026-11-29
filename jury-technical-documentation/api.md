# The server's API

Everything goes through `/api`. Most calls carry `Authorization: Bearer <Supabase access token>`, and the sender is taken from the token, never from the body. The exceptions:

- `GET /api/health`, `GET /api/clock` and the building management's reply form (`/api/building/reply/:token`) need no sign-in. The reply form's key is the one-time token in its link.
- `POST /api/session/guest` and `POST /api/help` take the token of an anonymous Supabase session: the caller is not signed in yet.
- `POST /api/session/second-factor/send`, `/verify` and `/demo` take the token of a colleague's password session that still waits for its SMS code.
- `GET /api/timers/tick` takes `Authorization: Bearer <CRON_SECRET>`, not a Supabase token.

Without a valid token a call answers 401 `invalid_session` (`timers/tick`: 401 `unauthorized`). A signed-in sender with the wrong role gets 403 `forbidden`. The sign-in calls and `GET /api/stay` answer 401 instead when the session is not the kind they expect. The calls and night phone routes have refusals of their own, listed with them.

The role is in the token: `guest`, `admin` (Guest Communication and Guest Experience), `management` (Property Management), `central_ops`, `finops` or `owner`. Below, *admin* means the role `admin`. Where a row names Guest Communication, the server checks the colleague's team too.

## The one write path

| Call | Who may call | What it does |
|---|---|---|
| `POST /api/events` | A guest, a colleague or a flat's owner. Which events each may send: see [The events](#the-events) | The one write path. Takes one event and answers its outcome: replies, drafts, what changed. A retried id answers the stored outcome. `refused` says why nothing changed. 400 `invalid` for a body that is not a well-formed event, 403 `forbidden` when this sender may not send this event type |

## Sign-in

| Call | Who may call | What it does |
|---|---|---|
| `POST /api/session/guest` | An anonymous session | Guest sign-in with booking code and last name. On a match the session becomes a guest of that reservation; the browser then refreshes its session. Each anonymous session has five tries in 15 minutes, then 429; a success starts afresh. 404 never says whether the code or the name was wrong |
| `POST /api/help` | An anonymous session | The *Can't get in?* chat: checks booking code and last name (signs the guest in on a match, same limit as sign-in), or with a phone or email hands the request to a person. Answers `signed_in` or `handed_to_person`. One session hands at most three requests to a person per hour, all sessions together 30 |
| `POST /api/session/second-factor/send` | A colleague after the password, while the token says `second_factor: 'pending'` | Sends the SMS code for this session. At most three codes per colleague in 15 minutes, 30 seconds apart. With the fake sender the answer carries the code (`devCode`) |
| `POST /api/session/second-factor/verify` | The same session | Checks the typed `{ code }`. A code lives five minutes and can be tried five times. After a match, the next session refresh carries the role |
| `POST /api/session/second-factor/demo` | The same session, for a seeded `@arbio.example` demo colleague | The Demo button on the sign-in page: skips the code without an SMS, and the next session refresh carries the role. `403 not_demo` for any other account or with `DEMO_SIGN_IN=off` |

## Guest

| Call | Who may call | What it does |
|---|---|---|
| `GET /api/stay` | A signed-in guest | The guest's own stay: dates, check-in steps, door codes only while they are valid, wifi. 401 `stay_ended` when the reservation was cancelled, expired or a no-show after sign-in |
| `POST /api/photos` | A signed-in guest | Stores one photo (the body: a JPEG, PNG or WebP, at most 4 MB) in the guest's folder of the private `guest-photos` bucket and answers `201 { path }`. The guest then sends `guest.said` with up to four paths in `photos`; the agent looks at them. The type comes from the bytes, never the request: 415 `not_an_image`, 413 `too_large`, 403 for a colleague |
| `GET /api/voice-token` | A signed-in guest, any admin (used for a call with a guest; the server does not check that a call is open), or an anonymous session (the *Can't get in?* chat) | A single-use pass for one Gradium socket. At most 60 passes in 10 minutes per reservation or colleague, 20 per anonymous session, then 429. 503 `voice_off` without a Gradium key |

The guest sign-in, help and voice limits count on the server's clock. With `CLOCK_FIXED_AT` set that clock stands still, so their windows never move: the sign-in count clears only on a successful sign-in, and the help and voice counts only when the server restarts. The SMS code and reply form limits count on the real clock.

## Case page, calls and night phone

All for admins, except `GET /api/calls/mine` and `GET /api/calls/ice`, which a guest calls too. Casework and the night module decide who may talk to the guest: only Guest Communication. The calls and night phone routes answer a refusal as `{ error, reason }`: 403 `not_allowed` (an admin outside Guest Communication, or not the colleague on the call), 404 `not_found`, 409 `conflict`.

| Call | Who may call | What it does |
|---|---|---|
| `POST /api/language/rewrite` | Admin | The agent's draft `{ text, how }` rewritten `shorter` or `warmer`, in its own language. Stores nothing |
| `POST /api/language/translate` | Admin | 1 to 20 `texts` into the language `to`: the guest's messages into English, or the draft into the guest's language. Stores nothing |
| `POST /api/language/brief` | Admin | The case `{ title, guestName, unit, holder, needsPerson, tickets, lines }` (at most 80 lines: the case page sends the newest 80, more is 400 `invalid`) summed up for the operator: `{ summary, facts, nextSteps }`. Stores nothing |
| `GET /api/calls/mine` | A signed-in guest | The guest's own live call `{ line }`: the room to connect to, the mode and their colleague; `null` when there is none. Never cached |
| `GET /api/calls/ice` | A signed-in guest or an admin | How the two browsers of a direct call reach each other `{ iceServers }`: a public STUN server, and the TURN relay when `TURN_URL` is set. Never cached |
| `POST /api/calls` | Admin | Call guest: the colleague calls the guest of `{ caseId }`. The call is theirs, and they hold the conversation |
| `GET /api/calls/:id/assist` | Admin | What Live assist shows for a call: the agent's draft to say next, the Playbook steps, the jobs the agent proposes, what it looked up, its tags |
| `POST /api/calls/:id/answer` | Admin | The colleague answers a ringing call and takes the guest's conversation. The first to answer gets it |
| `POST /api/calls/:id/say` | Admin, the colleague on the call | What the colleague says, in English `{ id, text, draftId? }`: their own words or the agent's draft. The guest gets it in their language. Once per `id` |
| `POST /api/calls/:id/shorter` | Admin, the colleague on the call | A shorter version of a suggestion `{ text }` |
| `POST /api/calls/:id/end` | Admin: the colleague on the call, or any admin while it still rings | Ends the call `{ handBack }`. Its summary goes on the case; `handBack: true` gives the conversation back to the agent |
| `POST /api/calls/:id/mode` | Admin, the colleague on the call | Switches the call `{ mode }`: `direct`, the guest's and the colleague's browsers talk voice to voice (WebRTC), or `relayed`, the colleague's words reach the guest in the agent's voice |
| `GET /api/night/calls/:id` | Admin | What the night call screen shows for a call: who calls, what the locks did, what the agent warns about, the steps to do now, the other cases open tonight |
| `POST /api/night/cases/:id/key-box` | Guest Communication | Sends the guest the key box code in the chat and by SMS, and opens the "Backup key must go back" job for Property Management. Only during the stay, and only for a stay with a backup key |
| `POST /api/night/cases/:id/called` | Guest Communication | Records that the colleague called someone `{ personId }`, on the case and in the night log |
| `GET /api/night/handover` | Admin | The current night's handover: as handed, or the agent's draft |
| `POST /api/night/handover` | Guest Communication | Hands the night to the day shift: `{ toId, lines }`, one line per case, marked `solved`, `contained` or `open`. Once per night |
| `POST /api/night/handover/:id/confirm` | Guest Communication | A colleague confirms they own a case from the handover `{ caseId }` |

## Workflows and Playbook

| Call | Who may call | What it does |
|---|---|---|
| `GET /api/workflows` · `GET /api/workflows/:id` | Admin | Every workflow with its versions, or one. For scripts and tests: staff read workflows straight from Supabase |
| `POST /api/workflows` | Guest Communication | A new workflow `{ name, trigger? }` with an empty draft v1 |
| `POST /api/workflows/:id/name` | Guest Communication | Renames it `{ name }` |
| `POST /api/workflows/:id/draft` | Guest Communication | Applies `{ edits }` to the draft, all or nothing, and saves it. 422 `edit_refused` when an edit would break the graph |
| `POST /api/workflows/:id/publish` | Guest Communication | The draft goes live `{ note? }`, only when it is complete. 422 `not_ready` lists what is missing |
| `POST /api/workflows/:id/roll-back` | Guest Communication | An older published version `{ versionId }` goes live again. Cases already running keep theirs |
| `POST /api/workflows/:id/approve` · `/reject` | Guest Communication | Decides the version the agent drafted: approve publishes it and makes it live, reject discards it |
| `POST /api/workflows/:id/builder` | Admin | The builder chat `{ message, history? }`: answers with edits to the draft, a question or an explanation. Saves nothing |
| `POST /api/workflow-try` | Admin | Tries a stored version `{ scenario, versionId }` or an unsaved workflow `{ scenario, workflow }` on a scenario (`S01`, `S02`, `S02_lock_answers`) and answers the path it took. Plays with the scripted agent in a transaction that is rolled back: nothing is kept |
| `POST /api/rules/:id/approve` · `/reject` | Guest Communication | Decides a learned Playbook rule: approve makes it active, reject puts it back to draft. 409 `not_waiting` when someone decided first |
| `PUT /api/playbook/voice` | Guest Communication | Saves a new version of the agent's voice `{ body, basedOn }`. 409 `stale` when someone saved a newer version meanwhile |

## Building management

| Call | Who may call | What it does |
|---|---|---|
| `POST /api/building-emails/:id/send` | Property Management or an admin | Sends the emergency email the agent drafted, with the sender's edits `{ facts? }`. 409 when it was sent already, 502 when the email did not go out. Answers the reply link (`replyUrl`) only while the fake outbox is in use |
| `GET /api/building/reply/:token` | No sign-in: the token from the email's link | What the reply form shows: the email's subject and facts, never the cases or the guests. 404 for an unknown link, 410 once it expired or was answered |
| `POST /api/building/reply/:token` | No sign-in: the same token | The building management's answer `{ status, backOn?, company?, name, note? }`. The first answer uses the token up and goes to each case it concerns as a `partner.reported` event |

The link works for 7 days. Both reply calls count against the caller's address: 30 requests in 10 minutes, then 429.

## Agents and insights

| Call | Who may call | What it does |
|---|---|---|
| `GET /api/agents/tools` | Admin | The agent's tools, for Agent control to switch. Only the list: changing what a tool may do is an event (`tool.set`) |
| `GET /api/insights/overview` | Admin | Numbers from the event log, at the server's clock: cases opened and resolved today, with and without a person, cases in *Needs you* now, the median first reply and time to fix. No screen shows them since the Overview was redesigned (#108). 503 `unavailable` when the log cannot be read |

## Background work and checks

| Call | Who may call | What it does |
|---|---|---|
| `GET /api/timers/tick` | A scheduler that sends `CRON_SECRET` | One pass of the background work: timers that ran out go into casework, due SMS and emails go out, the timeline is shipped to insights. Mounted only when `CRON_SECRET` is set |
| `GET /api/clock` | No sign-in | The server's time (`now`), and whether it moves (`moving` is false with `CLOCK_FIXED_AT`) |
| `GET /api/health` | No sign-in | Liveness, and which adapter runs behind each partner seam (`adapters`: names only, never a key) |

## The events

Every event carries an `id` and a `type`. The server adds the time from its clock and the sender from the token.

| Group | Events, and who may send them |
|---|---|
| Guest | `guest.said`, `guest.answered` (the guest; `guest.said` only for their own reservation, and only with photos from its folder) |
| Staff talking to the guest | `staff.said`, `staff.tookOver`, `staff.handedBack`, `draft.sent`, `draft.dismissed`, `staff.resolved` (`admin`) |
| Agent control | `agent.paused`, `agent.resumed`, `agent.stoppedAll`, `agent.told`, `agent.levelSet`, `agent.switched`, `tool.set`, `action.approved`, `action.undone` (`admin`) |
| Jobs and teams | `job.opened` (`admin`, `management`), `job.changed` (`admin`, `management`, `central_ops`), `move.held` (`central_ops`), `owner.answered` (`owner`) |
| Money and compensation | `money.requested` (`admin`, `management`), `money.done` (`finops`), `compensation.asked`, `compensation.decided` (`admin`) |
| The outside world and time | `device.reported` (a lock), `partner.reported` (an outside company or the building management), `time.passed` (a timer) |
| Raised by the server only | `help.requested` |

The last two groups never arrive through `POST /api/events`: they need a `system` or `partner` sender, and no access token stands for one. The server raises them itself: `time.passed` from its timers, `partner.reported` when the building management answers the reply form, `help.requested` from `POST /api/help`. No route raises `device.reported`: the workflow try plays it in its `S02` scenario.

This table is the first check only. Finer rules (only Guest Communication talks to the guest, only the holder reports on a job, a guest only during their stay) belong to casework, which answers them as `refused`.

The exact shapes of the events, and the outcome's, are in [src/domain/events/](../src/domain/events/). Most reads do not go through the server: the web app reads Supabase directly, filtered by row-level security. The `GET` calls above are the exceptions.
