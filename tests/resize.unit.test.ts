import { expect, test } from 'claude-code/testing'
import {
  barLayout,
  detailHint,
  DETAIL_HINT,
  heldAfter,
  hintLines,
  isDocked,
  listHint,
  listHintLines,
  paneKeyAction,
  resizeKeyAction,
  type Held,
  type Seat,
} from '../hooks/register'

// Resizing the pane with { and } (SPEC §3.8 QM-NAV-11/12, QM-FLT-8,
// QM-NAV-10) and the docked hints (QM-LIST-3, QM-DET-4/12/14). Claude Code
// widens or narrows the dock by 4 columns a press; the mod's floor is a body
// width of 48 (§4). Twelve questions, q0..q11, the newest (q11) on top.

const QUESTIONS = Array.from({ length: 12 }, (_, i) => `prompt ${i + 1}`)
const ALL = QUESTIONS.map((_, i) => i)
const IN_FIELD = { inFilter: true, at: 'filter' }
const ON = (key: string) => ({ inFilter: false, at: key })
const DOCK = (bodyColumns: number): Seat => ({ surface: 'terminal', placement: 'dock', bodyColumns })
const INLINE = (bodyColumns: number): Seat => ({ surface: 'terminal', placement: 'inline', bodyColumns })
const GROW = { do: 'resize', action: 'pane:grow' }
const SHRINK = { do: 'resize', action: 'pane:shrink' }
const OPEN = { key: '{' }
const CLOSE = { key: '}' }

const held = (over: Partial<Held> = {}): Held => ({
  selected: -1,
  filter: '',
  ring: ON('q11'),
  start: 0,
  questions: QUESTIONS,
  shown: ALL,
  seat: DOCK(71),
  ...over,
})

// ---------------------------------------------------------------- docked (QM-NAV-11)

test('QM-NAV-11: docked in the list view, { on a row is passed on as pane:grow', () => {
  expect(resizeKeyAction(OPEN, held())).toEqual(GROW)
  expect(paneKeyAction(OPEN, held())).toEqual(GROW)
})

test('QM-NAV-11: docked in the list view, } on a row is passed on as pane:shrink', () => {
  expect(resizeKeyAction(CLOSE, held())).toEqual(SHRINK)
  expect(paneKeyAction(CLOSE, held())).toEqual(SHRINK)
})

test('QM-NAV-11: docked in the detail view, { grows and } shrinks the pane', () => {
  expect(paneKeyAction(OPEN, held({ selected: 4 }))).toEqual(GROW)
  expect(paneKeyAction(CLOSE, held({ selected: 4 }))).toEqual(SHRINK)
})

test('QM-NAV-11: in the detail view a record left on the filter field (as after Enter in it) does not stop the resize: no field is drawn there', () => {
  expect(paneKeyAction(OPEN, held({ selected: 11, ring: IN_FIELD }))).toEqual(GROW)
  expect(paneKeyAction(CLOSE, held({ selected: 11, ring: IN_FIELD }))).toEqual(SHRINK)
})

test('QM-NAV-11: on "No prompts yet." (no questions, so no field) { and } resize the docked pane', () => {
  expect(paneKeyAction(OPEN, held({ questions: [], shown: [], ring: IN_FIELD }))).toEqual(GROW)
  expect(paneKeyAction(CLOSE, held({ questions: [], shown: [], ring: ON('') }))).toEqual(SHRINK)
})

test('QM-NAV-11: with a filter typed and the highlight on a row, { and } resize the pane', () => {
  expect(paneKeyAction(OPEN, held({ filter: 'prompt', ring: ON('q3') }))).toEqual(GROW)
  expect(paneKeyAction(CLOSE, held({ filter: 'prompt', ring: ON('q3') }))).toEqual(SHRINK)
})

test('QM-NAV-11: on an edge row and with the record on no element (after ctrl+x tab) { and } resize the pane', () => {
  expect(paneKeyAction(OPEN, held({ ring: ON('older') }))).toEqual(GROW)
  expect(paneKeyAction(CLOSE, held({ ring: ON('newer') }))).toEqual(SHRINK)
  expect(paneKeyAction(OPEN, held({ ring: ON('') }))).toEqual(GROW)
})

test('QM-NAV-11: a { or } carrying a shift flag still resizes (some terminals report one)', () => {
  expect(paneKeyAction({ key: '{', shift: true }, held())).toEqual(GROW)
  expect(paneKeyAction({ key: '}', shift: true }, held())).toEqual(SHRINK)
})

// ---------------------------------------------------------------- the filter field (QM-NAV-11, QM-FLT-8)

test('QM-NAV-11, QM-FLT-8: in the filter field { and } are passed on unchanged, so they are typed', () => {
  expect(paneKeyAction(OPEN, held({ ring: IN_FIELD }))).toEqual({ do: 'pass' })
  expect(paneKeyAction(CLOSE, held({ ring: IN_FIELD }))).toEqual({ do: 'pass' })
  expect(paneKeyAction(OPEN, held({ ring: IN_FIELD, filter: 'ledger' }))).toEqual({ do: 'pass' })
})

test('QM-NAV-11, QM-FLT-8: in the filter field inline, { and } are typed too', () => {
  expect(paneKeyAction(OPEN, held({ ring: IN_FIELD, seat: INLINE(156) }))).toEqual({ do: 'pass' })
  expect(paneKeyAction(CLOSE, held({ ring: IN_FIELD, seat: INLINE(156) }))).toEqual({ do: 'pass' })
})

test('QM-NAV-11: a record naming the field by its key alone counts as in the field', () => {
  expect(paneKeyAction(OPEN, held({ ring: { inFilter: false, at: 'filter' } }))).toEqual({ do: 'pass' })
  expect(paneKeyAction(CLOSE, held({ ring: { inFilter: true, at: '' } }))).toEqual({ do: 'pass' })
})

// ---------------------------------------------------------------- not docked (QM-NAV-11)

test('QM-NAV-11: inline, { and } are taken with no effect, in the list and the detail view', () => {
  expect(paneKeyAction(OPEN, held({ seat: INLINE(156) }))).toEqual({ do: 'stay' })
  expect(paneKeyAction(CLOSE, held({ seat: INLINE(156) }))).toEqual({ do: 'stay' })
  expect(paneKeyAction(OPEN, held({ seat: INLINE(156), selected: 4 }))).toEqual({ do: 'stay' })
  expect(paneKeyAction(CLOSE, held({ seat: INLINE(44), selected: 4 }))).toEqual({ do: 'stay' })
})

test('QM-NAV-11: off the terminal (no dock there) { and } are taken with no effect', () => {
  for (const surface of ['desktop', 'vscode', 'mobile']) {
    const seat = { surface, placement: 'dock', bodyColumns: 71 }
    expect(paneKeyAction(OPEN, held({ seat }))).toEqual({ do: 'stay' })
    expect(paneKeyAction(CLOSE, held({ seat }))).toEqual({ do: 'stay' })
  }
})

test('QM-NAV-11: before the first drawing (no seat held) { and } are taken with no effect', () => {
  expect(paneKeyAction(OPEN, held({ seat: undefined }))).toEqual({ do: 'stay' })
  expect(paneKeyAction(CLOSE, held({ seat: undefined }))).toEqual({ do: 'stay' })
})

test('QM-NAV-11: the full and widget seats are not docked', () => {
  expect(paneKeyAction(OPEN, held({ seat: { surface: 'terminal', placement: 'full', bodyColumns: 158 } }))).toEqual({ do: 'stay' })
  expect(paneKeyAction(CLOSE, held({ seat: { surface: 'desktop', placement: 'widget', bodyColumns: 30 } }))).toEqual({ do: 'stay' })
})

test('QM-NAV-11: docked means the terminal surface with the dock placement', () => {
  expect(isDocked(DOCK(71))).toBe(true)
  expect(isDocked(INLINE(156))).toBe(false)
  expect(isDocked({ surface: 'desktop', placement: 'dock', bodyColumns: 71 })).toBe(false)
  expect(isDocked(undefined)).toBe(false)
})

// ---------------------------------------------------------------- modifiers (QM-NAV-11, §4 AltGr)

test('QM-NAV-11: with Alt (Meta) held { and } are passed on unchanged, docked or inline', () => {
  expect(paneKeyAction({ key: '{', meta: true }, held())).toEqual({ do: 'pass' })
  expect(paneKeyAction({ key: '}', meta: true }, held())).toEqual({ do: 'pass' })
  expect(paneKeyAction({ key: '{', meta: true }, held({ seat: INLINE(156) }))).toEqual({ do: 'pass' })
  expect(paneKeyAction({ key: '}', meta: true }, held({ selected: 4 }))).toEqual({ do: 'pass' })
})

test('QM-NAV-11: with Ctrl held { and } are passed on unchanged', () => {
  expect(paneKeyAction({ key: '{', ctrl: true }, held())).toEqual({ do: 'pass' })
  expect(paneKeyAction({ key: '}', ctrl: true }, held({ seat: INLINE(156) }))).toEqual({ do: 'pass' })
})

test('QM-NAV-11: other keys are not resize keys', () => {
  expect(resizeKeyAction({ key: '[' }, held())).toBe(undefined)
  expect(resizeKeyAction({ key: '(' }, held())).toBe(undefined)
  expect(paneKeyAction({ key: '[' }, held({ selected: 4 }))).toEqual({ do: 'show', index: 11 })
})

// ---------------------------------------------------------------- the 48-column floor (QM-NAV-12)

test('QM-NAV-12: at a body width of 52 } shrinks, so the pane ends at 48', () => {
  expect(paneKeyAction(CLOSE, held({ seat: DOCK(52) }))).toEqual(SHRINK)
})

test('QM-NAV-12: at 51, 50, 49 and 48 } is taken with no effect, as a step would go below 48', () => {
  for (const w of [51, 50, 49, 48]) expect(paneKeyAction(CLOSE, held({ seat: DOCK(w) }))).toEqual({ do: 'stay' })
})

test('QM-NAV-12: already narrower (47, or the minimum 23, set by other means) } is taken and { still grows', () => {
  for (const w of [47, 44, 23]) {
    expect(paneKeyAction(CLOSE, held({ seat: DOCK(w) }))).toEqual({ do: 'stay' })
    expect(paneKeyAction(OPEN, held({ seat: DOCK(w) }))).toEqual(GROW)
  }
})

test('QM-NAV-12: the floor holds in the detail view too', () => {
  expect(paneKeyAction(CLOSE, held({ selected: 4, seat: DOCK(52) }))).toEqual(SHRINK)
  expect(paneKeyAction(CLOSE, held({ selected: 4, seat: DOCK(51) }))).toEqual({ do: 'stay' })
})

test('QM-NAV-12: the mod sets no maximum, { is passed on at any width (Claude Code stops at its own)', () => {
  expect(paneKeyAction(OPEN, held({ seat: DOCK(71) }))).toEqual(GROW)
  expect(paneKeyAction(OPEN, held({ seat: DOCK(200) }))).toEqual(GROW)
})

test('QM-NAV-12: passing } on lowers the held body width by 4 at once', () => {
  expect(heldAfter(held({ seat: DOCK(71) }), SHRINK as never).seat).toEqual(DOCK(67))
  expect(heldAfter(held({ seat: DOCK(52) }), SHRINK as never).seat).toEqual(DOCK(48))
})

test('QM-NAV-12: passing { on leaves the held width as it is (the maximum may have stopped it)', () => {
  expect(heldAfter(held({ seat: DOCK(71) }), GROW as never).seat).toEqual(DOCK(71))
})

test('QM-NAV-10, QM-NAV-12: a resize changes nothing else the mod holds', () => {
  const was = held({ selected: 4, filter: 'x', ring: ON('q3'), start: 2 })
  const after = heldAfter(was, SHRINK as never)
  expect({ ...after, seat: undefined }).toEqual({ ...was, seat: undefined })
})

/** Presses `keys` with no drawing in between, as when } is held down. */
function press(keys: { key: string }[], from: Held) {
  let now = from
  const out: string[] = []
  for (const key of keys) {
    const action = paneKeyAction(key, now)
    out.push(action.do === 'resize' ? action.action : action.do)
    now = heldAfter(now, action)
  }
  return { out, width: now.seat?.bodyColumns }
}

test('QM-NAV-12: } held from 60 with no redraw shrinks to 56, 52, 48 and then is taken', () => {
  expect(press([CLOSE, CLOSE, CLOSE, CLOSE, CLOSE], held({ seat: DOCK(60) }))).toEqual({
    out: ['pane:shrink', 'pane:shrink', 'pane:shrink', 'stay', 'stay'],
    width: 48,
  })
})

test('QM-NAV-12: } held from the 160-column maximum (71) with no redraw stops at 51, never below 48', () => {
  const { out, width } = press(Array.from({ length: 10 }, () => CLOSE), held({ seat: DOCK(71) }))
  expect(out).toEqual(['pane:shrink', 'pane:shrink', 'pane:shrink', 'pane:shrink', 'pane:shrink', 'stay', 'stay', 'stay', 'stay', 'stay'])
  expect(width).toBe(51)
})

test('QM-NAV-12: { then } before a redraw decides } from the width last drawn, so it never passes the floor', () => {
  // At 48, a { not yet drawn: the mod still holds 48, so } is taken.
  expect(press([OPEN, CLOSE], held({ seat: DOCK(48) })).out).toEqual(['pane:grow', 'stay'])
})

// ---------------------------------------------------------------- the list hint (QM-LIST-3)

const DOCKED_HINT = 'Enter opens · / filter · [ latest · ] oldest · { wider · } narrower · Esc to prompt · Alt+E close'
const PLAIN_HINT = 'Enter opens · / filter · [ latest · ] oldest · Esc to prompt · Alt+E close'
const CLEAR = 'Enter opens · Esc clears filter · Alt+E close'
const THREE = ['Enter opens · / filter · [ latest · ] oldest', '{ wider · } narrower', 'Esc to prompt · Alt+E close']

test('QM-LIST-3: docked, the hint names { wider and } narrower; not docked it does not', () => {
  expect(listHint('', ON('q3'), true)).toBe(DOCKED_HINT)
  expect(listHint('', ON('q3'), false)).toBe(PLAIN_HINT)
  expect(listHint('', ON('q3'))).toBe(PLAIN_HINT)
  expect(DOCKED_HINT.length).toBe(97)
})

test('QM-LIST-3: in the filter field with text, the hint names Esc clearing it, docked or not ({ and } are typed there)', () => {
  expect(listHint('ledger', IN_FIELD, true)).toBe(CLEAR)
  expect(listHint('ledger', IN_FIELD, false)).toBe(CLEAR)
})

test('QM-LIST-3: docked at W = 67 (a 71-column dock body) the hint is three lines, "{ wider · } narrower" a group of its own', () => {
  expect(hintLines(DOCKED_HINT, 67)).toEqual(THREE)
})

test('QM-LIST-3: docked at W = 52 (56) and W = 44 (48) the hint is the same three lines', () => {
  expect(hintLines(DOCKED_HINT, 52)).toEqual(THREE)
  expect(hintLines(DOCKED_HINT, 44)).toEqual(THREE)
})

test('QM-LIST-3: docked, the hint is three lines at every W from 44 to 96 and one line from 97, so the footer does not move as the width changes', () => {
  for (let w = 44; w <= 96; w++) expect(hintLines(DOCKED_HINT, w)).toEqual(THREE)
  expect(hintLines(DOCKED_HINT, 97)).toEqual([DOCKED_HINT])
  expect(hintLines(DOCKED_HINT, 120)).toEqual([DOCKED_HINT])
})

test('QM-LIST-3: docked narrower than 44 (by other means) neither bracket unit is split', () => {
  expect(hintLines(DOCKED_HINT, 40)).toEqual([
    'Enter opens · / filter',
    '[ latest · ] oldest',
    '{ wider · } narrower',
    'Esc to prompt · Alt+E close',
  ])
  expect(hintLines(DOCKED_HINT, 19)).toEqual([
    'Enter opens',
    '/ filter',
    '[ latest · ] oldest',
    '{ wider · } narrower',
    'Esc to prompt',
    'Alt+E close',
  ])
})

test('QM-LIST-3: not docked the hint lays out as before (two groups)', () => {
  expect(hintLines(PLAIN_HINT, 66)).toEqual(['Enter opens · / filter · [ latest · ] oldest', 'Esc to prompt · Alt+E close'])
  expect(hintLines(PLAIN_HINT, 40)).toEqual(['Enter opens · / filter', '[ latest · ] oldest', 'Esc to prompt · Alt+E close'])
})

test('QM-LIST-3: docked at 48/56/71 the clearing hint is padded to the three lines, so the footer keeps its height', () => {
  expect(listHintLines('', ON('q3'), 44, true)).toEqual(THREE)
  expect(listHintLines('ledger', IN_FIELD, 44, true)).toEqual(['Enter opens · Esc clears filter', 'Alt+E close', ''])
  expect(listHintLines('', ON('q3'), 52, true)).toEqual(THREE)
  expect(listHintLines('ledger', IN_FIELD, 52, true)).toEqual([CLEAR, '', ''])
  expect(listHintLines('', ON('q3'), 67, true)).toEqual(THREE)
  expect(listHintLines('ledger', IN_FIELD, 67, true)).toEqual([CLEAR, '', ''])
})

test('QM-LIST-3: not docked the footer keeps its old height', () => {
  expect(listHintLines('', ON('q3'), 66, false)).toEqual(['Enter opens · / filter · [ latest · ] oldest', 'Esc to prompt · Alt+E close'])
  expect(listHintLines('ledger', IN_FIELD, 66)).toEqual([CLEAR, ''])
})

// ---------------------------------------------------------------- the answer bar (QM-DET-4/12/14)

const itemsOf = (lines: { key: string; label: string }[][]) => lines.map(l => l.map(i => `${i.key} ${i.label}`))

test('QM-DET-4: docked, the bar adds { wider and } narrower between ] oldest and Esc prompt; not docked it is as before', () => {
  expect(detailHint(true).map(i => `${i.key} ${i.label}`)).toEqual([
    'b back',
    '←/→ prev/next',
    '[ latest',
    '] oldest',
    '{ wider',
    '} narrower',
    'Esc prompt',
    'Alt+E close',
  ])
  expect(detailHint(false)).toEqual(DETAIL_HINT)
})

const THREE_GROUPS = [['b back', '←/→ prev/next', '[ latest', '] oldest'], ['{ wider', '} narrower'], ['Esc prompt', 'Alt+E close']]

test('QM-DET-14: docked in a 71-column body (W = 67) the bar is three lines, "{ wider · } narrower" alone, then 37 spaces and "5 / 50"', () => {
  const bar = barLayout(67, '5 / 50', true)
  expect(itemsOf(bar.lines)).toEqual(THREE_GROUPS)
  expect(bar.gap).toBe(37)
})

test('QM-DET-14: docked in a 56-column body (W = 52) the bar is the same three lines, then 22 spaces', () => {
  const bar = barLayout(52, '5 / 50', true)
  expect(itemsOf(bar.lines)).toEqual(THREE_GROUPS)
  expect(bar.gap).toBe(22)
})

test('QM-DET-14: docked in a 48-column body (W = 44) the bar is the same three lines, the first exactly 44 columns, then 14 spaces', () => {
  const bar = barLayout(44, '5 / 50', true)
  expect(itemsOf(bar.lines)).toEqual(THREE_GROUPS)
  expect(bar.gap).toBe(14)
})

test('QM-DET-14: docked, the bar keeps three lines at the dock bodies 48, 51, 55, 63 and 71, the position ending the last at W', () => {
  const at = [48, 51, 55, 63, 71].map(body => {
    const bar = barLayout(body - 4, '5 / 50', true)
    return { lines: itemsOf(bar.lines), gap: bar.gap }
  })
  expect(at).toEqual([
    { lines: THREE_GROUPS, gap: 14 },
    { lines: THREE_GROUPS, gap: 17 },
    { lines: THREE_GROUPS, gap: 21 },
    { lines: THREE_GROUPS, gap: 29 },
    { lines: THREE_GROUPS, gap: 37 },
  ])
})

test('QM-DET-14: docked at every W from 44 to 120 the bar is three lines: there is no one-line form', () => {
  const heights = new Set(Array.from({ length: 77 }, (_, k) => barLayout(44 + k, '5 / 50', true).lines.length))
  expect([...heights]).toEqual([3])
})

test('QM-DET-14: docked with the widest position "131 / 131" at W = 44 the last line still fits, 11 spaces', () => {
  const bar = barLayout(44, '131 / 131', true)
  expect(itemsOf(bar.lines)).toEqual(THREE_GROUPS)
  expect(bar.gap).toBe(11)
})

test('QM-DET-14: "{ wider · } narrower" is never split and never joins another item, even where it would fit after "] oldest"', () => {
  // W = 100: the whole docked hint (94) would fit a line; docked it stays in its groups.
  expect(itemsOf(barLayout(100, '5 / 50', true).lines)).toEqual(THREE_GROUPS)
  const narrow = barLayout(20, '5 / 50', true)
  // W = 20: the first group wraps at W ("[ latest · ] oldest" is 19), the last at R = 12.
  expect(itemsOf(narrow.lines)).toEqual([['b back'], ['←/→ prev/next'], ['[ latest', '] oldest'], ['{ wider', '} narrower'], ['Esc prompt'], ['Alt+E close']])
})

test('QM-DET-14: docked below a 48-column body (W = 40) the first group wraps at W, four lines, then 10 spaces', () => {
  const bar = barLayout(40, '5 / 50', true)
  expect(itemsOf(bar.lines)).toEqual([['b back', '←/→ prev/next', '[ latest'], ['] oldest'], ['{ wider', '} narrower'], ['Esc prompt', 'Alt+E close']])
  expect(bar.gap).toBe(10)
})

test('QM-DET-14: docked, the last group wraps at R = W − P − 2, not at W', () => {
  // W = 30, "5 / 50": R = 22, so "Esc prompt · Alt+E close" (24) is two lines.
  const bar = barLayout(30, '5 / 50', true)
  expect(itemsOf(bar.lines).slice(-2)).toEqual([['Esc prompt'], ['Alt+E close']])
  expect(bar.gap).toBe(13)
})

test('QM-DET-14: not docked the bar is laid out as before', () => {
  expect(itemsOf(barLayout(66, '5 / 50').lines)).toEqual([['b back', '←/→ prev/next', '[ latest', '] oldest', 'Esc prompt'], ['Alt+E close']])
  expect(itemsOf(barLayout(66, '5 / 50', false).lines)).toEqual([['b back', '←/→ prev/next', '[ latest', '] oldest', 'Esc prompt'], ['Alt+E close']])
})
