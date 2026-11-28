// Live data: rows from Supabase that stay current through Realtime. Screens
// read through these hooks only. Row-level security decides which rows a
// person gets, both in the first load and in the changes.
//
//   useLive('messages', { filter: { reservation_resource_id: id }, order: { column: 'created_at' } })
//   useLiveQuery('requests', loadRequests, [{ table: 'events' }])
//
// Tables outside the Realtime publication (`alter publication supabase_realtime`
// in supabase/migrations) load once and never change; Realtime refuses them,
// so their connection never shows live.

export { useLive, useLiveQuery } from './internal/hooks.ts'
export type { LiveOptions, LiveRows, LiveValue, Row, Table, Watch } from './internal/hooks.ts'
export type { Connection } from './engine.ts'
