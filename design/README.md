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
| Guest | `Login`, `Guest-Home`, `Guest-Chat`, `Guest-Voice`, `Guest-Request` |
| Guest Communication (day) | `Admin-Overview`, `Admin-Ticket`, `Admin-Board`, `Admin-Assist`, `Admin-Playbook`, `Nav-Admin` |
| Workflows (admin) | `Flow-Home` (list, describe a new one, drafts to approve), `Flow-Build` (canvas + builder chat with diff), `Flow-Step` (who acts, limits, outcomes), `Flow-Run` (try it against S01/S02, real runs) |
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
