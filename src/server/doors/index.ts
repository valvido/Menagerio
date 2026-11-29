// doors: getting a guest in. The rules for opening doors remotely and giving
// out the backup key live here, in code (jury-technical-documentation/user-scenarios.md,
// scenario 1), and the agent reaches the locks only through these tools:
//
//   unlockDoor({ door })   the signed-in guest, during the stay, a door of the
//                          stay, at most REMOTE_OPENINGS_PER_STAY times; every
//                          attempt is a door_unlock event on the case
//   giveBackupKey()        only once the door's lock failed; opens "backup key
//                          must go back" and tells the night phone
//   changeLockBatteries()  a lock's battery critical before an arrival: an
//                          urgent job, due at arrival, on the on-call colleague's field route
export { doorTools, INSIDE_WAIT_MS } from './internal/tools.ts'
export { lockLine, waitLine, type DoorLocks, type LockReport } from './internal/live.ts'
export {
  backupKeyChecks,
  decideBackupKey,
  decideUnlock,
  keyBoxCodeIn,
  nightPhoneColleague,
  onCallColleague,
  REMOTE_OPENINGS_PER_STAY,
  ruleCheckLine,
  unlockChecks,
  smsNumber,
  type Colleague,
  type DoorDecision,
  type DoorName,
  type DoorRefusal,
  type RuleCheck,
  type StayForDoors,
} from './internal/rules.ts'
// The night phone (package 16) reads a stay's doors and backup key to send the key box code from a call.
export { loadStayDoors, type StayDoors } from './internal/stay-doors.ts'
