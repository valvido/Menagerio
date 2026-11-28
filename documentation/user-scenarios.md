# User scenarios

How Menagerio handles real situations from Arbio's data pack, step by step: what happens, what the agent does, and what each person sees. Each scenario is based on a situation in [data/SITUATIONS.md](../data/SITUATIONS.md). The words follow [GLOSSARY.md](../GLOSSARY.md).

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

### What each person sees

| Who | Where | What they see |
|---|---|---|
| Daniel | guest app | His check-in steps and code. If stuck: the agent opening the door, or the key box code and where the box is. |
| Sophie | management app, field route | "Change lock batteries (5%) · Lindenhof Studio 11 · guest arrives 23:30, must be done before." She marks *I'm here* and reports when done. |
| Marek | admin dashboard | The case and its timeline: battery critical, job opened, door opened remotely or not, backup key given. In *Needs you* only if nothing worked. |

### Rules for opening doors remotely

Opening doors is the most sensitive thing the agent does, so these limits are enforced in code, not only in the agent's instructions:

- **Who:** only a signed-in guest of a current reservation. Never an unverified contact.
- **When:** only from check-in time until check-out.
- **Which doors:** only the doors on that stay's check-in steps: gate, house door, apartment door.
- **Recorded:** every unlock is an event: who asked, which door, whether it worked.
- **Limited:** after a few unlocks during one stay, the next request goes to a person.

### The lock system

The data has two kinds of locks: pin pads (`vendor_a`) at gates and house doors, and smart locks with batteries (`vendor_b`) on apartment doors, with battery level and when each was last seen. We don't have a real lock vendor's interface, so the agent talks to a **`locks` module** with a simulated adapter. It reads the lock data, plays the device events, and fails when the battery is dead. A real vendor's adapter can replace it later without changing the agent.

### Done when

- Daniel is inside and has confirmed it.
- The lock batteries are changed, and Property Management has checked the job.
- If the backup key was used: it is back in the key box. Until then that job stays open.

### What can follow

At 00:40 Daniel may write that it's very cold and the shower has no hot water. That is the building heating problem in the same Lindenhof front building (S01), and it becomes its own case.
