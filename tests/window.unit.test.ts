import { expect, test } from 'claude-code/testing'
import {
  backStart,
  backWrites,
  compactMarkRows,
  edgePress,
  filterEdit,
  filterEntries,
  heldAfter,
  hintLines,
  listHint,
  listHintLines,
  newerText,
  olderRule,
  centredRule,
  olderText,
  paneKeyAction,
  rowParts,
  windowArrowMove,
  windowRows,
  windowSize,
  windowStart,
  type Held,
  type PaneKey,
} from '../hooks/register'

// The recent window (SPEC §3.10 QM-WIN-1..17) and the list hint's lines
// (QM-LIST-3). Fifty questions q0..q49, newest first, N = 5 unless named:
// at the latest the window is q49..q45, with "latest" above it and
// "··· 45 older" below it.

const T = 50
const QUESTIONS = Array.from({ length: T }, (_, i) => `question ${i + 1}`)
const IN_FIELD = { inFilter: true, at: 'filter' }
const ON = (key: string) => ({ inFilter: false, at: key })
const UP = { key: 'up', action: 'pane:scrollUp' }
const DOWN = { key: 'down', action: 'pane:scrollDown' }
const WIN = (start: number, n = 5) => ({ total: T, start, n })

const held = (over: Partial<Held> = {}): Held => ({
  selected: -1,
  filter: '',
  ring: ON('q49'),
  start: 0,
  questions: QUESTIONS,
  shown: Array.from({ length: T }, (_, i) => i),
  ...over,
})

// ---------------------------------------------------------------- QM-WIN-1 the setting

test('QM-WIN-1: the window size is each whole number from 1 to 10 given as its digits', () => {
  for (let n = 1; n <= 10; n++) expect(windowSize(String(n))).toBe(n)
})

test('QM-WIN-1: the window size is 5 while recentCount is unset, empty, out of range, not whole, not digits or not a string (a number included)', () => {
  const bad: unknown[] = [undefined, null, '', ' ', '0', '11', '100', '-1', '03', ' 3', '3 ', '3.5', '1e1', 'abc', '5x', 0, 3, 5, 10, 11, -3, 3.5, NaN, Infinity, true, [], [3], {}]
  for (const v of bad) expect(windowSize(v)).toBe(5)
})

// ---------------------------------------------------------------- QM-WIN-2 what the window holds

test('QM-WIN-2: at the latest the window is the newest N questions, in conversation order', () => {
  expect(windowRows(T, 0, 5)).toEqual([45, 46, 47, 48, 49])
  expect(windowRows(T, 0, 10)).toEqual([40, 41, 42, 43, 44, 45, 46, 47, 48, 49])
})

test('QM-WIN-2: a start of S holds ranks S to S + N − 1', () => {
  expect(windowRows(T, 10, 5)).toEqual([35, 36, 37, 38, 39])
  expect(windowRows(T, 1, 5)).toEqual([44, 45, 46, 47, 48])
})

test('QM-WIN-2: at the oldest the window ends with question 1', () => {
  expect(windowRows(T, 45, 5)).toEqual([0, 1, 2, 3, 4])
})

test('QM-WIN-2: with fewer questions than N the window holds them all', () => {
  expect(windowRows(3, 0, 5)).toEqual([0, 1, 2])
  expect(windowRows(1, 0, 5)).toEqual([0])
  expect(windowRows(0, 0, 5)).toEqual([])
})

test('QM-WIN-2: a start out of range is drawn as the nearest end', () => {
  expect(windowStart(60, T, 5)).toBe(45)
  expect(windowStart(-2, T, 5)).toBe(0)
  expect(windowStart(4, 3, 5)).toBe(0)
  expect(windowStart(45, T, 10)).toBe(40)
  expect(windowRows(T, 60, 5)).toEqual([0, 1, 2, 3, 4])
})

test('QM-WIN-2: a start within range is kept', () => {
  expect(windowStart(0, T, 5)).toBe(0)
  expect(windowStart(45, T, 5)).toBe(45)
  expect(windowStart(17, T, 5)).toBe(17)
})

// ---------------------------------------------------------------- QM-WIN-4/5 edge rows' text

test('QM-WIN-4: the newer edge row reads "latest" at the latest', () => {
  expect(newerText(0, 66)).toBe('latest')
  expect(newerText(0, 4)).toBe('latest')
})

test('QM-WIN-4: away from the latest it counts the newer questions and names ↑ or Enter and [ latest', () => {
  expect(newerText(3, 66)).toBe('··· 3 newer · ↑ or Enter · [ latest')
  expect(newerText(40, 66)).toBe('··· 40 newer · ↑ or Enter · [ latest')
})

test('QM-WIN-4: narrowing drops "↑ or Enter" first, then the dots, then the count, never "[ latest"', () => {
  expect('··· 3 newer · ↑ or Enter · [ latest'.length).toBe(35)
  expect(newerText(3, 35)).toBe('··· 3 newer · ↑ or Enter · [ latest')
  expect(newerText(3, 34)).toBe('··· 3 newer · [ latest')
  expect(newerText(3, 22)).toBe('··· 3 newer · [ latest')
  expect(newerText(3, 21)).toBe('3 newer · [ latest')
  expect(newerText(3, 18)).toBe('3 newer · [ latest')
  expect(newerText(3, 17)).toBe('[ latest')
  expect(newerText(3, 8)).toBe('[ latest')
})

test('QM-WIN-4: with no form narrow enough, the last form, "[ latest", is drawn as it is', () => {
  expect(newerText(3, 5)).toBe('[ latest')
})

test('QM-WIN-5: the older edge row reads "start of session" at the oldest', () => {
  expect(olderText(T, 45, 5, 66, false)).toBe('start of session')
  expect(olderText(3, 0, 5, 66, false)).toBe('start of session')
})

test('QM-WIN-5: away from the oldest it counts the older questions and names ↓ or Enter and ] oldest', () => {
  expect(olderText(T, 0, 5, 66, false)).toBe('··· 45 older · ↓ or Enter · ] oldest')
  expect(olderText(T, 44, 5, 66, false)).toBe('··· 1 older · ↓ or Enter · ] oldest')
  expect(olderText(T, 0, 10, 66, false)).toBe('··· 40 older · ↓ or Enter · ] oldest')
})

test('QM-WIN-5: narrowing drops "↓ or Enter" first, never "] oldest"', () => {
  expect('··· 45 older · ↓ or Enter · ] oldest'.length).toBe(36)
  expect(olderText(T, 0, 5, 36, false)).toBe('··· 45 older · ↓ or Enter · ] oldest')
  expect(olderText(T, 0, 5, 35, false)).toBe('··· 45 older · ] oldest')
  expect(olderText(T, 0, 5, 22, false)).toBe('45 older · ] oldest')
  expect(olderText(T, 0, 5, 18, false)).toBe('] oldest')
  expect(olderText(T, 0, 5, 3, false)).toBe('] oldest')
})

// ---------------------------------------------------------------- QM-WIN-6 pressing an edge row

test('QM-WIN-6: pressing the older edge row rolls N older, stopping at the oldest', () => {
  expect(edgePress('older', 0, T, 5)).toBe(5)
  expect(edgePress('older', 43, T, 5)).toBe(45)
  expect(edgePress('older', 0, T, 10)).toBe(10)
})

test('QM-WIN-6: pressing the newer edge row rolls N newer, stopping at the latest', () => {
  expect(edgePress('newer', 10, T, 5)).toBe(5)
  expect(edgePress('newer', 3, T, 5)).toBe(0)
})

test('QM-WIN-6: at the ends a press changes nothing', () => {
  expect(edgePress('newer', 0, T, 5)).toBe(0)
  expect(edgePress('older', 45, T, 5)).toBe(45)
  expect(edgePress('older', 0, 3, 5)).toBe(0)
})

// ---------------------------------------------------------------- QM-WIN-7/8/9 the arrows

test('QM-WIN-7: down on the bottom row rolls one older, the record on the new bottom row, with no move asked', () => {
  expect(windowArrowMove(DOWN, -1, ON('q45'), WIN(0))).toEqual({ do: 'roll', start: 1, to: 'q44' })
  expect(windowArrowMove(DOWN, -1, ON('q35'), WIN(10))).toEqual({ do: 'roll', start: 11, to: 'q34' })
})

test('QM-WIN-7, QM-NAV-6: down on the bottom row at the oldest is taken and stays', () => {
  expect(windowArrowMove(DOWN, -1, ON('q0'), WIN(45))).toEqual({ do: 'stay' })
})

test('QM-WIN-8: up on the top row away from the latest rolls one newer, the record on the new top row', () => {
  expect(windowArrowMove(UP, -1, ON('q39'), WIN(10))).toEqual({ do: 'roll', start: 9, to: 'q40' })
  expect(windowArrowMove(UP, -1, ON('q48'), WIN(1))).toEqual({ do: 'roll', start: 0, to: 'q49' })
})

test('QM-WIN-8, QM-NAV-7: up on the top row at the latest is one ring step into the filter field', () => {
  expect(windowArrowMove(UP, -1, ON('q49'), WIN(0))).toEqual({ do: 'step', action: 'abovePrompt:previous', to: 'filter' })
})

test('QM-NAV-6, QM-NAV-7: inside the window up and down are one ring step to the next row', () => {
  expect(windowArrowMove(DOWN, -1, ON('q49'), WIN(0))).toEqual({ do: 'step', action: 'abovePrompt:next', to: 'q48' })
  expect(windowArrowMove(UP, -1, ON('q46'), WIN(0))).toEqual({ do: 'step', action: 'abovePrompt:previous', to: 'q47' })
  expect(windowArrowMove(DOWN, -1, ON('q37'), WIN(10))).toEqual({ do: 'step', action: 'abovePrompt:next', to: 'q36' })
})

test('QM-NAV-6: down in the field is one ring step to the window top row', () => {
  expect(windowArrowMove(DOWN, -1, IN_FIELD, WIN(0))).toEqual({ do: 'step', action: 'abovePrompt:next', to: 'q49' })
  expect(windowArrowMove(DOWN, -1, IN_FIELD, WIN(10))).toEqual({ do: 'step', action: 'abovePrompt:next', to: 'q39' })
})

test('QM-NAV-7: up in the field is taken and stays', () => {
  expect(windowArrowMove(UP, -1, IN_FIELD, WIN(10))).toEqual({ do: 'stay' })
})

test('QM-WIN-9: down on the newer edge row moves to the top row, up there into the field, both moves of the mod', () => {
  expect(windowArrowMove(DOWN, -1, ON('newer'), WIN(10))).toEqual({ do: 'focus', to: 'q39' })
  expect(windowArrowMove(UP, -1, ON('newer'), WIN(10))).toEqual({ do: 'focus', to: 'filter' })
  expect(windowArrowMove(DOWN, -1, ON('newer'), WIN(0))).toEqual({ do: 'focus', to: 'q49' })
})

test('QM-WIN-9: up on the older edge row is one ring step to the bottom row; down on it stays', () => {
  expect(windowArrowMove(UP, -1, ON('older'), WIN(10))).toEqual({ do: 'step', action: 'abovePrompt:previous', to: 'q35' })
  expect(windowArrowMove(DOWN, -1, ON('older'), WIN(10))).toEqual({ do: 'stay' })
})

test('QM-NAV-6, QM-NAV-7: with the record on no element, or on a question outside the window, down goes to the top row and up into the field', () => {
  expect(windowArrowMove(DOWN, -1, ON(''), WIN(10))).toEqual({ do: 'focus', to: 'q39' })
  expect(windowArrowMove(UP, -1, ON(''), WIN(10))).toEqual({ do: 'focus', to: 'filter' })
  expect(windowArrowMove(DOWN, -1, ON('q20'), WIN(0))).toEqual({ do: 'focus', to: 'q49' })
  expect(windowArrowMove(UP, -1, ON('q20'), WIN(0))).toEqual({ do: 'focus', to: 'filter' })
})

test('QM-WIN-7, QM-WIN-8: with one question, down on it stays and up on it enters the field', () => {
  const one = { total: 1, start: 0, n: 5 }
  expect(windowArrowMove(DOWN, -1, ON('q0'), one)).toEqual({ do: 'stay' })
  expect(windowArrowMove(UP, -1, ON('q0'), one)).toEqual({ do: 'step', action: 'abovePrompt:previous', to: 'filter' })
  expect(windowArrowMove(DOWN, -1, IN_FIELD, one)).toEqual({ do: 'step', action: 'abovePrompt:next', to: 'q0' })
})

test('QM-NAV-8: in the detail view or with Ctrl, Meta or Shift, up and down are passed on unchanged', () => {
  expect(windowArrowMove(DOWN, 3, ON('q45'), WIN(0))).toEqual({ do: 'pass' })
  expect(windowArrowMove({ ...DOWN, shift: true }, -1, ON('q45'), WIN(0))).toEqual({ do: 'pass' })
  expect(windowArrowMove({ ...UP, ctrl: true }, -1, ON('q49'), WIN(0))).toEqual({ do: 'pass' })
  expect(windowArrowMove({ ...UP, meta: true }, -1, ON('q39'), WIN(10))).toEqual({ do: 'pass' })
})

test('QM-NAV-8: in the window a plain up or down is never passed on unchanged', () => {
  const rings = [IN_FIELD, ON(''), ON('newer'), ON('older'), ON('q49'), ON('q45'), ON('q39'), ON('q35'), ON('q0'), ON('q999')]
  for (const ring of rings)
    for (const start of [0, 10, 45])
      for (const key of [UP, DOWN]) expect(windowArrowMove(key, -1, ring, WIN(start)).do === 'pass').toBe(false)
})

test('QM-WIN-7, QM-NAV-10: paneKeyAction rolls the window from what it holds while the filter is empty', () => {
  expect(paneKeyAction(DOWN, held({ ring: ON('q45') }))).toEqual({ do: 'roll', start: 1, to: 'q44' })
  expect(paneKeyAction(DOWN, held({ ring: ON('q40'), start: 5 }), false, 10)).toEqual({ do: 'step', action: 'abovePrompt:next', to: 'q39' })
  expect(paneKeyAction(DOWN, held({ ring: ON('q40') }), false, 10)).toEqual({ do: 'roll', start: 1, to: 'q39' })
})

test('QM-NAV-6, QM-WIN-14: with a filter the arrows walk every shown match, with no window', () => {
  expect(paneKeyAction(DOWN, held({ filter: 'question', ring: ON('q45') }))).toEqual({ do: 'step', action: 'abovePrompt:next', to: 'q44' })
  expect(paneKeyAction(DOWN, held({ filter: 'x', shown: [3, 17, 40], ring: ON('q17') }))).toEqual({ do: 'step', action: 'abovePrompt:next', to: 'q3' })
})

test('QM-WIN-7, QM-WIN-8, QM-NAV-10: after a roll the record holds the new start and the row now at that place', () => {
  const after = heldAfter(held({ ring: ON('q45') }), { do: 'roll', start: 1, to: 'q44' })
  expect([after.start, after.ring]).toEqual([1, ON('q44')])
  expect(paneKeyAction(DOWN, after)).toEqual({ do: 'roll', start: 2, to: 'q43' })
})

// A model of Claude Code's ring (SPEC §4): its stops are the field, the
// window's rows newest to oldest, the older edge row, the newer edge row and
// its close mark 'x'; a step moves one stop from the real highlight and is
// confirmed by `ui.focus`; a roll keeps the real highlight at its position,
// which then holds another key; a move the mod asks for lands where it says.

type World = { real: string; held: Held }
const ringOf = (h: Held) => ['filter', ...[...windowRows(T, h.start, 5)].reverse().map(i => `q${i}`), 'older', 'newer', 'x']

function press(w: World, key: { key: string; action?: string }): World {
  const before = ringOf(w.held)
  const action = paneKeyAction(key, w.held)
  const h = heldAfter(w.held, action)
  let real = w.real
  if (action.do === 'step') {
    const at = before.indexOf(real)
    real = before[at + (action.action === 'abovePrompt:next' ? 1 : -1)]!
  }
  if (action.do === 'roll') real = ringOf(h)[before.indexOf(real)]!
  if (action.do === 'focus' || action.do === 'jump') real = action.to
  return { real, held: h }
}

const run = (start: World, keys: { key: string }[]) => {
  const out: World[] = []
  let w = start
  for (const k of keys) out.push((w = press(w, k)))
  return out
}
const opened = (): World => ({ real: 'q49', held: held() })
const agree = (w: World) => w.real === w.held.ring.at

test('QM-WIN-7, QM-WIN-8: holding down walks every prompt one by one to question 1 and stays; holding up walks back to the newest, then the field', () => {
  const down = run(opened(), Array.from({ length: 55 }, () => DOWN))
  expect(down.slice(0, 6).map(w => w.real)).toEqual(['q48', 'q47', 'q46', 'q45', 'q44', 'q43'])
  expect(down[48]!.real).toBe('q0')
  expect(down.at(-1)!.real).toBe('q0')
  expect(down.at(-1)!.held.start).toBe(45)
  expect(down.every(agree)).toBe(true)
  const up = run(down.at(-1)!, Array.from({ length: 52 }, () => UP))
  expect(up[48]!.real).toBe('q49')
  expect(up[48]!.held.start).toBe(0)
  expect(up[49]!.real).toBe('filter')
  expect(up.at(-1)!.real).toBe('filter')
  expect(up.every(w => w.real === 'filter' ? w.held.ring.inFilter : agree(w))).toBe(true)
})

test('QM-WIN-7: the highlight stays on the bottom row while the prompts roll under it', () => {
  const steps = run(opened(), [DOWN, DOWN, DOWN, DOWN, DOWN, DOWN])
  const ringPlace = (w: World) => ringOf(w.held).indexOf(w.real)
  expect(steps.slice(3).map(ringPlace)).toEqual([5, 5, 5])
  expect(steps.slice(3).map(w => w.real)).toEqual(['q45', 'q44', 'q43'])
})

// ---------------------------------------------------------------- QM-WIN-10/11 [ ] Home End

test('QM-WIN-10: [ and Home on a row jump to the latest with the newest highlighted; ] and End to the oldest with question 1', () => {
  const h = held({ ring: ON('q37'), start: 10 })
  expect(paneKeyAction({ key: '[' }, h)).toEqual({ do: 'jump', start: 0, to: 'q49' })
  expect(paneKeyAction({ key: 'home' }, h)).toEqual({ do: 'jump', start: 0, to: 'q49' })
  expect(paneKeyAction({ key: ']' }, h)).toEqual({ do: 'jump', start: 45, to: 'q0' })
  expect(paneKeyAction({ key: 'end' }, h)).toEqual({ do: 'jump', start: 45, to: 'q0' })
  expect(paneKeyAction({ key: ']' }, h, false, 10)).toEqual({ do: 'jump', start: 40, to: 'q0' })
})

test('QM-WIN-10: the jumps work from an edge row and from no element too', () => {
  expect(paneKeyAction({ key: ']' }, held({ ring: ON('newer'), start: 10 }))).toEqual({ do: 'jump', start: 45, to: 'q0' })
  expect(paneKeyAction({ key: '[' }, held({ ring: ON('older'), start: 10 }))).toEqual({ do: 'jump', start: 0, to: 'q49' })
  expect(paneKeyAction({ key: '[' }, held({ ring: ON(''), start: 10 }))).toEqual({ do: 'jump', start: 0, to: 'q49' })
})

test('QM-WIN-10, QM-FLT-8: in the filter field [, ], Home and End are passed on, so the brackets are typed', () => {
  for (const key of ['[', ']', 'home', 'end']) expect(paneKeyAction({ key }, held({ ring: IN_FIELD }))).toEqual({ do: 'pass' })
  for (const key of ['[', ']']) expect(paneKeyAction({ key }, held({ ring: IN_FIELD, filter: 'a' }))).toEqual({ do: 'pass' })
})

test('QM-WIN-10: with a filter, [ and ] highlight the first and the last shown row', () => {
  const h = held({ filter: 'x', shown: [3, 17, 40], ring: ON('q17') })
  expect(paneKeyAction({ key: '[' }, h)).toEqual({ do: 'focus', to: 'q40' })
  expect(paneKeyAction({ key: 'end' }, h)).toEqual({ do: 'focus', to: 'q3' })
})

test('QM-WIN-10: with nothing shown, or with Ctrl or Meta, the keys are passed on', () => {
  expect(paneKeyAction({ key: '[' }, held({ filter: 'zzz', shown: [], ring: ON('') }))).toEqual({ do: 'pass' })
  expect(paneKeyAction({ key: '[' }, held({ questions: [], shown: [], ring: ON('') }))).toEqual({ do: 'pass' })
  expect(paneKeyAction({ key: '[', meta: true }, held())).toEqual({ do: 'pass' })
  expect(paneKeyAction({ key: ']', ctrl: true }, held())).toEqual({ do: 'pass' })
})

test('QM-WIN-10, QM-NAV-10: after a jump the record holds the new start and the row the highlight goes to', () => {
  const after = heldAfter(held({ ring: ON('q37'), start: 10 }), { do: 'jump', start: 45, to: 'q0' })
  expect([after.start, after.ring]).toEqual([45, ON('q0')])
})

test('QM-WIN-11: in the detail view [ opens the latest answer and ] the oldest', () => {
  expect(paneKeyAction({ key: '[' }, held({ selected: 20 }))).toEqual({ do: 'show', index: 49 })
  expect(paneKeyAction({ key: ']' }, held({ selected: 20 }))).toEqual({ do: 'show', index: 0 })
})

test('QM-WIN-11: on the latest [ (on question 1 ]) is taken and changes nothing', () => {
  expect(paneKeyAction({ key: '[' }, held({ selected: 49 }))).toEqual({ do: 'stay' })
  expect(paneKeyAction({ key: ']' }, held({ selected: 0 }))).toEqual({ do: 'stay' })
})

test('QM-WIN-11: in the detail view Home and End, and [ ] with Ctrl or Meta, are passed on', () => {
  expect(paneKeyAction({ key: 'home' }, held({ selected: 20 }))).toEqual({ do: 'pass' })
  expect(paneKeyAction({ key: 'end' }, held({ selected: 20 }))).toEqual({ do: 'pass' })
  expect(paneKeyAction({ key: '[', meta: true }, held({ selected: 20 }))).toEqual({ do: 'pass' })
})

// ---------------------------------------------------------------- QM-WIN-12 Back

test('QM-WIN-12: Back to a question older than the window rolls it to the bottom row', () => {
  expect(backStart(30, T, 0, 5)).toBe(15)
  expect(windowRows(T, 15, 5)[0]).toBe(30)
})

test('QM-WIN-12: Back to a question newer than the window rolls it to the top row', () => {
  expect(backStart(49, T, 10, 5)).toBe(0)
  expect(backStart(42, T, 10, 5)).toBe(7)
})

test('QM-WIN-12: Back to a question in the window keeps the window', () => {
  expect(backStart(40, T, 5, 5)).toBe(5)
  expect(backStart(45, T, 0, 5)).toBe(0)
})

test('QM-WIN-12, QM-DET-7: Back with the filter empty writes the window start with the highlight and the scroll', () => {
  expect(backWrites(30, '', QUESTIONS, false, { start: 0, n: 5 })).toEqual({ selected: -1, focus: 'q30', reveal: 'q30', start: 15 })
})

test('QM-WIN-12, QM-FLT-12: Back that clears the filter also rolls the window to the question', () => {
  expect(backWrites(30, 'nomatch', QUESTIONS, false, { start: 0, n: 5 })).toEqual({ filter: '', selected: -1, focus: 'q30', reveal: 'q30', start: 15 })
})

test('QM-WIN-12 (amended 2026-12-17): Back that keeps a filter rolls the match window to the question, counted among the matches', () => {
  // Every question matches "question": q30 is match rank 19, the bottom row of S = 15.
  expect(backWrites(30, 'question', QUESTIONS, false, { start: 0, n: 5 })).toEqual({ selected: -1, focus: 'q30', reveal: 'q30', start: 15 })
})

test('QM-WIN-12, QM-NAV-10: b in the detail view goes back with the window start, and the record holds it', () => {
  const action = paneKeyAction({ key: 'b' }, held({ selected: 30 }))
  expect(action).toEqual({ do: 'back', index: 30, writes: { selected: -1, focus: 'q30', reveal: 'q30', start: 15 } })
  const after = heldAfter(held({ selected: 30 }), action)
  expect([after.selected, after.start, after.ring]).toEqual([-1, 15, ON('q30')])
})

// ---------------------------------------------------------------- QM-WIN-13 resets

test('QM-WIN-13: the filter emptied by editing returns the window to the latest', () => {
  expect(filterEdit({ filter: 'ab', start: 7 }, '')).toEqual({ filter: '', start: 0 })
})

test('QM-WIN-13 (amended 2026-12-17): editing that leaves text in the filter sets the start to 0, the newest match', () => {
  expect(filterEdit({ filter: 'a', start: 7 }, 'ab')).toEqual({ filter: 'ab', start: 0 })
  expect(filterEdit({ filter: '', start: 7 }, 'a')).toEqual({ filter: 'a', start: 0 })
})

test('QM-WIN-13, QM-FLT-11: Esc clearing the filter returns the window to the latest', () => {
  const after = heldAfter(held({ ring: IN_FIELD, filter: 'ledger', start: 12 }), { do: 'clear' })
  expect([after.filter, after.start]).toEqual(['', 0])
})

test('QM-FLT-10, QM-FLT-19: Enter in the field with the filter empty opens the newest question, whatever the window shows', () => {
  expect(paneKeyAction({ key: 'return' }, held({ ring: IN_FIELD, start: 12 }))).toEqual({ do: 'show', index: 49 })
})

// ---------------------------------------------------------------- QM-WIN-14 the filter

test('QM-WIN-14: matches older than the newest N follow the "earlier in the conversation" rule, drawn once, newest first', () => {
  expect(filterEntries([3, 17, 46, 48], T, 5)).toEqual([
    { kind: 'question', index: 48 },
    { kind: 'question', index: 46 },
    { kind: 'rule' },
    { kind: 'question', index: 17 },
    { kind: 'question', index: 3 },
  ])
})

test('QM-WIN-14: rank N is the first rank past the rule; rank N − 1 is above it', () => {
  expect(filterEntries([44, 45], T, 5)).toEqual([{ kind: 'question', index: 45 }, { kind: 'rule' }, { kind: 'question', index: 44 }])
})

test('QM-WIN-14: with every match older the rule comes first; with none older there is no rule', () => {
  expect(filterEntries([3, 17], T, 5)).toEqual([{ kind: 'rule' }, { kind: 'question', index: 17 }, { kind: 'question', index: 3 }])
  expect(filterEntries([46, 48], T, 5)).toEqual([{ kind: 'question', index: 48 }, { kind: 'question', index: 46 }])
  expect(filterEntries([], T, 5)).toEqual([])
})

const LABEL = 'earlier in the conversation'

test('QM-WIN-14: centredRule centres the label with a space and equal ─ each side at even widths (70, 44)', () => {
  expect(centredRule(LABEL, 70)).toBe(`${'─'.repeat(20)} earlier in the conversation ${'─'.repeat(21)}`)
  expect(centredRule(LABEL, 44)).toBe(`${'─'.repeat(7)} earlier in the conversation ${'─'.repeat(8)}`)
  expect(centredRule('ab', 70)).toBe(`${'─'.repeat(33)} ab ${'─'.repeat(33)}`)
  expect(centredRule('ab', 44)).toBe(`${'─'.repeat(20)} ab ${'─'.repeat(20)}`)
})

test('QM-WIN-14: centredRule puts the odd leftover ─ on the right (71, 45)', () => {
  expect(centredRule(LABEL, 71)).toBe(`${'─'.repeat(21)} earlier in the conversation ${'─'.repeat(21)}`)
  expect(centredRule(LABEL, 45)).toBe(`${'─'.repeat(8)} earlier in the conversation ${'─'.repeat(8)}`)
  expect(centredRule('ab', 71)).toBe(`${'─'.repeat(33)} ab ${'─'.repeat(34)}`)
  expect(centredRule('ab', 45)).toBe(`${'─'.repeat(20)} ab ${'─'.repeat(21)}`)
  expect(centredRule(LABEL, 71)?.length).toBe(71)
})

test('QM-WIN-14: centredRule fits down to the label + 4 (─ label ─) and gives nothing below', () => {
  expect(centredRule(LABEL, 31)).toBe('─ earlier in the conversation ─')
  expect(centredRule(LABEL, 32)).toBe('─ earlier in the conversation ──')
  expect(centredRule(LABEL, 30)).toBe(undefined)
  expect(centredRule('earlier', 11)).toBe('─ earlier ─')
  expect(centredRule('earlier', 10)).toBe(undefined)
})

test('QM-WIN-14: the rule is the label centred at 70, 66 and 40 columns, with no N', () => {
  expect(olderRule(70)).toBe(`${'─'.repeat(20)} earlier in the conversation ${'─'.repeat(21)}`)
  expect(olderRule(66)).toBe(`${'─'.repeat(18)} earlier in the conversation ${'─'.repeat(19)}`)
  expect(olderRule(40)).toBe(`${'─'.repeat(5)} earlier in the conversation ${'─'.repeat(6)}`)
  expect(olderRule(40).length).toBe(40)
})

test('QM-WIN-14: at 31 columns the full label still fits as ─ label ─', () => {
  expect(olderRule(31)).toBe('─ earlier in the conversation ─')
})

test('QM-WIN-14: below 31 columns the rule is the short label "earlier", centred', () => {
  expect(olderRule(30)).toBe(`${'─'.repeat(10)} earlier ${'─'.repeat(11)}`)
  expect(olderRule(20)).toBe(`${'─'.repeat(5)} earlier ${'─'.repeat(6)}`)
  expect(olderRule(11)).toBe('─ earlier ─')
})

test('QM-WIN-14: below 11 columns the rule is a plain line of ─ across the width', () => {
  expect(olderRule(10)).toBe('─'.repeat(10))
  expect(olderRule(1)).toBe('─')
})

// ---------------------------------------------------------------- QM-WIN-15 the compaction mark

test('QM-WIN-15: each marker place p of 1 or more marks question p (index p − 1), once', () => {
  expect(compactMarkRows([3])).toEqual([2])
  expect(compactMarkRows([3, 3, 5])).toEqual([2, 4])
  expect(compactMarkRows([0, 2])).toEqual([1])
  expect(compactMarkRows([])).toEqual([])
})

test('QM-WIN-15: a marked row starts its preview with the dimmed mark and cuts the preview 14 columns shorter', () => {
  const long = { question: 'x'.repeat(80), answer: 'a' }
  const plain = rowParts(5, T, long, 66)
  const marked = rowParts(5, T, long, 66, true)
  expect(plain.mark).toBe('')
  expect(marked.mark).toBe('— compacted — ')
  expect(plain.preview.length).toBe(56)
  expect(marked.preview).toBe(`${'x'.repeat(41)}…`)
  expect(marked.pad).toBe(' ')
})

test('QM-WIN-15, QM-LIST-4: a short marked row still ends its tag 2 columns short of the edge', () => {
  const r = rowParts(46, T, { question: 'What did we decide about the cache?', answer: 'a' }, 58, true)
  expect(r).toEqual({ number: '47', mark: '— compacted — ', preview: 'What did we decide about the cach…', pad: ' ', tag: 'text' })
  const short = rowParts(2, 5, { question: 'charlie', answer: 'a' }, 66, true)
  expect(short.number.length + 1 + short.mark.length + short.preview.length + short.pad.length + 4).toBe(64)
})

test('QM-WIN-15, QM-WIN-5: a marker with no question before it makes the older edge row read "— compacted —" at the oldest', () => {
  expect(olderText(T, 45, 5, 66, true)).toBe('— compacted —')
  expect(olderText(3, 0, 5, 66, true)).toBe('— compacted —')
})

test('QM-WIN-15: away from the oldest that older edge row counts as usual', () => {
  expect(olderText(T, 0, 5, 66, true)).toBe('··· 45 older · ↓ or Enter · ] oldest')
})

// ---------------------------------------------------------------- QM-LIST-3 the hint's lines

const HINT = 'Enter opens · / filter · [ latest · ] oldest · Esc to prompt · Alt+E close'
const CLEAR = 'Enter opens · Esc clears filter · Alt+E close'

test('QM-LIST-3: the hint names [ latest and ] oldest', () => {
  expect(listHint('', ON('q3'))).toBe(HINT)
  expect(listHint('ledger', IN_FIELD)).toBe(CLEAR)
  expect(HINT.length).toBe(74)
})

test('QM-LIST-3: a hint that fits the content width is one line', () => {
  expect(hintLines(HINT, 74)).toEqual([HINT])
  expect(hintLines(CLEAR, 45)).toEqual([CLEAR])
})

test('QM-LIST-3: at W = 66 the list keys and the pane keys are two lines', () => {
  expect(hintLines(HINT, 66)).toEqual(['Enter opens · / filter · [ latest · ] oldest', 'Esc to prompt · Alt+E close'])
  expect(hintLines(HINT, 72)).toEqual(['Enter opens · / filter · [ latest · ] oldest', 'Esc to prompt · Alt+E close'])
})

test('QM-LIST-3: at W = 40 the hint is three lines and "[ latest · ] oldest" is never split', () => {
  expect(hintLines(HINT, 40)).toEqual(['Enter opens · / filter', '[ latest · ] oldest', 'Esc to prompt · Alt+E close'])
  expect(hintLines(HINT, 20)).toEqual(['Enter opens', '/ filter', '[ latest · ] oldest', 'Esc to prompt', 'Alt+E close'])
  expect(hintLines(HINT, 10)).toEqual(['Enter opens', '/ filter', '[ latest · ] oldest', 'Esc to prompt', 'Alt+E close'])
})

test('QM-LIST-3: the hint naming Esc clearing the filter has no "Esc to prompt", so it is one group', () => {
  expect(hintLines(CLEAR, 40)).toEqual(['Enter opens · Esc clears filter', 'Alt+E close'])
})

test('QM-LIST-3: the footer keeps the height of the longer hint, the shorter followed by empty lines', () => {
  expect(listHintLines('', ON('q3'), 66)).toEqual(['Enter opens · / filter · [ latest · ] oldest', 'Esc to prompt · Alt+E close'])
  expect(listHintLines('ledger', IN_FIELD, 66)).toEqual([CLEAR, ''])
  expect(listHintLines('', ON('q3'), 40)).toEqual(['Enter opens · / filter', '[ latest · ] oldest', 'Esc to prompt · Alt+E close'])
  expect(listHintLines('ledger', IN_FIELD, 40)).toEqual(['Enter opens · Esc clears filter', 'Alt+E close', ''])
  expect(listHintLines('', ON('q3'), 80)).toEqual([HINT])
  expect(listHintLines('ledger', IN_FIELD, 80)).toEqual([CLEAR])
})

// ---------------------------------------------------------------- QM-NAV-10

test('QM-NAV-10: every window key is decided at once, not after an await', () => {
  for (const key of [DOWN, UP, { key: '[' }, { key: ']' }, { key: 'home' }, { key: 'end' }]) {
    const out: unknown = paneKeyAction(key, held({ ring: ON('q45') }))
    expect(out instanceof Promise).toBe(false)
  }
})

test('QM-NAV-10: pass, stay and close leave the window start unchanged', () => {
  const h = held({ start: 9, ring: ON('q38') })
  for (const action of [{ do: 'pass' }, { do: 'stay' }, { do: 'close' }] as PaneKey[]) expect(heldAfter(h, action).start).toBe(9)
})

// ---------------------------------------------------------------- QM-WIN-1 every N from 1 to 10

test('QM-WIN-2, QM-WIN-16: the window holds min(N, T) questions for each N from 1 to 10, and the start is clamped to max(0, T − N)', () => {
  for (let n = 1; n <= 10; n++) {
    expect(windowRows(T, 0, n)).toEqual(Array.from({ length: n }, (_, k) => T - n + k))
    expect(windowStart(999, T, n)).toBe(T - n)
    expect(windowRows(T, 999, n)).toEqual(Array.from({ length: n }, (_, k) => k))
    expect(windowRows(2, 0, n)).toEqual(n === 1 ? [1] : [0, 1])
  }
})

test('QM-WIN-6: pressing an edge row moves the window start by N, for N = 1, 2 and 3', () => {
  for (const n of [1, 2, 3]) {
    expect(edgePress('older', 0, T, n)).toBe(n)
    expect(edgePress('newer', 2 * n, T, n)).toBe(n)
    expect(edgePress('older', T - n, T, n)).toBe(T - n)
    expect(edgePress('newer', 0, T, n)).toBe(0)
  }
})

test('QM-WIN-7, QM-WIN-8, QM-NAV-6, QM-NAV-7: with N = 1 the one row is the top and the bottom row: down rolls older, up rolls newer, and the ends stay or enter the field', () => {
  const W = (start: number) => ({ total: T, start, n: 1 })
  expect(windowArrowMove(DOWN, -1, ON('q49'), W(0))).toEqual({ do: 'roll', start: 1, to: 'q48' })
  expect(windowArrowMove(DOWN, -1, ON('q30'), W(19))).toEqual({ do: 'roll', start: 20, to: 'q29' })
  expect(windowArrowMove(UP, -1, ON('q30'), W(19))).toEqual({ do: 'roll', start: 18, to: 'q31' })
  expect(windowArrowMove(UP, -1, ON('q49'), W(0))).toEqual({ do: 'step', action: 'abovePrompt:previous', to: 'filter' })
  expect(windowArrowMove(DOWN, -1, ON('q0'), W(49))).toEqual({ do: 'stay' })
  expect(windowArrowMove(DOWN, -1, IN_FIELD, W(0))).toEqual({ do: 'step', action: 'abovePrompt:next', to: 'q49' })
})

test('QM-WIN-7, QM-WIN-8: with N = 2 the top row steps to the bottom row, and the bottom row rolls', () => {
  const W = (start: number) => ({ total: T, start, n: 2 })
  expect(windowArrowMove(DOWN, -1, ON('q49'), W(0))).toEqual({ do: 'step', action: 'abovePrompt:next', to: 'q48' })
  expect(windowArrowMove(DOWN, -1, ON('q48'), W(0))).toEqual({ do: 'roll', start: 1, to: 'q47' })
  expect(windowArrowMove(UP, -1, ON('q48'), W(1))).toEqual({ do: 'roll', start: 0, to: 'q49' })
})

test('QM-WIN-10: [ and ] jump to the latest and the oldest window for N = 1, 2 and 3', () => {
  for (const n of [1, 2, 3]) {
    const h = held({ start: 20, ring: ON('q20') })
    expect(paneKeyAction({ key: '[' }, h, false, n)).toEqual({ do: 'jump', start: 0, to: 'q49' })
    expect(paneKeyAction({ key: ']' }, h, false, n)).toEqual({ do: 'jump', start: T - n, to: 'q0' })
  }
})
