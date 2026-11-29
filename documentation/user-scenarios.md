# User scenarios

How Menagerio handles real situations from Arbio's data pack, step by step: what happens, what the agent does, and what each person sees. Each scenario is based on a situation in `data/SITUATIONS.md`, in Arbio's data pack (the pack is not part of this repository). The words follow [GLOSSARY.md](../GLOSSARY.md).

---

## 1. Late arrival, and the door won't open

**Based on:** S02 · A late arrival at the studio
**Unit:** Lindenhof Studio 11 (`unt-04d1cfc2733a`) · **Reservation:** Daniel Okafor (`rsv-198d6c3f0eda`)
**Who takes part:** the guest, the agent, Property Management Berlin (Sophie Wendt, on call), Guest Communication (Marek Nowak, on the night phone)

### The situation

Daniel arrives tonight at around 23:30 for self check-in. One personal code opens the courtyard gate, the house door and the apartment door.

| When | What happens |
|---|---|
| Sat 18:30 | The apartment's smart lock reports **battery critical (5%)**. |
| Sat 22:10 | Daniel: his flight is delayed, he'll be there around 23:40. |
| Sat 23:41, 23:44 | The courtyard gate and the house door open with his code. |
| Sat 23:46 | At the apartment door: "code entered, **lock not reachable**". The battery is dead, so remote unlock fails too. |
| Sat 23:47 | Daniel is stuck in the staircase with his suitcase, and his phone is at 8%. |

### What Menagerio does

1. **18:30, prevention.** The battery event goes to the agent like any guest message would. The agent sees that a guest arrives tonight at a lock that will die, and opens an **urgent job for Property Management Berlin**: "change lock batteries, must be done before 23:30". The job lands on Sophie's **field route**.
2. **If the guest is stuck anyway: open remotely.** The agent checks the lock (reachable, battery, which doors belong to this stay) and **unlocks it remotely**, without a person. This is step 1 of Arbio's own process for a guest who can't get in, done instantly.
3. **If the lock is unreachable: backup key.** The agent gives Daniel the key box code (the box is in the bike room). It opens a job "backup key must go back", as Arbio requires, and tells the night phone (Marek).
4. **Only if that fails too:** the agent hands Daniel to a person. Everything it already tried is in the handover note, so Marek doesn't have to ask again.
5. **If Daniel calls at night (23:52) and asks for a person:** the call rings on the **night phone** (Marek gets an SMS). Marek's call screen shows what the locks did (gate 23:41, house door 23:44, apartment lock not reachable 23:46), the agent's warnings (battery critical since 18:30, nobody changed it), and the steps to do now: send the key box code by SMS and chat, call Sophie, what to tell Daniel.
6. **06:50, morning handover:** the agent drafts one line per case of the night, marked solved, contained or open, plus the night log. Marek edits it and hands it to Lena (day shift, 07:00); Lena confirms she owns each case.

### What each person sees

| Who | Where | What they see |
|---|---|---|
| Daniel | guest app | His check-in steps and code, and where he is on arrival (at the gate, at the door, door opened, inside) from his lock log. If stuck: the agent opening the door, or the key box code and where the box is; then "Yes, I'm in" or "Still locked". |
| Sophie | management app, field route | "Change lock batteries (5%) · Lindenhof Studio 11 · guest arrives 23:30, must be done before." She marks *I'm here* and reports when done. |
| Marek | admin dashboard | The case and its timeline: battery critical, job opened, door opened remotely or not, backup key given. In *Needs you* only if nothing worked, or if Daniel does not say he is in within 3 minutes. On the case's *Agent live* tab, each step as it happens: Daniel's message, who he is, the lock data, the rule check, the opening and the lock's confirmation, what the agent waits for, and the batteries job. |
| Marek | night phone (admin, on his phone) | Daniel's call: what happened, warnings, *Agent · do this now*, the other cases open tonight. At 06:50 the handover to draft and hand to Lena. |

### Rules for opening doors remotely

Opening doors is the most sensitive thing the agent does, so these limits are enforced in code, not only in the agent's instructions:

- **Who:** only a signed-in guest of a current reservation. Never an unverified contact.
- **When:** only from check-in time until check-out.
- **Which doors:** only the doors on that stay's check-in steps: gate, house door, apartment door.
- **Recorded:** every unlock is an event: who asked, which door, whether it worked.
- **Limited:** after a few unlocks during one stay, the next request goes to a person.

### The lock system

The data has two kinds of locks: pin pads (`vendor_a`) at gates and house doors, and smart locks with batteries (`vendor_b`) on apartment doors, with battery level and when each was last seen. We don't have a real lock vendor's interface, so the agent talks to a **`locks` module** with a simulated adapter. It reads the lock data, plays the device events, and fails when the battery is dead. A real vendor's adapter can replace it later without changing the agent.

The data has the lock dead by 23:46, so remote unlock fails and the backup key is the way in. If the lock still answers when Daniel gets there (battery low, not empty), the agent opens the door remotely and the batteries job stays for the morning.

### Done when

- Daniel is inside and has confirmed it.
- The lock batteries are changed, and Property Management has checked the job.
- If the backup key was used: it is back in the key box. Until then that job stays open.
- If Daniel called at night: Marek sent the key box code from the night phone, and the 06:50 handover lists Daniel's case as open with the battery job for Sophie.

### What can follow

At 00:40 Daniel may write that it's very cold and the shower has no hot water. That is the building heating problem in the same Lindenhof front building (S01), and it becomes its own case.

---

## 2. The heating stops on a cold Saturday

**Based on:** S01 · The heating stops on a cold Saturday
**Unit:** Lindenhof Loft 31 (`unt-a80ad179fd0b`) · **Reservation:** Anna Zielińska (`rsv-3eeb36b503f1`). Same building: Lindenhof Garden Flat 02, Camille Moreau (`rsv-02979f46a940`)
**Who takes part:** the guests, the agent, Property Management Berlin (Jonas Albrecht decides, Sophie Wendt on call), Guest Communication (Marek Nowak), Haustechnik Kowalczyk (heating technician)

### The situation

Anna, her partner and their two year old son stay in Lindenhof Loft 31 until Tuesday 1 December. Since the night the gas boiler shows F.28: no heating, no hot water, 15 degrees. The reset from the automatic reply helped for a while, then F.28 came back. At 09:04 Lena from Guest Communication promised a technician and pointed to the spare heater. All of this happened on Booking.com, before the app.

| When | What happens |
|---|---|
| Sat 10:20 | Anna, in the app: "Any news? It is getting colder. The heater only warms the living room." |
| Sat 11:40 | If someone asked Haustechnik Kowalczyk: today 16:00 with the weekend surcharge (180 EUR plus hours), or Monday 08:00 at the normal rate. |
| Sat 13:30 | Anna: their son has a runny nose; can we book a hotel for tonight? |
| Sat 16:45 | If the technician came: the ignition electrode is broken, the part arrives Monday. |
| Sat 17:10 | Anna: cold until Monday? They want to move or get money back. |

**Differs from the data, on purpose.** Three choices for the demo, to show work the data does not combine in one situation:
- **Camille's heating.** In the data Camille (Garden Flat 02, same back building as Anna) reports black mould (S03), not heating. The data's building heating problem is S04 (Sarah, Balcony 21), but that is the front building, which shares no boiler and no building check with Anna's back building. To show one **multi-unit building check** serving two cases, Camille reports that her heating is off too.
- **The repair is fixed on Saturday.** In the data the technician finds a broken ignition electrode and the part comes on Monday (16:45). Here the repair is done and checked on Saturday, so the case can be resolved.
- **The owner is left out.** The owner's out-of-office (12:10) and Monday's call about a new boiler (09:15) only happen if the owner is asked; nothing here asks the owner.

### What Menagerio does

1. **The agent follows the playbook.** It reads what Anna already wrote on the channel, follows "No heating or hot water in the unit", and opens an urgent case and a **repair job** for Property Management Berlin, dispatched to the heating technician, with **decision options**: today 16:00 with the surcharge, or Monday 08:00. Anna reads "We are booking a heating technician."
2. **Property Management decides.** Jonas chooses today 16:00 in *Decisions*. The technician is booked and Anna is told when he comes. If the options only come with the technician's call, the agent puts them on the job then.
3. **One building check for several flats.** Camille in Garden Flat 02, same building, writes that her heating is off too (differs from the data, see above). The agent opens her case and one **multi-unit building check** that serves both cases. Sophie, on call, checks the building herself.
4. **The building management is emailed.** Two flats in one building without heating may be the building's problem: the agent drafts the emergency email to Hausverwaltung Lindenhof, in German (what, since when, the flats, what we found, the guests at risk). Jonas finds it on the building check, adds what was found and sends it. The email links to a reply form without login; the building management answers there: planned, back on Monday 30 November at 12:00. Anna and Camille are told when it should work again, never who answered or their note, and both cases show "Building management answered".
5. **Anna asks for a person.** The case goes to *Needs you* with a handover note: what the agent did and which jobs are open. Marek takes over, sends the agent's draft or his own words, and hands back when the guest has what she needs. **On a call:** when Anna talks to Arbio by voice and asks for a person, her call rings in Marek's *Live assist*. He answers; her Polish is shown in English, and the agent listens and suggests what to say, the playbook step and a job he opens with one click. Ending the call puts a summary on her case.
6. **The repair is checked.** The technician fixes it the same day (differs from the data, see above); Property Management checks the work. Only then is the job done, and the agent asks Anna whether everything works again.

### What each person sees

| Who | Where | What they see |
|---|---|---|
| Anna | guest app | Her request "Heating": we are booking a technician, a technician comes today at 16:00, the check of the building, the repair is done, resolved. Never prices or internal notes. |
| Camille | guest app | Her own request and the building check. Nothing of Anna's case. |
| Jonas | management app, Decisions | The repair job with its options, the cost and whether the owner must agree. He chooses; the job is his. |
| Sophie | management app, Team board and field route | The building check, not taken yet; she takes it, goes, reports. She checks the technician's repair. |
| Hausverwaltung Lindenhof | the emergency email and its reply form, no login | The email in German with the facts and one link. The form: status, expected time, company, name, note. The link works once and for seven days. |
| Marek | admin dashboard | Anna's case in *Needs you* with the handover note and the agent's draft; the case's timeline and jobs. On a call, *Live assist*: her words translated, what to say next, the playbook step, the jobs to hand over, and the call's summary on her case. |

### Done when

- The repair is checked by Property Management, and the building check is done.
- The building management's answer (planned, back on Monday) reached Anna and Camille.
- Anna confirmed it is warm again. Her case is resolved, and she sees it.

### What can follow

The hotel request (13:30) and the move or money back (17:10): scenario 2b.

### The owner's written OK (follow-up)

The repair above leaves the owner out. When Jonas wants the owner's say (the second boiler failure in three weeks: repair on Monday, or a new boiler above the agreed budget), it goes like this:

1. **Jonas asks the owner.** In *Decisions*, on the repair job, he taps Ask the owner. The job waits for the owner's consent.
2. **Frau Weiß answers on her phone.** In the owner app (Lindenhof Grundbesitz GmbH) her home shows the boiler under "Needs your written OK". She opens it: the fault, the technician, the earlier repairs of the flat, how many guests stay now (never their names). She chooses "Repair Monday 08:00", signs with her name and ticks "I agree in writing". "Call me first" is the other way: Jonas sees she wants a call.
3. **Jonas decides.** Her answer lands in *Decisions* with her name; choosing her option needs no further consent, and the technician is booked.

**Done when:** Frau Weiß chose "Repair Monday" in writing and Jonas's decision went ahead. She sees nothing of other owners' flats.

## 2b. Another place to stay: a hotel for tonight, then move or money back

**Based on:** S01 13:30 and 17:10, with data/HOW_WE_WORK.md §10 (move to another flat)
**Unit:** Lindenhof Loft 31 (`unt-a80ad179fd0b`) · **Reservation:** Anna Zielińska (`rsv-3eeb36b503f1`), 3 guests, 118 € a night, until Tue 1 Dec
**Who takes part:** Anna, the agent, Central Ops (Felix Brandt decides moves), Guest Experience (Priya Menon sends refunds), Guest Communication (Marek Nowak follows the case)

### The situation

The heating is still off. At 13:30 Anna writes that their son has a runny nose and asks us to book a hotel for tonight. At 17:10 she asks to move to another apartment or get money back. No Arbio flat in Berlin is free tonight; Lindenhof Balcony 21 (front building, same address) is free from Sunday, when Sarah leaves.

**Who decides what** (GLOSSARY: Move, Offer). Central Ops decides moves: which one option the guest gets. A refund the guest accepts goes to Guest Experience, who sends it. Guest Communication stays responsible for the guest and sees every step on the case.

### What Menagerio does

1. **The agent asks Central Ops for another place.** It opens a **move job** for Central Ops with options prepared in code, never by the model: the best free flat in Arbio's order (same building, then the same address, then the city; it must fit everyone; never a flat another guest holds or one in a building with an open problem), a hotel nearby up to 150 € a night, and cancelling the nights with a refund of the nightly rate (never more than was paid). It tells Anna honestly what happens next and promises nothing.
2. **Central Ops offers one option.** Felix, on *Moves* in the Central Ops app, offers the hotel for tonight. Anna reads it on her request: what it is, any downgrade said plainly, and by when to answer (one hour). While she has an offer to answer, nothing else can be offered.
3. **Anna says yes.** Central Ops books it and marks it done; Anna reads "Your hotel is booked."
4. **The rest of the stay.** At 17:10 the agent opens a second move job for the nights not covered yet (Sunday to Tuesday). Felix offers Lindenhof Balcony 21; Anna says no. The move cannot be offered again. Felix offers cancelling the two nights with 236 € back; Anna says yes, and the job goes to Guest Experience. Priya sends the refund, and Anna is told.
5. **No answer is not a yes.** An offer not answered in time runs out: nothing is booked or cancelled, the job goes back to Central Ops, and the case goes to *Needs you* so a person contacts the guest.

### What each person sees

| Who | Where | What they see |
|---|---|---|
| Anna | guest app, her request | We are looking for another place; one option at a time with Yes, I accept and No, thank you; what happened after each answer. Never costs to Arbio or internal notes. |
| Felix | Central Ops app, Moves (`/central-ops/moves`) | The move jobs for Central Ops: guest, stay, why, each option with its cost, what the guest would read and where it stands (offered, yes, no, no answer). |
| Priya | admin dashboard, Moves | The refunds guests said yes to; she takes one and marks it sent. |
| Marek | admin dashboard, the case | Every offer made and every answer on the case timeline. |

### Done when

- Anna said yes to one option for each night she asked about, and it is booked or refunded.
- Anna was told each result, and Guest Communication sees every answer on her case.

### What can follow

Sending the new check-in details for a move by hand; blocking the empty flat and moving the cleanings (Central Ops, §10 step 6); compensation for the cold nights within Guest Communication's limits.

---

## 2c. A double booking in Kanalblick: hold a flat before telling anyone

**Based on:** S08, with data/HOW_WE_WORK.md §10 (move to another flat, also for double bookings)
**Unit:** Kanalblick Work and Stay (`unt-467bd4d4d64f`) · **Reservations:** Robert Kline (`rsv-e4c67947410e`, Expedia, 3 to 6 Dec, booked 26 Nov) and Mei Tanaka (`rsv-35d51096e409`, Airbnb, 4 to 7 Dec, booked 12 Nov), both paid
**Who takes part:** Felix Brandt (Central Ops), the agent, Robert

### The situation

On Thursday night a new Expedia booking came in for Kanalblick Work and Stay that overlaps a paid Airbnb booking. Nobody has noticed. Robert arrives in five days.

### What Menagerio does

1. **The calendar shows it.** Felix opens the Central Ops calendar (`/central-ops`): every flat in Berlin and Vienna, the next 11 days, each booking as a bar with the guest's name. Both bookings on Kanalblick Work and Stay are red (clash). The title counts the double bookings of this week where both guests paid, and *Needs you* lists it first: "Hold a replacement before telling anyone."
2. **Who moves.** The booking that came in last moves (Robert), unless that guest is already in the flat. Felix can choose the other guest.
3. **Felix holds a flat.** *Find replacement* lists the flats free for all of Robert's nights that fit everyone, in Arbio's order (same building, then the same address, then the city; a downgrade said plainly). Kanalblick Loft, in the same building, comes first.
4. **The agent drafts the message.** An honest apology with the flat and the dates. Felix may edit it. *Hold Kanalblick Loft and tell Robert* holds the flat and tells Robert in one go: a move job for Central Ops with Kanalblick Loft chosen, Robert's one offer, and the database refuses any other hold on that flat for those nights.
5. **Robert says yes** on his request. His booking moves to Kanalblick Loft, the clash is gone from the calendar, and Central Ops sends the new check-in details. If he says no, the job goes back to Central Ops to choose another option (a hotel, or cancelling with a refund) on *Moves*.

*Needs you* also lists relocations other teams asked for (2b: the agent asked for another place for Anna) and extensions the agent could not book (S07: Arjun asks to stay until 7 December; the next guest arrives on 30 November).

### What each person sees

| Who | Where | What they see |
|---|---|---|
| Felix | Central Ops app, Calendar (`/central-ops`) | Flats and bookings: booked, clash, asked but not booked (a held flat, an extension), move requested, new today. *Needs you* and Relocate. |
| Robert | guest app, chat and request | The apology, then one option: the flat, any downgrade, and by when to answer. Yes, I accept / No, thank you. |

### Done when

- Felix sees the Kanalblick double booking, holds a replacement flat, and Robert is told in his chat.
- After Robert says yes, his booking is on the new flat and the calendar shows no clash.

### What can follow

Blocking the empty flat and moving the cleanings of both flats (§10 step 6) by hand; door codes for the new flat; telling the booking platform.

---

## 3. Can't sign in, and still gets help

**Based on:** a guest who cannot sign in (Arbio's own process for a guest who can't get in starts with checking who they are). Not a situation in the data pack.
**Reservation:** Mikkel Lund (`rsv-c3c3c18f9dec`, booking code `DIR-90257`), or someone whose booking cannot be found.
**Who takes part:** the guest (not signed in), the agent, Guest Communication (Aylin Demir)

### The situation

The guest is standing outside or has a problem, and the sign-in form does not let them in: a typo in the booking code, the booking is under someone else's name, the confirmation email is not at hand. On the sign-in page they tap **Can't get in? Talk to us now**.

### What Menagerio does

1. **The agent asks what is wrong**, then for the last name on the booking and the booking code. A code in the first message is picked up; "I don't have it" skips the code.
2. **Booking code and last name check out:** the server checks them the way sign-in does (same limit on tries), signs the guest in and puts their problem into their chat. The agent works the case as for any guest message: it can open jobs, unlock doors, hand to a person. The guest lands in their chat with the agent's answer.
3. **They do not check out:** one more try, then the agent asks for a phone number or email. The case goes to **Needs you** as an **unverified contact**, high urgency, with a handover note: what they said, what they gave, how to reach them.
4. **Either way Guest Communication sees "Couldn't sign in"** on the case, with why the server's check failed: no such booking code, the code exists under another last name (and which reservation), the stay is cancelled or over, or code and name match (the form itself failed them).

### What each person sees

| Who | Where | What they see |
|---|---|---|
| Guest | sign-in page, then guest app | A chat without signing in. Verified: their stay's chat, with their message and the agent's answer. Unverified: their request number and that a colleague will reach them. Never whether a booking code exists. |
| Aylin | admin dashboard | The case, flagged "Couldn't sign in" with the reason and what they gave. An unverified contact is in *Needs you*; she reaches them by phone or email (there is no chat to write in). |

### Done when

- A verified guest is signed in and their problem is in their chat, answered by the agent.
- An unverified contact's case is in *Needs you* with their contact and why sign-in failed.

### What can follow

Linking an unverified contact to a reservation once a colleague has verified them by phone, and a voice call from the sign-in page.
