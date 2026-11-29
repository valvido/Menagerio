// Does the documentation still match the repository?
//
//   npm run check:docs
//
// Reads files only: no database, no key, no network. It checks what a reader
// would trip over first:
// 1. Links: every relative link, picture and #anchor in a tracked Markdown
//    file leads to a file git tracks, so it works on GitHub, not only here.
// 2. Pictures: every file in jury-technical-documentation/images is shown somewhere, has alt text
//    where it is shown, and stays under its size budget.
// 3. Numbers: the README's test counts agree wherever they appear, and the
//    ones that can be counted from files (browser, SQL, render) match.
// 4. Project layout: every path in jury-technical-documentation/architecture.md's tree exists, and
//    every module folder is named in it.
// 5. API: every route and every event type in the code is in jury-technical-documentation/api.md.
// 6. Running: every environment variable the code reads and every npm script
//    is in jury-technical-documentation/running.md, and the server's variables are in .env.example.
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, extname, join, normalize, relative, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8')
// Files git tracks that are still there: a file deleted but not yet committed is gone for the reader too.
const tracked = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' })
  .split('\n')
  .filter((f) => f && existsSync(join(ROOT, f)))
const trackedSet = new Set(tracked)
const markdown = tracked.filter((f) => f.endsWith('.md'))

const problems: string[] = []
const passed: string[] = []
const problem = (where: string, what: string) => problems.push(`${where}: ${what}`)

// ---------------------------------------------------------------- Markdown

/** Markdown without fenced code and inline code, line count kept, so code samples are not read as links. */
function prose(text: string): string {
  let fenced = false
  return text
    .split('\n')
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) {
        fenced = !fenced
        return ''
      }
      return fenced ? '' : line.replace(/`[^`]*`/g, '')
    })
    .join('\n')
}

/** The anchor GitHub gives a heading. */
const slug = (heading: string) =>
  heading
    .replace(/<[^>]+>/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[`*]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}_\- ]/gu, '')
    .replace(/ /g, '-')

const anchorCache = new Map<string, Set<string>>()
function anchorsOf(file: string): Set<string> {
  const cached = anchorCache.get(file)
  if (cached) return cached
  const found = new Set<string>()
  const seen = new Map<string, number>()
  let fenced = false
  for (const line of read(file).split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced
    if (fenced) continue
    const heading = /^#{1,6}\s+(.*?)\s*#*$/.exec(line)
    if (heading) {
      const base = slug(heading[1])
      const n = seen.get(base) ?? 0
      seen.set(base, n + 1)
      found.add(n === 0 ? base : `${base}-${n}`)
    }
    for (const explicit of line.matchAll(/\b(?:id|name)="([^"]+)"/g)) found.add(explicit[1].toLowerCase())
  }
  anchorCache.set(file, found)
  return found
}

type Link = { file: string; line: number; target: string }

function linksOf(file: string): Link[] {
  const links: Link[] = []
  prose(read(file))
    .split('\n')
    .forEach((text, i) => {
      for (const m of text.matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) links.push({ file, line: i + 1, target: m[1] })
      for (const m of text.matchAll(/\b(?:src|href)="([^"]+)"/g)) links.push({ file, line: i + 1, target: m[1] })
    })
  return links
}

const shownPictures = new Set<string>()

function checkLinks() {
  let count = 0
  for (const file of markdown) {
    for (const link of linksOf(file)) {
      if (/^(https?:|mailto:|tel:)/.test(link.target)) continue
      count++
      const where = `${file}:${link.line}`
      const [path, fragment] = link.target.split('#') as [string, string | undefined]
      const target = path === '' ? file : normalize(join(dirname(file), decodeURIComponent(path)))
      if (target.startsWith('..')) {
        problem(where, `link leaves the repository: ${link.target}`)
        continue
      }
      const folder = existsSync(join(ROOT, target)) && statSync(join(ROOT, target)).isDirectory()
      if (folder ? !tracked.some((f) => f.startsWith(`${target.replace(/\/$/, '')}/`)) : !trackedSet.has(target)) {
        problem(where, existsSync(join(ROOT, target)) ? `link to a file git does not track (it will not work on GitHub): ${link.target}` : `broken link: ${link.target}`)
        continue
      }
      if (target.startsWith('jury-technical-documentation/images/')) shownPictures.add(target)
      if (fragment && target.endsWith('.md') && !anchorsOf(target).has(fragment.toLowerCase())) problem(where, `no heading for the anchor #${fragment} in ${target}`)
    }
  }
  passed.push(`${count} relative links and anchors in ${markdown.length} Markdown files`)
}

// ---------------------------------------------------------------- Pictures

const KB = 1024
/** The README must load fast, on a phone too: a still is shown at most 1200 px wide, a GIF stays short. */
const BUDGET: Record<string, number> = { '.gif': 1.2 * KB * KB, '.jpg': 200 * KB, '.jpeg': 200 * KB, '.png': 200 * KB, '.svg': 100 * KB, '.webp': 200 * KB }
/** Everything the README itself loads, together. */
const README_BUDGET = 4 * KB * KB

function checkPictures() {
  const pictures = tracked.filter((f) => f.startsWith('jury-technical-documentation/images/'))
  for (const picture of pictures) {
    if (!shownPictures.has(picture)) problem(picture, 'no Markdown file shows this picture: use it or remove it')
    const budget = BUDGET[extname(picture).toLowerCase()]
    const size = statSync(join(ROOT, picture)).size
    if (budget && size > budget) problem(picture, `${Math.round(size / KB)} KB, over its budget of ${Math.round(budget / KB)} KB`)
  }
  for (const file of markdown) {
    const text = prose(read(file))
    // A screenshot's alt text says what is on it; a badge's alt is its one word.
    for (const img of text.matchAll(/<img\b[^>]*>/g)) {
      const alt = /\balt="([^"]*)"/.exec(img[0])
      if (!alt || alt[1].trim().length < 10) problem(file, `picture without a real alt text: ${img[0].slice(0, 80)}`)
    }
    for (const img of text.matchAll(/!\[([^\]]*)\]\(/g)) if (img[1].trim() === '') problem(file, `picture without alt text: ${img[0]}`)
  }
  const loaded = [...new Set(linksOf('README.md').map((l) => l.target).filter((target) => target.startsWith('jury-technical-documentation/images/')))]
  const weight = loaded.reduce((sum, picture) => sum + (existsSync(join(ROOT, picture)) ? statSync(join(ROOT, picture)).size : 0), 0)
  if (weight > README_BUDGET) problem('README.md', `loads ${(weight / KB / KB).toFixed(1)} MB of pictures, over its budget of ${README_BUDGET / KB / KB} MB`)
  passed.push(`${pictures.length} pictures in jury-technical-documentation/images, all shown, with alt text, within budget; the README loads ${(weight / KB / KB).toFixed(1)} MB`)
}

// ---------------------------------------------------------------- Numbers

const sum = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0)
const count = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].length

/** Every number the README gives for one test tier must be the same one. */
function oneNumber(readme: string, tier: string, patterns: RegExp[]): number | null {
  const found = new Set<number>()
  for (const pattern of patterns) for (const m of readme.matchAll(pattern)) found.add(Number(m[1].replace(/,/g, '')))
  if (found.size === 0) {
    problem('README.md', `no ${tier} test count found`)
    return null
  }
  if (found.size > 1) {
    problem('README.md', `${tier} test count differs between places: ${[...found].join(', ')}`)
    return null
  }
  return [...found][0]
}

function checkNumbers() {
  // The badge writes its text as a URL (2001%20unit%20%C2%B7%2074%20UI): read it as the words it shows.
  const readme = read('README.md').replace(/%20/g, ' ').replace(/%C2%B7/g, '·')
  const n = String.raw`(?<![\d,.])(\d[\d,]*)`
  const unit = oneNumber(readme, 'unit', [new RegExp(`${n} unit\\b`, 'g')])
  const ui = oneNumber(readme, 'render (UI)', [new RegExp(`${n} (?:UI|render)\\b`, 'g')])
  const e2e = oneNumber(readme, 'browser (e2e)', [new RegExp(`${n} (?:e2e|browser)\\b`, 'g')])
  const sql = oneNumber(readme, 'SQL', [new RegExp(`${n} SQL\\b`, 'g')])

  const tests = (files: string[]) => sum(files.map((f) => count(read(f), /^\s*(?:it|test)(?:\.each\([^)]*\))?\(/gm)))
  const unitFiles = tracked.filter((f) => /^src\/.*\.test\.tsx?$/.test(f) && !f.endsWith('.ui.test.tsx'))
  const uiFiles = tracked.filter((f) => f.endsWith('.ui.test.tsx'))
  const e2eFiles = tracked.filter((f) => /^e2e\/.*\.e2e\.ts$/.test(f))
  const sqlFiles = tracked.filter((f) => /^supabase\/tests\/.*\.sql$/.test(f))

  const written = { unit: tests(unitFiles), ui: tests(uiFiles), e2e: tests(e2eFiles), sql: sum(sqlFiles.map((f) => sum([...read(f).matchAll(/select\s+plan\((\d+)\)/gi)].map((m) => Number(m[1]))))) }
  // A table test (it.each) is written once and runs once per row, so a run reports more unit tests than are written: the README may say more, never fewer.
  if (unit !== null && unit < written.unit) problem('README.md', `says ${unit} unit tests, but ${written.unit} are written in ${unitFiles.length} files: run npm test and update the number`)
  if (ui !== null && ui !== written.ui) problem('README.md', `says ${ui} render tests, ${written.ui} are written in ${uiFiles.length} files`)
  if (e2e !== null && e2e !== written.e2e) problem('README.md', `says ${e2e} browser tests, ${written.e2e} are written in ${e2eFiles.length} files`)
  if (sql !== null && sql !== written.sql) problem('README.md', `says ${sql} SQL assertions, the plans in supabase/tests add up to ${written.sql}`)
  passed.push(`test counts: ${unit} unit (at least ${written.unit} written), ${ui} render, ${e2e} browser, ${sql} SQL`)
}

// ---------------------------------------------------------------- Project layout

/** Folders that hold a module's own tests and helpers, not a module. */
const NOT_A_MODULE = new Set(['__tests__', 'internal', 'test', 'gallery'])
const foldersIn = (path: string) =>
  readdirSync(join(ROOT, path), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !NOT_A_MODULE.has(entry.name))
    .map((entry) => entry.name)

function checkLayout() {
  // The full tree lives in jury-technical-documentation/architecture.md; the README keeps a five-line summary.
  const doc = read('jury-technical-documentation/architecture.md')
  const block = /## Project layout\s+```[a-z]*\n([\s\S]*?)```/.exec(doc)
  if (!block) return problem('jury-technical-documentation/architecture.md', 'no code block under "## Project layout"')
  const named = new Set<string>()
  const parents: string[] = []
  for (const line of block[1].split('\n')) {
    const entry = /^((?:[│ ] {3})*)(?:[├└]── )?(\S.*)$/.exec(line)
    if (!entry) continue
    const depth = entry[1].length / 4 + (/[├└]── /.test(line) ? 1 : 0)
    const names = entry[2]
      .split(/ {2,}/)[0]
      .split(' · ')
      .map((name) => name.trim())
    parents.length = depth
    for (const name of names) {
      const path = normalize(join(...parents, name)).replace(/\/$/, '')
      named.add(path)
      if (!existsSync(join(ROOT, path))) problem('jury-technical-documentation/architecture.md', `Project layout names ${path}, which does not exist`)
    }
    if (names.length === 1 && names[0].endsWith('/')) parents[depth] = names[0]
  }
  for (const parent of ['src', 'src/domain', 'src/server', 'src/web', 'src/web/screens']) {
    for (const folder of foldersIn(parent)) {
      const path = `${parent}/${folder}`
      if (!named.has(path)) problem('jury-technical-documentation/architecture.md', `Project layout leaves out ${path}/`)
    }
  }
  passed.push(`project layout: ${named.size} paths, every module folder named`)
}

// ---------------------------------------------------------------- API

function checkApi() {
  const doc = read('jury-technical-documentation/api.md')
  const lines = doc.split('\n')
  const routeFiles = tracked.filter((f) => /^src\/server\/(routes\/[^/]+|app)\.ts$/.test(f))
  let routes = 0
  for (const file of routeFiles) {
    for (const m of read(file).matchAll(/\.(get|post|put|patch|delete)\(\s*['"`]([^'"`]+)['"`]/g)) {
      routes++
      const method = m[1].toUpperCase()
      // Up to the first parameter: `/night/cases/:id/take` is documented under `/api/night/cases/`.
      const prefix = `/api${m[2].split('/:')[0]}`
      const about = lines.filter((line) => line.includes(prefix))
      if (about.length === 0) problem('jury-technical-documentation/api.md', `${method} /api${m[2]} (${file}) is not documented`)
      else if (!about.some((line) => line.includes(method))) problem('jury-technical-documentation/api.md', `${prefix} is documented, but not as ${method} (${file})`)
    }
  }
  const eventFiles = tracked.filter((f) => f.startsWith('src/domain/events/') && !f.includes('__tests__'))
  const events = new Set<string>()
  for (const file of eventFiles) for (const m of read(file).matchAll(/type:\s*z\.literal\('([a-zA-Z]+\.[a-zA-Z]+)'\)/g)) events.add(m[1])
  for (const event of events) if (!doc.includes(`\`${event}\``)) problem('jury-technical-documentation/api.md', `the event ${event} is not listed`)
  passed.push(`jury-technical-documentation/api.md: ${routes} routes and ${events.size} event types`)
}

// ---------------------------------------------------------------- Running

/** Set by the platform or the test runner, never by whoever runs the app. */
const NOT_OURS = new Set(['CI', 'NODE_ENV', 'VERCEL', 'VERCEL_ENV', 'VERCEL_URL'])

function checkRunning() {
  const doc = read('jury-technical-documentation/running.md')
  const example = read('.env.example')
  const code = tracked.filter((f) => /\.(ts|tsx)$/.test(f) && !f.includes('__tests__') && !/\.test\.tsx?$/.test(f) && f !== relative(ROOT, import.meta.filename))
  const variables = new Map<string, string>()
  for (const file of code) {
    const text = read(file)
    for (const m of text.matchAll(/\b(?:process\.env|import\.meta\.env|env)\.([A-Z][A-Z0-9_]+)\b/g)) if (!NOT_OURS.has(m[1]) && !variables.has(m[1])) variables.set(m[1], file)
  }
  for (const [name, file] of variables) {
    if (!doc.includes(`\`${name}\``)) problem('jury-technical-documentation/running.md', `the environment variable ${name} (read in ${file}) is not explained`)
    const serverOrWeb = file.startsWith('src/') || file.startsWith('api/')
    if (serverOrWeb && !new RegExp(`^#?\\s*${name}=`, 'm').test(example)) problem('.env.example', `${name} (read in ${file}) is missing`)
  }
  const scripts = Object.keys((JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts)
  for (const script of scripts) {
    const call = script === 'test' ? 'npm test' : `npm run ${script}`
    if (!doc.includes(`\`${call}\``)) problem('jury-technical-documentation/running.md', `the script ${call} is not in the table of scripts`)
  }
  passed.push(`jury-technical-documentation/running.md: ${variables.size} environment variables and ${scripts.length} npm scripts`)
}

// ---------------------------------------------------------------- Run

checkLinks()
checkPictures()
checkNumbers()
checkLayout()
checkApi()
checkRunning()

for (const line of passed) console.log(`checked  ${line}`)
if (problems.length > 0) {
  console.error(`\n${problems.length} problem${problems.length === 1 ? '' : 's'} in the documentation:\n`)
  for (const line of problems) console.error(`  ${line}`)
  process.exit(1)
}
console.log('\nThe documentation matches the repository.')
