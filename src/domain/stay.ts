// The guest's stay as GET /api/stay answers it: shared by the server, which
// builds it (src/server/stay), and the guest app, which shows it.

/** The guest's view of their stay, as GET /api/stay answers it. */
export type GuestStay = {
  reservationId: string
  bookingCode: string
  guestFirstName: string
  apartment: {
    /** The unit's listing id, e.g. "LST-7304". */
    listingId: string
    name: string
    headline: string | null
    /** Street address of the building, e.g. "Lindenhofer Straße 38, 10437 Berlin". */
    address: string | null
    city: string | null
    /** Where in the building, e.g. "Front building, 1st floor, door on the left". */
    whereInBuilding: string | null
  }
  /** Check-in and check-out as instants, from the reservation's dates and times in Berlin. */
  checkInAt: string
  checkOutAt: string
  nights: number
  /** Before check-in, during the stay, or after check-out, at `asOf`. */
  phase: 'before' | 'during' | 'after'
  /** Which night it is during the stay, from 1; null otherwise. */
  night: number | null
  wifi: { network: string; password: string | null; where: string | null; note: string | null } | null
  /** Gate, house door, apartment door: the steps of this stay, in order. Backup ways in are left out. */
  checkInSteps: {
    name: string
    description: string | null
    instructions: string[]
    /** The code for this door, only while it is valid; otherwise null. */
    code: string | null
    /** True when this door takes a code. */
    takesCode: boolean
    /** The door's lock, to match the guest's lock log to the step (package 17); null without a smart lock. */
    lockId: string | null
  }[]
  /** When the door codes work. Codes are shown only in this window. */
  codes: { validFrom: string | null; validUntil: string | null; shown: boolean }
  checkOut: { instructions: { name: string; description: string }[] }
  /** The unit's answers to common questions that are meant for guests. */
  faqs: { title: string; answer: string }[]
  /** The time this answer is for (the server's clock). */
  asOf: string
}
