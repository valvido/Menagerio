# The agent's tools

The short version is in the [README](../README.md#the-agents-tools). The model never writes to the database: it proposes tool calls, and each tool checks its own rules in code before anything changes. On top of that, **Agent control** can switch any tool off, give it a limit per stay or make it ask a colleague first, and while a colleague holds the conversation the tools that change work only suggest ([control.ts](../src/server/casework/internal/control.ts)).

| Tool | What it does | Enforced in code |
|---|---|---|
| `reply` | Writes to the guest, or a draft once a colleague holds the conversation | Who holds the conversation, read again at write time |
| `openCase`, `followRule` | Opens the case, records which Playbook rule is followed | One open case per stay |
| `followWorkflow` | The case follows a live workflow, and its steps do the rest: branch, ask, wait, act | Only from a guest's message, never while a colleague holds the case or it waits in *Needs you*. One workflow per case, only a live published version, at most 30 steps per event |
| `openJob` | Work for a team: kind, scope (stay, unit, building), urgency, decision options | One open building job per kind of work, also when two guests report at once |
| `updateJob` | Hands a job to another team, changes its urgency or due time, cancels or closes it, links it to another case | Only a job that serves this case and is not closed. Not while a colleague holds it, an outside company works on it or it waits. Cancel needs a reason, close needs a report, and a job other open cases need is not cancelled |
| `offerDecision` | Turns the times and prices an outside company offers into a decision for Property Management | Only for a job that serves this case, and not once it is decided or booked. The guest hears the time once it is booked |
| `handToPerson` | Moves the case to *Needs you* with a handover note and a first draft | One handover per case, however often the guest asks |
| `guestConfirmed` | Records that the guest says it is fixed | Only the guest's own message can confirm |
| `resolveCase` | Resolves the case once every job serving it is done, with a last line to the guest | Needs a case. Only suggested while a colleague holds the conversation |
| `assistCall` | On a call, tags what the copilot notices and the rule step the case is on, for the colleague | Only while a colleague holds the conversation. At most 6 short tags, internal only |
| `findAnotherPlace` | A move job for Central Ops: a free flat in the building, a hotel, or the nights refunded | Only when the guest asks. Flats must be free on those nights, a hotel at most 150 € a night, a refund never more than was paid. One undecided move per stay |
| `askForCompensation` | Puts the case on the Guest Experience desk with the facts for a decision | One waiting request per case. The agent never names an amount |
| `giveCompensation` | Gives compensation itself, as Guest Communication does: the guest is told the amount, the refund goes to FinOps | Fix first: refused while the problem is not fixed. Code works out the amount within Guest Communication's limits for the whole stay; above them it goes to Guest Experience. Once per case |
| `sendEmail` | Emails an outside party or a team about the case: the cleaning partner, the technician, a desk | Addressed by role, the address found for the stay's city, never the owner. The guest does not see it |
| `bookTechnician` | Asks a technician company for its earliest time and price, for a job serving this case | Only an open job serving this case, a company of that trade in the stay's city, not one already booked elsewhere. The guest hears a company is asked, never a time or price before it is booked |
| `giveWifiDetails` | Sends the wifi name, password and where the router is | Only when the guest asks, only during the stay. Code writes the password, never the model |
| `unlockDoor` | Opens a door of the stay remotely | Signed-in guest only, check-in to check-out, the stay's own doors, at most 2 per stay, every attempt logged |
| `giveBackupKey` | Gives the key box code | Only after the door's lock failed. Opens *backup key must go back*, texts the night phone |
| `checkLock` | Reads whether a door's lock answers, and its battery. Nothing opens | Only the stay's own doors |
| `changeLockBatteries` | Urgent job when a lock reports battery critical | One job per lock. When the next guest arrives within 24 hours it is urgent and due at their arrival, on the on-call colleague's route |
| `notifyOnCall` | Texts the night phone or Property Management on call about the case | Fails when nobody is on call. The same alert twice sends one SMS |
| `lateCheckOut` | Moves check-out later on the last day | One per stay, before check-out. At most 2 hours when a guest arrives that day and the cleaner keeps 2 hours, else until 15:00 or 2 hours after check-out, whichever is later. Books only an offer the guest accepted |
| `extendStay` | Adds nights, in the same unit or, when the next guest is in the way, in another free apartment (the same building first) | Only nights that are free. Over 30 nights goes to a person. Books only an offer the guest accepted |
| `bookParking` | Books the guest's garage space: offers the nights and the price, holds the space on their yes and emails the payment link | Only a space of Arbio's own for the guest's apartment, free for the nights left of the stay, one car per space and night (held in the database). Booked, and the garage instructions sent, only once FinOps marks it paid; unpaid, one reminder, then the hold is released |
| `webLookup` | Looks up on the web what Arbio's data does not say: opening hours, the nearest pharmacy, a technician's company. The guest gets the finding with its source | Emails, phone numbers, booking codes, the guest's name, case and job ids and the stay's door codes are removed from the query in code |
| `emailBuildingManagement` | Drafts the German emergency email to the building management. Property Management sends it | Only for a building with a contact on file. One draft per building, also when two guests report at once. The tool sends nothing |

Rules: [agent control](../src/domain/agents/index.ts) · [doors](../src/server/doors/internal/rules.ts) · [stay changes](../src/server/stay-changes/internal/rules.ts) · [jobs](../src/domain/jobs/index.ts) · [case status](../src/domain/cases/index.ts) · [moves](../src/domain/moves/index.ts) · [compensation](../src/domain/compensation/index.ts) · [what a web query may carry](../src/server/lookup/internal/scrub.ts)
