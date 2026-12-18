import { expect, test } from 'claude-code/testing'
import {
  answerColumns,
  answerScrolls,
  backScroll,
  backWrites,
  echoLines,
  filterEdit,
  heldAfter,
  heldAfterMove,
  hideHint,
  inBackground,
  HIDE_FORMS,
  isSplit,
  loadResets,
  matchNewerText,
  matchOlderText,
  matchWindowRows,
  needsRead,
  paneKeyAction,
  previewHint,
  PREVIEW_FORMS,
  revealedWhenDrawn,
  shownAnswer,
  splitAnswerRows,
  splitSwitch,
  SPLIT_MIN,
  wheelRefused,
  type Held,
  type Seat,
  viewAfterSwap,
} from '../hooks/register'

// The split view (SPEC §3.13 QM-SPLIT-1..13, with QM-REF-3, QM-WIN-10/12/13,
// QM-NAV-6/7, QM-LIST-7, QM-FLT-19, QM-DET-7 as amended for it): thirty
// questions, q0..q29 ("prompt 1".."prompt 30"); every third one, q0, q3 ..
// q27, also says "ledger", so the filter "ledger" has ten matches, newest
// first q27, q24, q21, q18, q15, q12, q9, q6, q3, q0. N = 5.

const QUESTIONS = Array.from({ length: 30 }, (_, i) => `prompt ${i + 1}${i % 3 === 0 ? ' ledger' : ''}`)
const ALL = QUESTIONS.map((_, i) => i)
const LEDGER = ALL.filter(i => i % 3 === 0)
const DOCK = (bodyRows?: number): Seat => ({ surface: 'terminal', placement: 'dock', bodyColumns: 71, bodyRows })
const IN_FIELD = { inFilter: true, at: 'filter' }
const ON = (at: string) => ({ inFilter: false, at })

/** What the mod holds: the split view docked at 43 body rows, the list, no filter, at the latest, on q29, the person having moved (QM-SPLIT-14). */
function held(over: Partial<Held> = {}): Held {
  const filter = over.filter ?? ''
  return {
    selected: -1,
    filter,
    ring: ON('q29'),
    start: 0,
    questions: QUESTIONS,
    shown: filter === 'ledger' ? LEDGER : filter === '' ? ALL : [],
    seat: DOCK(43),
    split: true,
    revealed: true,
    ...over,
  }
}

// ---------------------------------------------------------------- when (QM-SPLIT-1/2)

test('QM-SPLIT-2: the answer area takes the body rows less the list block, the note, the hint and 6 rows', () => {
  // B = 43 (160x50 docked), K = 7, E = 1, H = 3: 43 − 7 − 1 − 3 − 6.
  expect(splitAnswerRows(43, 128, 5, 1, 3)).toBe(26)
  expect(splitAnswerRows(25, 128, 5, 1, 3)).toBe(8)
  expect(splitAnswerRows(24, 128, 5, 1, 3)).toBe(7)
  // N = 10: K = 12.
  expect(splitAnswerRows(30, 128, 10, 1, 3)).toBe(8)
  // Three questions: K = min(5, 3) + 2 = 5.
  expect(splitAnswerRows(43, 3, 5, 1, 3)).toBe(28)
  // No note line: one row more.
  expect(splitAnswerRows(24, 128, 5, 0, 3)).toBe(8)
})

test('QM-SPLIT-1: the split view needs at least 8 answer rows', () => {
  expect(SPLIT_MIN).toBe(8)
  expect(isSplit(DOCK(25), 128, 5, 1, 3)).toBe(true)
  expect(isSplit(DOCK(24), 128, 5, 1, 3)).toBe(false)
  expect(isSplit(DOCK(30), 128, 10, 1, 3)).toBe(true)
  expect(isSplit(DOCK(29), 128, 10, 1, 3)).toBe(false)
})

test('QM-SPLIT-1: only docked on the terminal: not inline, not on another surface, not before a drawing', () => {
  expect(isSplit({ surface: 'terminal', placement: 'inline', bodyColumns: 71, bodyRows: 43 }, 128, 5, 1, 3)).toBe(false)
  for (const surface of ['desktop', 'vscode', 'mobile']) {
    expect(isSplit({ surface, placement: 'dock', bodyColumns: 71, bodyRows: 43 }, 128, 5, 1, 3)).toBe(false)
  }
  expect(isSplit(undefined, 128, 5, 1, 3)).toBe(false)
})

test('QM-SPLIT-1: no split with no questions, nor without body rows reported', () => {
  expect(isSplit(DOCK(43), 0, 5, 1, 3)).toBe(false)
  expect(isSplit(DOCK(undefined), 128, 5, 1, 3)).toBe(false)
})

// ---------------------------------------------------------------- the match window (QM-SPLIT-6)

test('QM-SPLIT-6: the match window holds N matches from the start, in conversation order', () => {
  expect(matchWindowRows(LEDGER, 0, 5)).toEqual([15, 18, 21, 24, 27])
  expect(matchWindowRows(LEDGER, 2, 5)).toEqual([9, 12, 15, 18, 21])
  expect(matchWindowRows(LEDGER, 5, 5)).toEqual([0, 3, 6, 9, 12])
})

test('QM-SPLIT-6: a start out of range is drawn as the nearest end; fewer matches than N are all shown; none, none', () => {
  expect(matchWindowRows(LEDGER, 99, 5)).toEqual([0, 3, 6, 9, 12])
  expect(matchWindowRows(LEDGER, -3, 5)).toEqual([15, 18, 21, 24, 27])
  expect(matchWindowRows([0, 3], 4, 5)).toEqual([0, 3])
  expect(matchWindowRows([], 0, 5)).toEqual([])
})

test('QM-SPLIT-6: the newer edge row reads "newest match" at the start, else the count of newer matches, narrowed to fit', () => {
  expect(matchNewerText(0, 66)).toBe('newest match')
  expect(matchNewerText(2, 66)).toBe('··· 2 newer matches · ↑ or Enter · [ latest')
  expect(matchNewerText(2, 43)).toBe('··· 2 newer matches · ↑ or Enter · [ latest')
  expect(matchNewerText(2, 42)).toBe('··· 2 newer · [ latest')
  expect(matchNewerText(2, 21)).toBe('2 newer · [ latest')
  expect(matchNewerText(2, 17)).toBe('[ latest')
  expect(matchNewerText(2, 5)).toBe('[ latest')
})

test('QM-SPLIT-6: the older edge row reads "oldest match" at the end, else the count of older matches, narrowed to fit', () => {
  expect(matchOlderText(10, 0, 5, 66)).toBe('··· 5 older matches · ↓ or Enter · ] oldest')
  expect(matchOlderText(10, 2, 5, 66)).toBe('··· 3 older matches · ↓ or Enter · ] oldest')
  expect(matchOlderText(10, 5, 5, 66)).toBe('oldest match')
  expect(matchOlderText(10, 9, 5, 66)).toBe('oldest match')
  expect(matchOlderText(10, 0, 5, 42)).toBe('··· 5 older · ] oldest')
  expect(matchOlderText(10, 0, 5, 21)).toBe('5 older · ] oldest')
  expect(matchOlderText(10, 0, 5, 9)).toBe('] oldest')
})

test('QM-SPLIT-6: with N or fewer matches both edge rows are at their ends', () => {
  expect(matchNewerText(0, 66)).toBe('newest match')
  expect(matchOlderText(3, 0, 5, 66)).toBe('oldest match')
  expect(matchOlderText(5, 0, 5, 66)).toBe('oldest match')
})

// ---------------------------------------------------------------- the answer area (QM-SPLIT-3/4)

test('QM-SPLIT-3: the question is drawn as the detail view draws it, whitespace collapsed', () => {
  expect(echoLines('Why does\n\nthe  ledger drift?', 67)).toEqual(['Why does the ledger drift?'])
})

test('QM-SPLIT-3: a question of W − 2 columns is one line; one column more wraps to a second line after the "> " gutter', () => {
  expect(echoLines('a'.repeat(28), 30)).toEqual(['a'.repeat(28)])
  expect(echoLines(`${'a'.repeat(20)} bbbbbbbb`, 30)).toEqual(['a'.repeat(20), 'bbbbbbbb'])
})

test('QM-SPLIT-3: past 2 lines the second is cut to W − 3 columns and ends with "…"', () => {
  expect(echoLines('aaaa bbbb cccc dddd eeee', 11)).toEqual(['aaaa bbbb', 'cccc ddd…'])
  expect(echoLines('Give me the Postgres schema for the idempotency table', 20)).toEqual(['Give me the', 'Postgres schema…'])
})

test('QM-SPLIT-3: the answer in the split view is W − 2 columns wide, as in the detail view', () => {
  expect(answerColumns(67)).toBe(65)
  expect(answerColumns(44)).toBe(42)
})

test('QM-SPLIT-4: the highlighted row shows its own answer', () => {
  expect(shownAnswer(held({ ring: ON('q27') }), 5)).toBe(27)
  expect(shownAnswer(held({ ring: ON('q25') }), 5)).toBe(25)
  expect(shownAnswer(held({ start: 10, ring: ON('q17') }), 5)).toBe(17)
})

test('QM-SPLIT-4: on the filter field, an edge row or no element, no answer is shown', () => {
  expect(shownAnswer(held({ ring: IN_FIELD }), 5)).toBe(undefined)
  expect(shownAnswer(held({ ring: ON('newer') }), 5)).toBe(undefined)
  expect(shownAnswer(held({ ring: ON('older') }), 5)).toBe(undefined)
  expect(shownAnswer(held({ ring: ON('') }), 5)).toBe(undefined)
  expect(shownAnswer(held({ start: 3, ring: ON('older') }), 5)).toBe(undefined)
})

test('QM-SPLIT-4: a record on a question the window does not show counts as on no element: no answer', () => {
  expect(shownAnswer(held({ ring: ON('q3') }), 5)).toBe(undefined)
})

test('QM-SPLIT-4, QM-SPLIT-6: under a filter, the highlighted match; on the field, an edge row, a match not shown or with no match, none', () => {
  expect(shownAnswer(held({ filter: 'ledger', ring: ON('q21') }), 5)).toBe(21)
  expect(shownAnswer(held({ filter: 'ledger', ring: IN_FIELD }), 5)).toBe(undefined)
  expect(shownAnswer(held({ filter: 'ledger', start: 2, ring: ON('newer') }), 5)).toBe(undefined)
  expect(shownAnswer(held({ filter: 'ledger', ring: ON('q0') }), 5)).toBe(undefined)
  expect(shownAnswer(held({ filter: 'zzz', ring: IN_FIELD }), 5)).toBe(undefined)
})

test('QM-SPLIT-4, QM-SPLIT-14: before the person moves, a highlighted shown row shows no answer', () => {
  expect(shownAnswer(held({ revealed: false, ring: ON('q29') }), 5)).toBe(undefined)
  expect(shownAnswer(held({ revealed: false, ring: ON('q27') }), 5)).toBe(undefined)
  expect(shownAnswer(held({ revealed: undefined, ring: ON('q29') }), 5)).toBe(undefined)
  expect(shownAnswer(held({ revealed: false, filter: 'ledger', ring: ON('q21') }), 5)).toBe(undefined)
})

// ---------------------------------------------------------------- the keys (QM-SPLIT-8/12, QM-NAV-10)

test('QM-SPLIT-8: the first Enter on a shown row, the flag not set, is taken and shows its answer below, not the detail view', () => {
  const now = held({ revealed: false, ring: ON('q27') })
  expect(paneKeyAction({ key: 'return', action: 'abovePrompt:press' }, now, false, 5)).toEqual({ do: 'reveal' })
  const next = heldAfter(now, { do: 'reveal' })
  expect(next).toEqual({ ...now, revealed: true })
  expect(shownAnswer(next, 5)).toBe(27)
  expect(paneKeyAction({ key: 'return' }, held({ revealed: undefined, filter: 'ledger', ring: ON('q18') }), false, 5)).toEqual({ do: 'reveal' })
})

test('QM-SPLIT-8, QM-SPLIT-7: the first Enter on a row scrolls the answer area to its start', () => {
  const now = held({ revealed: false, ring: ON('q27') })
  expect(answerScrolls(now, heldAfter(now, paneKeyAction({ key: 'return' }, now, false, 5)), 5)).toBe(true)
})

test('QM-SPLIT-8, QM-SPLIT-14 a: Enter decides from the flag the record holds: after Esc and re-entry the first Enter reveals again', () => {
  const left = heldAfter(held({ ring: ON('q27') }), { do: 'leave' })
  const back = { ...left, ring: ON('q29') }
  expect(paneKeyAction({ key: 'return' }, back, false, 5)).toEqual({ do: 'reveal' })
})

test('QM-SPLIT-8: Enter on a shown row whose answer shows (the flag set) is taken and shows that question in the detail view', () => {
  expect(paneKeyAction({ key: 'return', action: 'abovePrompt:press' }, held({ ring: ON('q27') }), false, 5)).toEqual({ do: 'show', index: 27 })
  expect(paneKeyAction({ key: 'return' }, held({ filter: 'ledger', ring: ON('q18') }), false, 5)).toEqual({ do: 'show', index: 18 })
})

test('QM-SPLIT-8, QM-FLT-19: Enter in the filter field still opens the newest match, the flag set or not', () => {
  expect(paneKeyAction({ key: 'return' }, held({ ring: IN_FIELD }), false, 5)).toEqual({ do: 'show', index: 29 })
  expect(paneKeyAction({ key: 'return' }, held({ filter: 'ledger', start: 3, ring: IN_FIELD }), false, 5)).toEqual({ do: 'show', index: 27 })
  expect(paneKeyAction({ key: 'return' }, held({ revealed: false, ring: IN_FIELD }), false, 5)).toEqual({ do: 'show', index: 29 })
})

test('QM-SPLIT-8: Enter on an edge row, on no element or on a row not shown is passed on', () => {
  expect(paneKeyAction({ key: 'return' }, held({ ring: ON('older') }), false, 5)).toEqual({ do: 'pass' })
  expect(paneKeyAction({ key: 'return' }, held({ ring: ON('newer') }), false, 5)).toEqual({ do: 'pass' })
  expect(paneKeyAction({ key: 'return' }, held({ ring: ON('') }), false, 5)).toEqual({ do: 'pass' })
  expect(paneKeyAction({ key: 'return' }, held({ ring: ON('q3') }), false, 5)).toEqual({ do: 'pass' })
  for (const at of ['older', 'newer', '', 'q3']) {
    expect(paneKeyAction({ key: 'return' }, held({ revealed: false, ring: ON(at) }), false, 5)).toEqual({ do: 'pass' })
  }
})

test('QM-SPLIT-8, QM-FLT-19: without the split view Enter on a row is passed on, as before', () => {
  expect(paneKeyAction({ key: 'return' }, held({ split: false, ring: ON('q27') }), false, 5)).toEqual({ do: 'pass' })
  expect(paneKeyAction({ key: 'return' }, held({ split: undefined, ring: ON('q27') }), false, 5)).toEqual({ do: 'pass' })
  expect(paneKeyAction({ key: 'return' }, held({ split: false, revealed: false, ring: ON('q27') }), false, 5)).toEqual({ do: 'pass' })
})

test('QM-SPLIT-8: Enter with a modifier, or in the detail view, is passed on', () => {
  expect(paneKeyAction({ key: 'return', shift: true }, held({ ring: ON('q27') }), false, 5)).toEqual({ do: 'pass' })
  expect(paneKeyAction({ key: 'return', ctrl: true }, held({ ring: ON('q27') }), false, 5)).toEqual({ do: 'pass' })
  expect(paneKeyAction({ key: 'return' }, held({ selected: 27, ring: ON('q27') }), false, 5)).toEqual({ do: 'pass' })
  expect(paneKeyAction({ key: 'return', meta: true }, held({ revealed: false, ring: ON('q27') }), false, 5)).toEqual({ do: 'pass' })
  expect(paneKeyAction({ key: 'return' }, held({ revealed: false, selected: 27, ring: ON('q27') }), false, 5)).toEqual({ do: 'pass' })
})

test('QM-SPLIT-6, QM-NAV-6: ↓ inside the match window is one ring step; on its bottom row it rolls one older match', () => {
  const f = { filter: 'ledger' }
  expect(paneKeyAction({ key: 'down' }, held({ ...f, ring: ON('q27') }), false, 5)).toEqual({ do: 'step', action: 'abovePrompt:next', to: 'q24' })
  expect(paneKeyAction({ key: 'down' }, held({ ...f, ring: ON('q15') }), false, 5)).toEqual({ do: 'roll', start: 1, to: 'q12' })
  expect(paneKeyAction({ key: 'down' }, held({ ...f, start: 5, ring: ON('q0') }), false, 5)).toEqual({ do: 'stay' })
  expect(paneKeyAction({ key: 'down' }, held({ ...f, ring: IN_FIELD }), false, 5)).toEqual({ do: 'step', action: 'abovePrompt:next', to: 'q27' })
})

test('QM-SPLIT-6, QM-NAV-7: ↑ on the match window top row rolls one newer match, or at the newest enters the field', () => {
  const f = { filter: 'ledger' }
  expect(paneKeyAction({ key: 'up' }, held({ ...f, start: 1, ring: ON('q24') }), false, 5)).toEqual({ do: 'roll', start: 0, to: 'q27' })
  expect(paneKeyAction({ key: 'up' }, held({ ...f, ring: ON('q27') }), false, 5)).toEqual({ do: 'step', action: 'abovePrompt:previous', to: 'filter' })
  expect(paneKeyAction({ key: 'up' }, held({ ...f, ring: ON('q24') }), false, 5)).toEqual({ do: 'step', action: 'abovePrompt:previous', to: 'q27' })
})

test('QM-SPLIT-6, QM-WIN-9: ↑/↓ on the match window edge rows', () => {
  const f = { filter: 'ledger', start: 2 }
  expect(paneKeyAction({ key: 'down' }, held({ ...f, ring: ON('newer') }), false, 5)).toEqual({ do: 'focus', to: 'q21' })
  expect(paneKeyAction({ key: 'up' }, held({ ...f, ring: ON('newer') }), false, 5)).toEqual({ do: 'focus', to: 'filter' })
  expect(paneKeyAction({ key: 'up' }, held({ ...f, ring: ON('older') }), false, 5)).toEqual({ do: 'step', action: 'abovePrompt:previous', to: 'q9' })
  expect(paneKeyAction({ key: 'down' }, held({ ...f, ring: ON('older') }), false, 5)).toEqual({ do: 'stay' })
})

test('QM-SPLIT-6, QM-NAV-6: with no match ↓ in the field stays', () => {
  expect(paneKeyAction({ key: 'down' }, held({ filter: 'zzz', ring: IN_FIELD }), false, 5)).toEqual({ do: 'stay' })
})

test('QM-NAV-6/7: without the split view a filtered list still moves row by row, as before', () => {
  const f = { filter: 'ledger', split: false }
  expect(paneKeyAction({ key: 'down' }, held({ ...f, ring: ON('q15') }), false, 5)).toEqual({ do: 'step', action: 'abovePrompt:next', to: 'q12' })
  expect(paneKeyAction({ key: 'down' }, held({ ...f, ring: ON('q0') }), false, 5)).toEqual({ do: 'stay' })
})

test('QM-SPLIT-6, QM-WIN-10: [ and ] jump the match window to the newest and the oldest match', () => {
  const f = { filter: 'ledger', start: 3, ring: ON('q15') }
  expect(paneKeyAction({ key: '[' }, held(f), false, 5)).toEqual({ do: 'jump', start: 0, to: 'q27' })
  expect(paneKeyAction({ key: ']' }, held(f), false, 5)).toEqual({ do: 'jump', start: 5, to: 'q0' })
  expect(paneKeyAction({ key: 'home' }, held(f), false, 5)).toEqual({ do: 'jump', start: 0, to: 'q27' })
  expect(paneKeyAction({ key: 'end' }, held(f), false, 5)).toEqual({ do: 'jump', start: 5, to: 'q0' })
})

test('QM-SPLIT-6, QM-WIN-10: in the field [ and ] are typed; with no match they are passed on; without the split view they only move the highlight', () => {
  expect(paneKeyAction({ key: ']' }, held({ filter: 'ledger', ring: IN_FIELD }), false, 5)).toEqual({ do: 'pass' })
  expect(paneKeyAction({ key: ']' }, held({ filter: 'zzz', ring: ON('') }), false, 5)).toEqual({ do: 'pass' })
  expect(paneKeyAction({ key: ']' }, held({ filter: 'ledger', split: false, ring: ON('q15') }), false, 5)).toEqual({ do: 'focus', to: 'q0' })
})

test('QM-SPLIT-6, QM-NAV-10: a roll of the match window is held at once, the highlight on the new bottom row', () => {
  const now = held({ filter: 'ledger', ring: ON('q15') })
  const after = heldAfter(now, paneKeyAction({ key: 'down' }, now, false, 5))
  expect([after.start, after.ring]).toEqual([1, ON('q12')])
})

test('QM-SPLIT-12, QM-NAV-4: ←, →, b, p and n are passed on in the split list', () => {
  for (const key of ['left', 'right', 'b', 'p', 'n']) expect(paneKeyAction({ key }, held(), false, 5)).toEqual({ do: 'pass' })
})

test('QM-SPLIT-12, QM-NAV-11: { and } resize the split view as any docked list', () => {
  expect(paneKeyAction({ key: '{' }, held(), false, 5)).toEqual({ do: 'resize', action: 'pane:grow' })
  expect(paneKeyAction({ key: '}' }, held(), false, 5)).toEqual({ do: 'resize', action: 'pane:shrink' })
})

test('QM-SPLIT-12, QM-FLT-7: / moves into the field from a row in the split list', () => {
  expect(paneKeyAction({ key: '/' }, held({ ring: ON('q27') }), false, 5)).toEqual({ do: 'focus', to: 'filter' })
})

// ---------------------------------------------------------------- scrolling the answer (QM-SPLIT-7, QM-DET-7)

test('QM-SPLIT-7: a key that changes the shown answer scrolls the answer area to its start', () => {
  const now = held({ ring: ON('q29') })
  for (const key of ['down', ']']) {
    const after = heldAfter(now, paneKeyAction({ key }, now, false, 5))
    expect(answerScrolls(now, after, 5)).toBe(true)
  }
  const bottom = held({ ring: ON('q25') })
  expect(answerScrolls(bottom, heldAfter(bottom, paneKeyAction({ key: 'down' }, bottom, false, 5)), 5)).toBe(true)
})

test('QM-SPLIT-7: from no answer to one, and back, scrolls the answer area to its start', () => {
  const field = held({ ring: IN_FIELD })
  expect(answerScrolls(field, heldAfter(field, paneKeyAction({ key: 'down' }, field, false, 5)), 5)).toBe(true)
  const newer = held({ ring: ON('newer') })
  expect(answerScrolls(newer, heldAfter(newer, paneKeyAction({ key: 'down' }, newer, false, 5)), 5)).toBe(true)
  const top = held({ ring: ON('q29') })
  expect(answerScrolls(top, heldAfter(top, paneKeyAction({ key: 'up' }, top, false, 5)), 5)).toBe(true)
  const fresh = held({ revealed: false, ring: ON('q29') })
  expect(answerScrolls(fresh, heldAfter(fresh, paneKeyAction({ key: 'return' }, fresh, false, 5)), 5)).toBe(true)
})

test('QM-SPLIT-7: a move that keeps no answer shown does not scroll: before the first Enter, ↓ to the next row, from the top row into the field', () => {
  const fresh = held({ revealed: false, ring: ON('q29') })
  expect(answerScrolls(fresh, heldAfter(fresh, paneKeyAction({ key: 'down' }, fresh, false, 5)), 5)).toBe(false)
  expect(answerScrolls(fresh, heldAfter(fresh, paneKeyAction({ key: 'up' }, fresh, false, 5)), 5)).toBe(false)
  const field = held({ revealed: false, ring: IN_FIELD })
  expect(answerScrolls(field, heldAfter(field, paneKeyAction({ key: 'up' }, field, false, 5)), 5)).toBe(false)
})

test('QM-SPLIT-7: no scroll without the split view, nor when the key leaves the list', () => {
  const list = held({ split: false, ring: ON('q29') })
  expect(answerScrolls(list, heldAfter(list, paneKeyAction({ key: 'down' }, list, false, 5)), 5)).toBe(false)
  const row = held({ ring: ON('q27') })
  expect(answerScrolls(row, heldAfter(row, paneKeyAction({ key: 'return' }, row, false, 5)), 5)).toBe(false)
})

test('QM-SPLIT-7, QM-DET-7: Back to the split view scrolls the answer area to its start; without it, to the row', () => {
  const writes = backWrites(12, '', QUESTIONS, false, { start: 0, n: 5 })
  expect(backScroll(true, writes)).toBe('start')
  expect(backScroll(false, writes)).toEqual({ key: 'q12' })
})

// ---------------------------------------------------------------- the wheel (QM-SPLIT-10)

const WHEEL = (row: number) => ({ origin: { kind: 'person' as const }, pointer: { column: 10, row } })

test('QM-SPLIT-10: the wheel over the title edge, the filter line, the divider, the list block and the split divider is refused', () => {
  // K = 7: rows 0..10 are above the answer area.
  for (const row of [0, 1, 2, 3, 9, 10]) expect(wheelRefused(WHEEL(row), held(), 5)).toBe(true)
})

test('QM-SPLIT-10: the wheel over the answer area or the footer goes on', () => {
  for (const row of [11, 12, 30, 42]) expect(wheelRefused(WHEEL(row), held(), 5)).toBe(false)
})

test('QM-SPLIT-10: the scroll keys, the mod own scrolls, the detail view and the list without the split are never refused', () => {
  expect(wheelRefused({ origin: { kind: 'person' } }, held(), 5)).toBe(false)
  expect(wheelRefused({ origin: { kind: 'plugin' } }, held(), 5)).toBe(false)
  expect(wheelRefused(WHEEL(4), held({ selected: 12 }), 5)).toBe(false)
  expect(wheelRefused(WHEEL(4), held({ split: false }), 5)).toBe(false)
})

test('QM-SPLIT-10: the list block is min(N, T) + 2 rows: N = 10 refuses rows to 15, three questions to 8', () => {
  expect(wheelRefused(WHEEL(15), held(), 10)).toBe(true)
  expect(wheelRefused(WHEEL(16), held(), 10)).toBe(false)
  const three = held({ questions: QUESTIONS.slice(0, 3), shown: [0, 1, 2], ring: ON('q2') })
  expect(wheelRefused(WHEEL(8), three, 5)).toBe(true)
  expect(wheelRefused(WHEEL(9), three, 5)).toBe(false)
})

// ---------------------------------------------------------------- switching (QM-SPLIT-11)

test('QM-SPLIT-11: with the filter empty, a switch either way needs nothing: the ring is the same', () => {
  expect(splitSwitch(true, held({ ring: ON('q27') }), 5)).toBe(undefined)
  expect(splitSwitch(false, held({ ring: ON('older') }), 5)).toBe(undefined)
})

test('QM-SPLIT-11: on the field or on no element, a switch needs nothing', () => {
  expect(splitSwitch(true, held({ filter: 'ledger', ring: IN_FIELD }), 5)).toBe(undefined)
  expect(splitSwitch(false, held({ filter: 'ledger', ring: ON('') }), 5)).toBe(undefined)
})

test('QM-SPLIT-11: into the split, a highlighted match already at its place in the match window needs nothing', () => {
  // q15 is the fifth match, ring place 5 in both.
  expect(splitSwitch(true, held({ filter: 'ledger', ring: ON('q15') }), 5)).toBe(undefined)
})

test('QM-SPLIT-11: into the split, a match past the window rolls it to the bottom row and moves the highlight there', () => {
  // q9 is the seventh match: S = 7 − 5 = 2, then its row is the window's fifth.
  expect(splitSwitch(true, held({ filter: 'ledger', ring: ON('q9') }), 5)).toEqual({ start: 2, focus: 'q9' })
})

test('QM-SPLIT-11: into the split, a match above a rolled window rolls it to the top row', () => {
  expect(splitSwitch(true, held({ filter: 'ledger', start: 4, ring: ON('q27') }), 5)).toEqual({ start: 0 })
  expect(splitSwitch(true, held({ filter: 'ledger', start: 4, ring: ON('q24') }), 5)).toEqual({ start: 1, focus: 'q24' })
})

test('QM-SPLIT-11: out of the split, a row of a rolled match window moves the highlight to its place in the whole list', () => {
  expect(splitSwitch(false, held({ filter: 'ledger', start: 2, ring: ON('q9') }), 5)).toEqual({ focus: 'q9' })
  expect(splitSwitch(false, held({ filter: 'ledger', start: 0, ring: ON('q15') }), 5)).toBe(undefined)
})

test('QM-SPLIT-11: out of the split, an edge row moves the highlight to the match window top row, revealed or not', () => {
  expect(splitSwitch(false, held({ filter: 'ledger', start: 2, ring: ON('older') }), 5)).toEqual({ focus: 'q21' })
  expect(splitSwitch(false, held({ filter: 'ledger', start: 0, ring: ON('newer') }), 5)).toEqual({ focus: 'q27' })
  expect(splitSwitch(false, held({ revealed: false, filter: 'ledger', start: 2, ring: ON('older') }), 5)).toEqual({ focus: 'q21' })
})

// ---------------------------------------------------------------- the window start (QM-WIN-12/13)

test('QM-WIN-13: every edit of the filter sets the start to 0, the newest match', () => {
  expect(filterEdit({ filter: 'led', start: 4 }, 'ledg')).toEqual({ filter: 'ledg', start: 0 })
  expect(filterEdit({ filter: '', start: 7 }, 'l')).toEqual({ filter: 'l', start: 0 })
  expect(filterEdit({ filter: 'l', start: 3 }, '')).toEqual({ filter: '', start: 0 })
})

test('QM-WIN-13: an edit that leaves the same text keeps the start', () => {
  expect(filterEdit({ filter: 'ledger', start: 3 }, 'ledger')).toEqual({ filter: 'ledger', start: 3 })
})

test('QM-WIN-12: Back with the filter kept rolls the match window to hold the question', () => {
  // q9 is the seventh match: rank 6, at the bottom row of S = 2.
  expect(backWrites(9, 'ledger', QUESTIONS, false, { start: 0, n: 5 })).toEqual({ selected: -1, focus: 'q9', reveal: 'q9', start: 2 })
  // q27 is in the window at S = 0: kept.
  expect(backWrites(27, 'ledger', QUESTIONS, false, { start: 0, n: 5 })).toEqual({ selected: -1, focus: 'q27', reveal: 'q27', start: 0 })
  // q27 above a window rolled to S = 3: to the top row.
  expect(backWrites(27, 'ledger', QUESTIONS, false, { start: 3, n: 5 })).toEqual({ selected: -1, focus: 'q27', reveal: 'q27', start: 0 })
})

// ---------------------------------------------------------------- the read (QM-REF-3, QM-SPLIT-13)

test('QM-REF-3, QM-SPLIT-13: the conversation is read again only for a new tick, an open or a load', () => {
  expect(needsRead(undefined, 0, false)).toBe(true)
  expect(needsRead({ tick: 4 }, 4, false)).toBe(false)
  expect(needsRead({ tick: 4 }, 5, false)).toBe(true)
  expect(needsRead({ tick: 4 }, 4, true)).toBe(true)
})

test('QM-REF-3: a swap of the conversation that is not skipped (/clear, /resume, /branch) drops what the mod holds', () => {
  expect(loadResets({ id: '00000000-0000-4000-8000-000000000002' })).toBe(true)
})

test('QM-REF-3: the reset after a swap is started and not waited for: the hook answers at once', () => {
  // A job that never settles, as a queued highlight move or scroll that stalls.
  const stalled = new Promise<void>(() => undefined)
  expect(inBackground(stalled)).toBe(undefined)
})

test('QM-REF-3: a failure in the reset after a swap is caught, never left unhandled', async () => {
  const handlers: unknown[] = []
  const job = { catch: (f: unknown) => (handlers.push(f), job) } as unknown as Promise<unknown>
  inBackground(job)
  expect(handlers.length).toBe(1)
  expect((handlers[0] as (e: unknown) => unknown)(new Error('stalled'))).toBe(undefined)
  // A real rejection: nothing is thrown or rejected on.
  expect(inBackground(Promise.reject(new Error('refused')))).toBe(undefined)
  await Promise.resolve()
})

test('QM-REF-3: a skipped session.load drops nothing', () => {
  expect(loadResets({ skip: 'no' })).toBe(false)
  expect(loadResets({ id: '00000000-0000-4000-8000-000000000002', skip: 'no' })).toBe(false)
})

test('QM-REF-3, QM-OPEN-8: after a swap the view is reset as an open does, the highlight record kept', () => {
  const was = { selected: 12, filter: 'ledger', ring: { inFilter: true, at: 'filter' }, start: 3, revealed: true }
  expect(viewAfterSwap(was)).toEqual({ selected: -1, filter: '', ring: { inFilter: true, at: 'filter' }, start: 0, revealed: false })
})

test('QM-REF-3: a view already at its reset stays the same', () => {
  const was = { selected: -1, filter: '', ring: { inFilter: false, at: 'q4' }, start: 0, revealed: false }
  expect(viewAfterSwap(was)).toEqual(was)
})

// ---------------------------------------------------------------- the reveal (QM-SPLIT-14/15)

/** What the mod holds right after an open: the top row highlighted by the mod, the person not having pressed Enter on a row. */
const opened = (over: Partial<Held> = {}) => held({ revealed: false, ...over })
const after = (h: Held, key: string, extra: object = {}) => heldAfter(h, paneKeyAction({ key, ...extra }, h, false, 5))
/** `heldAfterMove` as the `ui.focus` hook called it before the reveal by Enter: with whether the move was the person's. */
const moveAsReported = heldAfterMove as (held: Held, element: string | undefined, byPerson?: boolean) => Held

test('QM-SPLIT-14 c: ↓ from the top row after an open moves onto the next row and leaves the flag unset: no answer', () => {
  const next = after(opened(), 'down')
  expect(next.ring).toEqual(ON('q28'))
  expect(next.revealed).toBe(false)
  expect(shownAnswer(next, 5)).toBe(undefined)
  const twice = after(next, 'down')
  expect(twice.ring).toEqual(ON('q27'))
  expect(shownAnswer(twice, 5)).toBe(undefined)
})

test('QM-SPLIT-14 c: ↓ from the field or from no element (after ctrl+x tab) onto the top row leaves the flag unset', () => {
  expect(after(opened({ ring: IN_FIELD }), 'down').revealed).toBe(false)
  expect(after(opened({ ring: ON('') }), 'down').ring).toEqual(ON('q29'))
  expect(after(opened({ ring: ON('') }), 'down').revealed).toBe(false)
  expect(after(opened({ ring: ON('') }), 'up').revealed).toBe(false)
})

test('QM-SPLIT-14 c: a roll with the highlight on a row leaves the flag unset', () => {
  const rolled = after(opened({ ring: ON('q25') }), 'down')
  expect(rolled.start).toBe(1)
  expect(rolled.revealed).toBe(false)
  const back = after(opened({ start: 1, ring: ON('q28') }), 'up')
  expect(back.start).toBe(0)
  expect(back.revealed).toBe(false)
})

test('QM-SPLIT-14 c: [, ], Home and End onto a row leave the flag unset', () => {
  for (const key of ['[', ']', 'home', 'end']) expect(after(opened(), key).revealed).toBe(false)
})

test('QM-SPLIT-14 c: under a filter, ↓ from the field onto the newest match leaves the flag unset: no answer', () => {
  const next = after(opened({ filter: 'ledger', ring: IN_FIELD }), 'down')
  expect(next.ring).toEqual(ON('q27'))
  expect(next.revealed).toBe(false)
  expect(shownAnswer(next, 5)).toBe(undefined)
})

test('QM-SPLIT-14 b: the first Enter on a row sets the flag; the highlight and the view stay', () => {
  const next = after(opened({ ring: ON('q27') }), 'return')
  expect([next.revealed, next.selected, next.ring]).toEqual([true, -1, ON('q27')])
  expect(shownAnswer(next, 5)).toBe(27)
})

test('QM-SPLIT-14 b, QM-SPLIT-5: Back from the detail view sets the flag, so the question read shows its answer', () => {
  const reading = opened({ selected: 12, ring: ON('') })
  const back = after(reading, 'b')
  expect(back.selected).toBe(-1)
  expect(back.revealed).toBe(true)
  expect(shownAnswer(back, 5)).toBe(12)
})

test('QM-SPLIT-14 c, QM-SPLIT-9: a highlight move of the person reported by Claude Code (Tab, a click) onto a row leaves the flag unset', () => {
  expect(moveAsReported(opened(), 'q27', true).revealed).toBe(false)
  expect(moveAsReported(opened(), 'q27', true).ring).toEqual(ON('q27'))
  expect(shownAnswer(moveAsReported(opened(), 'q27', true), 5)).toBe(undefined)
})

test('QM-SPLIT-14 c, QM-SPLIT-9: once set, a reported move onto a row keeps the flag, so that row shows its answer', () => {
  const moved = moveAsReported(held(), 'q27', true)
  expect(moved.revealed).toBe(true)
  expect(shownAnswer(moved, 5)).toBe(27)
})

test('QM-SPLIT-14 c: a move onto the field or an edge row, and the mod own moves, leave the flag', () => {
  expect(heldAfterMove(opened(), 'filter').revealed).toBe(false)
  expect(heldAfterMove(opened(), 'older').revealed).toBe(false)
  expect(heldAfterMove(opened(), 'newer').revealed).toBe(false)
  expect(heldAfterMove(opened(), undefined).revealed).toBe(false)
  expect(heldAfterMove(opened(), 'q27').revealed).toBe(false)
  expect(heldAfterMove(held(), 'filter').revealed).toBe(true)
})

test('QM-SPLIT-14 c: once set, moving into the field or an edge row keeps the flag, so the next row shows its answer again', () => {
  const field = after(held({ ring: ON('q29') }), 'up')
  expect(field.ring).toEqual(IN_FIELD)
  expect(field.revealed).toBe(true)
  expect(shownAnswer(field, 5)).toBe(undefined)
  const row = after(field, 'down')
  expect(shownAnswer(row, 5)).toBe(29)
  const edge = after(held({ ring: ON('older') }), 'up')
  expect(edge.revealed).toBe(true)
})

test('QM-SPLIT-14 c: keys that reveal nothing leave the flag unset: ↑ in the field, ↓ on the oldest row, Enter in the field or on an edge row, /, { and }', () => {
  expect(after(opened({ ring: IN_FIELD }), 'up').revealed).toBe(false)
  expect(after(opened({ start: 25, ring: ON('q0') }), 'down').revealed).toBe(false)
  expect(after(opened({ ring: IN_FIELD }), 'return').revealed).toBe(false)
  expect(after(opened({ ring: ON('older') }), 'return').revealed).toBe(false)
  expect(after(opened(), '/').revealed).toBe(false)
  expect(after(opened(), '{').revealed).toBe(false)
  expect(after(opened(), '}').revealed).toBe(false)
})

test('QM-SPLIT-8, QM-SPLIT-14: a full sequence: open, ↓↓ still empty; Enter reveals; ↓ the next answer; Enter the detail view; b back with the answer; ↑ to the field empty, ↓ the answer again', () => {
  let h = opened()
  h = after(h, 'down')
  h = after(h, 'down')
  expect([h.ring, shownAnswer(h, 5)]).toEqual([ON('q27'), undefined])
  h = after(h, 'return')
  expect([h.selected, shownAnswer(h, 5)]).toEqual([-1, 27])
  h = after(h, 'down')
  expect([h.selected, shownAnswer(h, 5)]).toEqual([-1, 26])
  const enter = paneKeyAction({ key: 'return' }, h, false, 5)
  expect(enter).toEqual({ do: 'show', index: 26 })
  h = heldAfter(h, enter)
  expect(h.selected).toBe(26)
  h = after(h, 'b')
  h = { ...h, ring: ON('q26') } // Back's highlight lands (QM-DET-7)
  expect([h.selected, shownAnswer(h, 5)]).toEqual([-1, 26])
  h = after({ ...h, ring: ON('q29') }, 'up')
  expect([h.ring, shownAnswer(h, 5)]).toEqual([IN_FIELD, undefined])
  h = after(h, 'down')
  expect([h.ring, shownAnswer(h, 5)]).toEqual([ON('q29'), 29])
})

test('QM-SPLIT-14 c: Esc clearing a filter in the field leaves the flag', () => {
  expect(after(held({ filter: 'ledger', ring: IN_FIELD }), 'escape').revealed).toBe(true)
})

test('QM-SPLIT-14 a: Esc passed on to the prompt and Alt+E close clear the flag', () => {
  expect(after(held({ ring: ON('q27') }), 'escape').revealed).toBe(false)
  expect(after(held({ ring: IN_FIELD }), 'escape').revealed).toBe(false)
  expect(after(held({ selected: 4 }), 'escape').revealed).toBe(false)
  expect(after(held({ ring: ON('q27') }), 'e', { meta: true }).revealed).toBe(false)
})

test('QM-SPLIT-14 a: a drawing while the pane does not hold the keyboard clears the flag; with it, or unknown, keeps it', () => {
  expect(revealedWhenDrawn(true, false)).toBe(false)
  expect(revealedWhenDrawn(true, true)).toBe(true)
  expect(revealedWhenDrawn(true, undefined)).toBe(true)
  expect(revealedWhenDrawn(false, true)).toBe(false)
  expect(revealedWhenDrawn(false, false)).toBe(false)
})

test('QM-SPLIT-15: the preview hint names Enter, long then short', () => {
  expect(PREVIEW_FORMS).toEqual(['Enter to preview an answer', 'Enter preview'])
})

test('QM-SPLIT-15: the long form while it fits in W − 2 (after the "> " gutter), at every dock width the mod leaves (W 44 and up), and down to W = 28', () => {
  expect(previewHint(67)).toBe('Enter to preview an answer')
  expect(previewHint(44)).toBe('Enter to preview an answer')
  expect(previewHint(28)).toBe('Enter to preview an answer')
})

test('QM-SPLIT-15: the short form below W = 28, and at any narrower width', () => {
  expect(previewHint(27)).toBe('Enter preview')
  expect(previewHint(15)).toBe('Enter preview')
  expect(previewHint(5)).toBe('Enter preview')
})

// ---------------------------------------------------------------- h hides the answer (QM-SPLIT-16/17)

const H = { key: 'h' }

test('QM-SPLIT-16 c: h on a row whose answer shows is taken and clears the flag; the highlight stays on the row and no answer shows', () => {
  const now = held({ ring: ON('q27') })
  expect(shownAnswer(now, 5)).toBe(27)
  expect(paneKeyAction(H, now, false, 5)).toEqual({ do: 'hide' })
  const next = heldAfter(now, { do: 'hide' })
  expect(next).toEqual({ ...now, revealed: false })
  expect(next.ring).toEqual(ON('q27'))
  expect(shownAnswer(next, 5)).toBe(undefined)
})

test('QM-SPLIT-16 c: under a filter, h on a match whose answer shows clears the flag and keeps the window', () => {
  const now = held({ filter: 'ledger', start: 2, ring: ON('q15') })
  expect(paneKeyAction(H, now, false, 5)).toEqual({ do: 'hide' })
  expect(heldAfter(now, { do: 'hide' })).toEqual({ ...now, revealed: false })
})

test('QM-SPLIT-16 c, QM-SPLIT-7: h scrolls the answer area to its start, as any change from an answer to none', () => {
  const now = held({ ring: ON('q27') })
  expect(answerScrolls(now, heldAfter(now, paneKeyAction(H, now, false, 5)), 5)).toBe(true)
})

test('QM-SPLIT-16 c, QM-SPLIT-14: after h, ↓ shows no answer; the next Enter on a row reveals again', () => {
  let now = heldAfter(held({ ring: ON('q28') }), { do: 'hide' })
  const down = paneKeyAction({ key: 'down' }, now, false, 5)
  now = heldAfter(now, down)
  expect(now.ring).toEqual(ON('q27'))
  expect(shownAnswer(now, 5)).toBe(undefined)
  expect(paneKeyAction({ key: 'return' }, now, false, 5)).toEqual({ do: 'reveal' })
  now = heldAfter(now, { do: 'reveal' })
  expect(shownAnswer(now, 5)).toBe(27)
})

test('QM-SPLIT-16 d: h with no answer showing is taken with no effect: the flag unset, or set on an edge row, no element or a row not shown', () => {
  for (const at of ['q29', 'q27', 'older', 'newer', '']) {
    expect(paneKeyAction(H, held({ revealed: false, ring: ON(at) }), false, 5)).toEqual({ do: 'stay' })
  }
  expect(paneKeyAction(H, held({ revealed: undefined, ring: ON('q29') }), false, 5)).toEqual({ do: 'stay' })
  for (const at of ['older', 'newer', '', 'q3']) {
    expect(paneKeyAction(H, held({ ring: ON(at) }), false, 5)).toEqual({ do: 'stay' })
  }
  const now = held({ revealed: false, ring: ON('q27') })
  expect(heldAfter(now, { do: 'stay' })).toBe(now)
})

test('QM-SPLIT-16 b: in the filter field h is passed on, so it is typed, the flag set or not, the filter empty or not', () => {
  expect(paneKeyAction(H, held({ ring: IN_FIELD }), false, 5)).toEqual({ do: 'pass' })
  expect(paneKeyAction(H, held({ revealed: false, ring: IN_FIELD }), false, 5)).toEqual({ do: 'pass' })
  expect(paneKeyAction(H, held({ filter: 'ledger', ring: IN_FIELD }), false, 5)).toEqual({ do: 'pass' })
  // The record on the field without the split view, inline: typed too.
  expect(paneKeyAction(H, held({ split: false, seat: { surface: 'terminal', placement: 'inline', bodyColumns: 71 }, ring: IN_FIELD }), false, 5)).toEqual({
    do: 'pass',
  })
})

test('QM-SPLIT-16 d: in the detail view h is taken with no effect, whatever the record', () => {
  expect(paneKeyAction(H, held({ selected: 27, ring: ON('q27') }), false, 5)).toEqual({ do: 'stay' })
  expect(paneKeyAction(H, held({ selected: 27, ring: IN_FIELD }), false, 5)).toEqual({ do: 'stay' })
  expect(paneKeyAction(H, held({ selected: 0, revealed: false, ring: ON('') }), false, 5)).toEqual({ do: 'stay' })
})

test('QM-SPLIT-16 d: without the split view (inline, a short pane, another surface) h is taken with no effect, the flag set or not', () => {
  const inline: Seat = { surface: 'terminal', placement: 'inline', bodyColumns: 71 }
  expect(paneKeyAction(H, held({ split: false, seat: inline, ring: ON('q27') }), false, 5)).toEqual({ do: 'stay' })
  expect(paneKeyAction(H, held({ split: false, seat: DOCK(24), ring: ON('q27') }), false, 5)).toEqual({ do: 'stay' })
  expect(paneKeyAction(H, held({ split: undefined, seat: undefined, ring: ON('q27'), revealed: false }), false, 5)).toEqual({ do: 'stay' })
})

test('QM-SPLIT-16 d: on "No prompts yet." h is taken with no effect', () => {
  expect(paneKeyAction(H, held({ questions: [], shown: [], split: false, ring: ON('') }), false, 5)).toEqual({ do: 'stay' })
  expect(paneKeyAction(H, held({ questions: [], shown: [], split: false, ring: IN_FIELD }), false, 5)).toEqual({ do: 'stay' })
})

test('QM-SPLIT-16 a: h with Alt (meta) or Ctrl held is passed on unchanged, wherever the highlight is', () => {
  for (const mod of [{ meta: true }, { ctrl: true }]) {
    expect(paneKeyAction({ ...H, ...mod }, held({ ring: ON('q27') }), false, 5)).toEqual({ do: 'pass' })
    expect(paneKeyAction({ ...H, ...mod }, held({ selected: 27 }), false, 5)).toEqual({ do: 'pass' })
    expect(paneKeyAction({ ...H, ...mod }, held({ split: false, ring: ON('q27') }), false, 5)).toEqual({ do: 'pass' })
  }
})

test('QM-SPLIT-16, QM-SPLIT-8, QM-SPLIT-14: the sequence: Enter reveals, h hides on the same row, ↓ still hidden, Enter reveals, Enter opens', () => {
  let now = held({ revealed: false, ring: ON('q29') })
  const press = (key: { key: string }) => {
    const action = paneKeyAction(key, now, false, 5)
    now = heldAfter(now, action)
    return action
  }
  expect(press({ key: 'return' })).toEqual({ do: 'reveal' })
  expect(shownAnswer(now, 5)).toBe(29)
  expect(press(H)).toEqual({ do: 'hide' })
  expect(now.ring).toEqual(ON('q29'))
  expect(shownAnswer(now, 5)).toBe(undefined)
  expect(press(H)).toEqual({ do: 'stay' })
  press({ key: 'down' })
  expect(now.ring).toEqual(ON('q28'))
  expect(shownAnswer(now, 5)).toBe(undefined)
  expect(press({ key: 'return' })).toEqual({ do: 'reveal' })
  expect(shownAnswer(now, 5)).toBe(28)
  expect(press({ key: 'return' })).toEqual({ do: 'show', index: 28 })
})

test('QM-SPLIT-17: the hide hint forms, long then short', () => {
  expect(HIDE_FORMS).toEqual(['h hide', 'h'])
})

test('QM-SPLIT-17: the hint ends at the content width W: "h hide" after W − 6 spaces while W is at least 6, at every dock width', () => {
  expect(hideHint(67)).toEqual({ pad: 61, key: 'h', label: ' hide' })
  expect(hideHint(44)).toEqual({ pad: 38, key: 'h', label: ' hide' })
  expect(hideHint(6)).toEqual({ pad: 0, key: 'h', label: ' hide' })
})

test('QM-SPLIT-17: below W = 6 the key alone, at the right end', () => {
  expect(hideHint(5)).toEqual({ pad: 4, key: 'h', label: '' })
  expect(hideHint(1)).toEqual({ pad: 0, key: 'h', label: '' })
})

test('QM-SPLIT-2: with the note and the three-line hint, A = B − N − 12 and the split view shows from B = N + 20, for every N from 1 to 10', () => {
  for (let n = 1; n <= 10; n++) {
    expect(splitAnswerRows(43, 128, n, 1, 3)).toBe(43 - n - 12)
    expect(splitAnswerRows(n + 20, 128, n, 1, 3)).toBe(8)
    expect(splitAnswerRows(n + 19, 128, n, 1, 3)).toBe(7)
    expect(isSplit(DOCK(n + 20), 128, n, 1, 3)).toBe(true)
    expect(isSplit(DOCK(n + 19), 128, n, 1, 3)).toBe(false)
  }
})

test('QM-SPLIT-2: with N = 1 the list block is three lines, A = B − 13, from B = 21', () => {
  expect(splitAnswerRows(21, 128, 1, 1, 3)).toBe(8)
  expect(splitAnswerRows(20, 128, 1, 1, 3)).toBe(7)
})

test('QM-SPLIT-2, QM-WIN-16: with fewer questions than N the list block is min(N, T) + 2 lines', () => {
  expect(splitAnswerRows(30, 2, 10, 1, 3)).toBe(30 - 4 - 1 - 3 - 6)
  expect(splitAnswerRows(30, 1, 1, 1, 3)).toBe(30 - 3 - 1 - 3 - 6)
})
