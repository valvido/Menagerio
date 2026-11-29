// stay-changes: what a guest can change about their stay without a person.
// The rules live here, in code (data/HOW_WE_WORK.md, processes 1 and 3), and
// the agent changes a booking only through these tools:
//
//   lateCheckOut({ until?, accept? })  later on the departure day: at most
//                          LATE_CHECK_OUT_HOURS when a guest arrives that day and
//                          the cleaner keeps TURNOVER_MINUTES, else until LATEST_CHECK_OUT
//   extendStay({ until?, accept? })    more nights in the same unit, while it is
//                          free; when the next guest is in the way, the nights
//                          in another apartment (extensionElsewhere), booked by
//                          hand; a stay over LONG_STAY_NIGHTS goes to a person
//
// Each tells the guest what is possible and what it costs, and books only what
// the guest accepted in a later message. A booked change writes the
// reservation, the door codes and the departure cleaning together, tells the
// cleaning partner, and queues the guest's payment link.
export { stayChangeTools } from './internal/tools.ts'
export {
  addDays,
  decideExtension,
  decideLateCheckOut,
  extensionElsewhere,
  LATE_CHECK_OUT_EUR_PER_HOUR,
  LATE_CHECK_OUT_HOURS,
  LATEST_CHECK_OUT,
  LONG_STAY_NIGHTS,
  nightsBetween,
  TURNOVER_MINUTES,
  type ExtensionDecision,
  type LateCheckOutDecision,
  type StayForChanges,
  type WhoRefusal,
} from './internal/rules.ts'
