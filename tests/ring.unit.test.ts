import { expect, test } from 'claude-code/testing'
import { backWrites, fieldArrowTarget, openMoves, ringAfterKey, ringWrites, type Ring } from '../hooks/register'

// Recording where the highlight is (SPEC §3.6 QM-FLT-9/14)

test('QM-FLT-9: a move onto the filter field records the field and its key', () => {
  expect(ringWrites({ inFilter: false, at: 'q2' }, 'filter')).toEqual({ inFilter: true, at: 'filter' })
})

test('QM-FLT-9: a move from the field onto a question records the question and leaves the field', () => {
  expect(ringWrites({ inFilter: true, at: 'filter' }, 'q1')).toEqual({ inFilter: false, at: 'q1' })
})

test('QM-FLT-9: a move between questions writes only the element, not the unchanged field flag', () => {
  expect(ringWrites({ inFilter: false, at: 'q0' }, 'q1')).toEqual({ at: 'q1' })
})

test('QM-FLT-9: a move onto the element already recorded writes nothing', () => {
  expect(ringWrites({ inFilter: true, at: 'filter' }, 'filter')).toEqual({})
  expect(ringWrites({ inFilter: false, at: 'q2' }, 'q2')).toEqual({})
})

test("QM-FLT-9: a move onto one of Claude Code's own stops (no element) records no element", () => {
  expect(ringWrites({ inFilter: false, at: 'q2' }, undefined)).toEqual({ at: '' })
  expect(ringWrites({ inFilter: false, at: '' }, undefined)).toEqual({})
})

test('QM-FLT-14: Esc passed on from the filter field (empty filter) records the highlight on nothing and off the field', () => {
  expect(ringAfterKey({ key: 'escape' }, { inFilter: true, at: 'filter' })).toEqual({ inFilter: false, at: '' })
})

test('QM-FLT-14: Esc on a question records the highlight on nothing', () => {
  expect(ringAfterKey({ key: 'escape' }, { inFilter: false, at: 'q1' })).toEqual({ at: '' })
})

test('QM-FLT-14: Esc with the record already clear writes nothing', () => {
  expect(ringAfterKey({ key: 'escape' }, { inFilter: false, at: '' })).toEqual({})
})

test('QM-FLT-14: other keys leave the record alone', () => {
  expect(ringAfterKey({ key: 'a' }, { inFilter: true, at: 'filter' })).toEqual({})
  expect(ringAfterKey({ key: 'down' }, { inFilter: false, at: 'q1' })).toEqual({})
})

// Up and down around the filter field, in the newest-first list (SPEC §3.8 QM-NAV-6/7/8).
// `shown` is the matches in conversation order (matchingIndexes): its last is
// the newest, the top row; its first is the oldest, the bottom row.

const IN_FIELD = { inFilter: true, at: 'filter' }
const ON = (key: string) => ({ inFilter: false, at: key })

test('QM-NAV-6: down in the field moves to the newest shown question, the top row', () => {
  expect(fieldArrowTarget({ key: 'down' }, -1, IN_FIELD, [0, 1, 2])).toBe('q2')
})

test('QM-NAV-6: down in the field with a filter moves to the newest matching question', () => {
  expect(fieldArrowTarget({ key: 'down' }, -1, IN_FIELD, [0, 3])).toBe('q3')
})

test('QM-NAV-6: down in the field with no question shown is taken and stays in the field', () => {
  expect(fieldArrowTarget({ key: 'down' }, -1, IN_FIELD, [])).toBe('stay')
})

test('QM-NAV-6: down on a question that is not the oldest shown is left to Tab (to the next older row)', () => {
  expect(fieldArrowTarget({ key: 'down' }, -1, ON('q2'), [0, 1, 2])).toBe(undefined)
  expect(fieldArrowTarget({ key: 'down' }, -1, ON('q1'), [0, 1, 2])).toBe(undefined)
})

test('QM-NAV-6: down on the oldest shown question, the bottom row, is taken and stays there', () => {
  expect(fieldArrowTarget({ key: 'down' }, -1, ON('q0'), [0, 1, 2])).toBe('stay')
})

test('QM-NAV-6: down on the oldest matching question is taken and stays there', () => {
  expect(fieldArrowTarget({ key: 'down' }, -1, ON('q3'), [3, 5])).toBe('stay')
})

test('QM-NAV-6, QM-NAV-7: with one question shown, down on it stays and up on it goes to the field', () => {
  expect(fieldArrowTarget({ key: 'down' }, -1, ON('q4'), [4])).toBe('stay')
  expect(fieldArrowTarget({ key: 'up' }, -1, ON('q4'), [4])).toBe('filter')
})

test('QM-NAV-6: down with the record on no element moves to the newest shown question, the top row', () => {
  expect(fieldArrowTarget({ key: 'down' }, -1, ON(''), [0, 1, 2])).toBe('q2')
})

test('QM-NAV-6: down with the record on no element and a filter moves to the newest matching question', () => {
  expect(fieldArrowTarget({ key: 'down' }, -1, ON(''), [0, 3])).toBe('q3')
})

test('QM-NAV-6: down with the record on no element and no question shown moves into the filter field', () => {
  expect(fieldArrowTarget({ key: 'down' }, -1, ON(''), [])).toBe('filter')
})

test('QM-NAV-7: up on the newest shown question, the top row, moves into the filter field', () => {
  expect(fieldArrowTarget({ key: 'up' }, -1, ON('q2'), [0, 1, 2])).toBe('filter')
})

test('QM-NAV-7: up on the newest matching question moves into the filter field', () => {
  expect(fieldArrowTarget({ key: 'up' }, -1, ON('q3'), [0, 3])).toBe('filter')
})

test('QM-NAV-7: up on a question below the top row is left to Shift+Tab (to the next newer row)', () => {
  expect(fieldArrowTarget({ key: 'up' }, -1, ON('q0'), [0, 1, 2])).toBe(undefined)
  expect(fieldArrowTarget({ key: 'up' }, -1, ON('q1'), [0, 1, 2])).toBe(undefined)
})

test('QM-NAV-7: up in the field is taken and stays in the field', () => {
  expect(fieldArrowTarget({ key: 'up' }, -1, IN_FIELD, [0, 1, 2])).toBe('stay')
  expect(fieldArrowTarget({ key: 'up' }, -1, IN_FIELD, [])).toBe('stay')
})

test('QM-NAV-7: up with the record on no element moves into the filter field', () => {
  expect(fieldArrowTarget({ key: 'up' }, -1, ON(''), [0, 1, 2])).toBe('filter')
  expect(fieldArrowTarget({ key: 'up' }, -1, ON(''), [])).toBe('filter')
})

test('QM-NAV-8: up and down with the record on no element are passed on in the detail view and with a modifier', () => {
  expect(fieldArrowTarget({ key: 'up' }, 2, ON(''), [0, 1, 2])).toBe(undefined)
  expect(fieldArrowTarget({ key: 'down' }, 0, ON(''), [0, 1, 2])).toBe(undefined)
  expect(fieldArrowTarget({ key: 'up', shift: true }, -1, ON(''), [0, 1, 2])).toBe(undefined)
  expect(fieldArrowTarget({ key: 'down', ctrl: true }, -1, ON(''), [0, 1, 2])).toBe(undefined)
})

test('QM-NAV-6, QM-NAV-7: a record naming a question no longer shown counts as on no element: up to the field, down to the top row', () => {
  expect(fieldArrowTarget({ key: 'up' }, -1, ON('q1'), [0, 2])).toBe('filter')
  expect(fieldArrowTarget({ key: 'down' }, -1, ON('q1'), [0, 2])).toBe('q2')
})

test('QM-NAV-8: up and down around the field in the detail view are passed on', () => {
  expect(fieldArrowTarget({ key: 'down' }, 1, IN_FIELD, [0, 1, 2])).toBe(undefined)
  expect(fieldArrowTarget({ key: 'up' }, 2, ON('q2'), [0, 1, 2])).toBe(undefined)
  expect(fieldArrowTarget({ key: 'down' }, 0, ON('q0'), [0, 1, 2])).toBe(undefined)
})

test('QM-NAV-8: up and down with Ctrl, Meta or Shift are passed on, even around the field', () => {
  expect(fieldArrowTarget({ key: 'down', ctrl: true }, -1, IN_FIELD, [0, 1, 2])).toBe(undefined)
  expect(fieldArrowTarget({ key: 'up', meta: true }, -1, ON('q2'), [0, 1, 2])).toBe(undefined)
  expect(fieldArrowTarget({ key: 'up', shift: true }, -1, ON('q2'), [0, 1, 2])).toBe(undefined)
  expect(fieldArrowTarget({ key: 'down', shift: true }, -1, ON('q0'), [0, 1, 2])).toBe(undefined)
})

test('QM-NAV-8: other keys are not taken around the field', () => {
  expect(fieldArrowTarget({ key: 'left' }, -1, IN_FIELD, [0, 1, 2])).toBe(undefined)
  expect(fieldArrowTarget({ key: 'return' }, -1, ON('q2'), [0, 1, 2])).toBe(undefined)
  expect(fieldArrowTarget({ key: 'tab' }, -1, IN_FIELD, [0, 1, 2])).toBe(undefined)
})

// Key sequences, as the person presses them (QM-OPEN-9, QM-NAV-6/7, QM-FLT-9/14,
// QM-DET-7). The pane's key hook asks `fieldArrowTarget`; a key it leaves
// undefined goes to Claude Code's own ring as Tab / Shift+Tab. That ring, as
// seen live (Claude Code 2.1.346, tmux, 50 prompts, SPEC §4): the filter
// field, the rows newest to oldest, then Claude Code's close mark (its own
// stop, which `ui.focus` reports with no element); from no highlight (after
// ctrl+x tab) its next stop is the first and its previous the last. Every move
// is recorded with `ringWrites` (the mod's own moves and the `ui.focus` hook),
// Esc with `ringAfterKey`. `real` is where Claude Code's highlight is: an
// element's key, 'x' for the close mark, '' for nothing.

type Pane = { real: string; record: Ring }

const record = (was: Ring, writes: Partial<Ring>): Ring => ({ ...was, ...writes })

/** Claude Code's ring for `shown` (conversation order): the field, rows newest to oldest, the close mark. */
const ringOf = (shown: number[]) => ['filter', ...[...shown].reverse().map(i => `q${i}`), 'x']

/** Opening the pane: the record cleared (QM-OPEN-8), then the newest highlighted and recorded (QM-OPEN-9). */
function open(count: number): Pane {
  const cleared: Ring = { inFilter: false, at: '' }
  const focus = openMoves(count)!.focus
  return { real: focus, record: record(cleared, ringWrites(cleared, focus)) }
}

function press(pane: Pane, key: 'up' | 'down' | 'escape' | 'ctrl+x tab', shown: number[]): Pane {
  if (key === 'escape') return { real: '', record: record(pane.record, ringAfterKey({ key }, pane.record)) }
  if (key === 'ctrl+x tab') return { real: '', record: pane.record } // no ui.focus is raised (SPEC §4)
  const to = fieldArrowTarget({ key }, -1, pane.record, shown)
  if (to === 'stay') return pane
  if (to !== undefined) return { real: to, record: record(pane.record, ringWrites(pane.record, to)) }
  const ring = ringOf(shown)
  const at = ring.indexOf(pane.real)
  const step = key === 'down' ? 1 : -1
  const next = at === -1 ? (step === 1 ? 0 : ring.length - 1) : (at + step + ring.length) % ring.length
  const real = ring[next]!
  return { real, record: record(pane.record, ringWrites(pane.record, real === 'x' ? undefined : real)) }
}

/** The pane after each key in turn, starting from `start`. */
function run(start: Pane, keys: ('up' | 'down' | 'escape' | 'ctrl+x tab')[], shown: number[]): Pane[] {
  const out: Pane[] = []
  let pane = start
  for (const key of keys) out.push((pane = press(pane, key, shown)))
  return out
}

const FIFTY = Array.from({ length: 50 }, (_, i) => i) // questions 1..50, q0..q49
const agree = (pane: Pane) => (pane.real === 'x' ? '' : pane.real) === pane.record.at && pane.record.inFilter === (pane.real === 'filter')

test('QM-OPEN-9, QM-NAV-7, QM-NAV-6: after open, up enters the filter field and down then goes to the newest row (50)', () => {
  const steps = run(open(50), ['up', 'down'], FIFTY)
  expect(steps.map(p => p.real)).toEqual(['filter', 'q49'])
  expect(steps.every(agree)).toBe(true)
})

test('QM-OPEN-9, QM-NAV-6, QM-NAV-7: after open, down goes to 49, up back to 50, up into the filter field', () => {
  const steps = run(open(50), ['down', 'up', 'up'], FIFTY)
  expect(steps.map(p => p.real)).toEqual(['q48', 'q49', 'filter'])
  expect(steps.every(agree)).toBe(true)
})

test('QM-NAV-6: down on the bottom row (1) stays there, however often it is pressed', () => {
  const bottom: Pane = { real: 'q0', record: ON('q0') }
  expect(run(bottom, ['down', 'down'], FIFTY).map(p => p.real)).toEqual(['q0', 'q0'])
})

test('QM-NAV-7, QM-FLT-14: back in the pane by ctrl+x tab after Esc, up enters the filter field, not the close mark or row 1', () => {
  const steps = run(open(50), ['escape', 'ctrl+x tab', 'up', 'up', 'down'], FIFTY)
  expect(steps.slice(2).map(p => p.real)).toEqual(['filter', 'filter', 'q49'])
  expect(steps.slice(2).every(agree)).toBe(true)
})

test('QM-NAV-6, QM-FLT-14: back in the pane by ctrl+x tab after Esc, down goes to the newest row (50), then 49, and up returns', () => {
  const steps = run(open(50), ['escape', 'ctrl+x tab', 'down', 'down', 'up', 'up'], FIFTY)
  expect(steps.slice(2).map(p => p.real)).toEqual(['q49', 'q48', 'q49', 'filter'])
  expect(steps.slice(2).every(agree)).toBe(true)
})

test("QM-NAV-6, QM-NAV-7: on Claude Code's close mark (reached by Tab), up enters the field and down goes to the newest row", () => {
  const onMark: Pane = { real: 'x', record: ON('') }
  expect(press(onMark, 'up', FIFTY)).toEqual({ real: 'filter', record: IN_FIELD })
  expect(press(onMark, 'down', FIFTY)).toEqual({ real: 'q49', record: ON('q49') })
})

test('QM-DET-7, QM-NAV-6, QM-NAV-7: after b from question 48, up goes to 49, 50, then the field, and down to the newest row', () => {
  const back = backWrites(47, '', [])
  const start: Pane = { real: back.focus, record: record(ON(''), ringWrites(ON(''), back.focus)) }
  const steps = run(start, ['up', 'up', 'up', 'down'], FIFTY)
  expect(steps.map(p => p.real)).toEqual(['q48', 'q49', 'filter', 'q49'])
  expect(steps.every(agree)).toBe(true)
})
