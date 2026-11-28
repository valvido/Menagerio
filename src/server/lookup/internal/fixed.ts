import type { Lookup, LookupResult } from '../index.ts'

// Fixed findings for tests and for a demo without TAVILY_API_KEY. Answers are
// plausible but made up; the source says so.

const FIXED: { when: RegExp; result: LookupResult }[] = [
  {
    when: /\b(pharmac\w*|apothek\w*|chemist)\b/i,
    result: {
      answer: 'The nearest pharmacy on emergency duty is open until 22:00; after that the city\'s night pharmacy service lists the one on duty.',
      findings: [{ title: 'Pharmacy on duty (sample finding)', url: 'https://example.org/pharmacy-on-duty', snippet: 'Emergency pharmacy service: the pharmacy on duty tonight, with address and hours.' }],
    },
  },
  {
    when: /\b(opening hours|open until|öffnungszeiten|supermarket|supermarkt|open on sunday)\b/i,
    result: {
      answer: 'Most supermarkets close at 20:00 or 22:00 on Saturdays and are closed on Sundays; shops in main railway stations stay open.',
      findings: [{ title: 'Shop opening hours (sample finding)', url: 'https://example.org/opening-hours', snippet: 'Shops are closed on Sundays except in railway stations and airports.' }],
    },
  },
  {
    when: /\b(technician|plumber|electrician|locksmith|installateur|elektriker|schlüsseldienst)\b/i,
    result: {
      answer: 'The company runs a 24-hour emergency line and usually arrives within two hours in the city.',
      findings: [{ title: 'Emergency service (sample finding)', url: 'https://example.org/emergency-service', snippet: '24/7 emergency service, call-out within two hours.' }],
    },
  },
]

const NOTHING: LookupResult = { answer: null, findings: [] }

/** Answers from a short fixed list by keyword; no network. */
export const fixedLookup: Lookup = {
  name: 'fixed',
  async search(query) {
    return FIXED.find((f) => f.when.test(query))?.result ?? NOTHING
  },
}
