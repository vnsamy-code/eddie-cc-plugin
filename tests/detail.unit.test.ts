import { expect, test } from 'claude-code/testing'
import {
  backWrites,
  barLayout,
  contentColumns,
  DETAIL_HINT,
  detailKeyAction,
  positionText,
  questionLines,
  echoLines,
  answerColumns,
  ECHO_MARK,
  ANSWER_MARK,
} from '../hooks/register'

// The detail view's pure parts (SPEC §3.5, §3.8): the bottom bar's width
// maths, the question's 2-line cut, and the keys b/p/n/←/→.

const POSTGRES =
  'Give me the Postgres schema for the idempotency table and the charges table, with constraints and indexes, and explain each column in a table.'

// The four hint items, by their text, one array per bar line.
const itemsOf = (lines: { key: string; label: string }[][]) => lines.map(l => l.map(i => `${i.key} ${i.label}`))

// ---------------------------------------------------------------- bottom bar

test('QM-DET-4: the hint items are b back, ←/→ prev/next, [ latest, ] oldest, Esc prompt, Alt+E close, in that order', () => {
  expect(DETAIL_HINT).toEqual([
    { key: 'b', label: 'back' },
    { key: '←/→', label: 'prev/next' },
    { key: '[', label: 'latest' },
    { key: ']', label: 'oldest' },
    { key: 'Esc', label: 'prompt' },
    { key: 'Alt+E', label: 'close' },
  ])
})

test('QM-DET-13: the position reads "<N> / <total>" with N the 1-based question number', () => {
  expect(positionText(4, 50)).toBe('5 / 50')
  expect(positionText(0, 50)).toBe('1 / 50')
  expect(positionText(49, 50)).toBe('50 / 50')
  expect(positionText(0, 1)).toBe('1 / 1')
})

test('QM-DET-14: in a 70-column dock body (content 66) the bar is two lines, "Alt+E close" then 49 spaces and "5 / 50" on the second', () => {
  const w = contentColumns(70, 'dock')
  expect(w).toBe(66)
  const bar = barLayout(w, '5 / 50')
  expect(itemsOf(bar.lines)).toEqual([['b back', '←/→ prev/next', '[ latest', '] oldest', 'Esc prompt'], ['Alt+E close']])
  expect(bar.gap).toBe(49)
})

test('QM-DET-14: in a 44-column dock body (content 40) the hint is three lines and the position ends the third after 23 spaces', () => {
  const w = contentColumns(44, 'dock')
  expect(w).toBe(40)
  const bar = barLayout(w, '5 / 50')
  expect(itemsOf(bar.lines)).toEqual([
    ['b back', '←/→ prev/next'],
    ['[ latest', '] oldest', 'Esc prompt'],
    ['Alt+E close'],
  ])
  expect(bar.gap).toBe(23)
})

test('QM-DET-14: a wider position leaves less room: "50 / 50" at content 40 moves "Esc prompt" down, with 9 spaces', () => {
  const bar = barLayout(40, '50 / 50')
  expect(itemsOf(bar.lines)).toEqual([
    ['b back', '←/→ prev/next'],
    ['[ latest', '] oldest'],
    ['Esc prompt', 'Alt+E close'],
  ])
  expect(bar.gap).toBe(9)
})

test('QM-DET-14: the hint stays on one line while it fits in the content width less the position and 2 columns (79 = 71 + 2 + 6)', () => {
  expect(barLayout(79, '5 / 50')).toEqual({ lines: [DETAIL_HINT], gap: 2 })
})

test('QM-DET-14: one column fewer than the one-line fit wraps the last item onto its own line', () => {
  const bar = barLayout(78, '5 / 50')
  expect(itemsOf(bar.lines)).toEqual([['b back', '←/→ prev/next', '[ latest', '] oldest', 'Esc prompt'], ['Alt+E close']])
  expect(bar.gap).toBe(61)
})

test('QM-DET-14: an item wider than the room still starts its own line, one item per line in a very narrow pane', () => {
  const bar = barLayout(20, '5 / 50')
  expect(itemsOf(bar.lines)).toEqual([['b back'], ['←/→ prev/next'], ['[ latest'], ['] oldest'], ['Esc prompt'], ['Alt+E close']])
  expect(bar.gap).toBe(3)
})

test('QM-DET-14: the position always keeps at least 2 spaces before it, even when the last line leaves less', () => {
  const bar = barLayout(18, '5 / 50')
  expect(itemsOf(bar.lines).at(-1)).toEqual(['Alt+E close'])
  expect(bar.gap).toBe(2)
})

// ---------------------------------------------------------------- question

test('QM-DET-5: a question that fits one line is one line, unchanged', () => {
  expect(questionLines('Why is that?', 40)).toEqual(['Why is that?'])
})

test('QM-DET-5: whitespace runs, newlines included, collapse to single spaces and the ends are trimmed', () => {
  expect(questionLines('  Now the nasty case:\n\nthe API   node  ', 40)).toEqual(['Now the nasty case: the API node'])
})

test('QM-DET-5, QM-DET-15: a question of exactly two lines is kept whole, with no "…"', () => {
  expect(questionLines('aaaa bbbb cccc dddd', 9)).toEqual(['aaaa bbbb', 'cccc dddd'])
})

test('QM-DET-15: the example at a wrap width of 50 wraps greedily and cuts the second line with "…"', () => {
  expect(questionLines(POSTGRES, 50)).toEqual([
    'Give me the Postgres schema for the idempotency',
    'table and the charges table, with constraints and…',
  ])
})

test('QM-DET-5, QM-DET-15: the question wraps at W − 2, for the "> " gutter: at W = 52 the SPEC example', () => {
  expect(echoLines(POSTGRES, 52)).toEqual([
    'Give me the Postgres schema for the idempotency',
    'table and the charges table, with constraints and…',
  ])
})

test('QM-DET-5: at W = 58 the same question reads as in the SPEC drawing', () => {
  expect(echoLines(POSTGRES, 58)).toEqual([
    'Give me the Postgres schema for the idempotency table',
    'and the charges table, with constraints and indexes, an…',
  ])
})

test('QM-DET-5, QM-DET-11: the gutters are a dim "> " before the question and "⏺" before the answer', () => {
  expect(ECHO_MARK).toBe('> ')
  expect(ANSWER_MARK).toBe('⏺')
})

test('QM-DET-11: the answer is W − 2 columns wide, after its 2-column gutter, and never less than 1', () => {
  expect(answerColumns(66)).toBe(64)
  expect(answerColumns(40)).toBe(38)
  expect(answerColumns(3)).toBe(1)
  expect(answerColumns(1)).toBe(1)
})

test('QM-DET-15: at the narrowest the wrap width is 1', () => {
  expect(echoLines('ab', 2)).toEqual(['a', 'b'])
})

test('QM-DET-5: a full second line is shortened to the width minus 1 before the "…"', () => {
  expect(questionLines('aaaa bbbb cccc dddd eeee', 9)).toEqual(['aaaa bbbb', 'cccc ddd…'])
})

test('QM-DET-5: a space left at the end of the shortened second line is dropped before the "…"', () => {
  expect(questionLines('aaaaaa bbbb c eeeeee', 6)).toEqual(['aaaaaa', 'bbbb…'])
})

test('QM-DET-15: a word wider than the width is broken into pieces of the width', () => {
  expect(questionLines('abcdefghij', 4)).toEqual(['abcd', 'efg…'])
  expect(questionLines('ab abcdefgh', 4)).toEqual(['ab', 'abc…'])
})

test('QM-DET-15: a word exactly the width fills a line', () => {
  expect(questionLines('abcd efgh', 4)).toEqual(['abcd', 'efgh'])
})

// ---------------------------------------------------------------- keys

const COUNT = 50

test('QM-DET-7: b in the detail view goes back', () => {
  expect(detailKeyAction({ key: 'b' }, 4, COUNT)).toEqual({ do: 'back' })
})

test('QM-DET-7: b on the first and the last question goes back too', () => {
  expect(detailKeyAction({ key: 'b' }, 0, COUNT)).toEqual({ do: 'back' })
  expect(detailKeyAction({ key: 'b' }, 49, COUNT)).toEqual({ do: 'back' })
})

test('QM-DET-8: p in the detail view shows the previous question', () => {
  expect(detailKeyAction({ key: 'p' }, 4, COUNT)).toEqual({ do: 'show', index: 3 })
})

test('QM-DET-9: n in the detail view shows the next question', () => {
  expect(detailKeyAction({ key: 'n' }, 4, COUNT)).toEqual({ do: 'show', index: 5 })
})

test('QM-NAV-1: ← in the detail view shows the previous question', () => {
  expect(detailKeyAction({ key: 'left' }, 4, COUNT)).toEqual({ do: 'show', index: 3 })
})

test('QM-NAV-2: → in the detail view shows the next question', () => {
  expect(detailKeyAction({ key: 'right' }, 4, COUNT)).toEqual({ do: 'show', index: 5 })
})

test('QM-NAV-3: ← and p on the first question are taken and do nothing', () => {
  expect(detailKeyAction({ key: 'left' }, 0, COUNT)).toEqual({ do: 'stay' })
  expect(detailKeyAction({ key: 'p' }, 0, COUNT)).toEqual({ do: 'stay' })
})

test('QM-NAV-3: → and n on the last question are taken and do nothing', () => {
  expect(detailKeyAction({ key: 'right' }, 49, COUNT)).toEqual({ do: 'stay' })
  expect(detailKeyAction({ key: 'n' }, 49, COUNT)).toEqual({ do: 'stay' })
})

test('QM-NAV-3: with a single question, every move is taken and does nothing', () => {
  for (const key of ['left', 'right', 'p', 'n']) expect(detailKeyAction({ key }, 0, 1)).toEqual({ do: 'stay' })
})

test('QM-NAV-2, QM-DET-9: the second-to-last question moves to the last', () => {
  expect(detailKeyAction({ key: 'n' }, 48, COUNT)).toEqual({ do: 'show', index: 49 })
})

test('QM-NAV-4: b, p, n, ← and → in the list view are passed on', () => {
  for (const key of ['b', 'p', 'n', 'left', 'right']) expect(detailKeyAction({ key }, -1, COUNT)).toEqual({ do: 'pass' })
})

test('QM-LIST-2, QM-NAV-4: a selected index past the last question is the list view, so the keys are passed on', () => {
  for (const key of ['b', 'p', 'n', 'left', 'right']) expect(detailKeyAction({ key }, 50, COUNT)).toEqual({ do: 'pass' })
})

test('QM-NAV-5: b, p, n, ← and → with Ctrl or Meta are passed on', () => {
  for (const key of ['b', 'p', 'n', 'left', 'right']) {
    expect(detailKeyAction({ key, ctrl: true }, 4, COUNT)).toEqual({ do: 'pass' })
    expect(detailKeyAction({ key, meta: true }, 4, COUNT)).toEqual({ do: 'pass' })
  }
})

test('QM-NAV-8: ↑, ↓ and the page keys in the detail view are passed on, so Claude Code scrolls the answer', () => {
  for (const key of ['up', 'down', 'pageup', 'pagedown']) expect(detailKeyAction({ key }, 4, COUNT)).toEqual({ do: 'pass' })
})

test('QM-DET-7: any other key in the detail view is passed on', () => {
  for (const key of ['x', 'q', 'return', 'escape', '/']) expect(detailKeyAction({ key }, 4, COUNT)).toEqual({ do: 'pass' })
})

// ---------------------------------------------------------------- Back

const QUESTIONS = ['first question', 'second question', 'Third Thing']

test('QM-DET-7: Back writes the list view, highlights the question that was open, then scrolls its row into view', () => {
  expect(backWrites(2, '', QUESTIONS, false)).toEqual({ selected: -1, reveal: 'q2', focus: 'q2' })
})

test('QM-DET-7, QM-FLT-12, QM-FLT-15: Back keeps a filter the open question matches, writing no filter', () => {
  expect(backWrites(1, 'second', QUESTIONS, false)).toEqual({ selected: -1, reveal: 'q1', focus: 'q1' })
})

test('QM-DET-7, QM-FLT-12: Back clears a filter the open question does not match', () => {
  expect(backWrites(0, 'second', QUESTIONS, false)).toEqual({ filter: '', selected: -1, reveal: 'q0', focus: 'q0' })
})

test('QM-FLT-18, QM-FLT-12: with the fuzzy setting, Back keeps a filter the open question matches fuzzily', () => {
  expect(backWrites(0, 'fst qst', QUESTIONS, true)).toEqual({ selected: -1, reveal: 'q0', focus: 'q0' })
  expect(backWrites(2, 'fst qst', QUESTIONS, true)).toEqual({ filter: '', selected: -1, reveal: 'q2', focus: 'q2' })
})

test('QM-FLT-20, QM-DET-7: Back from the answer opened by Enter reaching the field (filter emptied) writes the list view only, highlighting that question', () => {
  expect(backWrites(1, '', QUESTIONS, false)).toEqual({ selected: -1, reveal: 'q1', focus: 'q1' })
})

test('QM-DET-7: Back scrolls to and highlights the same row, for an old question far down the newest-first list', () => {
  const fifty = Array.from({ length: 50 }, (_, i) => `question ${i + 1}`)
  expect(backWrites(11, '', fifty, false)).toEqual({ selected: -1, reveal: 'q11', focus: 'q11' })
})

test('QM-DET-7: Back lists its moves in order: the highlight, then the scroll (the row exists only once the list is drawn)', () => {
  expect(Object.keys(backWrites(0, 'second', QUESTIONS, false))).toEqual(['filter', 'selected', 'focus', 'reveal'])
  expect(Object.keys(backWrites(2, '', QUESTIONS, false))).toEqual(['selected', 'focus', 'reveal'])
})
