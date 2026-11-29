import { Hono } from 'hono'
import { createAgentModel, seeingPhotos } from './agent/index.ts'
import { buildingEmailFromEnv, buildingTools, createBuilding } from './building/index.ts'
import { createCalls } from './calls/index.ts'
import { agentToolCatalog, createCasework, type Casework } from './casework/index.ts'
import { fixedClock, systemClock } from './clock/index.ts'
import { createDispatcher, dispatchFromEnv } from './dispatch/index.ts'
import { doorTools } from './doors/index.ts'
import { createInsights, eventLogFromEnv } from './insights/index.ts'
import { databaseLockStore, simulatedLocks } from './locks/index.ts'
import { createHelpdesk } from './helpdesk/index.ts'
import { createLanguage, SCRIPTED_PHRASES } from './language/index.ts'
import { createNight } from './night/index.ts'
import { createLookup, stayCodes, webLookupTool } from './lookup/index.ts'
import { createPlaybook } from './playbook/index.ts'
import { storagePhotos } from './photos/index.ts'
import { createPg } from './postgres/index.ts'
import { agentRoutes } from './routes/agents.ts'
import { buildingRoutes } from './routes/building.ts'
import { callRoutes, DEFAULT_ICE } from './routes/calls.ts'
import { languageRoutes } from './routes/language.ts'
import { eventRoutes } from './routes/events.ts'
import { helpRoutes } from './routes/help.ts'
import { insightsRoutes } from './routes/insights.ts'
import { nightRoutes } from './routes/night.ts'
import { photoRoutes } from './routes/photos.ts'
import { playbookRoutes } from './routes/playbook.ts'
import { secondFactorRoutes } from './routes/second-factor.ts'
import { sessionRoutes } from './routes/session.ts'
import { stayRoutes } from './routes/stay.ts'
import { timerRoutes } from './routes/timers.ts'
import { voiceRoutes } from './routes/voice.ts'
import { workflowTryRoutes } from './routes/workflow-try.ts'
import { workflowRoutes } from './routes/workflows.ts'
import { createSecondFactor, secondFactorFromEnv } from './second-factor/index.ts'
import { createSessions } from './sessions/index.ts'
import { createStay } from './stay/index.ts'
import { stayChangeTools } from './stay-changes/index.ts'
import { createServiceClient } from './supabase/index.ts'
import { createTimers } from './timers/index.ts'
import { createVoice } from './voice/index.ts'
import { builderModelFromEnv, createWorkflowBuilder } from './workflow-builder/index.ts'
import { createWorkflows } from './workflows/index.ts'
import { tryWorkflow } from './workflow-try/index.ts'

/**
 * Composition root: builds adapters, wires modules, maps routes to them.
 * Starts nothing and reads no .env file: `main.ts` runs it as a local server
 * and starts the background loops, `api/index.ts` runs it as a Vercel
 * Function, where a scheduler calls GET /api/timers/tick instead. Both hand it
 * the environment.
 */

export function createApp(env: NodeJS.ProcessEnv = process.env) {
  // CLOCK_FIXED_AT (an ISO time) freezes the server's clock, e.g. at the snapshot for a demo.
  const clock = env.CLOCK_FIXED_AT ? fixedClock(env.CLOCK_FIXED_AT) : systemClock
  const db = createServiceClient(env)
  const pg = createPg(env)
  const sessions = createSessions({ db, clock })
  // The guest's photos (private bucket guest-photos); the agent looks at the ones on the message it answers.
  const photos = storagePhotos(db)
  const model = seeingPhotos(createAgentModel(env), photos.load)
  console.log(`agent: ${model.name}`)
  // Partners (package 9): web lookups, the event log for insights, texts to the colleague on call.
  const lookup = createLookup(env)
  const eventLog = eventLogFromEnv(env)
  const insights = createInsights({ pg, log: eventLog })
  const dispatch = dispatchFromEnv(env)
  const dispatcher = createDispatcher({ pg, ...dispatch, clock: systemClock, onError: (e) => console.error('dispatch:', e) })
  const smsNote = dispatch.demoSmsTo ? ' (every SMS to DEMO_SMS_TO)' : dispatch.sms.name === 'fake-sms' && env.VONAGE_API_KEY ? ' (Vonage keys set: set DEMO_SMS_TO to send real SMS)' : ''
  console.log(`partners: lookup ${lookup.name}, insights ${eventLog.name}, sms ${dispatch.sms.name}${smsNote}`)
  // Second factor for colleagues' sign-in: STAFF_2FA=on; Vonage Verify with the same keys and rules as SMS, else a fake (code in the log).
  const secondFactor = createSecondFactor({
    pg,
    ...secondFactorFromEnv(env),
    clock: systemClock,
    readClaims: async (token) => {
      const { data, error } = await db.auth.getClaims(token)
      return error || !data ? null : (data.claims as Record<string, unknown>)
    },
    onError: (e) => console.error('second factor:', e),
  })
  const factorNote = { true: `on, ${secondFactor.name}`, false: 'off', null: 'as the database says (STAFF_2FA unset)' }[String(secondFactor.required) as 'true' | 'false' | 'null']
  console.log(`second factor: ${factorNote}`)
  if (secondFactor.required && secondFactor.name === 'fake-codes') {
    console.warn('second factor: STAFF_2FA=on with the fake sender: the code is 123456 and shown on the sign-in page. Set the Vonage keys and DEMO_SMS_TO or VONAGE_REAL_RECIPIENTS for real codes.')
  }
  // Where the access token hook reads it: one small write when the app starts (locally and on each Vercel cold start).
  void secondFactor.applySetting().catch((e) => console.error('second factor setting:', e))
  const shipInsights = () => void insights.sync().catch((e) => console.error('insights:', e))
  const partnerTools = [webLookupTool(lookup, { secrets: stayCodes(pg) })]
  // Locks: simulated over smart_locks until a real vendor's adapter replaces it.
  const locks = simulatedLocks({ store: databaseLockStore(pg), clock })
  const agentTools = [...doorTools({ locks }), ...stayChangeTools(), ...partnerTools, ...buildingTools()]
  const handled = createCasework({ pg, model, tools: agentTools })
  // casework.handle resolves after its transaction commits: then ship the new timeline rows to insights.
  const inner: Casework = { handle: (event) => handled.handle(event).finally(shipInsights) }
  // Live assist (package 15): a guest's voice turns ring a call and fill its transcript; Gemini translates, else a phrasebook.
  const language = createLanguage(env, SCRIPTED_PHRASES)
  const calls = createCalls({ pg, casework: inner, language, clock })
  // Night phone (package 16): a call that rings at night goes to the night colleague.
  const night = createNight({ pg, casework: calls, clock })
  const casework: Casework = { handle: night.handle }
  // Timers send time.passed into casework. Built here, started by whoever runs the app.
  const timers = createTimers({ pg, casework, clock })
  // Building management (package 22): the emergency email (Resend, or the fake outbox) and the reply form.
  const buildingEmail = buildingEmailFromEnv(env)
  const building = createBuilding({ pg, email: buildingEmail.sender, showReplyLink: buildingEmail.fake, casework, clock })
  // "Can't get in?" on the sign-in page: help for someone who cannot sign in.
  const helpdesk = createHelpdesk({ sessions, casework, clock })
  const stay = createStay({ db, clock })
  const playbook = createPlaybook({ db })
  // Workflows (package 12): versions edited through the canvas and the builder chat (Gemini with GEMINI_API_KEY, scripted otherwise).
  const workflows = createWorkflows({ pg })
  const builder = createWorkflowBuilder({ model: builderModelFromEnv(env) })
  console.log(`workflow builder: ${builder.name}`)
  // Voice: Gradium with GRADIUM_API_KEY, otherwise off (the guest app falls back to typing).
  const voice = createVoice(env)
  console.log(`voice: ${voice.name}, language: ${language.name}`)

  /** One pass of every background job: what a long-running server does on its intervals. */
  async function tick() {
    const outcomes = await timers.tick()
    const sent = await dispatcher.runOnce()
    const shipped = await insights.sync().catch((e) => {
      console.error('insights:', e)
      return 0
    })
    return { ticked: outcomes.length, dispatch: sent, shipped }
  }

  const app = new Hono().basePath('/api')

  // Which adapter runs behind each partner seam: names only, never a key. A fake starts without an error,
  // so this is how to see what a deploy really runs. It does not prove a call succeeds (Gemini falls back on errors).
  const adapters = { agent: model.name, lookup: lookup.name, insights: eventLog.name, sms: dispatch.sms.name, email: buildingEmail.sender.name, voice: voice.name, secondFactor: secondFactor.name }
  app.get('/health', (c) => c.json({ ok: true, adapters }))
  // The server's time, so screens count due times from it (fixed with CLOCK_FIXED_AT for a demo).
  app.get('/clock', (c) => c.json({ now: clock.now().toISOString(), moving: !env.CLOCK_FIXED_AT }))
  app.route('/', sessionRoutes(sessions))
  app.route('/', secondFactorRoutes(secondFactor))
  app.route('/', helpRoutes(helpdesk))
  app.route('/', eventRoutes({ sessions, casework, clock }))
  app.route('/', photoRoutes({ sessions, photos }))
  app.route('/', stayRoutes({ db, stay }))
  app.route('/', voiceRoutes({ sessions, voice, clock }))
  // A TURN relay for strict networks (hotel or office Wi-Fi), when set: TURN_URL, TURN_USERNAME, TURN_CREDENTIAL.
  const iceServers = env.TURN_URL
    ? [...DEFAULT_ICE, { urls: env.TURN_URL.split(',').map((u) => u.trim()), username: env.TURN_USERNAME, credential: env.TURN_CREDENTIAL }]
    : DEFAULT_ICE
  app.route('/', callRoutes({ sessions, calls, iceServers }))
  // The case page: the agent's draft shorter, warmer or in the guest's language; the guest's messages in English.
  app.route('/', languageRoutes({ sessions, language }))
  app.route('/', nightRoutes({ sessions, night }))
  app.route('/', buildingRoutes({ sessions, building, appUrl: env.APP_URL || null, limiterClock: systemClock }))
  // Try a workflow on a scenario before publishing it (package 12a; the Playbook canvas calls it).
  app.route('/', workflowTryRoutes({ db, pg, tryWorkflow: (input) => tryWorkflow({ pg }, input) }))
  app.route('/', playbookRoutes({ db, playbook }))
  app.route('/', workflowRoutes({ sessions, workflows, builder }))
  // Agent control (admin): the agent's tools to switch; settings and controls are events.
  app.route('/', agentRoutes({ sessions, tools: agentToolCatalog(agentTools) }))
  app.route('/', insightsRoutes({ sessions, insights, clock, onError: (e) => console.error('insights:', e) }))
  // For a scheduler (Supabase pg_cron, Vercel Cron Jobs or any cron), where nothing runs between requests.
  if (env.CRON_SECRET) app.route('/', timerRoutes({ tick, secret: env.CRON_SECRET }))

  /** Starts the loops a long-running server keeps (main.ts). Answers a stop. */
  function startBackground() {
    const stopDispatch = dispatcher.start()
    shipInsights()
    const insightsLoop = setInterval(shipInsights, 30_000)
    if (env.TIMERS !== 'off') timers.start()
    return () => {
      stopDispatch()
      clearInterval(insightsLoop)
      timers.stop()
    }
  }

  return { app, startBackground }
}
