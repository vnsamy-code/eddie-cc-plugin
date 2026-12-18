import { expect, test } from 'claude-code/testing'
import {
  GREETING_COLUMNS,
  GREETING_EMOJI,
  GREETING_WORDS,
  greetingAfterDrawing,
  greetingAfterKey,
  greetingCells,
  greetingFor,
  greetingLine,
  inGreetingSeason,
  type PaneKey,
} from '../hooks/register'

// The split view's seasonal greeting (SPEC QM-SPLIT-18): the date window,
// the first-open flag and the layout. Dates are built in the local time
// zone (new Date(y, m, d, h, min)), so they hold in any zone.

const GREETING = '  🎄 🌟  Merry Christmas  🎅 🎁'
const text = (line: NonNullable<ReturnType<typeof greetingLine>>) =>
  `${line.indent}${line.before}${line.gap}${line.words}${line.gap}${line.after}`

// ---------------------------------------------------------------- the date window

test('QM-SPLIT-18: November 30, 23:59 local, is out of the window', () => {
  expect(inGreetingSeason(new Date(2026, 10, 30, 23, 59))).toBe(false)
})

test('QM-SPLIT-18: December 1, 00:00 local, is in the window', () => {
  expect(inGreetingSeason(new Date(2026, 11, 1, 0, 0))).toBe(true)
})

test('QM-SPLIT-18: mid-December is in the window', () => {
  expect(inGreetingSeason(new Date(2026, 11, 17, 12, 0))).toBe(true)
})

test('QM-SPLIT-18: December 26, 23:59 local, is in the window', () => {
  expect(inGreetingSeason(new Date(2026, 11, 26, 23, 59))).toBe(true)
})

test('QM-SPLIT-18: December 27, 00:00 local, is out of the window', () => {
  expect(inGreetingSeason(new Date(2026, 11, 27, 0, 0))).toBe(false)
})

test('QM-SPLIT-18: January 1 is out of the window', () => {
  expect(inGreetingSeason(new Date(2027, 0, 1, 12, 0))).toBe(false)
})

test('QM-SPLIT-18: the 1st to 26th of another month are out of the window', () => {
  expect(inGreetingSeason(new Date(2026, 10, 15, 12, 0))).toBe(false)
  expect(inGreetingSeason(new Date(2027, 0, 26, 12, 0))).toBe(false)
})

// ---------------------------------------------------------------- the emoji and their width

test('QM-SPLIT-18: the emoji are the tree, the star, Santa and the gift, in that order', () => {
  expect(GREETING_EMOJI).toEqual(['🎄', '🌟', '🎅', '🎁'])
  expect(GREETING_EMOJI.map(e => e.codePointAt(0))).toEqual([0x1f384, 0x1f31f, 0x1f385, 0x1f381])
})

test('QM-SPLIT-18: each emoji is one code point, with no variation selector or joiner', () => {
  for (const e of GREETING_EMOJI) {
    expect([...e].length).toBe(1)
    expect(e.codePointAt(0)! > 0xffff).toBe(true)
  }
  expect(/[︎️‍]/u.test(text(greetingLine(67)!))).toBe(false)
})

test('QM-SPLIT-18: each emoji counts 2 columns, a plain character 1', () => {
  for (const e of GREETING_EMOJI) expect(greetingCells(e)).toBe(2)
  expect(greetingCells(GREETING_WORDS)).toBe(15)
  expect(greetingCells('')).toBe(0)
})

test('QM-SPLIT-18: the greeting is 29 columns, 31 with its 2-column indent', () => {
  expect(greetingCells(GREETING.slice(2))).toBe(29)
  expect(GREETING_COLUMNS).toBe(31)
  expect(greetingCells(text(greetingLine(67)!))).toBe(31)
})

// ---------------------------------------------------------------- the layout

test('QM-SPLIT-18: at W = 67 the line is the indent, "🎄 🌟", 2 spaces, the words, 2 spaces, "🎅 🎁"', () => {
  expect(greetingLine(67)).toEqual({ indent: '  ', before: '🎄 🌟', gap: '  ', words: 'Merry Christmas', after: '🎅 🎁' })
  expect(text(greetingLine(67)!)).toBe(GREETING)
})

test('QM-SPLIT-18: at W = 44 (a 48-column dock) the same line, 13 columns spare', () => {
  expect(text(greetingLine(44)!)).toBe(GREETING)
  expect(44 - greetingCells(text(greetingLine(44)!))).toBe(13)
})

test('QM-SPLIT-18: at W = 31 it fits exactly; at 30 nothing is drawn, never a cut line', () => {
  expect(text(greetingLine(31)!)).toBe(GREETING)
  expect(greetingLine(30)).toBe(undefined)
})

test('QM-SPLIT-18: at small widths (20, 12, 1, 0) nothing is drawn', () => {
  for (const w of [20, 12, 1, 0]) expect(greetingLine(w)).toBe(undefined)
})

test('QM-SPLIT-18: the words sit between the emoji pairs with two spaces each side, the pairs one space apart', () => {
  const line = greetingLine(67)!
  expect(line.before).toBe(`${GREETING_EMOJI[0]} ${GREETING_EMOJI[1]}`)
  expect(line.after).toBe(`${GREETING_EMOJI[2]} ${GREETING_EMOJI[3]}`)
  expect(line.gap).toBe('  ')
  expect(line.indent).toBe('  ')
})

// ---------------------------------------------------------------- whether it is drawn

const DEC_17 = new Date(2026, 11, 17, 12, 0)

test('QM-SPLIT-18: not spent, in season, wide enough: the line', () => {
  expect(greetingFor(67, false, DEC_17)).toEqual(greetingLine(67))
})

test('QM-SPLIT-18: spent: nothing, in season or not', () => {
  expect(greetingFor(67, true, DEC_17)).toBe(undefined)
})

test('QM-SPLIT-18: out of season: nothing', () => {
  expect(greetingFor(67, false, new Date(2026, 11, 27, 0, 0))).toBe(undefined)
  expect(greetingFor(67, false, new Date(2026, 10, 30, 23, 59))).toBe(undefined)
})

test('QM-SPLIT-18: the clock not read: nothing', () => {
  expect(greetingFor(67, false, undefined)).toBe(undefined)
})

test('QM-SPLIT-18: too narrow: nothing', () => {
  expect(greetingFor(30, false, DEC_17)).toBe(undefined)
})

// ---------------------------------------------------------------- the first-open flag: keys

const SPENDING: PaneKey[] = [
  { do: 'reveal' },
  { do: 'show', index: 3 },
  { do: 'leave' },
  { do: 'close' },
]

const KEEPING: PaneKey[] = [
  { do: 'pass' },
  { do: 'stay' },
  { do: 'step', action: 'abovePrompt:next', to: 'q28' },
  { do: 'focus', to: 'filter' },
  { do: 'clear' },
  { do: 'hide' },
  { do: 'roll', start: 1, to: 'q25' },
  { do: 'jump', start: 25, to: 'q4' },
  { do: 'resize', action: 'pane:grow' },
  { do: 'resize', action: 'pane:shrink' },
]

test('QM-SPLIT-18 a: the first Enter on a row (reveal) spends it', () => {
  expect(greetingAfterKey(false, { do: 'reveal' })).toBe(true)
})

test('QM-SPLIT-18 a: Enter that opens the detail view (show) spends it', () => {
  expect(greetingAfterKey(false, { do: 'show', index: 3 })).toBe(true)
})

test('QM-SPLIT-18 a: Esc passed on, the keyboard leaving the pane, spends it', () => {
  expect(greetingAfterKey(false, { do: 'leave' })).toBe(true)
})

test('QM-SPLIT-18 a: Alt+E closing the pane spends it', () => {
  expect(greetingAfterKey(false, { do: 'close' })).toBe(true)
})

test('QM-SPLIT-18 b: ↑/↓ steps, rolls, jumps, the filter key, Esc clearing, h, { } and keys passed on or taken keep it', () => {
  for (const action of KEEPING) expect([action.do, greetingAfterKey(false, action)]).toEqual([action.do, false])
})

test('QM-SPLIT-18 a: once spent, no key brings it back', () => {
  for (const action of [...SPENDING, ...KEEPING]) expect([action.do, greetingAfterKey(true, action)]).toEqual([action.do, true])
})

// ---------------------------------------------------------------- the first-open flag: drawings

test('QM-SPLIT-18 a: a drawing while the pane does not hold the keyboard spends it', () => {
  expect(greetingAfterDrawing(false, { isFocused: false, detail: false })).toBe(true)
})

test('QM-SPLIT-18 a: a drawing of the detail view spends it', () => {
  expect(greetingAfterDrawing(false, { isFocused: true, detail: true })).toBe(true)
})

test('QM-SPLIT-18 b: a drawing of the list with the keyboard keeps it, and one with focus unknown (off the terminal)', () => {
  expect(greetingAfterDrawing(false, { isFocused: true, detail: false })).toBe(false)
  expect(greetingAfterDrawing(false, { isFocused: undefined, detail: false })).toBe(false)
})

test('QM-SPLIT-18 a: once spent, a focused list drawing does not bring it back', () => {
  expect(greetingAfterDrawing(true, { isFocused: true, detail: false })).toBe(true)
})

// ---------------------------------------------------------------- sequences

/** A run: drawings and keys applied in order, the greeting's presence after each (in season, W = 67). */
function run(steps: ({ key: PaneKey } | { draw: { isFocused?: boolean; detail: boolean } })[]) {
  let spent = false
  return steps.map(step => {
    spent = 'key' in step ? greetingAfterKey(spent, step.key) : greetingAfterDrawing(spent, step.draw)
    return greetingFor(67, spent, DEC_17) !== undefined
  })
}

const LIST = { draw: { isFocused: true, detail: false } }

test('QM-SPLIT-18: first open, ↓, ↓, ↑: shown throughout; Enter reveals: gone; h: still gone', () => {
  expect(
    run([
      LIST,
      { key: { do: 'step', action: 'abovePrompt:next', to: 'q28' } },
      { key: { do: 'step', action: 'abovePrompt:next', to: 'q27' } },
      { key: { do: 'step', action: 'abovePrompt:previous', to: 'q28' } },
      { key: { do: 'reveal' } },
      LIST,
      { key: { do: 'hide' } },
      LIST,
    ]),
  ).toEqual([true, true, true, true, false, false, false, false])
})

test('QM-SPLIT-18: first open, Esc to the prompt, re-entry: gone for good', () => {
  expect(run([LIST, { key: { do: 'leave' } }, { draw: { isFocused: false, detail: false } }, LIST])).toEqual([true, false, false, false])
})

test('QM-SPLIT-18: first open, a click into the prompt (an unfocused drawing), back in: gone', () => {
  expect(run([LIST, { draw: { isFocused: false, detail: false } }, LIST])).toEqual([true, false, false])
})

test('QM-SPLIT-18: first open, Alt+E close, reopen: gone', () => {
  expect(run([LIST, { key: { do: 'close' } }, LIST])).toEqual([true, false, false])
})

test('QM-SPLIT-18: first open, / into the filter, Esc clearing it, a roll: kept', () => {
  expect(
    run([LIST, { key: { do: 'focus', to: 'filter' } }, LIST, { key: { do: 'clear' } }, { key: { do: 'roll', start: 1, to: 'q25' } }, LIST]),
  ).toEqual([true, true, true, true, true, true])
})

test('QM-SPLIT-18: Enter in the filter field opens the detail view: gone, and not back after b', () => {
  expect(run([LIST, { key: { do: 'show', index: 27 } }, { draw: { isFocused: true, detail: true } }, LIST])).toEqual([true, false, false, false])
})
