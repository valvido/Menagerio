# Demo guide

How to show Menagerio: the **▶ Demo** button that plays the scenarios by itself, and the live walkthrough where you start the app locally, sign in as every test user and play S01 and S02 step by step. Words follow [GLOSSARY.md](../GLOSSARY.md); the scenarios are in [user-scenarios.md](user-scenarios.md).

The demo data is Arbio's data pack, frozen at the **snapshot: Saturday 28 November 2026, 10:00, Berlin**. The app only works as intended when the server's clock stands at that time, which is why the demo always starts with `CLOCK_FIXED_AT`.

---

## 1. Once, before the first demo - skip if you already did this (Jure and I already implemented this on our computers)

1. Install **Docker Desktop** and start it.
2. In the repo: `npm install`.
3. Put Arbio's data pack in `data/` (it is not in git).
4. Copy `.env.example` to `.env` and fill it in. Local Supabase values come from `npx supabase status`.
   - Without partner keys the app still works: the scripted agent answers instead of Gemini, and lookups, SMS and the Overview numbers use fakes.
   - With `GEMINI_API_KEY` the real agent answers (slower: 8–10 s per answer).
   - `DEMO_SMS_TO=+49…` sends every SMS to that one number. Without it, no real SMS is ever sent.
5. Start Supabase: `npx supabase start` (skip if its containers already run in Docker).

## 2. Start the demo, step by step

Run these in the repo root, in order.

1. **Get the latest code:**
   ```bash
   git pull
   npm install
   ```
2. **Fresh database** (rebuilds the data pack, the demo accounts and the playbook; wipes every case, chat and job from earlier runs):
   ```bash
   npm run db:reset
   ```
3. **Restart Supabase's gateway.** After every reset, the gateway still points at the old auth service, and every sign-in fails with **502** until you do this:
   ```bash
   docker restart supabase_kong_Menagerio
   ```
   **Optional: mock data**, so the dashboards are not empty (8 cases on guests outside S01/S02: two in Needs you, one Marek took over, one Lena took over, one overdue job, a Vienna decision for Katharina, two resolved):
   ```bash
   npm run db:mock
   ```
   It is safe to run twice. Leave it out before `npm run test:db` or `npm run test:e2e`: those tests count what each person sees. To remove it, reset again.
4. **Start the app with the demo clock:**
   ```bash
   CLOCK_FIXED_AT=2026-11-28T10:00:00+01:00 npm run dev
   ```
   - The web app is on http://localhost:5173, the server on port 8787.
   - The server log says `agent: gemini:…` (real agent) or `agent: scripted`.
   - `CLOCK_FIXED_AT=…` is set by typing it in front of `npm run dev`, as above. You don't need to put it in `.env`; it only applies to that one run, so type the whole line again every time you restart.
   - Wait for `server listening on http://localhost:8787` in the log. If the log shows an error such as `Cannot find module …`, stop with Ctrl+C, run `npm install` and start again.
5. **Open one browser window per person.** Each window keeps its own sign-in, so use separate browsers or private windows (for example Chrome for staff, a private window for the guest, and your phone or Safari for the field app).
6. **Sign in as Marek** (see below) and follow the story in section 4.

For a second run: repeat steps 2 and 3 (and restart `npm run dev`). That is the only way back to a clean Saturday 10:00.

## 3. Signing in

After section 2 the app is running. Now sign in as **Marek**, Guest Communication on the night phone:

1. Open http://localhost:5173/login in your browser.
2. Choose the tab **"Arbio team"**.
3. Email: **`marek.nowak@arbio.example`**, password: **`menagerio-demo`**. The same email and password work locally and on the Vercel deployment.
4. You land on the admin dashboard.
   - Sign-in fails? Run `docker restart supabase_kong_Menagerio` and try again.

Then open one more browser or private window for each other person in the story (the guest, Jonas, Sophie) and sign them in with the accounts below. Section 4 tells you who to sign in as for each step.

### Staff (tab "Arbio team")

Every staff account has the password **`menagerio-demo`**, locally (http://localhost:5173) and on the Vercel deployment (online Supabase) alike.

| Person | Email | Password | Team | Opens on | Use them for |
|---|---|---|---|---|---|
| Marek Nowak | `marek.nowak@arbio.example` | `menagerio-demo` | Guest Communication, night phone | Admin dashboard | Needs you, taking over a case at night (S02) |
| Aylin Demir | `aylin.demir@arbio.example` | `menagerio-demo` | Guest Communication | Admin dashboard | Needs you, taking over a case, sending the agent's draft, approving learned rules in Playbook |
| Lena Hartmann | `lena.hartmann@arbio.example` | `menagerio-demo` | Guest Communication | Admin dashboard | A second colleague taking a case over from Aylin |
| Priya Menon | `priya.menon@arbio.example` | `menagerio-demo` | Guest Experience | Admin dashboard (her own cases) | Cases handed to Guest Experience. She can read conversations but cannot talk to guests. |
| Jonas Albrecht | `jonas.albrecht@arbio.example` | `menagerio-demo` | Property Management Berlin | Management app | **Decisions** (choosing the technician's time in S01), checking a finished repair |
| Sophie Wendt | `sophie.wendt@arbio.example` | `menagerio-demo` | Property Management Berlin, on call | Management app, field route | The battery job in S02, the building check in S01: Take, on the way, I'm here, job report |
| Katharina Gruber | `katharina.gruber@arbio.example` | `menagerio-demo` | Property Management Vienna | Management app | Vienna's jobs (Hofgarten, Stadtbahn) |

The admin dashboard has Overview, Cases, Work by team and Playbook, plus the **▶ Demo** button next to the light/dark switch. The management app has My jobs (field route), Team board, Decisions, and each job's tracker and report.

### Guests (tab "I'm staying with Arbio")

Guests sign in with the **booking code** and the **last name** on the booking.

- Capitals, spaces, dots and hyphens in the code don't matter, and neither do accents in the name (`zielinska` works for Zielińska).
- Only a current booking signs in: not cancelled, and leaving on 28 Nov or later. Guests who haven't arrived yet can sign in too.
- After 5 wrong tries the form waits 15 minutes. Reload the page to start a new session.

**Guests in the demo scenarios:**

| Guest | Booking code | Last name | Apartment | Stay | Scenario |
|---|---|---|---|---|---|
| Daniel Okafor | `5173388875` | `okafor` | Lindenhof Studio 11, Berlin | arrives 28 Nov (late, ~23:30), until 1 Dec | **S02**: the late arrival and the door that won't open |
| Anna Zielińska | `5147351108` | `zielinska` | Lindenhof Loft 31, Berlin | 26 Nov – 1 Dec | **S01**: the heating stops; she has a 2-year-old son |
| Camille Moreau | `HMW3M7A4R4` | `moreau` | Lindenhof Garden Flat 02, Berlin | 26 Nov – 2 Dec | **S01**: the second flat in the same building without heating |
| Sarah Whitfield | `HM5XXWHBJE` | `whitfield` | Lindenhof Balcony 21, Berlin | 25 – 29 Nov | Used by the takeover test |

**Other guests staying on 28 Nov** (any of them can sign in and chat):

| Guest | Booking code | Last name | Apartment | Stay |
|---|---|---|---|---|
| Henrik Lund | `DIR-90257` | `lund` | Kanalblick Work and Stay, Berlin | 21 Nov – 3 Dec |
| Arjun Mehta | `DIR-62407` | `mehta` | Hofgarten Classic 3, Vienna | 23 – 30 Nov |
| Tobias Keller | `5177043468` | `keller` | Kanalblick Loft, Berlin | 24 – 28 Nov (leaves today) |
| Markus Hoffmann | `HM4KECX4WC` | `hoffmann` | Hofgarten Family 7, Vienna | 25 – 28 Nov (leaves today) |
| Chloé Laurent | `HMAWFXDA49` | `laurent` | Stadtbahn Studio, Vienna | 25 – 29 Nov |
| Rhys Pendlebury | `5102233713` | `pendlebury` | Hofgarten Penthouse, Vienna | 26 – 29 Nov |
| Emma Berger | `5171681393` | `berger` | Hofgarten Family 7, Vienna | arrives 28 Nov, until 1 Dec |
| Carlos Medina | `HMBX94LK7E` | `medina` | Kanalblick Loft, Berlin | arrives 28 Nov, until 2 Dec |

Future bookings sign in as well (for example Mateusz Wójcik, `5106793852` / `wojcik`, arriving 29 Nov at the Stadtbahn Studio). To list them all: open Supabase Studio at http://127.0.0.1:54323, table `reservations`.

The guest app has **Your stay** (apartment, dates, check-in steps; door codes only from check-in time), **Chat**, **Requests** (what they asked and where it stands) and **Talk to Arbio** (voice, with typing as the fallback; needs the Gradium key and microphone access).

## 4. The demo

There are two ways to show it.

### 4.1 The ▶ Demo button (no setup)

The quickest way, and the one for the deployed site. It plays a whole scenario by itself, with the guest's chat, Guest Communication's cases and the team's jobs side by side, a caption for each step and the active screen highlighted. Everything is mocked in the browser: nobody signs in, nothing goes to the server and nothing is written to the database, so it works the same locally and on Vercel and leaves no data behind.

1. Open the login page (http://localhost:5173/login, or the deployed site). The button also sits on the admin dashboard and the desk apps (Property Management, Central Ops, FinOps).
2. Click **▶ Demo**, top right next to the light/dark switch.
3. Pick a scenario:
   - **S01**: the heating stops on a cold Saturday.
   - **S02**: the late arrival and the dying lock (the agent finds the lock dead and gives the key box code).
   - **2b**: a hotel for tonight, then a move or money back.
4. In the player: **Pause / Play**, **Back** and **Next** step through it. **Close** or Esc ends it.

### 4.2 Live, with the real app and accounts

Start from a fresh database (section 2) and sign people in as in section 3, one browser or private window each. Here the agent, the screens and the database are real: you play the guests' and colleagues' parts yourself.

Timed events from the data pack (a lock reporting a dying battery, a technician calling back) can't be played into the live app; the ▶ Demo shows those parts.

#### S01: the heating stops on a cold Saturday (about 5 minutes)

1. **Anna** (`5147351108` / `zielinska`), Chat: "The heating is off and it's cold, I have a small child." The agent read her booking-channel messages (her 2-year-old son), so it opens an **urgent** repair. In Requests → "Heating" she sees "We are booking a heating technician."
2. **Jonas**, **Decisions**: choose "Today 16:00, weekend surcharge". Anna sees "A technician comes today at 16:00."
   - With the real Gemini agent the repair can open without times to choose. Then Decisions stays empty; Jonas opens the job from My jobs or the Team board instead.
3. **Camille** (`HMW3M7A4R4` / `moreau`) writes "We have no heating either". The agent links her to one **building check** for both flats. **Sophie**, Team board: Take it, then on the way, I'm here, and a job report.
4. **Anna** writes "I want to talk to a person". **Marek**, Overview: Anna is in **Needs you** with the handover note. He opens the case, clicks **Take over**, edits and sends the agent's draft, then **Hand back to the agent**.
5. **Jonas** opens the repair job, writes a report ("Fixed on site"), then **Checked: the work is done**. Anna is asked whether it is warm again; she answers "Yes, it is warm again" and her request is resolved.

The demo story differs from the data pack on purpose (repair fixed on Saturday instead of Monday; Camille as the second heating guest). See "Differs from the data" in [user-scenarios.md](user-scenarios.md).

#### S02: the late arrival (about 2 minutes)

Daniel checks in from 15:00, and the agent only opens doors during his stay. So for S02, start the server in the evening instead of at 10:00 (stop `npm run dev` with Ctrl+C first):

```bash
CLOCK_FIXED_AT=2026-11-28T23:46:00+01:00 npm run dev
```

1. **Daniel** (`5173388875` / `okafor`), Your stay: his check-in steps and his door code.
2. Daniel, Chat: "The door won't open." The agent checks the lock (his own door, during his stay) and **opens it remotely**. Every attempt is recorded on his case.
3. **Marek** sees Daniel's case and the remote opening in its timeline.

At the 10:00 clock the same message is refused (before check-in) and Daniel is handed to a person: that is the rule working.

The version where the lock is dead (battery alert at 18:30, Sophie's battery job, the key box code and the "Backup key must go back" job) needs the lock to report itself, which only the ▶ Demo plays (scenario S02).

The door rules are enforced in code: only Daniel's own doors, only during his stay, at most two remote openings, every attempt recorded.

## 5. When something goes wrong

| What you see | What to do |
|---|---|
| Every sign-in fails, or the server log shows **502** | `docker restart supabase_kong_Menagerio` (needed after every `npm run db:reset`) |
| "We couldn't find a current booking" | Check the code and last name in the tables above. After `db:reset`, wait until the reset finished. |
| "Too many tries" on the guest login | Reload the page (a new session), or wait 15 minutes |
| No **▶ Demo** button | Get the latest code (section 2, step 1). It sits top right, next to the light/dark switch. |
| The guest's codes are missing, or jobs show as many hours overdue | The server was started without `CLOCK_FIXED_AT` |
| The agent answers slowly | Real Gemini takes 8–10 s; the orb shows it is thinking. Without the key, the scripted agent answers at once. |
| A second live run behaves oddly (old cases and chats from the first run) | Reset the database (section 2, steps 2–3). The ▶ Demo needs no reset. |
| An SMS should arrive but doesn't | `DEMO_SMS_TO` must be set in `.env` (international format, e.g. `+4915…`), with the Vonage keys. SMS go out only for urgent jobs while Property Management's office is closed (nights and weekends). |

The e2e tests (`npm run test:e2e`) run their own server on ports 5180 and 8790 with the scripted agent and no real partner services, so they never touch your running demo. They do share the local database, so don't run them during a demo.
