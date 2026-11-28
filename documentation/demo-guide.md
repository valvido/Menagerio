# Demo guide

How to start Menagerio locally, sign in as every test user, and run the S01 and S02 demo step by step. Words follow [GLOSSARY.md](../GLOSSARY.md); the scenarios are in [user-scenarios.md](user-scenarios.md).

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
4. **Start the app with the demo clock and the world player:**
   ```bash
   WORLD=on CLOCK_FIXED_AT=2026-11-28T10:00:00+01:00 npm run dev
   ```
   - The web app is on http://localhost:5173, the server on port 8787.
   - The server log says `agent: gemini:…` (real agent) or `agent: scripted`.
   - `WORLD=on` turns on the world player (the **Demo** page). Never use it outside a demo.
   - `WORLD=on` and `CLOCK_FIXED_AT=…` are set by typing them in front of `npm run dev`, as above. You don't need to put them in `.env`; they only apply to that one run, so type the whole line again every time you restart.
   - Wait for `server listening on http://localhost:8787` in the log. If the log shows an error such as `Cannot find module …`, stop with Ctrl+C, run `npm install` and start again.
5. **Open one browser window per person.** Each window keeps its own sign-in, so use separate browsers or private windows (for example Chrome for staff, a private window for the guest, and your phone or Safari for the field app).
6. **Sign in as Marek** (see below) and open **Demo** in the admin sidebar. That is where you drive the story.

For a second run: repeat steps 2 and 3 (and restart `npm run dev`). The Demo page's **Reset** puts the clock and the locks back to Saturday 10:00, but it does not yet remove the cases and chats of the previous run.

## 3. Signing in

After section 2 the app is running. Now sign in as **Marek**, who drives the demo:

1. Open http://localhost:5173/login in your browser.
2. Choose the tab **"Arbio team"**.
3. Email: **`marek.nowak@arbio.example`**, password: **`menagerio-demo`**. The same email and password work locally and on the Vercel deployment.
4. You land on the admin dashboard. Click **Demo** in the left sidebar. This is where you play the story (section 4).
   - No **Demo** entry? The server was started without `WORLD=on` (section 2, step 4).
   - Sign-in fails? Run `docker restart supabase_kong_Menagerio` and try again.

Then open one more browser or private window for each other person in the story (the guest, Jonas, Sophie) and sign them in with the accounts below. Section 4 tells you who to sign in as for each step.

### Staff (tab "Arbio team")

Every staff account has the password **`menagerio-demo`**, locally (http://localhost:5173) and on the Vercel deployment (online Supabase) alike.

| Person | Email | Password | Team | Opens on | Use them for |
|---|---|---|---|---|---|
| Marek Nowak | `marek.nowak@arbio.example` | `menagerio-demo` | Guest Communication, night phone | Admin dashboard | Driving the demo (**Demo** page), Needs you, taking over a case at night (S02) |
| Aylin Demir | `aylin.demir@arbio.example` | `menagerio-demo` | Guest Communication | Admin dashboard | Needs you, taking over a case, sending the agent's draft, approving learned rules in Playbook |
| Lena Hartmann | `lena.hartmann@arbio.example` | `menagerio-demo` | Guest Communication | Admin dashboard | A second colleague taking a case over from Aylin |
| Priya Menon | `priya.menon@arbio.example` | `menagerio-demo` | Guest Experience | Admin dashboard (her own cases) | Cases handed to Guest Experience. She can read conversations but cannot talk to guests. |
| Jonas Albrecht | `jonas.albrecht@arbio.example` | `menagerio-demo` | Property Management Berlin | Management app | **Decisions** (choosing the technician's time in S01), checking a finished repair |
| Sophie Wendt | `sophie.wendt@arbio.example` | `menagerio-demo` | Property Management Berlin, on call | Management app, field route | The battery job in S02, the building check in S01: Take, on the way, I'm here, job report |
| Katharina Gruber | `katharina.gruber@arbio.example` | `menagerio-demo` | Property Management Vienna | Management app | Vienna's jobs (Hofgarten, Stadtbahn) |

The admin dashboard has Overview, Cases, Work by team, Playbook and Demo. The management app has My jobs (field route), Team board, Decisions, and each job's tracker and report.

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

Start from a fresh database (section 2). On the **Demo** page, pick the situation, then use **Play next event**, **Play until** (starts at the next event; pick a later time to jump ahead) and **Reset**. The time in the header follows the server's clock, on every screen.

### S01: the heating stops on a cold Saturday (about 5 minutes)

1. **Marek**, Demo: pick "S01 Heating", **Play next event** → 10:20, Anna asks for news about the heating.
2. **Anna** (`5147351108` / `zielinska`), Requests → "Heating": "We are booking a heating technician." The agent read her booking-channel messages (her 2-year-old son), so the repair is **urgent**.
3. **Jonas**, **Decisions**: choose "Today 16:00, weekend surcharge". Anna sees "A technician comes today at 16:00."
   - If Decisions is empty (the real agent opened the job without options), **Play next event** until 11:40, when the technician calls back; his offered times then appear in Decisions.
4. **Camille** (`HMW3M7A4R4` / `moreau`) writes "We have no heating either". The agent links her to one **building check** for both flats. **Sophie**, Team board: Take it, then on the way, I'm here, and a job report.
5. **Anna** writes "I want to talk to a person". **Marek**, Overview: Anna is in **Needs you** with the handover note. He opens the case, clicks **Take over**, edits and sends the agent's draft, then **Hand back to the agent**.
6. **Jonas** opens the repair job, writes a report ("Fixed on site"), then **Checked: the work is done**. Anna is asked whether it is warm again; she answers "Yes, it is warm again" and her request is resolved.

The demo story differs from the data pack on purpose (repair fixed on Saturday instead of Monday; Camille as the second heating guest). See "Differs from the data" in [user-scenarios.md](user-scenarios.md).

### S02: the late arrival and the dying lock (about 3 minutes)

1. **Marek**, Demo: pick "S02 Late arrival", **Play until** 18:30. **Sophie**'s field route (My jobs) shows the urgent job "Change lock batteries (5%) · Lindenhof Studio 11", due before the guest arrives. If `DEMO_SMS_TO` is set, the on-call SMS reaches your phone.
2. **Play until** 23:46: the flight delay, the gate and the house door open with his code, then the apartment lock stops answering.
3. **Daniel** (`5173388875` / `okafor`), Chat: "The door won't open." The agent tries a **remote unlock**, finds the lock dead, and gives him the **key box code** (in the bike room). A job "Backup key must go back" opens, and the night phone (Marek) is told.
4. **Marek** sees Daniel's case with both jobs and the "night phone told" line in its timeline.

**The version where the remote unlock works:** reset the database (section 2), play only until 22:10, then have Daniel write the same message. The lock still answers, so the agent opens the door remotely.

The door rules are enforced in code: only Daniel's own doors, only during his stay, at most two remote openings, every attempt recorded.

## 5. When something goes wrong

| What you see | What to do |
|---|---|
| Every sign-in fails, or the server log shows **502** | `docker restart supabase_kong_Menagerio` (needed after every `npm run db:reset`) |
| "We couldn't find a current booking" | Check the code and last name in the tables above. After `db:reset`, wait until the reset finished. |
| "Too many tries" on the guest login | Reload the page (a new session), or wait 15 minutes |
| No **Demo** entry in the admin sidebar | The server was started without `WORLD=on` (section 2, step 4) |
| The guest's codes are missing, or jobs show as many hours overdue | The server was started without `CLOCK_FIXED_AT` |
| The agent answers slowly | Real Gemini takes 8–10 s; the orb shows it is thinking. Without the key, the scripted agent answers at once. |
| A second run of the story behaves oddly (old cases, events not playing again) | Every story event is played once per database. Reset the database (section 2, steps 2–3). |
| `npm run test:e2e` says "Run npm run db:reset before the world scenarios" | Same reason: the S01 and S02 tests need a fresh database |
| An SMS should arrive but doesn't | `DEMO_SMS_TO` must be set in `.env` (international format, e.g. `+4915…`), with the Vonage keys. SMS go out only for urgent jobs while Property Management's office is closed (nights and weekends). |

The e2e tests (`npm run test:e2e`) run their own server on ports 5180 and 8790 with the scripted agent and no real partner services, so they never touch your running demo. They do share the local database, so don't run them during a demo.
