import { atom, read, update } from 'claude-code'
import type {
  EngineInterface,
  PromptFilled,
  Register,
  RenderChildren,
  SessionCompactInput,
  SessionCompactResult,
  SessionMessage,
} from 'claude-code'

const PANE = 'eddie'
const TITLE = 'Prompts'
const FILTER = 'filter'

const selected = atom({ plugin: 'eddie', key: 'selected' } as const, -1, {
  shape: 'selected-1',
})
const tick = atom({ plugin: 'eddie', key: 'tick' } as const, 0, {
  shape: 'tick-1',
})
const filter = atom({ plugin: 'eddie', key: 'filter' } as const, '', {
  shape: 'filter-1',
})
const inFilter = atom({ plugin: 'eddie', key: 'inFilter' } as const, false, {
  shape: 'inFilter-1',
})
const highlight = atom({ plugin: 'eddie', key: 'highlight' } as const, '', {
  shape: 'highlight-1',
})
const windowAt = atom({ plugin: 'eddie', key: 'start' } as const, 0, {
  shape: 'start-1',
})
const stashed = atom({ plugin: 'eddie', key: 'stashed' } as const, false, {
  shape: 'stashed-1',
})
const revealed = atom({ plugin: 'eddie', key: 'revealed' } as const, false, {
  shape: 'revealed-1',
})

import type { Pair } from '../types'

// Text Claude Code injects into user messages, not typed by the person
// (QM-EXT-3): these blocks, and `<pasted_content …>` ones.
const INJECTED = ['system-reminder', 'command-name', 'command-message', 'command-args', 'local-command-stdout', 'local-command-caveat'] as const
const PASTED = 'pasted_content'

/**
 * The first index of `needle` in `text` at or after a start, for starts that
 * never go back: an answer is reused while it still lies ahead, so each
 * stretch of the text is searched once (QM-EXT-13).
 */
function forward(text: string, needle: string): (start: number) => number {
  let from = 0
  let at = -2
  return start => {
    if (at === -2 || start < from || (at !== -1 && at < start)) {
      from = start
      at = text.indexOf(needle, start)
    }
    return at
  }
}

/**
 * The text without injected blocks (QM-EXT-3), in time linear in its length
 * (QM-EXT-13): a block runs from its opening tag to the first closing tag of
 * its kind after it, up to that tag's `>`; an opening with none is kept.
 */
export function removeInjected(text: string): string {
  const openingEnd = forward(text, '>')
  const closes = new Map<string, { tag: (start: number) => number; end: (start: number) => number }>()
  const closing = (kind: string) => {
    let found = closes.get(kind)
    if (found === undefined) {
      found = { tag: forward(text, `</${kind}`), end: forward(text, '>') }
      closes.set(kind, found)
    }
    return found
  }
  let out = ''
  let kept = 0
  let i = text.indexOf('<')
  while (i !== -1) {
    let kind: string | undefined
    let end = -1
    const fixed = INJECTED.find(tag => text.startsWith(`<${tag}>`, i))
    if (fixed !== undefined) {
      kind = fixed
      end = i + fixed.length + 2
    } else if (text.startsWith(`<${PASTED}`, i)) {
      const gt = openingEnd(i)
      if (gt !== -1) {
        kind = PASTED
        end = gt + 1
      }
    }
    if (kind !== undefined) {
      const close = closing(kind)
      const at = close.tag(end)
      const gt = at === -1 ? -1 : close.end(at + kind.length + 2)
      if (gt !== -1) {
        out += text.slice(kept, i)
        kept = gt + 1
        i = text.indexOf('<', kept)
        continue
      }
    }
    i = text.indexOf('<', i + 1)
  }
  return out + text.slice(kept)
}

// The terminal's control sequences (QM-EXT-12): CSI (ESC [ … final byte), and
// OSC, DCS, SOS, PM and APC strings (ESC ] P X ^ _ … BEL or ESC \); then every
// other C0 and C1 control character but line feed and tab.
const CONTROL_SEQUENCE = /\u001b(?:\[[0-?]*[ -/]*[@-~]|[\]PX^_][^\u0007\u001b]*(?:\u0007|\u001b\\))/g
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g

/** The text without control sequences or control characters, line feeds and tabs kept (QM-EXT-12). */
export function plain(text: string): string {
  return text.replace(CONTROL_SEQUENCE, '').replace(CONTROL, '')
}

const clean = (text: string) => plain(removeInjected(text)).trim()

// Messages Claude Code writes on its own: a background task's notification
// and a ! shell command's output (QM-EXT-8). Only at the start of the text.
const AUTOMATED = /^<(task-notification|bash-stdout)>/

const isAutomated = (text: string) => AUTOMATED.test(text.trimStart())

// The opening of the summary Claude Code writes when it compacts (SPEC §2, QM-EXT-10).
const SUMMARY_OPENING = 'This session is being continued from a previous conversation'

/** Whether a user message is a compaction summary: its trimmed text begins with the summary's opening (QM-EXT-10). */
export function isCompactionSummary(text: string): boolean {
  return text.trimStart().startsWith(SUMMARY_OPENING)
}

/**
 * The questions and answers (QM-EXT-1..10), and for each compaction summary
 * the number of questions before it, a marker's place (QM-EXT-11).
 */
function extract(messages: SessionMessage[]): { pairs: Pair[]; marks: number[] } {
  const pairs: Pair[] = []
  const marks: number[] = []
  for (const m of messages) {
    if (m.role === 'user') {
      // Not a question, and skipped entirely: it ends no answer (QM-EXT-9).
      if (m.toolResults && m.toolResults.length > 0) continue
      if (isAutomated(m.text)) continue
      if (isCompactionSummary(m.text)) {
        marks.push(pairs.length)
        continue
      }
      const q = clean(m.text)
      if (q === '') continue
      pairs.push({ question: q, answer: '' })
    } else {
      const last = pairs.at(-1)
      const t = plain(m.text).trim()
      if (last && t !== '') last.answer = last.answer ? `${last.answer}\n\n${t}` : t
    }
  }
  return { pairs, marks }
}

export function pairUp(messages: SessionMessage[]): Pair[] {
  return extract(messages).pairs
}

/** The places of the compaction markers: for each summary, how many questions come before it (QM-EXT-11). */
export function compactMarks(messages: SessionMessage[]): number[] {
  return extract(messages).marks
}

/** The window size N from the `recentCount` setting: the digits of a whole number from 1 to 10, else 5 (QM-WIN-1). */
export function windowSize(option: unknown): number {
  return typeof option === 'string' && /^(10|[1-9])$/.test(option) ? Number(option) : 5
}

/** The window start kept between 0 and max(0, total − n) (QM-WIN-2). */
export function windowStart(start: number, total: number, n: number): number {
  return Math.max(0, Math.min(Math.max(0, total - n), start))
}

/** The recent window's questions, in conversation order: ranks start .. start + min(n, total) − 1 (QM-WIN-2). */
export function windowRows(total: number, start: number, n: number): number[] {
  const from = windowStart(start, total, n)
  const count = Math.min(n, total)
  return Array.from({ length: count }, (_, k) => total - from - count + k)
}

/** The first form that is at most `columns` wide, else the last one (QM-WIN-4/5). */
const firstFit = (forms: string[], columns: number) => forms.find(f => f.length <= columns) ?? forms.at(-1)!

/** The newer edge row's text: "latest" at the latest, else the count, ↑ or Enter and [ latest, narrowed to fit (QM-WIN-4). */
export function newerText(start: number, columns: number): string {
  if (start <= 0) return 'latest'
  return firstFit(
    [`··· ${start} newer · ↑ or Enter · [ latest`, `··· ${start} newer · [ latest`, `${start} newer · [ latest`, '[ latest'],
    columns,
  )
}

/**
 * The older edge row's text: "start of session" at the oldest, or "— compacted —"
 * when a marker has no question before it (QM-WIN-15); else the count, ↓ or
 * Enter and ] oldest, narrowed to fit (QM-WIN-5).
 */
export function olderText(total: number, start: number, n: number, columns: number, compactedAtStart: boolean): string {
  const older = total - windowStart(start, total, n) - Math.min(n, total)
  if (older <= 0) return compactedAtStart ? '— compacted —' : 'start of session'
  return firstFit(
    [`··· ${older} older · ↓ or Enter · ] oldest`, `··· ${older} older · ] oldest`, `${older} older · ] oldest`, '] oldest'],
    columns,
  )
}

/** The window start after a press on an edge row: N newer or N older, within range (QM-WIN-6). */
export function edgePress(edge: 'newer' | 'older', start: number, total: number, n: number): number {
  return windowStart(start + (edge === 'newer' ? -n : n), total, n)
}

/** The window start that shows question `index` after Back: at the top or bottom row if outside (QM-WIN-12). */
export function backStart(index: number, total: number, start: number, n: number): number {
  const from = windowStart(start, total, n)
  const rank = total - 1 - index
  if (rank < from) return rank
  if (rank >= from + n) return windowStart(rank - n + 1, total, n)
  return from
}

/**
 * The filter's text after an edit, and the window start: 0 for every change,
 * the latest when it empties and the newest match otherwise (QM-WIN-13,
 * QM-SPLIT-6); an edit that leaves the same text keeps the start.
 */
export function filterEdit(was: { filter: string; start: number }, value: string): { filter: string; start: number } {
  return value === was.filter ? { filter: value, start: was.start } : { filter: value, start: 0 }
}

/** The match window's questions, in conversation order: match ranks start .. start + min(n, M) − 1 of `shown` (QM-SPLIT-6). */
export function matchWindowRows(shown: number[], start: number, n: number): number[] {
  const from = windowStart(start, shown.length, n)
  const count = Math.min(n, shown.length)
  return shown.slice(shown.length - from - count, shown.length - from)
}

/** The match window's newer edge row: "newest match" at the start, else the count, narrowed to fit (QM-SPLIT-6). */
export function matchNewerText(start: number, columns: number): string {
  if (start <= 0) return 'newest match'
  return firstFit(
    [`··· ${start} newer matches · ↑ or Enter · [ latest`, `··· ${start} newer · [ latest`, `${start} newer · [ latest`, '[ latest'],
    columns,
  )
}

/** The match window's older edge row: "oldest match" at the end, else the count, narrowed to fit (QM-SPLIT-6). */
export function matchOlderText(matches: number, start: number, n: number, columns: number): string {
  const older = matches - windowStart(start, matches, n) - Math.min(n, matches)
  if (older <= 0) return 'oldest match'
  return firstFit(
    [`··· ${older} older matches · ↓ or Enter · ] oldest`, `··· ${older} older · ] oldest`, `${older} older · ] oldest`, '] oldest'],
    columns,
  )
}

/** How long after a drawing that switches the split view the highlight move is asked (QM-SPLIT-11, §4). */
const SWITCH_DELAY_MS = 100

/** The fewest rows the split view's answer area may have (QM-SPLIT-1). */
export const SPLIT_MIN = 8

/**
 * The split view's answer rows (QM-SPLIT-2): the body rows less the frame's
 * two edges, the filter line, the divider, the list block (min(n, total) + 2),
 * the split divider, the footer rule, the note line and the hint lines.
 */
export function splitAnswerRows(bodyRows: number, total: number, n: number, noteRows: number, hintRows: number): number {
  return bodyRows - (Math.min(n, total) + 2) - noteRows - hintRows - 6
}

/** The dim gutter before the question, as Claude Code's transcript draws a prompt (QM-DET-5, QM-SPLIT-3). */
export const ECHO_MARK = '> '

/** The gutter before the answer, as the transcript draws a reply, in the theme's `text` colour (QM-DET-11, QM-SPLIT-3). */
export const ANSWER_MARK = '⏺'

/** The columns both gutters take (QM-DET-5/11). */
const GUTTER = 2

/** The answer's width (and the question's wrap width) after the gutter: W − 2, never less than 1 (QM-DET-11/15). */
export function answerColumns(columns: number): number {
  return Math.max(1, columns - GUTTER)
}

/** The question's lines after the "> " gutter: wrapped at W − 2, at most 2 (QM-DET-5/15, QM-SPLIT-3). */
export function echoLines(question: string, columns: number): string[] {
  return questionLines(question, answerColumns(columns))
}

/** The questions marked as the newest before a compaction: index p − 1 for each place p of 1 or more, once (QM-WIN-15). */
export function compactMarkRows(marks: number[]): number[] {
  return [...new Set(marks.filter(p => p >= 1).map(p => p - 1))].sort((a, b) => a - b)
}

/** One entry of a filtered list in screen order: a shown question, or the "earlier in the conversation" rule (QM-WIN-14). */
export type ListEntry = { kind: 'question'; index: number } | { kind: 'rule' }

/**
 * A filtered list's entries, top to bottom, newest first (QM-LIST-4,
 * QM-WIN-14): the matches (`shown` in conversation order), with the rule once
 * above the newest match of rank `n` or more.
 */
export function filterEntries(shown: number[], total: number, n: number): ListEntry[] {
  const out: ListEntry[] = []
  for (const index of [...shown].reverse()) {
    if (total - 1 - index >= n && !out.some(e => e.kind === 'rule')) out.push({ kind: 'rule' })
    out.push({ kind: 'question', index })
  }
  return out
}

/**
 * `label` centred in `width` columns with a space and ─ on each side, the odd
 * ─ on the right; undefined when there is no room for `─ label ─` (QM-WIN-14).
 */
export function centredRule(label: string, width: number): string | undefined {
  const dashes = width - label.length - 2
  if (dashes < 2) return undefined
  const left = Math.floor(dashes / 2)
  return `${'─'.repeat(left)} ${label} ${'─'.repeat(dashes - left)}`
}

/**
 * The rule above the matches older than the window, in `columns` (QM-WIN-14):
 * "earlier in the conversation" centred, else "earlier", else a plain line.
 */
export function olderRule(columns: number): string {
  return centredRule('earlier in the conversation', columns) ?? centredRule('earlier', columns) ?? '─'.repeat(columns)
}

/**
 * Whether a compaction redraws the pane (QM-REF-5): one of the main
 * conversation, not `precompute`, that stands (not a skip).
 */
export function redrawsAfterCompact(
  e: Pick<SessionCompactInput, 'trigger' | 'agentId'>,
  result: SessionCompactResult,
): boolean {
  return e.agentId === undefined && e.trigger !== 'precompute' && result.skip === undefined
}

const flatten = (text: string) => text.replace(/\s+/g, ' ')

const oneLine = (text: string, width: number) => {
  const flat = flatten(text)
  return flat.length > width ? `${flat.slice(0, Math.max(1, width - 1))}…` : flat
}

/** `code` if the answer holds a fenced code block, else `text`; none without an answer (QM-LIST-8/9). */
export function answerTag(answer: string): 'code' | 'text' | undefined {
  if (answer === '') return undefined
  return /^ {0,3}```/m.test(answer) ? 'code' : 'text'
}

/**
 * One list row's parts (QM-LIST-4..6, 8, 9): the number right-aligned to the
 * largest, the compaction mark if `marked` (QM-WIN-15), the preview cut to
 * fit, and spaces that end the tag 2 columns short of the right edge of
 * `columns`, the content width (QM-FRM-2).
 */
export function rowParts(index: number, total: number, pair: Pair, columns: number, marked = false) {
  const numberWidth = String(total).length
  const mark = marked ? COMPACT_MARK : ''
  const preview = oneLine(pair.question, Math.max(10, columns - numberWidth - 8 - mark.length))
  const tag = answerTag(pair.answer)
  const used = numberWidth + 1 + mark.length + preview.length + 4
  const pad = tag === undefined ? '' : ' '.repeat(Math.max(1, columns - 2 - used))
  return { number: String(index + 1).padStart(numberWidth), mark, preview, pad, tag }
}

/** The compaction mark at the start of a marked row's preview (QM-WIN-15). */
const COMPACT_MARK = '— compacted — '

/** Whether the mod draws its frame: not inline, where Claude Code draws a border of its own (QM-FRM-1/7). */
export function isFramed(placement: string): boolean {
  return placement !== 'inline'
}

/** The columns the content is laid out in: framed, the body less border and padding; at least 1 (QM-FRM-2). */
export function contentColumns(bodyColumns: number, placement: string): number {
  return Math.max(1, isFramed(placement) ? bodyColumns - 4 : bodyColumns)
}

/**
 * The title's text and margins (QM-FRM-3/4/7). Framed on the terminal it is
 * pulled down onto the frame's top edge: drawn after the frame, it paints
 * over the edge's cells. Framed elsewhere it is a row above the frame; inline
 * it is the first row, inside Claude Code's own border.
 */
export function titleLook(
  surface: string,
  placement: string,
): { text: string; margins: { marginLeft?: number; marginBottom?: number } } {
  if (!isFramed(placement)) return { text: TITLE, margins: {} }
  const margins = surface === 'terminal' ? { marginLeft: 2, marginBottom: -1 } : { marginLeft: 2 }
  return { text: ` ${TITLE} `, margins }
}

/** The session usage the mod holds: the five-hour window's percentage and reset time (QM-USE-1). */
export type Usage = { percentUsed: number; resetsAt?: string }

/** The `five_hour` window of the rate-limit windows, or none; never another window (QM-USE-1). */
export function fiveHour(
  rateLimits: readonly { kind: string; percentUsed: number; resetsAt?: string }[] | undefined,
): Usage | undefined {
  const found = (rateLimits ?? []).find(
    w => w.kind === 'five_hour' && typeof w.percentUsed === 'number' && Number.isFinite(w.percentUsed),
  )
  if (found === undefined) return undefined
  return found.resetsAt === undefined
    ? { percentUsed: found.percentUsed }
    : { percentUsed: found.percentUsed, resetsAt: found.resetsAt }
}

/** The percentage shown: rounded half up to a whole number (QM-USE-3). */
export const usagePercent = (usage: Usage) => Math.round(usage.percentUsed)

/** The level of a shown percentage: none below 80, `warn` to 94, `crit` from 95 (QM-USE-3/6). */
export function usageLevel(percent: number): 'warn' | 'crit' | undefined {
  return percent >= 95 ? 'crit' : percent >= 80 ? 'warn' : undefined
}

/** How each level is drawn (QM-USE-6): the top level's colour is this one line. */
export const USAGE_LOOK = {
  warn: { color: 'warning' },
  crit: { color: 'error', bold: true },
} as const

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** The reset clock in local time: "3:00 pm", or "Fri 9:00 am" when not today (QM-USE-5). */
export function usageClock(reset: Date, now: Date): string {
  const hour = reset.getHours() % 12 || 12
  const time = `${hour}:${String(reset.getMinutes()).padStart(2, '0')} ${reset.getHours() < 12 ? 'am' : 'pm'}`
  return reset.toDateString() === now.toDateString() ? time : `${WEEKDAYS[reset.getDay()]} ${time}`
}

/** The usage text's forms, longest first; none below 80% (QM-USE-3/4/7). */
export function usageForms(usage: Usage | undefined, now: Date): string[] {
  if (usage === undefined) return []
  const percent = usagePercent(usage)
  if (usageLevel(percent) === undefined) return []
  const head = percent >= 100 ? 'session limit reached' : `session ${percent}% used`
  const tail = percent >= 100 ? 'limit reached' : `${percent}% used`
  const reset = usage.resetsAt === undefined ? undefined : new Date(usage.resetsAt)
  if (reset === undefined || Number.isNaN(reset.getTime())) return [head, tail]
  const clock = usageClock(reset, now)
  return [`${head} · resets ${clock}`, `${head}${SEPARATOR}${clock}`, `${tail}${SEPARATOR}${clock}`, head, tail]
}

/** The first form that fits `room` columns, or '' when none does (QM-USE-4). */
export function usageText(usage: Usage | undefined, now: Date, room: number): string {
  return usageForms(usage, now).find(form => form.length <= room) ?? ''
}

/** The room for the usage text: the body width less 17 framed, less 9 inline (QM-USE-8). */
export function usageRoom(bodyColumns: number, placement: string): number {
  return bodyColumns - (isFramed(placement) ? 17 : 9)
}

/** Whether a new reading changes what is shown: the rounded percentage, its level or the reset time (QM-USE-2). */
export function usageChanged(was: Usage | undefined, now: Usage | undefined): boolean {
  if (was === undefined || now === undefined) return was !== now
  return usagePercent(was) !== usagePercent(now) || was.resetsAt !== now.resetsAt
}

/** The note's forms, longest first: full, short, and its first clause (QM-LIST-12/13). */
export const NOTE_FORMS = [
  'Newest first · the last few prompts are usually what matters',
  'Newest first · recent prompts matter',
  'Newest first',
] as const

/** The note for content width `columns`: the first form that fits, or undefined when none does (QM-LIST-13). */
export function noteText(columns: number): string | undefined {
  return NOTE_FORMS.find(form => form.length <= columns)
}

/** Whether `term`'s characters appear in `text` in order, not necessarily adjacent (SPEC §2, subsequence). */
const isSubsequence = (term: string, text: string) => {
  let at = 0
  for (const ch of text) if (at < term.length && ch === term[at]) at++
  return at === term.length
}

/**
 * Whether a question matches the filter (QM-FLT-2). Off, its preview holds
 * the filter, any case; on (the fuzzy filter setting, QM-FLT-16), every
 * whitespace-separated term of the filter is a case-insensitive subsequence
 * of the preview, and a filter with no terms matches (QM-FLT-17).
 */
export function filterMatches(question: string, text: string, fuzzy: boolean): boolean {
  const preview = flatten(question).toLowerCase()
  const needle = text.toLowerCase()
  if (!fuzzy) return preview.includes(needle)
  return needle.split(/\s+/).every(term => isSubsequence(term, preview))
}

/**
 * Indexes (among all questions) that match the filter, in conversation
 * order, never ranked (QM-FLT-2/3, QM-FLT-18).
 */
export function matchingIndexes(questions: string[], text: string, fuzzy = false): number[] {
  const out: number[] = []
  questions.forEach((q, i) => {
    if (filterMatches(q, text, fuzzy)) out.push(i)
  })
  return out
}

/** The filter field's placeholder: it names the fuzzy mode while the setting is on (QM-FLT-1, QM-FLT-16). */
export function filterPlaceholder(fuzzy: boolean): string {
  return fuzzy ? 'fuzzy filter' : 'filter'
}

/** The match count shown on the filter line (QM-FLT-4). */
export function matchLabel(count: number): string {
  return count === 1 ? '1 match' : `${count} matches`
}

/** What `/` in the pane does: move into the filter field, or pass on (QM-FLT-7/8/11). */
export function filterKeyAction(
  key: { key: string; ctrl?: boolean; meta?: boolean },
  selected: number,
  isInFilter: boolean,
): 'focus' | 'pass' {
  if (key.key !== '/' || key.ctrl || key.meta || selected >= 0 || isInFilter) return 'pass'
  return 'focus'
}

/** Whether a highlight move lands on the filter field (QM-FLT-9). */
export function isFilterRing(element: string | undefined): boolean {
  return element === FILTER
}

/** Where the pane's keyboard highlight is: on the filter field, and the key of its element ('' for none). */
export type Ring = { inFilter: boolean; at: string }

/**
 * The state writes for a highlight move onto `element` (undefined: one of
 * Claude Code's own stops, or nothing): only the values that change (QM-FLT-9).
 */
export function ringWrites(was: Ring, element: string | undefined): Partial<Ring> {
  const now: Ring = { inFilter: isFilterRing(element), at: element ?? '' }
  const out: Partial<Ring> = {}
  if (now.inFilter !== was.inFilter) out.inFilter = now.inFilter
  if (now.at !== was.at) out.at = now.at
  return out
}

/** The state writes for a key pressed in the pane: Esc gives up the keyboard, so the record is cleared (QM-FLT-14). */
export function ringAfterKey(key: { key: string }, was: Ring): Partial<Ring> {
  return key.key === 'escape' ? ringWrites(was, undefined) : {}
}

/**
 * ↑/↓ at the ends of the newest-first list (QM-NAV-6/7/8), where the filter
 * field sits above the top row: ↓ in the field goes to the newest shown
 * question (the top row), ↑ on it goes into the field; ↑ in the field and ↓
 * on the oldest shown question (the bottom row) are taken and stay; with the
 * record on no element, or on a question not shown, ↓ goes to the top row
 * (the field with none shown) and ↑ into the field, as Claude Code
 * highlights nothing then. `shown` is in conversation order. The key of the
 * element to move to, 'stay', or undefined for one step of Claude Code's
 * ring, as Tab / Shift+Tab (`listArrowMove`).
 */
export function fieldArrowTarget(
  key: { key: string; ctrl?: boolean; shift?: boolean; meta?: boolean },
  selected: number,
  ring: Ring,
  shown: number[],
): string | 'stay' | undefined {
  if (selected >= 0 || key.ctrl || key.meta || key.shift) return undefined
  if (key.key !== 'up' && key.key !== 'down') return undefined
  const newest = newestMatchKey(shown)
  const oldest = shown.length > 0 ? questionKey(shown[0]!) : undefined
  if (ring.inFilter) return key.key === 'down' ? (newest ?? 'stay') : 'stay'
  // On no element (back by ctrl+x tab, or Claude Code's close mark), or on a
  // question not shown: Claude Code's ring would wrap to the close mark and
  // the bottom row (SPEC §4).
  if (!shown.map(questionKey).includes(ring.at)) return key.key === 'down' ? (newest ?? FILTER) : FILTER
  if (key.key === 'up' && ring.at === newest) return FILTER
  if (key.key === 'down' && ring.at === oldest) return 'stay'
  return undefined
}

/** One step of Claude Code's own ring, as Tab (`next`) or Shift+Tab (`previous`) would take it. */
export type RingStep = 'abovePrompt:next' | 'abovePrompt:previous'

/**
 * What the pane's key hook does with a key (QM-NAV-10): pass it on
 * unchanged; `leave` (Esc passed on, the record cleared, QM-FLT-14); take it
 * and `stay`; `close` the pane; pass it on as one ring `step` that lands on
 * `to`; take it and move the highlight to `to` itself (`focus`); `clear`
 * the filter; `show` a question; go `back` to the list; `roll` the recent
 * window with no move, the highlight then on `to` (QM-WIN-7/8); `jump`
 * the window and move the highlight to `to` (QM-WIN-10); or pass it on as
 * Claude Code's `resize` action (QM-NAV-11).
 */
export type PaneKey =
  | { do: 'pass' }
  | { do: 'leave' }
  | { do: 'stay' }
  | { do: 'close' }
  | { do: 'step'; action: RingStep; to: string }
  | { do: 'focus'; to: string }
  | { do: 'clear' }
  | { do: 'show'; index: number }
  | { do: 'reveal' }
  | { do: 'hide' }
  | { do: 'back'; index: number; writes: ReturnType<typeof backWrites> }
  | { do: 'roll'; start: number; to: string }
  | { do: 'jump'; start: number; to: string }
  | { do: 'resize'; action: ResizeAction }

/**
 * What the mod holds in memory to decide a key at once (QM-NAV-10): its own
 * record of the selected index, the filter, the highlight (QM-FLT-9) and the
 * window start (QM-WIN-17), and the questions, the matching questions
 * (conversation order; every question while the filter is empty) and the
 * seat (QM-NAV-11/12, none before the first) of the last drawing.
 */
export type Held = {
  selected: number
  filter: string
  ring: Ring
  start: number
  questions: string[]
  shown: number[]
  seat?: Seat
  /** Whether the last drawing's list was, or would have been, the split view (QM-SPLIT-1/12). */
  split?: boolean
  /** The reveal flag: the person has pressed Enter on a row since the open or entry, or come Back (QM-SPLIT-14); unset counts as not. */
  revealed?: boolean
}

/** Where the last drawing was seated, its body width (QM-NAV-11/12) and body rows (QM-SPLIT-2). */
export type Seat = { surface: string; placement: string; bodyColumns: number; bodyRows?: number }

/** Claude Code's actions for widening and narrowing a docked pane (§4). */
export type ResizeAction = 'pane:grow' | 'pane:shrink'

/** Claude Code widens or narrows the dock by this many columns a press (§4). */
export const RESIZE_STEP = 4

/** The narrowest body width the mod's own `}` leaves (QM-NAV-12). */
export const RESIZE_FLOOR = 48

/** Docked: the terminal's `dock` seat; inline, another surface or no drawing yet is not (§2). */
export function isDocked(seat: Seat | undefined): boolean {
  return seat !== undefined && seat.surface === 'terminal' && seat.placement === 'dock'
}

/**
 * Whether the list is drawn as the split view (QM-SPLIT-1): docked on the
 * terminal, with questions, the body rows known and at least SPLIT_MIN answer rows.
 */
export function isSplit(seat: Seat | undefined, total: number, n: number, noteRows: number, hintRows: number): boolean {
  if (!isDocked(seat) || seat!.bodyRows === undefined || total === 0) return false
  return splitAnswerRows(seat!.bodyRows, total, n, noteRows, hintRows) >= SPLIT_MIN
}

/** The questions the list shows in the split view, in conversation order: the recent window's, or the match window's (QM-SPLIT-5/6). */
function splitRows(held: Held, n: number): number[] {
  return held.filter === '' ? windowRows(held.questions.length, held.start, n) : matchWindowRows(held.shown, held.start, n)
}

/**
 * The question whose answer the split view shows (QM-SPLIT-4): the
 * highlighted row's when it is shown and the reveal flag is set; otherwise
 * undefined (no answer, the preview hint).
 */
export function shownAnswer(held: Held, n: number): number | undefined {
  if (held.revealed !== true || held.ring.inFilter) return undefined
  return splitRows(held, n).find(i => questionKey(i) === held.ring.at)
}

/** The reveal flag after a drawing (QM-SPLIT-14 a): cleared while the pane does not hold the keyboard. */
export function revealedWhenDrawn(revealed: boolean, isFocused: boolean | undefined): boolean {
  return isFocused === false ? false : revealed
}

/** The preview hint's forms, longest first (QM-SPLIT-15). */
export const PREVIEW_FORMS = ['Enter to preview an answer', 'Enter preview'] as const

/** The preview hint at content width `columns`: the first form that fits in W − 2, after the "> " gutter, else the short one (QM-SPLIT-15). */
export function previewHint(columns: number): string {
  return PREVIEW_FORMS.find(form => [...form].length <= columns - GUTTER) ?? PREVIEW_FORMS[PREVIEW_FORMS.length - 1]!
}

/** The key that hides the split view's answer (QM-SPLIT-16). */
const HIDE_KEY = 'h'

/** The hide hint's forms, longest first (QM-SPLIT-17). */
export const HIDE_FORMS = [`${HIDE_KEY} hide`, HIDE_KEY] as const

/**
 * The hide hint on the blank row at content width `columns` (QM-SPLIT-17):
 * the spaces before it, the key and the word after it, so the line ends at
 * W; "h hide" while it fits, else "h" alone.
 */
export function hideHint(columns: number): { pad: number; key: 'h'; label: string } {
  const form = HIDE_FORMS.find(f => f.length <= columns) ?? HIDE_KEY
  return { pad: Math.max(0, columns - form.length), key: HIDE_KEY, label: form.slice(HIDE_KEY.length) }
}

/** The greeting's emoji, in order: the tree, the star, Santa, the gift; one code point each, no variation selector (QM-SPLIT-18). */
export const GREETING_EMOJI = ['\u{1F384}', '\u{1F31F}', '\u{1F385}', '\u{1F381}'] as const

/** The greeting's words, drawn dimmed between the emoji pairs (QM-SPLIT-18). */
export const GREETING_WORDS = 'Merry Christmas'

/** The columns a text takes when each code point past U+FFFF (the greeting's emoji) is 2 cells and any other 1 (QM-SPLIT-18). */
export function greetingCells(text: string): number {
  let cells = 0
  for (const ch of text) cells += ch.codePointAt(0)! > 0xffff ? 2 : 1
  return cells
}

/** The greeting's parts: the 2-column indent of the answer gutter, the first pair, the 2-space gap, the words, the second pair (QM-SPLIT-18). */
export type GreetingLine = { indent: string; before: string; gap: string; words: string; after: string }

const GREETING: GreetingLine = {
  indent: ' '.repeat(GUTTER),
  before: `${GREETING_EMOJI[0]} ${GREETING_EMOJI[1]}`,
  gap: '  ',
  words: GREETING_WORDS,
  after: `${GREETING_EMOJI[2]} ${GREETING_EMOJI[3]}`,
}

/** The greeting's width with its indent: 2 + 29 = 31 columns (QM-SPLIT-18). */
export const GREETING_COLUMNS = greetingCells(Object.values(GREETING).join('') + GREETING.gap)

/** The greeting at content width `columns`, or undefined where it does not fit: it is never cut (QM-SPLIT-18). */
export function greetingLine(columns: number): GreetingLine | undefined {
  return columns >= GREETING_COLUMNS ? { ...GREETING } : undefined
}

/** December 1 to 26, both included, by the local month and day (QM-SPLIT-18). */
export function inGreetingSeason(at: Date): boolean {
  return at.getMonth() === 11 && at.getDate() >= 1 && at.getDate() <= 26
}

/** The greeting a drawing with no answer shown holds: none once spent, with no clock reading, out of season or too narrow (QM-SPLIT-18). */
export function greetingFor(columns: number, spent: boolean, now: Date | undefined): GreetingLine | undefined {
  if (spent || now === undefined || !inGreetingSeason(now)) return undefined
  return greetingLine(columns)
}

/** Whether the greeting is spent after a key in the pane: the reveal, a question shown, Esc passed on and Alt+E close spend it (QM-SPLIT-18 a/b). */
export function greetingAfterKey(spent: boolean, action: PaneKey): boolean {
  return spent || ['reveal', 'show', 'leave', 'close'].includes(action.do)
}

/** Whether the greeting is spent after a drawing: one without the keyboard, or of the detail view, spends it (QM-SPLIT-18 a). */
export function greetingAfterDrawing(spent: boolean, drawing: { isFocused?: boolean; detail: boolean }): boolean {
  return spent || drawing.isFocused === false || drawing.detail
}

/**
 * `h` in the pane (QM-SPLIT-16): Alt/Ctrl/Meta pass it on; in the filter
 * field it is typed; on a split row whose answer shows it hides the answer;
 * anywhere else it is taken with no effect, so it never reaches the prompt.
 */
export function hideKeyAction(
  key: { key: string; ctrl?: boolean; meta?: boolean },
  held: Held,
  n: number,
): Extract<PaneKey, { do: 'pass' | 'stay' | 'hide' }> | undefined {
  if (key.key !== HIDE_KEY) return undefined
  if (key.ctrl || key.meta) return { do: 'pass' }
  const total = held.questions.length
  const list = !(held.selected >= 0 && held.selected < total)
  if (list && total > 0 && (held.ring.inFilter || held.ring.at === FILTER)) return { do: 'pass' }
  return list && held.split === true && shownAnswer(held, n) !== undefined ? { do: 'hide' } : { do: 'stay' }
}

/**
 * Whether a key moved the split view's shown answer to another question's,
 * so the answer area is scrolled to its start (QM-SPLIT-7): only from the
 * split list to the split list.
 */
export function answerScrolls(before: Held, after: Held, n: number): boolean {
  if (!before.split || before.selected >= 0 || after.selected >= 0) return false
  return shownAnswer(before, n) !== shownAnswer(after, n)
}

/** Where Back scrolls the pane (QM-DET-7): the split view's answer area to its start, else the question's row into view. */
export function backScroll(split: boolean, writes: { reveal: string }): 'start' | { key: string } {
  return split ? 'start' : { key: writes.reveal }
}

/**
 * Whether the mod refuses a scroll (QM-SPLIT-10): the person's wheel over the
 * split view above its answer area, that is pointer rows 0 to K + 3 (the top
 * edge, the filter line, the divider, the list block of K, the split divider).
 */
export function wheelRefused(
  e: { origin: { kind: string }; pointer?: { row: number } },
  held: Held,
  n: number,
): boolean {
  if (!held.split || held.selected >= 0 || e.origin.kind !== 'person' || e.pointer === undefined) return false
  return e.pointer.row < Math.min(n, held.questions.length) + 2 + 4
}

/**
 * What a switch into (`toSplit`) or out of the split view needs while the
 * filter is not empty (QM-SPLIT-11): the match window start that holds the
 * highlighted question, and a highlight move when its place in the ring
 * changes; undefined when nothing is needed.
 */
export function splitSwitch(toSplit: boolean, held: Held, n: number): { start?: number; focus?: string } | undefined {
  if (held.filter === '' || held.ring.inFilter || held.ring.at === '' || held.ring.at === FILTER) return undefined
  const m = held.shown.length
  const from = windowStart(held.start, m, n)
  const at = held.shown.findIndex(i => questionKey(i) === held.ring.at)
  if (!toSplit) {
    if (held.ring.at === NEWER || held.ring.at === OLDER) {
      // The match window's top row, the newest match it showed (QM-SPLIT-11).
      const to = splitRows(held, n).at(-1)
      return to === undefined ? undefined : { focus: questionKey(to) }
    }
    if (at < 0 || from === 0) return undefined
    return matchWindowRows(held.shown, from, n).includes(held.shown[at]!) ? { focus: held.ring.at } : undefined
  }
  if (at < 0) return undefined
  const to = backStart(at, m, from, n)
  const out: { start?: number; focus?: string } = {}
  if (to !== held.start) out.start = to
  if (to !== 0) out.focus = held.ring.at
  return out.start === undefined && out.focus === undefined ? undefined : out
}

/**
 * `{` and `}` (QM-NAV-11/12): undefined for any other key. With Ctrl or Meta,
 * or in the filter field (the record counts only in the list view with
 * questions, where the field is drawn), passed on, so typed. Docked, `{` is
 * `pane:grow` and `}` is `pane:shrink` while the body width held is at least
 * the floor plus one step; otherwise, and whenever not docked, taken (`stay`).
 */
export function resizeKeyAction(
  key: { key: string; ctrl?: boolean; meta?: boolean },
  held: Held,
): Extract<PaneKey, { do: 'pass' | 'stay' | 'resize' }> | undefined {
  if (key.key !== '{' && key.key !== '}') return undefined
  if (key.ctrl || key.meta) return { do: 'pass' }
  const total = held.questions.length
  const list = !(held.selected >= 0 && held.selected < total)
  if (list && total > 0 && (held.ring.inFilter || held.ring.at === FILTER)) return { do: 'pass' }
  if (!isDocked(held.seat)) return { do: 'stay' }
  if (key.key === '{') return { do: 'resize', action: 'pane:grow' }
  return held.seat!.bodyColumns >= RESIZE_FLOOR + RESIZE_STEP ? { do: 'resize', action: 'pane:shrink' } : { do: 'stay' }
}

/**
 * ↑/↓ in the newest-first list (QM-NAV-6..8). Claude Code binds them to
 * `pane:scrollUp/Down`, which only scroll the rows from a row and wrap the
 * ring from the field (SPEC §4), so a plain ↑/↓ in the list is never passed
 * on unchanged: it is one ring step to the place above or below (the field
 * sits above the top row), taken and `stay` at the ends, or, with the record
 * on no element or on a row not shown, a move the mod makes itself.
 */
export function listArrowMove(
  key: { key: string; ctrl?: boolean; shift?: boolean; meta?: boolean },
  selected: number,
  ring: Ring,
  shown: number[],
): Extract<PaneKey, { do: 'pass' | 'stay' | 'step' | 'focus' }> {
  const action = listArrowAction(key, selected)
  if (action === undefined) return { do: 'pass' }
  const end = fieldArrowTarget(key, selected, ring, shown)
  if (end === 'stay') return { do: 'stay' }
  // Screen order, which is Claude Code's ring order: the field, then the rows newest to oldest.
  const order = [FILTER, ...[...shown].reverse().map(questionKey)]
  const at = ring.inFilter ? 0 : order.indexOf(ring.at)
  if (at === -1) return { do: 'focus', to: end! }
  return { do: 'step', action, to: end ?? order[at + (action === 'abovePrompt:next' ? 1 : -1)]! }
}

const NEWER = 'newer'
const OLDER = 'older'

/** The recent window as the key logic sees it: the number of questions, the start and N (QM-WIN-2). */
export type Win = { total: number; start: number; n: number }

/**
 * ↑/↓ in the recent window (QM-NAV-6..8, QM-WIN-7..9). Claude Code's ring is
 * the field, the rows newest to oldest, the older edge row, then the newer
 * one: inside it a key is one ring step; on the bottom row ↓ rolls one older
 * and on the top row ↑ one newer, taken with no move asked, as Claude Code
 * keeps the highlight at its place (SPEC §4); at the oldest ↓ stays and at
 * the latest ↑ steps into the field; on the newer edge row the mod moves the
 * highlight itself; on the older one ↑ steps to the bottom row and ↓ stays.
 */
export function windowArrowMove(
  key: { key: string; ctrl?: boolean; shift?: boolean; meta?: boolean },
  selected: number,
  ring: Ring,
  win: Win,
): Extract<PaneKey, { do: 'pass' | 'stay' | 'step' | 'focus' | 'roll' }> {
  const action = listArrowAction(key, selected)
  if (action === undefined) return { do: 'pass' }
  const start = windowStart(win.start, win.total, win.n)
  const rows = windowRows(win.total, start, win.n)
  const down = action === 'abovePrompt:next'
  const top = rows.length > 0 ? questionKey(rows.at(-1)!) : undefined
  const bottom = rows.length > 0 ? questionKey(rows[0]!) : undefined
  if (ring.inFilter) return down && top !== undefined ? { do: 'step', action, to: top } : { do: 'stay' }
  if (ring.at === NEWER) return { do: 'focus', to: down ? (top ?? FILTER) : FILTER }
  if (ring.at === OLDER) return down || bottom === undefined ? { do: 'stay' } : { do: 'step', action, to: bottom }
  const order = [FILTER, ...[...rows].reverse().map(questionKey)]
  const at = order.indexOf(ring.at)
  // On no element (back by ctrl+x tab, or Claude Code's close mark), or on a question outside the window.
  if (at <= 0) return { do: 'focus', to: down ? (top ?? FILTER) : FILTER }
  if (down && ring.at === bottom) {
    return start < Math.max(0, win.total - win.n) ? { do: 'roll', start: start + 1, to: questionKey(rows[0]! - 1) } : { do: 'stay' }
  }
  if (!down && ring.at === top) {
    return start > 0 ? { do: 'roll', start: start - 1, to: questionKey(rows.at(-1)! + 1) } : { do: 'step', action, to: FILTER }
  }
  return { do: 'step', action, to: order[at + (down ? 1 : -1)]! }
}

/**
 * `[`/Home and `]`/End (QM-WIN-10/11): in the detail view `[` and `]` show
 * the newest and the oldest question; in the list, unless the record is on
 * the filter field (where they are typed), they jump the window to the
 * latest or the oldest with the highlight on its newest or oldest row, or,
 * with a filter, highlight the first or last shown row.
 */
export function jumpKeyAction(
  key: { key: string; ctrl?: boolean; meta?: boolean },
  held: Held,
  n: number,
): Extract<PaneKey, { do: 'pass' | 'stay' | 'show' | 'jump' | 'focus' }> {
  const latest = key.key === '[' || key.key === 'home'
  if (key.ctrl || key.meta || !(latest || key.key === ']' || key.key === 'end')) return { do: 'pass' }
  const total = held.questions.length
  if (held.selected >= 0 && held.selected < total) {
    if (key.key === 'home' || key.key === 'end') return { do: 'pass' }
    const to = latest ? total - 1 : 0
    return to === held.selected ? { do: 'stay' } : { do: 'show', index: to }
  }
  if (held.ring.inFilter || held.ring.at === FILTER) return { do: 'pass' }
  if (held.filter === '') {
    if (total === 0) return { do: 'pass' }
    return latest
      ? { do: 'jump', start: 0, to: questionKey(total - 1) }
      : { do: 'jump', start: Math.max(0, total - n), to: questionKey(0) }
  }
  if (held.shown.length === 0) return { do: 'pass' }
  if (held.split) {
    // The match window jumps to the newest or the oldest match (QM-SPLIT-6, QM-WIN-10).
    return latest
      ? { do: 'jump', start: 0, to: questionKey(held.shown.at(-1)!) }
      : { do: 'jump', start: Math.max(0, held.shown.length - n), to: questionKey(held.shown[0]!) }
  }
  return { do: 'focus', to: questionKey(latest ? held.shown.at(-1)! : held.shown[0]!) }
}

/**
 * ↑/↓ in the split view's match window (QM-SPLIT-6): the recent window's
 * moves (`windowArrowMove`) over the matches, match k of `shown` standing in
 * for question k, and the keys it names mapped back.
 */
function matchArrowMove(
  key: { key: string; ctrl?: boolean; shift?: boolean; meta?: boolean },
  held: Held,
  n: number,
): Extract<PaneKey, { do: 'pass' | 'stay' | 'step' | 'focus' | 'roll' }> {
  const { shown, ring } = held
  const k = shown.findIndex(i => questionKey(i) === ring.at)
  const as = /^q\d+$/.test(ring.at) ? { ...ring, at: k >= 0 ? questionKey(k) : '' } : ring
  const move = windowArrowMove(key, held.selected, as, { total: shown.length, start: held.start, n })
  if (!('to' in move)) return move
  const real = /^q(\d+)$/.exec(move.to)
  return real === null ? move : { ...move, to: questionKey(shown[Number(real[1])]!) }
}

/**
 * Every key in the pane, decided from what the mod holds, with no read and
 * no wait (QM-NAV-10): Alt+E closes (QM-OPEN-6); `/` (QM-FLT-7/8), `{`/`}`
 * (QM-NAV-11/12), Enter (QM-FLT-19/10), Esc (QM-FLT-11/14), ↑/↓
 * (QM-NAV-6..8) and the detail view's b/p/n/←/→ (QM-DET-7..9, QM-NAV-1..5);
 * anything else is passed on.
 */
export function paneKeyAction(
  key: { key: string; ctrl?: boolean; meta?: boolean; shift?: boolean; action?: string },
  held: Held,
  fuzzy = false,
  n = 5,
): PaneKey {
  const { selected, ring } = held
  const windowed = held.filter === ''
  if (isPaneKey(key)) return { do: 'close' }
  if (key.key === '/') return filterKeyAction(key, selected, ring.inFilter) === 'focus' ? { do: 'focus', to: FILTER } : { do: 'pass' }
  if (['[', ']', 'home', 'end'].includes(key.key)) return jumpKeyAction(key, held, n)
  const resize = resizeKeyAction(key, held)
  if (resize !== undefined) return resize
  const hide = hideKeyAction(key, held, n)
  if (hide !== undefined) return hide
  if (key.key === 'return') {
    // In the split view Enter on a shown row is taken here: the first shows
    // its answer below, decided from the record's flag; once answers show, it opens the row (QM-SPLIT-8).
    const list = selected < 0 && !key.ctrl && !key.meta && !key.shift
    if (list && held.split && !ring.inFilter && splitRows(held, n).some(i => questionKey(i) === ring.at)) {
      return held.revealed === true ? { do: 'show', index: Number(ring.at.slice(1)) } : { do: 'reveal' }
    }
    if (fieldEnterAction(key, selected, ring) === 'pass') return { do: 'pass' }
    const to = enterTarget(held.shown)
    return to === undefined ? { do: 'stay' } : { do: 'show', index: to }
  }
  if (key.key === 'escape') return fieldEscapeAction(key, selected, ring, held.filter) === 'clear' ? { do: 'clear' } : { do: 'leave' }
  if (key.key === 'up' || key.key === 'down') {
    if (windowed) return windowArrowMove(key, selected, ring, { total: held.questions.length, start: held.start, n })
    return held.split ? matchArrowMove(key, held, n) : listArrowMove(key, selected, ring, held.shown)
  }
  if (!['b', 'p', 'n', 'left', 'right'].includes(key.key)) return { do: 'pass' }
  const action = detailKeyAction(key, selected, held.questions.length)
  if (action.do === 'back') {
    return { do: 'back', index: selected, writes: backWrites(selected, held.filter, held.questions, fuzzy, { start: held.start, n }) }
  }
  return action
}

/** The record for the highlight on `element` (undefined: one of Claude Code's own stops, or nothing). */
const ringOn = (element: string | undefined): Ring => ({ inFilter: isFilterRing(element), at: element ?? '' })

/** What the mod holds once it has decided `action`, before any move or write lands (QM-NAV-10). */
export function heldAfter(held: Held, action: PaneKey): Held {
  // The first Enter on a row and Back set the reveal flag; leaving the pane
  // clears it; a move leaves it as it is (QM-SPLIT-14).
  switch (action.do) {
    case 'step':
    case 'focus':
      return { ...held, ring: ringOn(action.to) }
    case 'roll':
    case 'jump':
      return { ...held, start: action.start, ring: ringOn(action.to) }
    case 'reveal':
      return { ...held, revealed: true }
    case 'hide':
      // h on a row whose answer shows: the preview hint again, the highlight kept (QM-SPLIT-14 a2, QM-SPLIT-16).
      return { ...held, revealed: false }
    case 'leave':
      return { ...held, ring: ringOn(undefined), revealed: false }
    case 'close':
      return { ...held, revealed: false }
    case 'clear':
      return { ...held, filter: '', start: 0 }
    case 'show':
      return { ...held, selected: action.index }
    case 'resize':
      // A } passed on narrows the pane by a step before the next drawing says so (QM-NAV-12).
      return action.action === 'pane:shrink' && held.seat !== undefined
        ? { ...held, seat: { ...held.seat, bodyColumns: held.seat.bodyColumns - RESIZE_STEP } }
        : held
    case 'back':
      return {
        ...held,
        selected: -1,
        filter: action.writes.filter ?? held.filter,
        start: action.writes.start ?? held.start,
        ring: ringOn(action.writes.focus),
        // The person chose and read this question: its answer shows below (QM-SPLIT-14 b).
        revealed: true,
      }
    default:
      return held
  }
}

/**
 * What the mod holds after Claude Code reports a highlight move onto
 * `element` (QM-FLT-9); the reveal flag is left as it is, whoever moved (QM-SPLIT-14 c).
 */
export function heldAfterMove(held: Held, element: string | undefined): Held {
  return { ...held, ring: ringOn(element) }
}

/** The filter to keep when Back returns to the list from question `index` (QM-FLT-12). */
export function filterAfterBack(text: string, questions: string[], index: number, fuzzy = false): string {
  return matchingIndexes(questions, text, fuzzy).includes(index) ? text : ''
}

/** One item of the detail view's hint: a key and what it does; `joined` keeps it on the line of the item before (QM-DET-4/14). */
export type HintItem = { key: string; label: string; joined?: true }

/** The detail view's hint, in order: "b back · ←/→ prev/next · [ latest · ] oldest · Esc prompt · Alt+E close" (QM-DET-4). */
export const DETAIL_HINT: HintItem[] = [
  { key: 'b', label: 'back' },
  { key: '←/→', label: 'prev/next' },
  { key: '[', label: 'latest' },
  { key: ']', label: 'oldest' },
  { key: 'Esc', label: 'prompt' },
  { key: 'Alt+E', label: 'close' },
]

/** The detail view's hint: docked, with the unit "{ wider · } narrower" after "] oldest" (QM-DET-4/14, QM-NAV-11). */
export function detailHint(docked: boolean): HintItem[] {
  if (!docked) return DETAIL_HINT
  const at = DETAIL_HINT.findIndex(item => item.key === ']') + 1
  return [...DETAIL_HINT.slice(0, at), { key: '{', label: 'wider' }, { key: '}', label: 'narrower', joined: true }, ...DETAIL_HINT.slice(at)]
}

const SEPARATOR = ' · '

const itemWidth = (item: HintItem) => item.key.length + 1 + item.label.length

/** The position on the bottom bar: "<N> / <total>", N the 1-based question number (QM-DET-13). */
export function positionText(index: number, total: number): string {
  return `${index + 1} / ${total}`
}

/**
 * The bottom bar's lines (QM-DET-14): the hint's items placed greedily, a
 * new line whenever the next item, after " · ", would take a line past its
 * room (a line's first item is placed whatever its width); and the spaces
 * between the last line and the position, at least 2. Not docked, one group
 * with room R = columns − position − 2. Docked, three groups, each starting a
 * line, as the list's hint (QM-LIST-3): the items before "{ wider · }
 * narrower" in `columns`, that unit alone, and "Esc prompt · Alt+E close" in
 * R, so the bar keeps its height as the dock is resized.
 */
export function barLayout(columns: number, position: string, docked = false): { lines: HintItem[][]; gap: number } {
  const room = columns - position.length - 2
  // Units: an item, or items joined to the one before, placed whole ("{ wider · } narrower").
  const units: HintItem[][] = []
  for (const item of detailHint(docked)) {
    if (item.joined && units.length > 0) units.at(-1)!.push(item)
    else units.push([item])
  }
  // Docked: the unit is a group of its own, between the items before it and those after.
  const at = units.findIndex(unit => unit.some(item => item.joined))
  const groups = docked && at >= 0 ? [units.slice(0, at), [units[at]!], units.slice(at + 1)] : [units]
  const lines: HintItem[][] = []
  let used = 0
  groups.forEach((group, g) => {
    const width = g === groups.length - 1 ? room : columns
    let line: HintItem[] = []
    used = 0
    for (const unit of group) {
      const size = unit.reduce((sum, item, k) => sum + (k > 0 ? SEPARATOR.length : 0) + itemWidth(item), 0)
      if (line.length > 0 && used + SEPARATOR.length + size > width) {
        lines.push(line)
        line = []
        used = 0
      }
      used += (line.length > 0 ? SEPARATOR.length : 0) + size
      line.push(...unit)
    }
    lines.push(line)
  })
  return { lines, gap: Math.max(2, columns - used - position.length) }
}

/**
 * The question as drawn in the detail view (QM-DET-5, QM-DET-15): whitespace
 * collapsed, wrapped greedily to `columns` (a word wider than that broken into
 * pieces of `columns`), at most 2 lines; past that, the second line is cut to
 * `columns` − 1 with no trailing space and ends in "…".
 */
export function questionLines(question: string, columns: number): string[] {
  const width = Math.max(1, columns)
  const lines: string[] = []
  let line = ''
  for (let word of flatten(question).trim().split(' ')) {
    if (line !== '' && line.length + 1 + word.length > width) {
      lines.push(line)
      line = ''
    }
    while (word.length > width) {
      if (line !== '') lines.push(line)
      lines.push(word.slice(0, width))
      line = ''
      word = word.slice(width)
    }
    if (word !== '') line = line === '' ? word : `${line} ${word}`
  }
  if (line !== '') lines.push(line)
  if (lines.length <= 2) return lines
  let second = lines[1]!
  while (second.length > width - 1 || second.endsWith(' ')) second = second.slice(0, -1)
  return [lines[0]!, `${second}…`]
}

/** What a key in the pane does in the detail view (QM-DET-7..9, QM-NAV-1..5/8). */
export type DetailKey = { do: 'pass' } | { do: 'stay' } | { do: 'back' } | { do: 'show'; index: number }

/**
 * `b` goes back; `p`/← and `n`/→ show the previous and next question, and
 * at the first or last are taken and do nothing; everything else, any key
 * with Ctrl or Meta, and every key outside the detail view is passed on.
 */
export function detailKeyAction(
  key: { key: string; ctrl?: boolean; meta?: boolean },
  selected: number,
  count: number,
): DetailKey {
  if (key.ctrl || key.meta || selected < 0 || selected >= count) return { do: 'pass' }
  if (key.key === 'b') return { do: 'back' }
  const step = key.key === 'p' || key.key === 'left' ? -1 : key.key === 'n' || key.key === 'right' ? 1 : 0
  if (step === 0) return { do: 'pass' }
  const to = selected + step
  return to >= 0 && to < count ? { do: 'show', index: to } : { do: 'stay' }
}

/**
 * What Back from question `index` does, in order (QM-DET-7, QM-FLT-12): the
 * filter only when it must be cleared, the window start that holds the
 * question while the filter is then empty (given `win`, QM-WIN-12), the list
 * view, the question's row to highlight, then the same row to scroll into
 * view (it exists only once the list is drawn, which a highlight move waits
 * for and a scroll does not).
 */
export function backWrites(
  index: number,
  text: string,
  questions: string[],
  fuzzy = false,
  win?: { start: number; n: number },
): { filter?: string; selected: -1; focus: string; reveal: string; start?: number } {
  const kept = filterAfterBack(text, questions, index, fuzzy)
  const row = questionKey(index)
  const out: { filter?: string; selected: -1; focus: string; reveal: string; start?: number } =
    kept === text ? { selected: -1, focus: row, reveal: row } : { filter: kept, selected: -1, focus: row, reveal: row }
  // With the filter empty after Back, the window rolls to hold the question;
  // with it kept, the match window does, counted among the matches (QM-WIN-12).
  if (win !== undefined && kept === '') out.start = backStart(index, questions.length, win.start, win.n)
  else if (win !== undefined) {
    const matches = matchingIndexes(questions, kept, fuzzy)
    out.start = backStart(matches.indexOf(index), matches.length, win.start, win.n)
  }
  return out
}

/** The letter of the pane's key, Alt+E (Alt+E before 2026-12-17): one place for the prompt's matcher and both key decisions. */
export const PANE_KEY = 'e'

/** Alt+<PANE_KEY> (Meta, no Ctrl) opens and closes the pane (QM-OPEN-4/6/10). */
export function isPaneKey(key: { key: string; ctrl?: boolean; meta?: boolean }): boolean {
  return key.key === PANE_KEY && key.meta === true && key.ctrl !== true
}

/** Claude Code's ctrl+x tab action, which a person may bind Meta+E to in keybindings.json (QM-OPEN-11). */
export const FOCUS_ACTION = 'abovePrompt:focus'

/**
 * What a key pressed at the prompt does. Alt+E opens the pane (QM-OPEN-4),
 * except while the pane is shown and the prompt holds text: Claude Code
 * gives the pane the keyboard only over an empty prompt, so there an open
 * would change nothing and Alt+E closes the pane instead (QM-OPEN-10), or,
 * when the key carries `abovePrompt:focus` from the person's own binding,
 * goes on to that action, which moves the keyboard into the shown pane
 * (`enter`, QM-OPEN-11). The prompt's text is never touched (SPEC §4).
 */
export function promptKeyAction(
  key: { key: string; ctrl?: boolean; meta?: boolean; action?: string },
  at: { draft: string; shown: boolean },
): 'open' | 'close' | 'enter' | 'pass' {
  if (!isPaneKey(key)) return 'pass'
  if (!at.shown || at.draft === '') return 'open'
  return key.action === FOCUS_ACTION ? 'enter' : 'close'
}

// ---- The draft stash (SPEC §3.12, QM-STASH) ----

/** What the prompt box holds and where the cursor is in it (SPEC §2, Draft). */
export type Draft = { text: string; cursor: number }

/** The store key a session's draft is saved under (QM-STASH-12). */
export function draftKey(sessionId: string): string {
  return `draft:${sessionId}`
}

const IMAGE_CHIP = /\[Image #\d+\]/

/** Whether the draft holds an image chip, which is never stashed (QM-STASH-2 b, SPEC §4). */
export function hasImageChip(text: string): boolean {
  return IMAGE_CHIP.test(text)
}

/** Whether Claude Code's PromptHint drawing says the prompt is in shell mode (QM-STASH-2 a). */
export function isShellHint(props: { isShellMode?: boolean }): boolean {
  return props.isShellMode === true
}

/** Why a draft is not stashed (QM-STASH-2), in this order; undefined: it may be. */
export type StashRefusal = 'empty' | 'saved' | 'shell' | 'image'

/** Whether the prompt's text may be stashed (QM-STASH-1/2), from what the mod holds. */
export function stashRefusal(at: { text: string; shell: boolean; saved: boolean }): StashRefusal | undefined {
  if (at.text === '') return 'empty'
  if (at.saved) return 'saved'
  if (at.shell) return 'shell'
  if (hasImageChip(at.text)) return 'image'
  return undefined
}

/**
 * Alt+E at the prompt (QM-STASH-1, QM-OPEN-4/10/11): stash the text and open
 * the pane with the keyboard, whatever action the key carries; where the text
 * may not be stashed (QM-STASH-2), what `promptKeyAction` says.
 */
export function openKeyPlan(
  key: { key: string; ctrl?: boolean; meta?: boolean; action?: string },
  at: { text: string; shown: boolean; shell: boolean; saved: boolean },
): 'stash' | 'open' | 'close' | 'enter' | 'pass' {
  if (!isPaneKey(key)) return 'pass'
  if (stashRefusal(at) === undefined) return 'stash'
  return promptKeyAction(key, { draft: at.text, shown: at.shown })
}

/** Whether Alt+E puts a saved draft back before anything else: text in the prompt over one (QM-STASH-9). */
export function restoresFirst(at: { text: string; saved: boolean }): boolean {
  return at.saved && at.text !== ''
}

/** Whether the empty step held: the prompt handed back is empty (QM-STASH-1 b, QM-STASH-3). */
export function emptied(filled: PromptFilled): boolean {
  return filled.isFilled && filled.text === ''
}

/** The draft with what the prompt holds put in at its cursor, the cursor after it (QM-STASH-7). */
export function mergeAtCursor(draft: Draft, box: Draft): Draft {
  const at = draft.cursor
  return { text: draft.text.slice(0, at) + box.text + draft.text.slice(at), cursor: at + box.cursor }
}

/** A prompt edit's answer with the draft merged around it, its decorations moved with its text (QM-STASH-10). */
export function mergeEdit<R extends Draft & { decorations?: { start: number; end: number }[] }>(draft: Draft, edited: R): R {
  const merged = mergeAtCursor(draft, edited)
  const out: R = { ...edited, text: merged.text, cursor: merged.cursor }
  if (edited.decorations !== undefined) {
    out.decorations = edited.decorations.map(d => ({ ...d, start: d.start + draft.cursor, end: d.end + draft.cursor }))
  }
  return out
}

// Code points a terminal draws as nothing, which Claude Code's box drops from
// a fill (SPEC §4): zero-width space, marks and invisible operators, bidi
// controls, the BOM and the soft hyphen. Joiners (ZWJ, ZWNJ) are kept: they
// are drawn as part of the characters they join.
const HIDDEN = /[\u00AD\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g

/** Text as Claude Code's box counts it: without the code points a terminal draws as nothing, accents as NFC (QM-STASH-7/11). */
export function visible(text: string): string {
  return text.replace(HIDDEN, '').normalize('NFC')
}

/** A cursor `cursor` into `text`, counted as the box counts it (QM-STASH-7). */
export function boxCursor(text: string, cursor: number): number {
  return visible(text.slice(0, cursor)).length
}

/**
 * Whether the prompt holds the draft: its text before the cursor at the
 * start, its text after at the end, both sides as the box counts them
 * (QM-STASH-3/11).
 */
export function draftInBox(draft: Draft, box: Draft): boolean {
  const before = visible(draft.text.slice(0, draft.cursor))
  const after = visible(draft.text.slice(draft.cursor))
  const text = visible(box.text)
  return text.length >= before.length + after.length && text.startsWith(before) && text.endsWith(after)
}

/** After a put-back's fill: the draft is back once the prompt took it, on the fill's own answer (QM-STASH-8). */
export function afterFill(filled: PromptFilled): 'back' | 'keep' {
  return filled.isFilled ? 'back' : 'keep'
}

/** One put-back: fill the merged draft, its cursor as the box counts it; once back, only the delete is left (QM-STASH-7/8). */
export function putBackStep(stash: { draft: Draft; filled: boolean }, box: Draft): { do: 'fill'; text: string; cursor: number } | { do: 'delete' } {
  if (stash.filled) return { do: 'delete' }
  const merged = mergeAtCursor(stash.draft, box)
  return { do: 'fill', text: merged.text, cursor: boxCursor(merged.text, merged.cursor) }
}

/** A prompt edit: merged with the stashed draft only while one is held, not back and not in flight (QM-STASH-10/16). */
export function editPlan(stash: { filled: boolean; inFlight: boolean } | undefined): 'pass' | 'merge' {
  return stash === undefined || stash.filled || stash.inFlight ? 'pass' : 'merge'
}

/** After a swap of the conversation (`session.load`): look for the new session's draft unless skipped or one is held (QM-STASH-11). */
export function loadPlan(result: { id?: string; skip?: string }, stashed: boolean): 'look' | 'none' {
  return result.skip !== undefined || stashed ? 'none' : 'look'
}

/** What the store keeps for a stashed draft: its text, cursor and when it was saved (QM-STASH-1 a). */
export function savedDraft(draft: Draft, now: number): Draft & { savedAt: number } {
  return { text: draft.text, cursor: draft.cursor, savedAt: now }
}

/**
 * A value read from the store as a saved draft (QM-STASH-17): its `text` a
 * string; its cursor a whole number within the text, the nearest such, or
 * the text's end; undefined when it is not a draft.
 */
export function toDraft(value: unknown): Draft | undefined {
  if (typeof value !== 'object' || value === null || typeof (value as Draft).text !== 'string') return undefined
  const text = (value as Draft).text
  const cursor = (value as { cursor?: unknown }).cursor
  if (typeof cursor !== 'number' || !Number.isFinite(cursor)) return { text, cursor: text.length }
  return { text, cursor: Math.max(0, Math.min(text.length, Math.floor(cursor))) }
}

/** How long another session's saved draft is kept: 7 days, in milliseconds (QM-STASH-15). */
export const DRAFT_MAX_AGE = 604_800_000

/**
 * At a session start: the `draft:` entries to delete (another session's
 * saved more than 7 days ago, or not a draft at all) and the ones to give
 * the time now (another session's with no save time, or one saved in the
 * future, as after a clock set back: kept, never lost early) (QM-STASH-15/17).
 */
export function staleDrafts(entries: { key: string; value: unknown }[], current: string, now: number): { remove: string[]; stamp: string[] } {
  const remove: string[] = []
  const stamp: string[] = []
  for (const { key, value } of entries) {
    if (!key.startsWith('draft:')) continue
    if (toDraft(value) === undefined) {
      remove.push(key)
      continue
    }
    if (key === current) continue
    const savedAt = (value as { savedAt?: unknown }).savedAt
    if (typeof savedAt !== 'number' || !Number.isFinite(savedAt) || savedAt > now) stamp.push(key)
    else if (now - savedAt > DRAFT_MAX_AGE) remove.push(key)
  }
  return { remove, stamp }
}

/** What may put a stashed draft back (QM-STASH-4/6). */
export type RestoreEvent =
  | { kind: 'leave' | 'close' | 'closed' }
  | { kind: 'watch' | 'opened'; focused: boolean }

/** Whether `e` puts a stashed draft back: whenever the keyboard leaves the pane (QM-STASH-4/6). */
export function restoreOn(e: RestoreEvent): 'restore' | 'keep' {
  if (e.kind === 'watch' || e.kind === 'opened') return e.focused ? 'keep' : 'restore'
  return 'restore'
}

/**
 * At a session start: a saved draft the prompt already holds is back, never
 * filled again; otherwise it is kept while the pane holds the keyboard, else
 * put back (QM-STASH-11).
 */
export function startPlan(at: { stored: boolean; focused: boolean; inBox: boolean }): 'none' | 'back' | 'keep' | 'restore' {
  if (!at.stored) return 'none'
  if (at.inBox) return 'back'
  return at.focused ? 'keep' : 'restore'
}

/** Jobs run one at a time: one asked while another runs is dropped; a failure frees it (QM-STASH-7). */
export function oneAtATime(): { run: (job: () => Promise<unknown>) => Promise<void> } {
  let running = false
  return {
    async run(job) {
      if (running) return
      running = true
      try {
        await job()
      } catch {
        // refused or failed: the next ask runs it again
      } finally {
        running = false
      }
    },
  }
}

/** The draft note's forms, longest first (QM-STASH-13). */
export const DRAFT_NOTE_FORMS = ['Esc returns your draft', 'Esc: your draft'] as const

/** The draft note for content width `columns`, or undefined when none fits (QM-STASH-13). */
export function draftNote(columns: number): string | undefined {
  return DRAFT_NOTE_FORMS.find(form => form.length <= columns)
}

/** The list footer's note line: the draft note while a draft is stashed, else the note (QM-LIST-12/13, QM-STASH-13). */
export function noteLine(columns: number, stashed: boolean): string | undefined {
  return stashed ? draftNote(columns) : noteText(columns)
}

/**
 * ↑/↓ in the list: the focus move to ask Claude Code for, as Tab / Shift+Tab
 * would; undefined to pass the key on (QM-NAV-6/7/8).
 */
export function listArrowAction(
  key: { key: string; ctrl?: boolean; shift?: boolean; meta?: boolean },
  selected: number,
): 'abovePrompt:next' | 'abovePrompt:previous' | undefined {
  if (selected >= 0 || key.ctrl || key.meta || key.shift) return undefined
  if (key.key === 'down') return 'abovePrompt:next'
  if (key.key === 'up') return 'abovePrompt:previous'
  return undefined
}

/** The key of question `index`'s button in the list. */
export function questionKey(index: number): string {
  return `q${index}`
}

/**
 * What every open does with `count` questions (QM-OPEN-9): scroll the rows to
 * their start and highlight the newest question, the top row; nothing with none.
 */
export function openMoves(count: number): { scroll: 'start'; focus: string } | undefined {
  return count > 0 ? { scroll: 'start', focus: questionKey(count - 1) } : undefined
}

/**
 * The key of the newest matching question's button, the top row, or
 * undefined with none (QM-NAV-6/7). `matches` is in conversation order.
 */
export function newestMatchKey(matches: number[]): string | undefined {
  const newest = matches.at(-1)
  return newest === undefined ? undefined : questionKey(newest)
}

/**
 * The question Enter in the filter field opens: the newest match, the first
 * shown row, or undefined with none (QM-FLT-10). `matches` is in conversation order.
 */
export function enterTarget(matches: number[]): number | undefined {
  return matches.at(-1)
}

/** Whether the record has the highlight on the filter field: both its parts must say so (QM-FLT-9). */
const onField = (ring: Ring) => ring.inFilter && ring.at === FILTER

/**
 * What Enter in the pane does: taken to open the most recent match while the
 * record has the highlight on the filter field in the list view, so the field
 * never gets the Enter and Claude Code never empties it; else passed on, so a
 * highlighted question's button opens that question (QM-FLT-19, QM-LIST-7).
 * Enter on a field and on a button arrive alike (SPEC §4): the record is the
 * only signal, and both its parts must name the field.
 */
export function fieldEnterAction(
  key: { key: string; ctrl?: boolean; meta?: boolean; shift?: boolean },
  selected: number,
  ring: Ring,
): 'open' | 'pass' {
  if (key.key !== 'return' || key.ctrl || key.meta || key.shift || selected >= 0) return 'pass'
  return onField(ring) ? 'open' : 'pass'
}

/**
 * What Esc in the pane does: taken to clear the filter while the field holds
 * the keyboard in the list view and the filter is not empty, so the field
 * keeps the keyboard; else passed on, giving the keyboard back to the prompt
 * (QM-FLT-11, QM-FLT-14).
 */
export function fieldEscapeAction(
  key: { key: string; ctrl?: boolean; meta?: boolean; shift?: boolean },
  selected: number,
  ring: Ring,
  text: string,
): 'clear' | 'pass' {
  if (key.key !== 'escape' || key.ctrl || key.meta || key.shift || selected >= 0) return 'pass'
  return onField(ring) && text !== '' ? 'clear' : 'pass'
}

/**
 * The list's hint line: it names Esc clearing the filter while that is what
 * Esc does (QM-LIST-3, QM-FLT-11); otherwise, docked, it names `{`/`}` too (QM-NAV-11).
 */
export function listHint(text: string, ring: Ring, docked = false): string {
  if (text !== '' && onField(ring)) return CLEAR_HINT
  return docked ? DOCKED_HINT : LIST_HINT
}

const LIST_HINT = 'Enter opens · / filter · [ latest · ] oldest · Esc to prompt · Alt+E close'
const DOCKED_HINT = 'Enter opens · / filter · [ latest · ] oldest · { wider · } narrower · Esc to prompt · Alt+E close'
const CLEAR_HINT = 'Enter opens · Esc clears filter · Alt+E close'
const JUMP_UNIT = '[ latest · ] oldest'
const RESIZE_UNIT = '{ wider · } narrower'

/**
 * A hint's lines in `columns` (QM-LIST-3): one line if it fits; else its
 * items ("[ latest · ] oldest" and "{ wider · } narrower" one item each) in
 * groups, each starting a line: before "{ wider · } narrower" (or before "Esc
 * to prompt"), that unit alone, and from "Esc to prompt" on, each placed
 * greedily at its " · " breaks.
 */
export function hintLines(hint: string, columns: number): string[] {
  if (hint.length <= columns) return [hint]
  const items = hint
    .replace(JUMP_UNIT, '\u0000')
    .replace(RESIZE_UNIT, '\u0001')
    .split(SEPARATOR)
    .map(item => (item === '\u0000' ? JUMP_UNIT : item === '\u0001' ? RESIZE_UNIT : item))
  const groups: string[][] = [[]]
  for (const item of items) {
    if ((item === RESIZE_UNIT || item === 'Esc to prompt') && groups.at(-1)!.length > 0) groups.push([])
    groups.at(-1)!.push(item)
  }
  const out: string[] = []
  for (const group of groups) {
    let line = ''
    for (const item of group) {
      const next = line === '' ? item : `${line}${SEPARATOR}${item}`
      if (line !== '' && next.length > columns) {
        out.push(line)
        line = item
      } else line = next
    }
    out.push(line)
  }
  return out
}

/** The list's hint lines, padded with empty lines to the longer of its two hints, so the footer keeps its height (QM-LIST-3). */
export function listHintLines(text: string, ring: Ring, columns: number, docked = false): string[] {
  const lines = hintLines(listHint(text, ring, docked), columns)
  const height = Math.max(hintLines(docked ? DOCKED_HINT : LIST_HINT, columns).length, hintLines(CLEAR_HINT, columns).length)
  return [...lines, ...Array.from({ length: height - lines.length }, () => '')]
}

// What the mod holds in memory, so that a key is decided at once (QM-NAV-10):
// Claude Code lets a key go on to its own handling when a hook has not
// answered it in 50 ms, and reading a long conversation can take that long
// (SPEC §4). `mine` is the mod's own record (selected index, filter,
// highlight), read from session state once per load and from then on changed
// here first and written to session state after; `saved` is what session
// state holds of it. `drawn` is the questions and shown rows of the last drawing.
type Mine = Pick<Held, 'selected' | 'filter' | 'ring' | 'start'> & { revealed: boolean }
// The session usage, from the last `session.measure` or the read on open (QM-USE-1).
let usage: Usage | undefined
let mine: Mine | undefined
let saved: Mine | undefined
let drawn: Pick<Held, 'questions' | 'shown' | 'seat' | 'split'> = { questions: [], shown: [] }
// The conversation as last read, with the tick it was read at; `fresh` asks
// the next drawing to read it again (an open, a load, a session start)
// (QM-REF-3, QM-SPLIT-13). `lastShown`: the question whose answer the last
// split drawing showed (null: none, QM-SPLIT-4), to scroll the answer area to its start when it changes (QM-SPLIT-7).
type Convo = { tick: number; pairs: Pair[]; marks: number[] }
let convo: Convo | undefined
let fresh = true
let lastShown: number | null | undefined
// Whether the seasonal greeting is spent in this run of the mod: memory only,
// so a new process or a reload of the mod shows it once more (QM-SPLIT-18 c).
let greetingSpent = false

/** Whether a `session.load` swapped the conversation, so the mod drops what it holds (QM-REF-3): any load not skipped. */
export function loadResets(result: { id?: string; skip?: string }): boolean {
  return result.skip === undefined
}

/** The view after a swap of the conversation, reset as an open does (QM-REF-3, QM-OPEN-8): the highlight record kept. */
export function viewAfterSwap<T extends { selected: number; filter: string; start: number; revealed: boolean }>(view: T): T {
  return { ...view, selected: -1, filter: '', start: 0, revealed: false }
}

/** Runs a job without holding the hook that started it: not awaited, a failure ignored (QM-REF-3). */
export function inBackground(job: Promise<unknown>): void {
  void job.catch(() => undefined)
}

/** Whether a drawing reads the conversation again (QM-REF-3, QM-SPLIT-13): none held, a new tick, or `fresh`. */
export function needsRead(held: { tick: number } | undefined, tickNow: number, fresh: boolean): boolean {
  return held === undefined || held.tick !== tickNow || fresh
}

async function loadMine($: EngineInterface): Promise<Mine> {
  if (mine === undefined) {
    const loaded: Mine = {
      selected: await read($, selected),
      filter: await read($, filter),
      ring: { inFilter: await read($, inFilter), at: await read($, highlight) },
      start: await read($, windowAt),
      revealed: await read($, revealed),
    }
    mine ??= loaded
    saved ??= loaded
  }
  return mine
}

/** Change the record in memory now; it is written to session state after, in order. */
function set($: EngineInterface, changes: Partial<Mine>) {
  mine = { ...mine!, ...changes }
  void later(() => flush($))
}

// Moves, writes and scrolls run one after another, in the order the keys came.
let work: Promise<unknown> = Promise.resolve()
function later(job: () => Promise<unknown>): Promise<unknown> {
  work = work.then(job).catch(() => undefined)
  return work
}

/**
 * Write to session state what changed in the record, each value only when it
 * changes (QM-FLT-9); `all` writes every value, the view first (an open's reset, QM-OPEN-8).
 * Going to the list the filter and the window start are written before the
 * view, and going to a question the view before them, so the list is never
 * drawn with the wrong filter or window (QM-DET-7, QM-FLT-12/20, QM-WIN-12).
 */
async function flush($: EngineInterface, all = false) {
  const now = mine
  const was = saved
  if (now === undefined || was === undefined) return
  saved = now
  const view = async () => {
    if (all || now.selected !== was.selected) await update($, selected, () => now.selected)
  }
  if (all || now.selected >= 0) await view()
  if (all || now.filter !== was.filter) await update($, filter, () => now.filter)
  if (all || now.start !== was.start) await update($, windowAt, () => now.start)
  if (!all && now.selected < 0) await view()
  if (all || now.ring.inFilter !== was.ring.inFilter) await update($, inFilter, () => now.ring.inFilter)
  if (all || now.ring.at !== was.ring.at) await update($, highlight, () => now.ring.at)
  if (all || now.revealed !== was.revealed) await update($, revealed, () => now.revealed)
}

async function ringNow($: EngineInterface): Promise<Ring> {
  return { inFilter: await read($, inFilter), at: await read($, highlight) }
}

/**
 * Move the highlight to element `key`, best effort, recorded at once: a move
 * asked from an Input's handler does not reach the mod's own `ui.focus`
 * hook (SPEC §4), so the mod records its own moves (QM-FLT-9). If Claude
 * Code declines it and nothing has moved the record since, the record goes
 * back to where it was.
 */
async function focusOn($: EngineInterface, key: string) {
  const was = mine!.ring
  const want = ringOn(key)
  set($, { ring: want })
  const done = await $.ui.focus({ requestId: PANE, key }).catch(() => ({ deny: 'failed' }))
  if (done.deny !== undefined && mine!.ring === want) set($, { ring: was })
  await flush($)
}

/**
 * Back to the list, with question `index` highlighted and scrolled into view
 * (QM-DET-7): Claude Code keeps one scroll offset per pane, so the rows would
 * show where the answer was scrolled (SPEC §4). The record already holds the
 * writes (`heldAfter`); they are written first, then the highlight moves
 * (it waits for the row to be drawn, and Claude Code scrolls to it), then the
 * scroll makes sure. Both are best effort: if Claude Code declines either,
 * the list still shows.
 */
async function backToList($: EngineInterface, writes: ReturnType<typeof backWrites>, split = false) {
  await flush($)
  await focusOn($, writes.focus)
  // In the split view the rows sit in no scroll Box: the answer area goes to its start (QM-DET-7, QM-SPLIT-7).
  await $.ui.scroll({ in: PANE, to: backScroll(split, writes) }).catch(() => undefined)
}

/** Scroll the split view's answer area to its start (QM-SPLIT-7), best effort. */
async function answerToStart($: EngineInterface) {
  await $.ui.scroll({ in: PANE, to: 'start' }).catch(() => undefined)
}

/**
 * Show the question the record selects in the detail view, its answer area
 * scrolled to the start (QM-DET-17): Claude Code keeps one scroll offset per
 * pane, so the answer would open where the list or the last answer was
 * scrolled (SPEC §4). The scroll is best effort.
 */
async function showQuestion($: EngineInterface) {
  await flush($)
  await $.ui.scroll({ in: PANE, to: 'start' }).catch(() => undefined)
}

/** Hold a new session usage, and redraw the pane if what it shows changed (QM-USE-1/2). */
async function holdUsage($: EngineInterface, now: Usage | undefined) {
  const changed = usageChanged(usage, now)
  usage = now
  if (changed) await update($, tick, n => n + 1)
}

/** Read the session usage once, on open; a failed read keeps what is held (QM-USE-1). */
async function readUsage($: EngineInterface) {
  const found = await $.session.usage().catch(() => undefined)
  if (found === undefined || 'deny' in (found as object)) return
  await holdUsage($, fiveHour(found.rateLimits))
}

/**
 * Every open starts on the list view (QM-OPEN-8) with the recent window at
 * the latest (QM-WIN-13), scrolled to the start with the newest question,
 * the top row, highlighted (QM-OPEN-9). Scroll and
 * highlight are best effort: if Claude Code declines either, the list still opens.
 */
async function openOnList($: EngineInterface) {
  await loadMine($)
  // Every open reads the conversation afresh (QM-REF-3).
  fresh = true
  mine = { selected: -1, filter: '', ring: ringOn(undefined), start: 0, revealed: false }
  await later(async () => {
    await flush($, true)
    await $.ui.open({ id: PANE, title: TITLE, focus: true })
  })
  // The scroll and highlight are queued, not awaited: Alt+E's key hook
  // answers right after the open, whatever the session's length (QM-NAV-10).
  void later(async () => {
    const found = await $.session.messages()
    const moves = openMoves('deny' in found ? 0 : pairUp(found).length)
    if (moves === undefined) return
    await $.ui.scroll({ in: PANE, to: moves.scroll }).catch(() => undefined)
    await focusOn($, moves.focus)
  })
  // Queued, not awaited: Alt+E's key hook answers before it (QM-USE-1/2, QM-NAV-10).
  void later(() => readUsage($))
}

// The draft stash (QM-STASH): the stashed draft, held in memory as well as
// in the store (QM-STASH-5) under the key it was saved under, `filled` once
// it is back in the prompt (QM-STASH-7/8), `inFlight` while the mod's own
// fill has not answered (QM-STASH-16); whether the prompt is in shell mode,
// from the PromptHint's last drawing (QM-STASH-2 a); the key of a copy whose
// delete the store refused, tried again by the check (QM-STASH-8); the
// 150 ms check (QM-STASH-5). The session's key is read at each use (QM-STASH-12).
let stash: { key: string; draft: Draft; filled: boolean; inFlight: boolean } | undefined
let shell = false
let leftover: string | undefined
let watching: { cancel: () => void } | undefined

/**
 * Write to session state whether a draft is stashed, as it stands when the
 * write runs, so a write queued before a put-back never leaves it stale (QM-STASH-14).
 */
async function syncStashed($: EngineInterface) {
  await update($, stashed, () => stash !== undefined)
}

/** The current session's store key, read from the session id at each use, never held (QM-STASH-12). */
async function keyOfSession($: EngineInterface): Promise<string> {
  return draftKey(await $.session.id())
}

/** Start (or restart) the 150 ms check of Claude Code's panes while a draft is stashed (QM-STASH-5). */
function watch($: EngineInterface) {
  watching?.cancel()
  watching = $.clock.every(150, () => void check($, 'watch'))
}

/** End the 150 ms check once nothing is stashed and no delete is left (QM-STASH-5/8). */
function unwatch() {
  if (stash !== undefined || leftover !== undefined) return
  watching?.cancel()
  watching = undefined
}

/** Delete a saved copy; a refused delete is left for the check to try again (QM-STASH-8). */
async function dropCopy($: EngineInterface, key: string) {
  leftover = key
  const done = await $.store.delete(key).then(
    () => true,
    () => false,
  )
  if (done && leftover === key) leftover = undefined
}

/** The draft is back (QM-STASH-8): the stash ends at once, then the saved copy is deleted. */
async function back($: EngineInterface, held: NonNullable<typeof stash>) {
  held.filled = true
  if (stash === held) stash = undefined
  await syncStashed($)
  await dropCopy($, held.key)
  unwatch()
}

/** Put the draft back if the pane does not hold the keyboard (QM-STASH-4/5/6); try a refused delete again (QM-STASH-8). */
async function check($: EngineInterface, kind: 'watch' | 'opened') {
  if (leftover !== undefined) await dropCopy($, leftover)
  if (stash === undefined) {
    unwatch()
    return
  }
  const panes = await $.ui.panes().catch(() => undefined)
  if (panes === undefined) return
  const focused = panes.some(p => p.id === PANE && p.isFocused)
  if (restoreOn({ kind, focused }) === 'restore') await restore($)
}

/**
 * Put the stashed draft back (QM-STASH-7): read the prompt and fill it with
 * the draft merged at its cursor, in flight until the fill answers
 * (QM-STASH-16). The fill's own answer confirms it: the stash ends and the
 * saved copy is deleted (QM-STASH-8). A refused fill leaves it stashed for
 * the next ask. Once back it is never filled again.
 */
const putBacks = oneAtATime()
async function restore($: EngineInterface) {
  await putBacks.run(() => putBack($))
}

async function putBack($: EngineInterface) {
  const held = stash
  if (held === undefined) return
  const box = await $.prompt.read()
  const step = putBackStep(held, box)
  if (step.do === 'fill') {
    held.inFlight = true
    let filled: PromptFilled
    try {
      filled = await $.prompt.fill({ text: step.text, mode: 'replace', cursor: step.cursor })
    } finally {
      held.inFlight = false
    }
    if (afterFill(filled) === 'keep') return
  }
  await back($, held)
}

/**
 * Alt+E with text the mod may stash (QM-STASH-1): save it and wait for the
 * write, empty the prompt and check it, open the pane with the keyboard.
 * Only the open is awaited of the pane's work; the rest is queued (QM-NAV-10).
 * If the empty step is refused (QM-STASH-3), the text stays in the prompt and
 * Alt+E does what QM-OPEN-4/10/11 say: `fallback` is that action.
 */
async function stashAndOpen($: EngineInterface, box: Draft, at: { key: string; now: number }, fallback: () => Promise<unknown>) {
  const key = at.key
  const draft = { text: box.text, cursor: box.cursor }
  // The new copy is written over any left from before: no retry deletes it.
  if (leftover === key) leftover = undefined
  await $.store.set(key, savedDraft(draft, at.now))
  // In flight until the empty fill answers: an edit meanwhile passes through (QM-STASH-16).
  const held = { key, draft, filled: false, inFlight: true }
  stash = held
  let filled: PromptFilled
  try {
    filled = await $.prompt.fill({ text: '', mode: 'replace' })
  } finally {
    held.inFlight = false
  }
  if (!emptied(filled)) {
    const now = await $.prompt.read()
    if (draftInBox(draft, now)) {
      if (stash === held) stash = undefined
      await dropCopy($, key)
      if (leftover !== undefined) watch($)
      await fallback()
      return
    }
    watch($)
    void later(() => syncStashed($))
    void restore($)
    return
  }
  await openOnList($)
  watch($)
  void later(() => syncStashed($))
  void later(() => check($, 'opened'))
}

/**
 * At a session start (a new process, a resume, a hot reload): a draft saved
 * for this session is held as stashed, kept while the pane holds the
 * keyboard and put back otherwise (QM-STASH-11/12).
 */
async function resumeStash($: EngineInterface) {
  // A draft already held is put back by its own steps.
  if (stash !== undefined) return
  const key = await keyOfSession($)
  const saved = toDraft(await $.store.get(key))
  if (saved === undefined) return
  const [panes, box] = await Promise.all([$.ui.panes().catch(() => []), $.prompt.read()])
  const plan = startPlan({ stored: true, focused: panes.some(p => p.id === PANE && p.isFocused), inBox: draftInBox(saved, box) })
  if (plan === 'back') {
    // Already in the prompt: never filled a second time (QM-STASH-8/11).
    await dropCopy($, key)
    if (leftover !== undefined) watch($)
    return
  }
  stash = { key, draft: saved, filled: false, inFlight: false }
  await syncStashed($)
  watch($)
  if (plan === 'restore') await restore($)
}

/**
 * At a session start: delete other sessions' drafts saved more than 7 days
 * ago and entries under `draft:` that are not drafts; give a draft with no
 * save time the time now (QM-STASH-15/17).
 */
async function pruneDrafts($: EngineInterface) {
  const current = await keyOfSession($)
  const keys = (await $.store.keys()).filter(key => key.startsWith('draft:'))
  const entries = await Promise.all(keys.map(async key => ({ key, value: await $.store.get(key) })))
  const now = await $.clock.now()
  const plan = staleDrafts(entries, current, now)
  for (const key of plan.remove) await $.store.delete(key).catch(() => undefined)
  for (const key of plan.stamp) {
    const value = entries.find(entry => entry.key === key)!.value as object
    await $.store.set(key, { ...value, savedAt: now }).catch(() => undefined)
  }
}

/**
 * After a swap of the conversation (QM-REF-3): drop the held conversation,
 * reset the view as an open does, write it and redraw, so a shown pane lists
 * the new session's prompts.
 */
async function afterSwap($: EngineInterface) {
  convo = undefined
  fresh = true
  lastShown = undefined
  await loadMine($)
  mine = viewAfterSwap(mine!)
  await later(() => flush($, true))
  await update($, tick, n => n + 1)
}

export const register: Register = (on, options) => {
  // The fuzzy filter setting (QM-FLT-16): fixed for this load; a change in
  // /config reloads the mod and register runs again with the new value.
  const fuzzy = options.fuzzyFilter === true
  // The recent window's size (QM-WIN-1), fixed for this load like the fuzzy setting.
  const n = windowSize(options.recentCount)
  // A load reads the conversation afresh (QM-REF-3).
  convo = undefined
  fresh = true
  lastShown = undefined

  on('session.start', async ($, e, next) => {
    // A new session's conversation is read afresh (QM-REF-3).
    convo = undefined
    await $.command.register({
      name: 'eddie',
      description: "Browse your prompts and Claude's answers this session",
    })
    const done = await next(e)
    // A draft saved for this session comes back, or stays stashed while the
    // pane holds the keyboard (a hot reload while browsing) (QM-STASH-11).
    await resumeStash($).catch(() => undefined)
    // Other sessions' drafts older than 7 days go (QM-STASH-15).
    await pruneDrafts($).catch(() => undefined)
    return done
  })

  // A swap of the conversation in this process (/resume, /clear, /branch)
  // changes the session id with no session start: the new session's draft,
  // if any, comes back as at a start (QM-STASH-11/12). Observe only.
  on('session.load', async ($, e, next) => {
    const done = await next(e)
    if (loadPlan(done, stash !== undefined) === 'look') inBackground(resumeStash($))
    // The new session's conversation is read afresh and a shown pane redrawn
    // from it, the view reset as at an open (QM-REF-3, QM-OPEN-8); not
    // awaited, so a stalled move in the work queue never holds the swap.
    if (loadResets(done)) inBackground(afterSwap($))
    return done
  })

  on('command.run', { command: 'eddie' }, async $ => {
    await openOnList($)
    // No text: the pane is the command's only output, so nothing is written to the transcript (QM-OPEN-3, QM-GEN-1).
    return {}
  })

  // Alt+E (Option+E on macOS) at the prompt opens the pane with the keyboard:
  // with text, it stashes the text first, so the pane gets the keyboard in one
  // press, whatever action the key carries (QM-STASH-1). Text it may not stash
  // (QM-STASH-2) stays in the prompt: the pane opens without the keyboard
  // (QM-OPEN-4), Alt+E closes it while it is shown (QM-OPEN-10), or, with
  // Meta+E bound to `abovePrompt:focus`, the key goes on to that action, which
  // moves the keyboard into the pane (QM-OPEN-11). Decided from the reads
  // and what the mod holds; the open is called before the key is answered, so
  // it counts as the person's own (SPEC §4); the rest is queued (QM-NAV-10).
  // The matcher names `meta`, so plain letters typed at the prompt never reach the hook.
  on('ui.key', { component: 'Prompt', key: PANE_KEY, meta: true }, async ($, e, next) => {
    if (!isPaneKey(e)) return next(e)
    // Read side by side, so the key costs one round trip: the session id gives
    // the store key at this use (QM-STASH-12).
    let [box, panes, sid] = await Promise.all([$.prompt.read(), $.ui.panes().catch(() => []), $.session.id()])
    const shown = panes.some(p => p.id === PANE && p.isShown)
    if (restoresFirst({ text: box.text, saved: stash !== undefined })) {
      // A draft already saved is put back first, never written over (QM-STASH-9).
      await restore($)
      box = await $.prompt.read()
    }
    const action = openKeyPlan(e, { text: box.text, shown, shell, saved: stash !== undefined })
    const fallback = async () => {
      const then = promptKeyAction(e, { draft: box.text, shown })
      if (then === 'close') void later(() => $.ui.close({ id: PANE }))
      if (then === 'open') await openOnList($)
    }
    if (action === 'pass' || action === 'enter') return next(e)
    if (action === 'stash') {
      // The save time from the runtime's own clock, which `$.clock.now()` equals (SPEC §4), with no round trip (QM-STASH-1 a).
      await stashAndOpen($, box, { key: draftKey(sid), now: Date.now() }, fallback)
      return {}
    }
    if (action === 'close') {
      void later(() => $.ui.close({ id: PANE }))
      return {}
    }
    await openOnList($)
    return {}
  })

  // Inside the pane: every key is decided at once from what the mod holds,
  // and answered before anything is awaited; what the key causes follows, in
  // order (QM-NAV-10). ↑/↓ in the list go on as one ring step (QM-NAV-6..8),
  // or roll the recent window, taken with no move (QM-WIN-7/8, `default`).
  on('ui.key', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    const now: Held = { ...(mine ?? (await loadMine($))), ...drawn }
    const action = paneKeyAction(e, now, fuzzy, n)
    const after = heldAfter(now, action)
    greetingSpent = greetingAfterKey(greetingSpent, action) // QM-SPLIT-18 a
    if (action.do === 'resize') {
      // The width this } leaves, held until the next drawing reports it (QM-NAV-12).
      drawn = { ...drawn, seat: after.seat }
      return next({ ...e, action: action.action })
    }
    if (after !== now) {
      set($, { selected: after.selected, filter: after.filter, ring: after.ring, start: after.start, revealed: after.revealed === true })
    }
    // A key that changes the split view's shown answer scrolls it to its start, after the key is answered (QM-SPLIT-7).
    if (answerScrolls(now, after, n)) void later(() => answerToStart($))
    switch (action.do) {
      case 'pass':
        return next(e)
      case 'leave': {
        // Esc gives the keyboard to the prompt: a stashed draft goes back (QM-STASH-6).
        const done = await next(e)
        if (stash !== undefined) void restore($)
        return done
      }
      case 'step':
        return next({ ...e, action: action.action })
      case 'close':
        void later(async () => {
          await $.ui.close({ id: PANE })
          if (stash !== undefined) await restore($)
        })
        return {}
      case 'focus':
      case 'jump':
        void later(() => focusOn($, action.to))
        return {}
      case 'show':
        void later(() => showQuestion($))
        return {}
      case 'back':
        void later(() => backToList($, action.writes, now.split === true))
        return {}
      case 'reveal':
      case 'hide':
        // The first Enter on a split row, or h on one whose answer shows: taken;
        // the flag, written above, shows or hides its answer below (QM-SPLIT-8/16).
        return {}
      default:
        return {}
    }
  })

  // Track where the highlight is: on the filter field, and on which element
  // (QM-FLT-9). The mod's own moves are recorded by `focusOn`.
  on('ui.focus', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    const done = await next(e)
    if (done.deny === undefined && e.origin.kind !== 'plugin') {
      const held = await loadMine($)
      const moved = heldAfterMove({ ...held, ...drawn }, e.element)
      set($, { ring: moved.ring })
    }
    return done
  })

  // The wheel over the split view's list moves nothing; every other scroll
  // goes on, so the wheel over the answer and the page keys scroll it (QM-SPLIT-10).
  on('ui.scroll', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    if (mine !== undefined && wheelRefused(e, { ...mine, ...drawn }, n)) return {}
    return next(e)
  })

  // Any close of the pane puts a stashed draft back (QM-STASH-6).
  on('ui.close', { id: PANE }, async ($, e, next) => {
    // Any close spends the seasonal greeting (QM-SPLIT-18 a).
    greetingSpent = true
    const done = await next(e)
    if (stash !== undefined) void restore($)
    return done
  })

  // Typing or pasting that reaches the prompt while a draft is stashed is
  // merged at the draft's cursor; with nothing stashed the edit passes
  // through, calling nothing on `$` (QM-STASH-10), and so does every edit
  // while the mod's own fill is in flight (QM-STASH-16).
  on('prompt.edit', async ($, e, next) => {
    const held = stash
    if (editPlan(held) === 'pass') return next(e)
    const done = await next(e)
    if (held === undefined || stash !== held || editPlan(held) === 'pass') return done
    // Merged: the draft is back on the mod's own answer; the stash ends and the copy goes (QM-STASH-8).
    held.filled = true
    void back($, held).catch(() => undefined)
    return mergeEdit(held.draft, done)
  })

  // Shell mode (after `!`) is only told by the PromptHint's drawing: held for
  // Alt+E, the drawing passed through unchanged (QM-STASH-2 a).
  on('ui.render', { component: 'PromptHint' }, async ($, e, next) => {
    shell = isShellHint(e.props)
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    if (e.agentId === undefined) await update($, tick, n => n + 1)
    return done
  })

  // The session usage, observed only: the event goes on unchanged and its
  // result comes back as it was (QM-USE-1/2).
  on('session.measure', async ($, e, next) => {
    const done = await next(e)
    await holdUsage($, fiveHour(e.rateLimits))
    return done
  })

  // /compact raises no turn.complete: redraw after a compaction that stands,
  // only observing it, never changing it or its result (QM-REF-5).
  on('session.compact', async ($, e, next) => {
    const done = await next(e)
    if (redrawsAfterCompact(e, done)) await update($, tick, n => n + 1)
    return done
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    // Where this drawing is seated and how wide, recorded before anything is
    // awaited, so a } decided after it sees this width (QM-NAV-11/12).
    const seat: Seat = {
      surface: e.surface,
      placement: e.props.placement,
      bodyColumns: e.props.bodyColumns ?? 40,
      bodyRows: e.props.scroll?.bodyRows,
    }
    drawn = { ...drawn, seat }
    const docked = isDocked(seat)
    const { Box, Text, Button, Input, Markdown } = $.ui.resolve(e)
    const tickNow = await read($, tick) // redraw after each turn and compaction
    const index = await read($, selected)
    const text = await read($, filter)
    let kept = await read($, windowAt)
    // The reveal flag, cleared by a drawing while the pane does not hold the
    // keyboard, in the record now and in session state after (QM-SPLIT-14 a).
    const revealedNow = revealedWhenDrawn(await read($, revealed), e.props.isFocused)
    // The conversation is read again only after a turn, a compaction, an
    // open or a load; every other drawing uses the last read (QM-REF-3, QM-SPLIT-13).
    if (needsRead(convo, tickNow, fresh)) {
      const found = await $.session.messages()
      fresh = false
      convo = 'deny' in found ? undefined : { tick: tickNow, ...extract(found) }
    }
    // Typed, so the empty fallback's arrays are number[] and Pair[], not
    // never[] (a union with never[] makes `marks.includes` take never).
    const { pairs, marks }: Pick<Convo, 'pairs' | 'marks'> = convo ?? { pairs: [], marks: [] }
    const shown = matchingIndexes(
      pairs.map(p => p.question),
      text,
      fuzzy,
    )
    // What this drawing shows, for the key hook to decide from (QM-NAV-10).
    await loadMine($)
    if (e.props.isFocused === false && mine!.revealed) {
      mine = { ...mine!, revealed: false }
      $.clock.after(0, () => void later(() => flush($)))
    }
    const questions = pairs.map(p => p.question)
    // A drawing without the keyboard, or of the detail view, spends the greeting (QM-SPLIT-18 a).
    greetingSpent = greetingAfterDrawing(greetingSpent, { isFocused: e.props.isFocused, detail: pairs[index] !== undefined })
    // The note, or the draft note while a draft is stashed (QM-LIST-12/13,
    // QM-STASH-13), and the list's hint, padded to its height (QM-LIST-3):
    // both count in the split view's rows (QM-SPLIT-2).
    const ringDrawn = await ringNow($)
    const note = noteLine(contentColumns(e.props.bodyColumns ?? 40, e.props.placement), await read($, stashed))
    const hint = listHintLines(text, ringDrawn, contentColumns(e.props.bodyColumns ?? 40, e.props.placement), docked)
    // Whether the list is the split view, held in the detail view too, for Back (QM-SPLIT-1, QM-DET-7).
    const split = isSplit(seat, pairs.length, n, note === undefined ? 0 : 1, hint.length)
    const wasSplit = drawn.split
    drawn = { ...drawn, questions, shown, split }
    const placement = e.props.placement
    const columns = contentColumns(e.props.bodyColumns ?? 40, placement)

    // Everything sits in one dimmed claude-coloured rounded frame, except
    // inline, inside Claude Code's own border (QM-FRM-1/7). The title comes
    // after the content in the tree and a column-reverse stack puts it on top,
    // so on the terminal it paints over the frame's top edge (QM-FRM-3/4).
    const title = titleLook(e.surface, placement)
    // The usage text at the right of the title, from 80% of the session limit (QM-USE-3..8).
    const percent = usage === undefined ? 0 : usagePercent(usage)
    const level = usageLevel(percent)
    const used =
      level === undefined
        ? ''
        : usageText(usage, new Date(await $.clock.now().catch(() => Date.now())), usageRoom(e.props.bodyColumns ?? 40, placement))
    const titleRow =
      used === ''
        ? title.margins
        : {
            flexDirection: 'row' as const,
            justifyContent: 'space-between' as const,
            ...title.margins,
            ...(isFramed(placement) ? { marginRight: 2 } : {}),
          }
    const framed = (...body: RenderChildren[]) => (
      <Box flexDirection="column-reverse">
        {isFramed(placement) ? (
          <Box flexDirection="column" borderStyle="round" borderColor="claude" borderDimColor paddingX={1}>
            {body}
          </Box>
        ) : (
          <Box flexDirection="column">{body}</Box>
        )}
        <Box {...titleRow}>
          <Text weight="bold" color="claude">{title.text}</Text>
          {used !== '' && level !== undefined && (
            <Text {...USAGE_LOOK[level]}>{isFramed(placement) ? ` ${used} ` : used}</Text>
          )}
        </Box>
      </Box>
    )

    if (pairs.length === 0) {
      return framed(<Text dimColor>No prompts yet.</Text>)
    }

    // The transcript echo (QM-DET-5/11, QM-SPLIT-3): the question after a dim
    // "> " in up to 2 lines, the second under the first's text; the blank row;
    // and the answer after "⏺" in a Box W − 2 wide, so every line of it starts
    // 2 columns in. The gutter row sits inside the scroll Box, never beside it.
    const echo = (question: string) =>
      echoLines(question, columns).map((line, k) => (
        <Text maxLines={1}>
          {k === 0 ? <Text dimColor>{ECHO_MARK}</Text> : ' '.repeat(GUTTER)}
          <Text bold>{line}</Text>
        </Text>
      ))
    const blank = () => <Text> </Text>
    const hideRow = () => {
      const hint = hideHint(columns)
      return (
        <Text>
          {' '.repeat(hint.pad)}
          <Text bold color="suggestion">
            {hint.key}
          </Text>
          {hint.label !== '' && <Text color="text">{hint.label}</Text>}
        </Text>
      )
    }
    const guttered = (answer: string) => (
      <Box flexDirection="row">
        <Box width={GUTTER} flexShrink={0}>
          <Text color="text">{ANSWER_MARK}</Text>
        </Box>
        <Box flexDirection="column" width={answerColumns(columns)}>
          {answer === '' ? <Text dimColor>(no answer yet)</Text> : <Markdown text={answer} />}
        </Box>
      </Box>
    )

    const pair = pairs[index]
    if (pair !== undefined) {
      // No focusable element, for every question alike: the keys do Back,
      // previous and next (QM-DET-2). Only the answer scrolls (QM-DET-11).
      const position = positionText(index, pairs.length)
      const bar = barLayout(columns, position, docked)
      const rule = () => <Text dimColor>{'─'.repeat(columns)}</Text>
      const item = (it: HintItem, k: number) => [
        k > 0 && <Text dimColor>{SEPARATOR}</Text>,
        <Text bold color="suggestion">{it.key}</Text>,
        <Text color="text">{` ${it.label}`}</Text>,
      ]
      return framed(
        ...echo(pair.question),
        rule(),
        blank(),
        <Box flexDirection="column" overflowY="scroll">
          {guttered(pair.answer)}
        </Box>,
        rule(),
        // The bottom bar: the hint wrapped at its " · " breaks, the position at
        // the right of its last line (QM-DET-4, QM-DET-12..14).
        ...bar.lines.map((line, k) => (
          <Text>
            {line.flatMap(item)}
            {k === bar.lines.length - 1 && ' '.repeat(bar.gap)}
            {k === bar.lines.length - 1 && <Text dimColor>{position}</Text>}
          </Text>
        )),
      )
    }

    const total = pairs.length
    // A switch in or out of the split view under a filter keeps the highlight
    // on its question: the match window rolls to hold it, drawn now, and the
    // highlight moves after the drawing (QM-SPLIT-11; a state write is refused while drawing).
    if (text !== '' && wasSplit !== undefined && wasSplit !== split) {
      const sw = splitSwitch(split, { ...mine!, filter: text, start: kept, questions, shown, split: wasSplit }, n)
      if (sw !== undefined) {
        if (sw.start !== undefined) {
          kept = sw.start
          mine = { ...mine!, start: sw.start }
        }
        const focus = sw.focus
        // After the new tree is on screen: a move asked sooner lands in the
        // old tree and Claude Code then keeps its place, not its row (SPEC §4).
        $.clock.after(SWITCH_DELAY_MS, () => {
          void later(async () => {
            await flush($)
            if (focus !== undefined) await focusOn($, focus)
          })
        })
      }
    }
    const start = windowStart(kept, total, n)
    const markRows = new Set(compactMarkRows(marks))
    const row = (i: number) => {
      // Marks only while the filter is empty (QM-LIST-10, QM-WIN-15).
      const r = rowParts(i, total, pairs[i]!, columns, text === '' && markRows.has(i))
      return (
        <Button key={questionKey(i)} plain onPress={() => (split ? pickRow(i) : openQuestion(i))}>
          <Text dimColor>{r.number}</Text>
          {' '}
          {r.mark !== '' && <Text dimColor>{r.mark}</Text>}
          {r.preview}
          {r.tag !== undefined && r.pad}
          {r.tag === 'code' && <Text color="warning">code</Text>}
          {r.tag === 'text' && <Text dimColor>text</Text>}
        </Button>
      )
    }
    // Enter that reached the field itself (the key hook did not take it):
    // Claude Code has emptied the field, so the filter is emptied too, after
    // the newest match is opened (QM-FLT-20, QM-FLT-15).
    const openQuestion = (i: number) => {
      set($, { selected: i })
      return later(() => showQuestion($))
    }
    // In the split view a press the key hook did not take (a click) only
    // highlights the row; its answer shows below once the flag is set (QM-SPLIT-9, QM-SPLIT-14 c).
    const pickRow = (i: number) => later(() => focusOn($, questionKey(i)))
    const openNewestMatch = () => {
      const to = enterTarget(shown)
      set($, to === undefined ? { filter: '', start: 0 } : { selected: to, filter: '', start: 0 })
      return later(() => showQuestion($))
    }
    // An edge row rolls the window N newer or older, the highlight staying on it (QM-WIN-6).
    // In the split view under a filter, among the matches (QM-SPLIT-6).
    const pressEdge = (edge: 'newer' | 'older') => {
      const count = split && text !== '' ? shown.length : total
      const was = mine?.start ?? start
      const to = edgePress(edge, was, count, n)
      if (to !== windowStart(was, count, n)) set($, { start: to })
    }
    const edgeRow = (edge: 'newer' | 'older', label: string) => (
      <Button key={edge === 'newer' ? NEWER : OLDER} plain onPress={() => pressEdge(edge)}>
        <Text dimColor>{label}</Text>
      </Button>
    )
    const placeZero = marks.includes(0)

    const rule = () => <Text dimColor>{'─'.repeat(columns)}</Text>

    // Claude Code keeps the pane's highlight by its position among the
    // focusable elements (SPEC §4), so the filter line comes first in the
    // tree, where filtering rows cannot move it; it is also drawn first, under
    // the title edge, so tree order is screen order (QM-FLT-1, QM-FLT-13,
    // QM-NAV-9). Then the divider, the recent window or the matches
    // (QM-FRM-8; scrolling on the terminal only, SPEC §4), the footer rule,
    // the note and the hint (QM-FRM-5, QM-LIST-3/4/12/13).
    const filterRow = (
      <Box flexDirection="row">
        <Text color="suggestion">/</Text>
        <Box width={Math.max(10, columns - 14)} marginLeft={1}>
          <Input
            key={FILTER}
            placeholder={filterPlaceholder(fuzzy)}
            value={text}
            onInput={value => set($, filterEdit({ filter: mine?.filter ?? text, start: mine?.start ?? start }, value))}
            onSubmit={openNewestMatch}
          />
        </Box>
        {text !== '' && <Text dimColor>{matchLabel(shown.length)}</Text>}
      </Box>
    )
    const footer = [
      rule(),
      note !== undefined && <Text dimColor>{note}</Text>,
      // The hint, one Text per line, padded to the longer hint's height (QM-LIST-3).
      ...hint.map(line => <Text color="suggestion">{line === '' ? ' ' : line}</Text>),
    ]

    if (split) {
      // The split view (QM-SPLIT-3..6): the list block in no scroll Box, K
      // lines for every window start, padded below; the split divider; the
      // shown answer's question in bold on one line; the answer in the pane's
      // one scroll Box; then the footer. The answer area holds nothing focusable.
      const held: Held = { selected: -1, filter: text, ring: ringDrawn, start, questions, shown, split, revealed: revealedNow }
      const rows = splitRows(held, n)
      const matchStart = windowStart(kept, shown.length, n)
      const height = Math.min(n, total) + 2
      const block =
        rows.length === 0
          ? []
          : [
              <Box flexDirection="column-reverse">
                <Box flexDirection="column">
                  {[...rows].reverse().map(row)}
                  {edgeRow(
                    'older',
                    text === '' ? olderText(total, start, n, columns, placeZero) : matchOlderText(shown.length, matchStart, n, columns),
                  )}
                </Box>
                {edgeRow('newer', text === '' ? newerText(start, columns) : matchNewerText(matchStart, columns))}
              </Box>,
            ]
      const padding = height - (rows.length === 0 ? 0 : rows.length + 2)
      const answerOf = shownAnswer(held, n)
      const shownPair = answerOf === undefined ? undefined : pairs[answerOf]
      // Another question's answer than the last drawing's, or none for one, or one for none: its area back to the start (QM-SPLIT-7).
      if (lastShown !== undefined && (answerOf ?? null) !== lastShown) $.clock.after(0, () => void later(() => answerToStart($)))
      lastShown = answerOf ?? null
      // No answer shown: the seasonal greeting in the answer Box, by the clock read now, in local time (QM-SPLIT-18).
      const greeting =
        shownPair !== undefined || greetingSpent
          ? undefined
          : greetingFor(columns, greetingSpent, await $.clock.now().then(ms => new Date(ms), () => undefined))
      return framed(
        filterRow,
        rule(),
        <Box flexDirection="column" flexShrink={0}>
          {block}
          {Array.from({ length: padding }, () => (
            <Text> </Text>
          ))}
        </Box>,
        rule(),
        // No answer shown: the preview hint after the "> ", the answer Box empty (QM-SPLIT-15).
        ...(shownPair === undefined ? [<Text dimColor>{`${ECHO_MARK}${previewHint(columns)}`}</Text>] : echo(shownPair.question)),
        // While an answer shows, the blank row carries "h hide" at its right end (QM-SPLIT-17).
        shownPair === undefined ? blank() : hideRow(),
        <Box flexDirection="column" overflowY="scroll">
          {shownPair !== undefined
            ? guttered(shownPair.answer)
            : greeting !== undefined && (
                <Text>
                  {`${greeting.indent}${greeting.before}${greeting.gap}`}
                  <Text dimColor>{greeting.words}</Text>
                  {`${greeting.gap}${greeting.after}`}
                </Text>
              )}
        </Box>,
        ...footer,
      )
    }
    lastShown = undefined

    return framed(
      filterRow,
      rule(),
      ...(text === ''
        ? [
            // The recent window: the newer edge row last in the tree, drawn
            // first by the column-reverse, so the ring runs field, rows,
            // older, newer (QM-WIN-3, QM-NAV-9); it keeps its height
            // (QM-WIN-16). The scroll Box around it takes the rows left, so
            // the footer stays put, and scrolls it in a short pane (QM-FRM-8, §4).
            <Box flexDirection="column" overflowY="scroll">
              <Box flexDirection="column-reverse">
                <Box flexDirection="column">
                  {[...windowRows(total, start, n)].reverse().map(row)}
                  {edgeRow('older', olderText(total, start, n, columns, placeZero))}
                </Box>
                {edgeRow('newer', newerText(start, columns))}
              </Box>
            </Box>,
          ]
        : [
            // Every match, newest first, the centred "earlier in the conversation" rule above those older than the newest N (QM-WIN-14, QM-FRM-8).
            <Box flexDirection="column" overflowY="scroll">
              {filterEntries(shown, total, n).map(entry =>
                entry.kind === 'question' ? (
                  row(entry.index)
                ) : (
                  <Text key="older-rule" dimColor>
                    {olderRule(columns)}
                  </Text>
                ),
              )}
            </Box>,
          ]),
      ...footer,
    )
  })
}
