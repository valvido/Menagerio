// Builds supabase/seed.sql from Arbio's data pack in data/data/.
// Each record goes in whole as `doc`; the other columns copy the fields we
// join or filter on (see supabase/migrations/*_arbio_data.sql).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

const DATA_DIR = 'data/data'
const SEED_FILE = 'supabase/seed.sql'
const QUOTE = '$arbio$' // dollar quoting, so the JSON needs no escaping

if (!existsSync(DATA_DIR)) {
  console.warn(`No ${DATA_DIR} folder, so ${SEED_FILE} was left as it is. Get the data folder from the team.`)
  process.exit(0)
}

type Table = { name: string; rows: unknown[]; columns: Record<string, string> }

const read = (file: string) => JSON.parse(readFileSync(`${DATA_DIR}/${file}`, 'utf8')) as unknown[]

// SQL reading one field of the record `d`: field('guest.lastName') → d->'guest'->>'lastName'
function field(path: string, type = 'text'): string {
  const keys = path.split('.').map((key) => `'${key}'`)
  const last = keys.pop()
  const expr = `d${keys.map((key) => `->${key}`).join('')}->>${last}`
  return type === 'text' ? expr : `(${expr})::${type}`
}

const locks = JSON.parse(readFileSync(`${DATA_DIR}/smart_locks.json`, 'utf8')) as {
  devices: unknown[]
  accessCodes: unknown[]
}

// In foreign-key order.
const tables: Table[] = [
  {
    name: 'properties',
    rows: read('properties.json'),
    columns: {
      resource_id: field('resourceId'),
      layer: field('layer'),
      pms_id: field('pmsId'),
      parent_pms_id: field('parent'),
      id_reference: field('idReference'),
    },
  },
  {
    name: 'units',
    rows: read('units.json'),
    columns: {
      resource_id: field('resourceId'),
      pms_id: field('pmsId'),
      parent_pms_id: field('parent'),
      id_reference: field('idReference'),
      name: field('profile.name'),
    },
  },
  {
    name: 'people',
    rows: read('people.json'),
    columns: {
      id: field('_id'),
      type: field('type'),
      name: field('name'),
      parent_id: field('parent'),
      status: field('status'),
    },
  },
  {
    name: 'reservations',
    rows: read('reservations.json'),
    columns: {
      resource_id: field('resourceId'),
      unit_resource_id: field('unitResourceId'),
      external_id: field('externalId'),
      channel_name: field('channelName'),
      channel_reservation_id: field('channelReservationId'),
      lifecycle_state: field('lifecycleState'),
      payment_state: field('paymentState'),
      arrival_date: field('arrivalDate', 'date'),
      departure_date: field('departureDate', 'date'),
      guest_full_name: field('guest.fullName'),
      guest_last_name: field('guest.lastName'),
    },
  },
  {
    name: 'conversations',
    rows: read('conversations.json'),
    columns: {
      id: field('id', 'uuid'),
      reservation_resource_id: field('reservationResourceId'),
      type: field('type'),
      has_unread_messages: field('hasUnreadMessages', 'boolean'),
      latest_activity_at: field('latestActivityAt', 'timestamptz'),
    },
  },
  {
    name: 'cleaning_and_repairs',
    rows: read('cleaning_and_repairs.json'),
    columns: {
      job_id: field('jobId', 'bigint'),
      unit_resource_id: field('unitResourceId'),
      reservation_resource_id: field('reservationResourceId'),
      department: field('department'),
      status: field('status'),
      scheduled_date: field('scheduledDate', 'date'),
    },
  },
  {
    name: 'smart_locks',
    rows: locks.devices,
    columns: {
      resource_id: field('resourceId'),
      provider: field('provider'),
      name: field('name'),
      status: field('status'),
      battery_level: field('batteryLevel', 'int'),
    },
  },
  {
    name: 'access_codes',
    rows: locks.accessCodes,
    columns: {
      resource_id: field('resourceId'),
      smart_lock_resource_id: field('smartLockResourceId'),
      reservation_resource_id: field('reservationResourceId'),
      status: field('status'),
      valid_from: field('validFrom', 'timestamptz'),
      valid_until: field('validUntil', 'timestamptz'),
    },
  },
  {
    name: 'knowledge',
    rows: read('knowledge.json'),
    columns: {
      resource_id: field('resourceId'),
      status: field('status'),
      ai_eligible: field('aiEligible', 'boolean'),
      title: field('latestRevision.title'),
    },
  },
  {
    name: 'emails',
    rows: read('emails.json'),
    columns: {
      id: field('id', 'uuid'),
      received_at: field('receivedAt', 'timestamptz'),
      mailbox: field('mailbox'),
      subject: field('subject'),
    },
  },
]

function insert({ name, rows, columns }: Table): string {
  const json = JSON.stringify(rows)
  if (json.includes(QUOTE)) throw new Error(`${name}: the data contains ${QUOTE}; change QUOTE in this script.`)
  return [
    `insert into ${name} (${[...Object.keys(columns), 'doc'].join(', ')})`,
    `select ${[...Object.values(columns), 'd'].join(', ')}`,
    `from jsonb_array_elements(${QUOTE}${json}${QUOTE}::jsonb) as d;`,
  ].join('\n')
}

const header = [
  '-- Generated by scripts/build-seed.ts from data/data/. Do not edit by hand:',
  '-- run `npm run db:seed`, or `npm run db:reset`, which runs it first.',
].join('\n')

writeFileSync(SEED_FILE, [header, ...tables.map(insert)].join('\n\n') + '\n')
console.log(`Wrote ${SEED_FILE}: ${tables.map((t) => `${t.rows.length} ${t.name}`).join(', ')}`)
