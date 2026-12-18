import { expect, test } from 'claude-code/testing'
import { backWrites, heldAfter, heldAfterMove, listArrowMove, paneKeyAction, type Held, type PaneKey } from '../hooks/register'

// Keys decided from what the mod holds (SPEC §3.8 QM-NAV-6..8/10, §4).
// A long session (from a diagnostic log, 2026-12-16): 1,329 messages, 127
// questions, q0..q126, newest first, so the top row is q126 and the bottom q0.
// Every ↑/↓ arrived as `pane:scrollUp` / `pane:scrollDown`.

const N = 127
const ALL = Array.from({ length: N }, (_, i) => i)
const QUESTIONS = ALL.map(i => `question ${i + 1}`)
const IN_FIELD = { inFilter: true, at: 'filter' }
const ON = (key: string) => ({ inFilter: false, at: key })
const UP = { key: 'up', action: 'pane:scrollUp' }
const DOWN = { key: 'down', action: 'pane:scrollDown' }

const held = (over: Partial<Held> = {}): Held => ({
  selected: -1,
  filter: '',
  ring: ON('q126'),
  start: 0,
  questions: QUESTIONS,
  shown: ALL,
  ...over,
})

// ↑/↓ in the list: one ring step, taken, or a move of the mod's own (QM-NAV-6/7/8)

test('QM-NAV-6: down on a row arriving as pane:scrollDown is passed on as one ring step to the row below, not left to scroll', () => {
  expect(listArrowMove(DOWN, -1, ON('q126'), ALL)).toEqual({ do: 'step', action: 'abovePrompt:next', to: 'q125' })
  expect(listArrowMove(DOWN, -1, ON('q60'), ALL)).toEqual({ do: 'step', action: 'abovePrompt:next', to: 'q59' })
})

test('QM-NAV-7: up on a row below the top arriving as pane:scrollUp is passed on as one ring step to the row above', () => {
  expect(listArrowMove(UP, -1, ON('q124'), ALL)).toEqual({ do: 'step', action: 'abovePrompt:previous', to: 'q125' })
  expect(listArrowMove(UP, -1, ON('q0'), ALL)).toEqual({ do: 'step', action: 'abovePrompt:previous', to: 'q1' })
})

test('QM-NAV-7: up on the top row (q126) is one ring step into the filter field, not a move of the mod plus the key going on', () => {
  expect(listArrowMove(UP, -1, ON('q126'), ALL)).toEqual({ do: 'step', action: 'abovePrompt:previous', to: 'filter' })
})

test('QM-NAV-6: down in the filter field is one ring step to the newest shown question, the top row', () => {
  expect(listArrowMove(DOWN, -1, IN_FIELD, ALL)).toEqual({ do: 'step', action: 'abovePrompt:next', to: 'q126' })
  expect(listArrowMove(DOWN, -1, IN_FIELD, [3, 40])).toEqual({ do: 'step', action: 'abovePrompt:next', to: 'q40' })
})

test('QM-NAV-6, QM-NAV-7: with a filter the step goes to the next shown question, skipping hidden ones', () => {
  expect(listArrowMove(DOWN, -1, ON('q40'), [3, 17, 40])).toEqual({ do: 'step', action: 'abovePrompt:next', to: 'q17' })
  expect(listArrowMove(UP, -1, ON('q3'), [3, 17, 40])).toEqual({ do: 'step', action: 'abovePrompt:previous', to: 'q17' })
})

test('QM-NAV-7: up in the filter field is taken and stays', () => {
  expect(listArrowMove(UP, -1, IN_FIELD, ALL)).toEqual({ do: 'stay' })
})

test('QM-NAV-6: down in the field with no question shown is taken and stays', () => {
  expect(listArrowMove(DOWN, -1, IN_FIELD, [])).toEqual({ do: 'stay' })
})

test('QM-NAV-6: down on the bottom row (q0) is taken and stays', () => {
  expect(listArrowMove(DOWN, -1, ON('q0'), ALL)).toEqual({ do: 'stay' })
})

test('QM-NAV-6, QM-NAV-7: with the record on no element the mod moves the highlight itself: down to the top row, up into the field', () => {
  expect(listArrowMove(DOWN, -1, ON(''), ALL)).toEqual({ do: 'focus', to: 'q126' })
  expect(listArrowMove(UP, -1, ON(''), ALL)).toEqual({ do: 'focus', to: 'filter' })
  expect(listArrowMove(DOWN, -1, ON(''), [])).toEqual({ do: 'focus', to: 'filter' })
})

test('QM-NAV-6, QM-NAV-7: a record naming a question that is not shown counts as on no element', () => {
  expect(listArrowMove(DOWN, -1, ON('q5'), [3, 40])).toEqual({ do: 'focus', to: 'q40' })
  expect(listArrowMove(UP, -1, ON('q5'), [3, 40])).toEqual({ do: 'focus', to: 'filter' })
})

test('QM-NAV-8: up and down in the detail view are passed on unchanged, to scroll the answer', () => {
  expect(listArrowMove(DOWN, 4, ON(''), ALL)).toEqual({ do: 'pass' })
  expect(listArrowMove(UP, 4, IN_FIELD, ALL)).toEqual({ do: 'pass' })
})

test('QM-NAV-8: up and down with Ctrl, Meta or Shift are passed on unchanged', () => {
  expect(listArrowMove({ ...DOWN, ctrl: true }, -1, ON('q126'), ALL)).toEqual({ do: 'pass' })
  expect(listArrowMove({ ...UP, meta: true }, -1, ON('q126'), ALL)).toEqual({ do: 'pass' })
  expect(listArrowMove({ ...UP, shift: true }, -1, IN_FIELD, ALL)).toEqual({ do: 'pass' })
})

test('QM-NAV-8: in the list view a plain up or down is never passed on unchanged', () => {
  const rings = [IN_FIELD, ON(''), ON('q0'), ON('q1'), ON('q125'), ON('q126'), ON('q999')]
  const shownSets = [ALL, [], [7], [3, 40]]
  for (const ring of rings)
    for (const shown of shownSets)
      for (const key of [UP, DOWN]) expect(listArrowMove(key, -1, ring, shown).do === 'pass').toBe(false)
})

// Every key in the pane, decided from memory (QM-NAV-10)

test('QM-NAV-10: the decision is made at once, not after an await', () => {
  const out: unknown = paneKeyAction(DOWN, held())
  expect(out instanceof Promise).toBe(false)
  expect(out).toEqual({ do: 'step', action: 'abovePrompt:next', to: 'q125' })
})

test('QM-OPEN-6, QM-NAV-10: Alt+E in the pane closes it', () => {
  expect(paneKeyAction({ key: 'e', meta: true }, held())).toEqual({ do: 'close' })
  expect(paneKeyAction({ key: 'e', meta: true }, held({ selected: 3 }))).toEqual({ do: 'close' })
})

test('QM-OPEN-6, QM-NAV-10: Alt+Q, the key before 2026-12-17, in the pane is passed on, in the list, the field and the detail view', () => {
  expect(paneKeyAction({ key: 'q', meta: true }, held())).toEqual({ do: 'pass' })
  expect(paneKeyAction({ key: 'q', meta: true }, held({ ring: IN_FIELD }))).toEqual({ do: 'pass' })
  expect(paneKeyAction({ key: 'q', meta: true }, held({ selected: 3 }))).toEqual({ do: 'pass' })
})

test('QM-OPEN-6, QM-NAV-10: plain e and Ctrl+Alt+E in the pane do not close it', () => {
  expect(paneKeyAction({ key: 'e', meta: true, ctrl: true }, held())).toEqual({ do: 'pass' })
  expect(paneKeyAction({ key: 'e', meta: true, ctrl: true }, held({ selected: 3 }))).toEqual({ do: 'pass' })
})

test('QM-FLT-7, QM-FLT-8, QM-NAV-10: / on a row moves into the field; in the field or the detail view it is passed on', () => {
  expect(paneKeyAction({ key: '/' }, held())).toEqual({ do: 'focus', to: 'filter' })
  expect(paneKeyAction({ key: '/' }, held({ ring: IN_FIELD }))).toEqual({ do: 'pass' })
  expect(paneKeyAction({ key: '/' }, held({ selected: 2 }))).toEqual({ do: 'pass' })
})

test('QM-FLT-19, QM-FLT-10, QM-NAV-10: Enter in the field opens the first shown row from the last drawing', () => {
  expect(paneKeyAction({ key: 'return', action: 'abovePrompt:press' }, held({ ring: IN_FIELD }))).toEqual({ do: 'show', index: 126 })
  expect(paneKeyAction({ key: 'return' }, held({ ring: IN_FIELD, filter: 'x', shown: [3, 40] }))).toEqual({ do: 'show', index: 40 })
})

test('QM-FLT-10, QM-FLT-19: Enter in the field with no match is taken and changes nothing', () => {
  expect(paneKeyAction({ key: 'return' }, held({ ring: IN_FIELD, filter: 'zzz', shown: [] }))).toEqual({ do: 'stay' })
})

test('QM-FLT-19, QM-LIST-7: Enter on a row is passed on, so the row opens', () => {
  expect(paneKeyAction({ key: 'return' }, held({ ring: ON('q100') }))).toEqual({ do: 'pass' })
})

test('QM-FLT-11, QM-NAV-10: Esc in the field with a filter clears it; otherwise it leaves the pane and the record is cleared', () => {
  expect(paneKeyAction({ key: 'escape' }, held({ ring: IN_FIELD, filter: 'ledger' }))).toEqual({ do: 'clear' })
  expect(paneKeyAction({ key: 'escape' }, held({ ring: IN_FIELD }))).toEqual({ do: 'leave' })
  expect(paneKeyAction({ key: 'escape' }, held({ ring: ON('q4'), filter: 'ledger' }))).toEqual({ do: 'leave' })
  expect(paneKeyAction({ key: 'escape' }, held({ selected: 4 }))).toEqual({ do: 'leave' })
})

test('QM-DET-7, QM-NAV-10: b in the detail view goes back with the writes Back makes, from the questions of the last drawing', () => {
  expect(paneKeyAction({ key: 'b' }, held({ selected: 47 }))).toEqual({ do: 'back', index: 47, writes: backWrites(47, '', QUESTIONS, false, { start: 0, n: 5 }) })
  expect(paneKeyAction({ key: 'b' }, held({ selected: 47, filter: 'nomatch' }))).toEqual({
    do: 'back',
    index: 47,
    writes: { filter: '', selected: -1, focus: 'q47', reveal: 'q47', start: 75 },
  })
})

test('QM-DET-8, QM-DET-9, QM-NAV-1..3, QM-NAV-10: p/←, n/→ show the previous and next question, and stay at the ends', () => {
  expect(paneKeyAction({ key: 'p' }, held({ selected: 5 }))).toEqual({ do: 'show', index: 4 })
  expect(paneKeyAction({ key: 'right' }, held({ selected: 5 }))).toEqual({ do: 'show', index: 6 })
  expect(paneKeyAction({ key: 'left' }, held({ selected: 0 }))).toEqual({ do: 'stay' })
  expect(paneKeyAction({ key: 'n' }, held({ selected: 126 }))).toEqual({ do: 'stay' })
})

test('QM-NAV-4, QM-NAV-5, QM-NAV-10: other keys, and b/p/n in the list or with a modifier, are passed on', () => {
  expect(paneKeyAction({ key: 'x' }, held({ selected: 5 }))).toEqual({ do: 'pass' })
  expect(paneKeyAction({ key: 'b' }, held())).toEqual({ do: 'pass' })
  expect(paneKeyAction({ key: 'n', ctrl: true }, held({ selected: 5 }))).toEqual({ do: 'pass' })
  expect(paneKeyAction({ key: 'tab' }, held())).toEqual({ do: 'pass' })
  expect(paneKeyAction({ key: 'pagedown', action: 'pane:pageDown' }, held())).toEqual({ do: 'pass' })
})

// What the mod holds right after a decision (QM-NAV-10, QM-FLT-9/14)

test('QM-NAV-10, QM-FLT-9: after a step or a move the record already names where the highlight goes', () => {
  expect(heldAfter(held(), { do: 'step', action: 'abovePrompt:previous', to: 'filter' }).ring).toEqual(IN_FIELD)
  expect(heldAfter(held({ ring: IN_FIELD }), { do: 'step', action: 'abovePrompt:next', to: 'q126' }).ring).toEqual(ON('q126'))
  expect(heldAfter(held({ ring: ON('') }), { do: 'focus', to: 'q126' }).ring).toEqual(ON('q126'))
})

test('QM-FLT-14, QM-NAV-10: after Esc leaves the pane the record is on no element', () => {
  expect(heldAfter(held({ ring: IN_FIELD }), { do: 'leave' }).ring).toEqual(ON(''))
})

test('QM-FLT-11, QM-NAV-10: after Esc clears the filter the filter is empty and the field keeps the keyboard', () => {
  const after = heldAfter(held({ ring: IN_FIELD, filter: 'ledger' }), { do: 'clear' })
  expect(after.filter).toBe('')
  expect(after.ring).toEqual(IN_FIELD)
})

test('QM-NAV-10: after show the selected index is the question shown, so a second n goes one further', () => {
  const once = heldAfter(held({ selected: 5 }), { do: 'show', index: 6 })
  expect(once.selected).toBe(6)
  expect(paneKeyAction({ key: 'n' }, once)).toEqual({ do: 'show', index: 7 })
})

test('QM-DET-7, QM-NAV-10: after back the list view, the kept filter and the row are held', () => {
  const action: PaneKey = { do: 'back', index: 47, writes: { filter: '', selected: -1, focus: 'q47', reveal: 'q47' } }
  const after = heldAfter(held({ selected: 47, filter: 'nomatch' }), action)
  expect([after.selected, after.filter, after.ring]).toEqual([-1, '', ON('q47')])
  expect(heldAfter(held({ selected: 47, filter: 'question' }), { do: 'back', index: 47, writes: backWrites(47, 'question', QUESTIONS) }).filter).toBe('question')
})

test('QM-NAV-10: pass and stay leave what the mod holds unchanged', () => {
  const h = held({ ring: ON('q9') })
  for (const action of [{ do: 'pass' }, { do: 'stay' }] as PaneKey[]) expect(heldAfter(h, action)).toEqual(h)
})

test('QM-NAV-10, QM-SPLIT-14 a: close changes nothing the mod holds but the reveal flag, cleared', () => {
  const h = held({ ring: ON('q9'), revealed: true })
  expect(heldAfter(h, { do: 'close' })).toEqual({ ...h, revealed: false })
})

test("QM-FLT-9, QM-NAV-10: a highlight move Claude Code reports updates the record; one of its own stops records no element", () => {
  expect(heldAfterMove(held(), 'q125').ring).toEqual(ON('q125'))
  expect(heldAfterMove(held(), 'filter').ring).toEqual(IN_FIELD)
  expect(heldAfterMove(held(), undefined).ring).toEqual(ON(''))
})

// Sequences from that log, through a model of Claude Code (SPEC §4),
// with a filter every question matches ("question"), so the list shows all
// 127 as one list, as that session's did before the recent window (QM-WIN-14;
// the window's own sequences are in window.unit.test.ts):
// its ring is the field, the rows newest to oldest, then its close mark 'x';
// a step moves one stop from where the highlight really is and raises
// `ui.focus` (heldAfterMove); a key passed on unchanged with the highlight on
// a row only scrolls the rows; a move the mod asks for lands where it says.
// `real` is Claude Code's highlight. Confirmations may come late (`lag`): the
// next key is then decided from heldAfter alone, as when a key is held down.

type World = { real: string; held: Held }
const ringOf = (shown: number[]) => ['filter', ...[...shown].reverse().map(i => `q${i}`), 'x']

function press(w: World, key: { key: string; action?: string }, lag = false): World {
  const action = paneKeyAction(key, w.held)
  let h = heldAfter(w.held, action)
  let real = w.real
  if (action.do === 'step') {
    const ring = ringOf(h.shown)
    const at = ring.indexOf(real)
    const step = action.action === 'abovePrompt:next' ? 1 : -1
    real = ring[at === -1 ? (step === 1 ? 0 : ring.length - 1) : (at + step + ring.length) % ring.length]!
    if (!lag) h = heldAfterMove(h, real === 'x' ? undefined : real)
  }
  if (action.do === 'focus') real = action.to
  if (action.do === 'leave') real = ''
  return { real, held: h }
}

function run(start: World, keys: { key: string; action?: string }[], lag = false): World[] {
  const out: World[] = []
  let w = start
  for (const k of keys) out.push((w = press(w, k, lag)))
  return out
}

/** Right after open (QM-OPEN-9): the newest row highlighted and recorded. */
const opened = (): World => ({ real: 'q126', held: held({ filter: 'question' }) })
const agree = (w: World) => w.real === w.held.ring.at && w.held.ring.inFilter === (w.real === 'filter')

test('QM-OPEN-9, QM-NAV-7, QM-NAV-6: at 127 questions, open, up enters the field, down returns to the newest row (q126), never row 1', () => {
  const steps = run(opened(), [UP, DOWN])
  expect(steps.map(w => w.real)).toEqual(['filter', 'q126'])
  expect(steps.every(agree)).toBe(true)
})

test("QM-NAV-6, QM-NAV-7: the log's keys from 14:11:53 (up, up, down, up, up, down, down, down x5, up x6) never reach row 1 and each down moves one row", () => {
  const keys = [UP, UP, DOWN, UP, UP, DOWN, DOWN, DOWN, DOWN, DOWN, DOWN, DOWN, UP, UP, UP, UP, UP, UP]
  const steps = run(opened(), keys)
  expect(steps.map(w => w.real)).toEqual([
    'filter', 'filter', 'q126', 'filter', 'filter', 'q126', 'q125', 'q124', 'q123', 'q122', 'q121', 'q120',
    'q121', 'q122', 'q123', 'q124', 'q125', 'q126',
  ])
  expect(steps.every(agree)).toBe(true)
})

test('QM-NAV-6: open, down three times moves one row per press (q125, q124, q123), with no dead press', () => {
  expect(run(opened(), [DOWN, DOWN, DOWN]).map(w => w.real)).toEqual(['q125', 'q124', 'q123'])
})

test('QM-NAV-6, QM-NAV-10: down held to the bottom with every confirmation late reaches row 1 in 126 presses and stays, the record agreeing', () => {
  const steps = run(opened(), Array.from({ length: 140 }, () => DOWN), true)
  expect(steps[125]!.real).toBe('q0')
  expect(steps.at(-1)!.real).toBe('q0')
  expect(steps.every(agree)).toBe(true)
})

test('QM-NAV-7, QM-NAV-10: up held from the bottom row with every confirmation late climbs to the top row, then the field, and stays there', () => {
  const bottom: World = { real: 'q0', held: held({ filter: 'question', ring: ON('q0') }) }
  const steps = run(bottom, Array.from({ length: 130 }, () => UP), true)
  expect(steps[125]!.real).toBe('q126')
  expect(steps[126]!.real).toBe('filter')
  expect(steps.at(-1)!.real).toBe('filter')
  expect(steps.every(agree)).toBe(true)
})

test('QM-NAV-6: down on the bottom row stays there however often it is pressed', () => {
  const bottom: World = { real: 'q0', held: held({ filter: 'question', ring: ON('q0') }) }
  expect(run(bottom, [DOWN, DOWN, DOWN]).map(w => w.real)).toEqual(['q0', 'q0', 'q0'])
})

test('QM-NAV-6, QM-NAV-7, QM-FLT-14: Esc then ctrl+x tab (no ui.focus): up enters the field, down goes to the newest row', () => {
  const left = press(opened(), { key: 'escape' })
  expect(left.held.ring).toEqual(ON(''))
  expect(run(left, [UP, DOWN, DOWN]).map(w => w.real)).toEqual(['filter', 'q126', 'q125'])
  expect(run(left, [DOWN, DOWN]).map(w => w.real)).toEqual(['q126', 'q125'])
})

test('QM-DET-7, QM-NAV-7: b from question 48, then up goes to 49, 50 … and the field', () => {
  const reading: World = { real: '', held: held({ selected: 47, filter: 'question', ring: ON('q47') }) }
  const back = press(reading, { key: 'b' })
  expect([back.held.selected, back.held.ring]).toEqual([-1, ON('q47')])
  const steps = run({ real: 'q47', held: back.held }, [UP, UP, DOWN])
  expect(steps.map(w => w.real)).toEqual(['q48', 'q49', 'q48'])
})

test('QM-FLT-13, QM-NAV-10: typing in the field passes every letter on, so the field keeps the keyboard', () => {
  const inField: World = { real: 'filter', held: held({ ring: IN_FIELD }) }
  for (const key of ['l', 'e', 'd', 'g', 'backspace', '/', 'b', 'n', 'p', 'space'])
    expect(paneKeyAction({ key }, inField.held)).toEqual({ do: 'pass' })
})
