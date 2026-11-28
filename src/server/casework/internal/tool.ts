// `tool()` on its own, with no runtime imports: modules that define tools call it
// while they load, so it must not sit in an import cycle (tools.ts ↔ jobs.ts ↔ moves.ts).
import type { Tool } from './tools.ts'

/** A tool, with its argument type checked against its parameters. */
export const tool = <A>(t: Tool<A>): Tool => t as unknown as Tool
