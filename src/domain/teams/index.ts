// Arbio's teams, as people.name holds them, and what each admin team may do.
// Words follow GLOSSARY.md ("Teams and people", "Role"). Pure, no I/O: the
// admin dashboard uses it to show the right screens and buttons, the server
// to enforce the same rules.

/** The team names in Arbio's people directory (people.name where type = 'Team'). */
export const TEAMS = {
  guestCommunication: 'guest_comm_de_at',
  guestExperience: 'guest_experience',
  propertyManagementBerlin: 'property_management_de',
  propertyManagementVienna: 'property_management_at',
  centralOps: 'central_ops',
  finOps: 'finops',
} as const

const LABELS: Record<string, string> = {
  [TEAMS.guestCommunication]: 'Guest Communication',
  [TEAMS.guestExperience]: 'Guest Experience',
  [TEAMS.propertyManagementBerlin]: 'Property Management Berlin',
  [TEAMS.propertyManagementVienna]: 'Property Management Vienna',
  [TEAMS.centralOps]: 'Central Ops',
  [TEAMS.finOps]: 'FinOps',
}

/** A team's name as people say it. Outside companies (CleanCrew Berlin) already are. */
export function teamLabel(teamName: string): string {
  return LABELS[teamName] ?? teamName
}

/**
 * Which admin desk a colleague works at, from their team. Guest Communication
 * holds every case and works the Needs you queue; Guest Experience sees the
 * cases handed to it. Anyone else is not an admin.
 */
export type AdminDesk = 'guest_communication' | 'guest_experience'

export function adminDeskOf(teamName: string | null | undefined): AdminDesk | null {
  if (teamName === TEAMS.guestCommunication) return 'guest_communication'
  if (teamName === TEAMS.guestExperience) return 'guest_experience'
  return null
}


/** Only Guest Communication approves or rejects the rules the agent learned. */
export function mayDecideLearnedRules(desk: AdminDesk | null): boolean {
  return desk === 'guest_communication'
}

/** Only Guest Communication writes the agent's voice (how it sounds to guests), as it owns the conversation. */
export function mayEditAgentVoice(desk: AdminDesk | null): boolean {
  return desk === 'guest_communication'
}

/** The longest agent voice the Playbook takes: a style guide, not a manual. */
export const AGENT_VOICE_MAX = 4000

/** Only Guest Communication talks to the guest: take over, hand back, send drafts, reply. */
export function mayTalkToGuests(desk: AdminDesk | null): boolean {
  return desk === 'guest_communication'
}

/** Only Guest Communication edits, publishes and rolls back workflows, and approves the ones the agent drafted. Everyone on staff reads them. */
export function mayEditWorkflows(desk: AdminDesk | null): boolean {
  return desk === 'guest_communication'
}
