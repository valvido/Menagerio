# Arbio Ops — design

The design system and screen designs for Arbio Ops (guest app, Property Management field app, admin console).

## Files

| File | What it is |
| --- | --- |
| `arbio.css` | The whole design system: tokens (day + night) and every component class. Import it once. |
| `tokens.json` | The same colours, type, radii and spacing as data, for Tailwind or TS. |
| `components.html` | Open in a browser: every component, day and night side by side. |
| `screens/*.dc.html` | The canvas source of each screen (reference for layout and copy). They need the canvas runtime to render, so read them, don't serve them. |
| `screens/canvas.json` | The canvas layout: which screens sit on which page (Demo, Guests, Workflows, Guest Communication, Property Management, back office, owners and building management) and in what order. |

## Using it

```html
<div class="ar">        <!-- day -->
<div class="ar dark">   <!-- night -->
```

Fonts: Inter Tight (stand-in for Neue Haas Grotesk Display), Inter, Geist Mono (stand-in for Monument Grotesk Mono). Load them from Google Fonts or self-host:

```html
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Inter+Tight:wght@400;500&family=Geist+Mono:wght@400;500&display=swap" rel="stylesheet">
```

## Rules

- Neutral first. Pages on `--background`, cards on `--background-secondary`, 20px corners, flat.
- One hue: lime `#DDF299`. Only for small things: the `Needs you` pill, label tags (`.tag-brand`), and the one attention action (`.btn-brand`). Never a full lime card.
- Something needs attention: `.attn` — a page-colour card with a soft lime glow.
- Main action: `.btn-primary` (near black by day, white at night). Buttons are 40px, mono, uppercase.
- Glass (`.glass`) only over a photo or the blurred photo backdrop (`.backdrop` + `.backdrop-tint`), as on login.
- The agent is the black orb (`.orb` + `idle | listen | think | speak`). Markup is in `arbio.css`.

## Components → classes

| Component | Classes |
| --- | --- |
| Button | `btn` + `btn-primary` / `btn-secondary` / `btn-ghost` / `btn-brand` / `btn-white` / `btn-danger`, sizes `btn-sm` `btn-lg`, `btn-icon`, `btn-block` |
| Text field | `field` > `input` (+ `code`, `input-sm`), `hint` |
| Segmented toggle | `seg` > `button.on` (`seg-sm`) |
| Filter chip | `chip` (`.on`, `.n` count), `chip-pill`, `chip-sm` |
| Status pill | `pill` + `p-needs` / `p-progress` / `p-wait` / `p-done` / `p-urgent` / `p-agent` |
| Tags | `tag` (team), `tag-brand` (lime label), `scope` (reservation / unit / multi-unit) |
| Surfaces | `card`, `panel`, `attn`, `inverse`, `glass`, `dotgrid` |
| Chat | `bubble` + `b-guest` / `b-agent` / `b-human`, `sysline` |
| Workflow | `node` (+ `sel`, `guard`), `node-kind` (+ `trigger`, `agent`), `wire`, `port` |
| Misc | `avatar`, `avatar-lg`, `icon-tile`, `nav-item` (`.on`), `count`, `kbd`, `row`, `divider` |
| Type | `disp` + `d-64` `d-48` `d-40` `d-32` `d-24` `d-20`, `mono`, `mono-sm`, `t-sm`, `t-xs`, `muted`, `sec` |

## Screens by user

| User | Screens |
| --- | --- |
| Demo · can’t get in | `Demo-Arrive`, `Demo-Chat`, `Demo-Inside` (guest phone) → `Demo-Agent` (admin live view: booking check, lock telemetry, unlock rule, remote unlock, follow-up job) |
| Guest | `Login`, `Guest-Home`, `Guest-Chat`, `Guest-Request`, voice flow: `Guest-Voice` (opens and greets) → `Guest-Voice-Listen` → `Guest-Voice-Answer`, `Guest-Voice-Text` (text only when asked), `Guest-Voice-Human` (“Talk to a person” appears when it is not going well) |
| Guest Communication (day) | `Admin-Overview`, `Admin-Ticket`, `Admin-Board`, `Admin-Assist`, `Admin-Playbook`, `Nav-Admin` |
| Workflows (admin) | `Flow-Home` (list, describe a new one, drafts to approve), `Flow-Build` (canvas + builder chat with diff), `Flow-Step` (who acts, limits, outcomes), `Flow-Run` (try it against S01/S02, real runs) |
| Agents (admin) | `Agent-Control` (everything the agent is doing live: pause, stop, approve held actions, switch agents and tools on/off, full action log, Stop all), `Agent-Session` (watch one case: chat + every tool call, held next action, undo, take over, tell the agent what to do instead) |
| Playbook (admin) | `Playbook-Brain` (living graph: where knowledge comes from → the brain → who uses it, click to follow), `Playbook-Ontology` (classes and how they may link, topics) |
| Guest Communication (night phone) | `Night-Call`, `Night-Handover` |
| Property Management | `PM-Desk` (decisions), field app: `PMApp-Jobs`, `PMApp-Team`, `PMApp-Job`, `PMApp-Report` |
| Guest Experience | `GX-Desk` (compensation) |
| Central Ops | `COps-Calendar` (calendar, double bookings, relocations) |
| FinOps | `Fin-Desk` (payments, refunds, deposits, invoices) |
| Owner | `Owner-Home`, `Owner-Consent` |
| Building management (no login) | `BM-Email`, `BM-Reply` |

Screen content uses the people, flats and situations from `../data` (snapshot Sat 28 Nov 2026, 10:00).

## Job states (Property Management field app)

`accepted → en_route → on_site → in_progress → done` — each with a timestamp. Every step updates the guest message and the Ops view.

## Guest app on a phone (mobile web)

- **Menu at the top, agent at the bottom.** Stay · Chat · Requests is a small pill switch in a 52 px sticky top bar next to the Arbio wordmark and the account button (sign out lives there). No bottom tab bar.
- **Agent bar** is one slim pill at the bottom (40 px orb, "Something wrong? Ask Arbio", mic). Tap = chat, mic = voice. Hidden on Chat, where the message box takes its place.
- **Browser bar.** A web page cannot remove the Safari/Chrome address bar. Two things get close:
  1. Let the *page* scroll (`window`/`body`), not an inner `overflow: auto` box with `height: 100vh`. Only then does Safari shrink the bar to a small pill when the guest scrolls down and bring it back on scroll up. Use `min-height: 100dvh`, `position: sticky` for the top bar, `position: fixed; bottom: calc(12px + env(safe-area-inset-bottom))` for the agent pill, and `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`.
  2. "Add to Home Screen" removes the browser bar completely: a web manifest with `"display": "standalone"` plus `<meta name="apple-mobile-web-app-capable" content="yes">`. Offer it once after check-in ("Keep your door code one tap away").
  - Set `<meta name="theme-color">` to the page background so the remaining bar blends in.

## Guest voice

- Tapping Arbio on the stay screen opens voice straight away; Arbio speaks first ("Hi Carlos, I’m Arbio. What can I help you with?"). The mic opens with it, no extra tap.
- Orb sits at the bottom with one word under it (Speaking / Listening). Tap the orb to pause. No hang-up, mute or "A person" buttons: it is not a call. Close (×) top left goes back.
- Only Arbio’s current line is on screen, large. The guest’s own words are not shown.
- When Arbio does something, one small pill under its line says what (e.g. "Technician booked · 20:00–20:30").
- "Show text" (top right) shows the transcript; "Type instead" (under the orb) switches to chat.
- **"Talk to a person"** is hidden at the start. It appears next to "Type instead" (lime, small glow) only when the conversation is not going well, any of:
  - 3 guest turns and the agent still has no clear next step (no tool call that moves the case);
  - the agent asked the same thing twice, or said it didn’t understand twice;
  - the guest repeats themselves, sounds upset, or asks for a person (then it appears at once and the agent offers it out loud);
  - an action failed twice (e.g. unlock).
  Once shown it stays for the rest of the conversation. Tapping it hands the case to Guest Communication (night: night phone) with the transcript and a handover note, and Arbio says who will call back and when.

## Admin overview (keep it calm)

- No big headline ("Two cases need you." is gone). Top row is only the date line, search and "New case".
- Four tiles: **Needs you** (lime aura `.attn`, whole tile clickable → Needs you queue, small "Open" button), Open cases, Yours, Overdue jobs. The other tiles click through to Work by team.
- Removed: the "Needs you" case cards (they live on the Needs you page), "Handled by the agent today", "First reply", "Time to fix", and the "Agent, live" feed (now on the Agents page and the sidebar agent card).
- Below the tiles: "Cases in progress" table and "Team load".

## Playbook Brain and Ontology

Replaces `BrainView.tsx` / `BrainGraph.tsx` / `OntologyView.tsx` visually; same data (`brain.nodes`, `edges`, `findings`, `ontologyOf`).

- **Brain graph sits in a dark panel** (#121212) in both themes, like the agent orb. Monochrome; lime only for Needs checking.
- **Three columns, read left to right:** *Where it comes from* (data pack files, team notes, jobs, mailbox, people, how we work) → *The brain* (cities as large soft spheres with properties and units around them, knowledge as small dots, equipment ◇, topics ○, teams ▪) → *Who uses it* (Agent orb, Guest app, Case "what the agent used", PM jobs, Needs checking).
- **Organic and moving:** a soft "membrane" behind each city (gooey SVG filter on slowly drifting blobs); every node breathes gently (scale 1→1.09, 5–9 s, random offsets); particles travel along curved paths in the direction information flows. Flows into Needs checking are lime. "Pause flow" stops everything; `prefers-reduced-motion` turns it off.
- **Interaction:** hover shows a node's name and glows it. Click selects: everything not linked dims (opacity .12, 350 ms), its paths brighten, the side panel shows kind · source, text, and every linked entry (click to jump). Click again or "Back to everything" to clear. Chips toggle groups; Place and Topic pickers keep their current meaning (brief for a place).
- **Default side panel:** "How it flows" in one sentence, then Needs checking cards (lime aura) with "Show in the brain" (selects the node) and "Fix".
- Suggested build: d3-force or a fixed layout from `layoutBrain()` for x/y, SVG for nodes/paths, `<animateMotion>` or a requestAnimationFrame loop for particles (cap ~150 particles).
- **Ontology:** the same dark panel with the six root classes on an organic ring (same shapes as the brain legend), curved links labelled with their relation, particles flowing the way a link reads, lime for inferred links. Click a class: side card shows its kinds with counts and every link it may have. Below: Topics table (topic, words, teams, entries).

## Overview redesign (`Admin-Today`) — replaces the overview layout

Goal: open it and know what to do today. Nothing else.

- **No headline, no number tiles.** Removed "Three cases need you.", the Needs you / Open cases / Yours / Overdue tiles, and Handled by the agent / First reply / Time to fix. Top row: date line and search only.
- **Urgent now** (red): stacked one under the other, full width. Left: what happened; right: actions and the drafted reply. Only cases where a guest is blocked or a case is overdue. Card has a red outline and soft red glow (`--danger`), "Urgent · at once" pill, red wait time ("waiting outside · 14 min", "25 min overdue"). Act without leaving the page: the agent's suggested action first (lime), 1–2 other actions, call button, and the agent's drafted reply in a field with Send. Title area opens the case.
- **Needs you today**: the card style from the current app (reason pill, due, title, 3 lines, meta, priority pill, Open case). Whole card clickable.
- **Cases in progress**: the current table (title + meta, who holds it, status, due, chevron). Whole row clickable.
- One quiet line at the end: the agent is handling N more cases on its own → Agents.
- Red is only for Urgent now. Lime stays for actions.

