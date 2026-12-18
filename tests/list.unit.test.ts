import { expect, test } from 'claude-code/testing'
import {
  answerTag,
  enterTarget,
  fieldEnterAction,
  fieldEscapeAction,
  filterAfterBack,
  filterKeyAction,
  isFilterRing,
  filterEntries,
  newestMatchKey,
  listHint,
  matchLabel,
  matchingIndexes,
  rowParts,
} from '../hooks/register'

// Answer tag (SPEC §3.4)

test('QM-LIST-8: an answer with a fenced code block is tagged code', () => {
  expect(answerTag('Here:\n\n```go\nfunc f() {}\n```\nDone.')).toBe('code')
})

test('QM-LIST-8: a fence indented by up to three spaces still counts as code', () => {
  expect(answerTag('Steps:\n   ```\nls\n   ```')).toBe('code')
})

test('QM-LIST-8: a fence that starts the answer counts as code', () => {
  expect(answerTag('```\nx\n```')).toBe('code')
})

test('QM-LIST-8: an answer with only inline backticks is tagged text', () => {
  expect(answerTag('Use `ls -la` and ``x`` here.')).toBe('text')
})

test('QM-LIST-8: backticks in the middle of a line are not a fence', () => {
  expect(answerTag('write ``` to start a block')).toBe('text')
})

test('QM-LIST-8: a fence indented four spaces is not a fence', () => {
  expect(answerTag('a\n    ```\nb')).toBe('text')
})

test('QM-LIST-8: plain prose is tagged text', () => {
  expect(answerTag('Rewind lists your prompts.')).toBe('text')
})

test('QM-LIST-9: a question with no answer yet has no tag', () => {
  expect(answerTag('')).toBe(undefined)
})

// Row layout (SPEC §3.4)

test('QM-LIST-4: a row is the number, a space, the preview, padding and the tag ending 2 columns short of the edge', () => {
  expect(rowParts(0, 2, { question: 'first question', answer: 'a' }, 30)).toEqual({
    number: '1',
    mark: '',
    preview: 'first question',
    pad: '        ',
    tag: 'text',
  })
})

test('QM-LIST-4: numbers are right-aligned to the width of the largest number', () => {
  expect(rowParts(2, 12, { question: 'q', answer: '' }, 40).number).toBe(' 3')
  expect(rowParts(11, 12, { question: 'q', answer: '' }, 40).number).toBe('12')
})

test('QM-LIST-4, QM-LIST-9: a question with no answer has no tag and no padding', () => {
  expect(rowParts(0, 1, { question: 'waiting', answer: '' }, 30)).toEqual({
    number: '1',
    mark: '',
    preview: 'waiting',
    pad: '',
    tag: undefined,
  })
})

test('QM-LIST-4: a row whose preview fills its width keeps one space before the tag', () => {
  const row = rowParts(0, 1, { question: 'x'.repeat(50), answer: '```\ny\n```' }, 30)
  expect(row.pad).toBe(' ')
  expect(row.tag).toBe('code')
  expect(`${row.number} ${row.preview}${row.pad}${row.tag}`.length).toBe(28)
})

test('QM-LIST-5: the preview collapses whitespace runs to one space', () => {
  expect(rowParts(0, 1, { question: 'a\n\n  b\tc', answer: '' }, 40).preview).toBe('a b c')
})

test('QM-LIST-6: a long preview is cut to body width minus number width minus 8, ending in …', () => {
  // 30 - 2 (number width of 12) - 8 = 20
  expect(rowParts(0, 12, { question: 'abcdefghijklmnopqrstuvwxyz', answer: '' }, 30).preview).toBe(
    'abcdefghijklmnopqrs…',
  )
})

test('QM-LIST-6: a preview exactly at the limit is not cut', () => {
  expect(rowParts(0, 1, { question: 'a'.repeat(21), answer: '' }, 30).preview).toBe('a'.repeat(21))
})

test('QM-LIST-6: the preview limit is never less than 10', () => {
  expect(rowParts(0, 1, { question: 'abcdefghijklmnop', answer: '' }, 12).preview).toBe('abcdefghi…')
})

// Filter matching (SPEC §3.6)

const QUESTIONS = ['First question', 'second QUESTION', 'Another\n  thing']

test('QM-FLT-2: an empty filter matches every question', () => {
  expect(matchingIndexes(QUESTIONS, '')).toEqual([0, 1, 2])
})

test('QM-FLT-2: the filter matches case-insensitively', () => {
  expect(matchingIndexes(QUESTIONS, 'question')).toEqual([0, 1])
  expect(matchingIndexes(QUESTIONS, 'SECOND')).toEqual([1])
})

test('QM-FLT-2: the filter matches the preview, whitespace collapsed', () => {
  expect(matchingIndexes(QUESTIONS, 'another thing')).toEqual([2])
})

test('QM-FLT-3: matches keep the indexes of all questions, so rows keep their numbers', () => {
  expect(matchingIndexes(QUESTIONS, 'thing')).toEqual([2])
})

test('QM-FLT-2: a filter that matches nothing gives no rows', () => {
  expect(matchingIndexes(QUESTIONS, 'zebra')).toEqual([])
})

test('QM-FLT-4: the count reads "1 match" for one and "<n> matches" otherwise', () => {
  expect(matchLabel(1)).toBe('1 match')
  expect(matchLabel(0)).toBe('0 matches')
  expect(matchLabel(3)).toBe('3 matches')
})

// The / key and the filter field (SPEC §3.6)

test('QM-FLT-7: / in the list, outside the field, moves into the filter field', () => {
  expect(filterKeyAction({ key: '/' }, -1, false)).toBe('focus')
})

test('QM-FLT-8: / while the field holds the keyboard is passed on to be typed', () => {
  expect(filterKeyAction({ key: '/' }, -1, true)).toBe('pass')
})

test('QM-FLT-8: / in the detail view is passed on', () => {
  expect(filterKeyAction({ key: '/' }, 0, false)).toBe('pass')
})

test('QM-FLT-7: / with Ctrl or Meta is passed on', () => {
  expect(filterKeyAction({ key: '/', ctrl: true }, -1, false)).toBe('pass')
  expect(filterKeyAction({ key: '/', meta: true }, -1, false)).toBe('pass')
})

test('QM-FLT-7: keys other than / are not taken by the / key logic', () => {
  expect(filterKeyAction({ key: 'escape' }, -1, false)).toBe('pass')
  expect(filterKeyAction({ key: 'a' }, -1, false)).toBe('pass')
})

test('QM-FLT-9: the highlight is on the filter field only when it moves onto the field', () => {
  expect(isFilterRing('filter')).toBe(true)
  expect(isFilterRing('q0')).toBe(false)
  expect(isFilterRing(undefined)).toBe(false)
})

test('QM-NAV-6, QM-NAV-7: the newest shown question, the top row, is the key of the newest match', () => {
  expect(newestMatchKey([0, 3, 7])).toBe('q7')
})

test('QM-NAV-6, QM-NAV-7: with no match there is no newest shown question', () => {
  expect(newestMatchKey([])).toBe(undefined)
})

test('QM-FLT-10: Enter in the field opens the newest matching question', () => {
  expect(enterTarget([0, 3, 7])).toBe(7)
})

test('QM-FLT-10, QM-LIST-4, QM-WIN-14: the question Enter in the field opens is the first shown row', () => {
  for (const matches of [[0, 3, 7], [0, 1, 2], [4]]) {
    expect(filterEntries(matches, Math.max(...matches) + 1, 5)[0]).toEqual({ kind: 'question', index: enterTarget(matches) })
  }
})

test('QM-FLT-10: Enter in the field with one match opens that question', () => {
  expect(enterTarget([2])).toBe(2)
})

test('QM-FLT-10: Enter in the field with an empty filter opens the newest question', () => {
  expect(enterTarget(matchingIndexes(QUESTIONS, ''))).toBe(QUESTIONS.length - 1)
})

test('QM-FLT-10: Enter in the field with no match opens nothing', () => {
  expect(enterTarget([])).toBe(undefined)
})

test('QM-FLT-12: Back keeps a filter that the open question matches', () => {
  expect(filterAfterBack('second', QUESTIONS, 1)).toBe('second')
})

test('QM-FLT-12: Back clears a filter that the open question does not match', () => {
  expect(filterAfterBack('second', QUESTIONS, 0)).toBe('')
})

// Enter in the filter field, taken before the field gets it (SPEC §3.6 QM-FLT-19)

const ON_FIELD = { inFilter: true, at: 'filter' }

test('QM-FLT-19: Enter in the list with the highlight on the filter field is taken, to open the newest match', () => {
  expect(fieldEnterAction({ key: 'return' }, -1, ON_FIELD)).toBe('open')
})

test('QM-FLT-19, QM-FLT-10: with a filter, Enter in the field is taken and opens the newest match', () => {
  expect(fieldEnterAction({ key: 'return' }, -1, ON_FIELD)).toBe('open')
  expect(enterTarget(matchingIndexes(QUESTIONS, 'question'))).toBe(1)
})

test('QM-FLT-19, QM-FLT-10: with an empty filter, Enter in the field is taken and opens the newest question', () => {
  expect(fieldEnterAction({ key: 'return' }, -1, ON_FIELD)).toBe('open')
  expect(enterTarget(matchingIndexes(QUESTIONS, ''))).toBe(2)
})

test('QM-FLT-19, QM-FLT-10: with a filter matching nothing, Enter in the field is still taken, so the field keeps its text, and opens nothing', () => {
  expect(fieldEnterAction({ key: 'return' }, -1, ON_FIELD)).toBe('open')
  expect(enterTarget(matchingIndexes(QUESTIONS, 'zebra'))).toBe(undefined)
})

test("QM-FLT-19, QM-LIST-7: Enter with a question's button highlighted is passed on, so that question opens", () => {
  expect(fieldEnterAction({ key: 'return' }, -1, { inFilter: false, at: 'q1' })).toBe('pass')
})

test('QM-FLT-19: Enter is passed on when the record has the field flag but names another element', () => {
  expect(fieldEnterAction({ key: 'return' }, -1, { inFilter: true, at: 'q1' })).toBe('pass')
  expect(fieldEnterAction({ key: 'return' }, -1, { inFilter: false, at: 'filter' })).toBe('pass')
})

test('QM-FLT-19: Enter with the highlight on nothing recorded is passed on', () => {
  expect(fieldEnterAction({ key: 'return' }, -1, { inFilter: false, at: '' })).toBe('pass')
})

test('QM-FLT-19: Enter in the detail view is passed on, even with a stale record on the field', () => {
  expect(fieldEnterAction({ key: 'return' }, 0, ON_FIELD)).toBe('pass')
  expect(fieldEnterAction({ key: 'return' }, 2, ON_FIELD)).toBe('pass')
})

test('QM-FLT-19: Enter with Ctrl, Meta or Shift in the field is passed on', () => {
  expect(fieldEnterAction({ key: 'return', ctrl: true }, -1, ON_FIELD)).toBe('pass')
  expect(fieldEnterAction({ key: 'return', meta: true }, -1, ON_FIELD)).toBe('pass')
  expect(fieldEnterAction({ key: 'return', shift: true }, -1, ON_FIELD)).toBe('pass')
})

test('QM-FLT-19: keys other than Enter in the field are passed on', () => {
  expect(fieldEnterAction({ key: 'a' }, -1, ON_FIELD)).toBe('pass')
  expect(fieldEnterAction({ key: 'backspace' }, -1, ON_FIELD)).toBe('pass')
  expect(fieldEnterAction({ key: 'escape' }, -1, ON_FIELD)).toBe('pass')
})

// Esc in the filter field clears a filter first (SPEC §3.6 QM-FLT-11)

test('QM-FLT-11: Esc in the field with a filter is taken, to clear the filter', () => {
  expect(fieldEscapeAction({ key: 'escape' }, -1, ON_FIELD, 'ledger')).toBe('clear')
})

test('QM-FLT-11: Esc in the field with a filter of only spaces still clears it', () => {
  expect(fieldEscapeAction({ key: 'escape' }, -1, ON_FIELD, '  ')).toBe('clear')
})

test('QM-FLT-11: Esc in the field with an empty filter is passed on, so one press reaches the prompt', () => {
  expect(fieldEscapeAction({ key: 'escape' }, -1, ON_FIELD, '')).toBe('pass')
})

test("QM-FLT-11, QM-FLT-14: Esc with a question's button highlighted is passed on, filter or not", () => {
  expect(fieldEscapeAction({ key: 'escape' }, -1, { inFilter: false, at: 'q1' }, 'ledger')).toBe('pass')
  expect(fieldEscapeAction({ key: 'escape' }, -1, { inFilter: true, at: 'q1' }, 'ledger')).toBe('pass')
})

test('QM-FLT-11: Esc in the detail view is passed on, even with a stale record on the field', () => {
  expect(fieldEscapeAction({ key: 'escape' }, 0, ON_FIELD, 'ledger')).toBe('pass')
})

test('QM-FLT-11: Esc with Ctrl, Meta or Shift is passed on', () => {
  expect(fieldEscapeAction({ key: 'escape', ctrl: true }, -1, ON_FIELD, 'ledger')).toBe('pass')
  expect(fieldEscapeAction({ key: 'escape', meta: true }, -1, ON_FIELD, 'ledger')).toBe('pass')
  expect(fieldEscapeAction({ key: 'escape', shift: true }, -1, ON_FIELD, 'ledger')).toBe('pass')
})

test('QM-FLT-11: keys other than Esc are not taken by the Esc logic', () => {
  expect(fieldEscapeAction({ key: 'return' }, -1, ON_FIELD, 'ledger')).toBe('pass')
  expect(fieldEscapeAction({ key: 'backspace' }, -1, ON_FIELD, 'ledger')).toBe('pass')
})

// The list's hint line (SPEC §3.4 QM-LIST-3)

const HINT = 'Enter opens · / filter · [ latest · ] oldest · Esc to prompt · Alt+E close'
const CLEAR_HINT = 'Enter opens · Esc clears filter · Alt+E close'

test('QM-LIST-3: with a filter and the field holding the keyboard, the hint names Esc clearing the filter', () => {
  expect(listHint('ledger', ON_FIELD)).toBe(CLEAR_HINT)
})

test('QM-LIST-3: with an empty filter in the field, the hint is the usual one', () => {
  expect(listHint('', ON_FIELD)).toBe(HINT)
})

test('QM-LIST-3: with a filter but a question highlighted, the hint is the usual one, as Esc goes to the prompt', () => {
  expect(listHint('ledger', { inFilter: false, at: 'q1' })).toBe(HINT)
  expect(listHint('ledger', { inFilter: false, at: '' })).toBe(HINT)
})

test('QM-LIST-3: the hint naming Esc clearing the filter is no wider than the usual one', () => {
  expect(CLEAR_HINT.length).toBe(45)
  expect(HINT.length).toBe(74)
})

