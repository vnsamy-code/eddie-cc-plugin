import { expect, test } from 'claude-code/testing'
import type { SessionMessage } from 'claude-code'
import { compactMarkRows, compactMarks, isCompactionSummary, pairUp, redrawsAfterCompact, rowParts } from '../hooks/register'

const user = (text: string): SessionMessage => ({ role: 'user', text, toolUses: [] })
const claude = (text: string): SessionMessage => ({ role: 'assistant', text, toolUses: [] })

// The compaction summary as Claude Code 2.1.346 wrote it (opening seen live; the rest abridged).
const SUMMARY = [
  'This session is being continued from a previous conversation that ran out of context. The summary below covers the earlier portion of the conversation.',
  '',
  'Summary:',
  '1. Primary Request and Intent: the user asked for single words.',
].join('\n')

// The /compact command's own rows, as `$.session.messages()` returned them live.
const COMPACT_COMMAND = [
  user('<command-name>/compact</command-name>\n            <command-message>compact</command-message>\n            <command-args></command-args>'),
  user('<local-command-stdout>\u001b[2mCompacted (ctrl+o to see full summary)\u001b[22m</local-command-stdout>'),
]

// History before the compaction; the reply to the last prompt ("42") is moved after the summary.
const HISTORY = [
  user('Reply with only the word apple'),
  claude('apple'),
  user('Reply with only the word banana'),
  claude('banana'),
  user('Reply with only a one-line Python code block that prints hi, nothing else'),
  claude('```python\nprint("hi")\n```'),
  user('Reply with only the word cherry'),
  claude('cherry'),
  user('Reply with only the number 42'),
]

// The rows of a running session right after /compact (seen live).
const LIVE = [...HISTORY, user(SUMMARY), claude('42'), ...COMPACT_COMMAND]

// The rows after a resume with --continue: only what follows the compaction, the summary first (seen live).
const RESUMED = [
  user(SUMMARY),
  claude('42'),
  ...COMPACT_COMMAND,
  user('Reply with only the word elderberry'),
  claude('elderberry'),
]

test('QM-EXT-10: the live rows after /compact give the 5 prompts, and no summary row', () => {
  expect(pairUp(LIVE).map(p => p.question)).toEqual([
    'Reply with only the word apple',
    'Reply with only the word banana',
    'Reply with only a one-line Python code block that prints hi, nothing else',
    'Reply with only the word cherry',
    'Reply with only the number 42',
  ])
})

test('QM-EXT-10, QM-EXT-9: the reply kept after the summary joins the answer of the question before it', () => {
  expect(pairUp(LIVE)[4]).toEqual({ question: 'Reply with only the number 42', answer: '42' })
})

test('QM-EXT-10, QM-EXT-7: resumed, the summary comes first, its kept reply is discarded, and the next prompt is question 1', () => {
  expect(pairUp(RESUMED)).toEqual([{ question: 'Reply with only the word elderberry', answer: 'elderberry' }])
})

test('QM-EXT-10: a summary with leading whitespace is still a summary', () => {
  expect(isCompactionSummary(`\n  ${SUMMARY}`)).toBe(true)
  expect(pairUp([user('ask'), user(`\n  ${SUMMARY}`), claude('reply')])).toEqual([{ question: 'ask', answer: 'reply' }])
})

test('QM-EXT-10: a prompt that mentions the summary text anywhere but at its start is a question', () => {
  const prompt = 'Why does it say "This session is being continued from a previous conversation"?'
  expect(isCompactionSummary(prompt)).toBe(false)
  expect(pairUp([user(prompt)]).map(p => p.question)).toEqual([prompt])
})

test('QM-EXT-10: a prompt that is not a summary is not taken for one', () => {
  expect(isCompactionSummary('Reply with only the word apple')).toBe(false)
  expect(isCompactionSummary('')).toBe(false)
})

test('QM-EXT-11: the live rows put the marker after the 5 prompts', () => {
  expect(compactMarks(LIVE)).toEqual([5])
})

test('QM-EXT-11: the resumed rows put the marker before every prompt', () => {
  expect(compactMarks(RESUMED)).toEqual([0])
})

test('QM-EXT-11: a prompt after the compaction is placed after the marker', () => {
  const rows = [...LIVE, user('Reply with only the word elderberry'), claude('elderberry')]
  expect(compactMarks(rows)).toEqual([5])
  expect(pairUp(rows).map(p => p.question).at(-1)).toBe('Reply with only the word elderberry')
})

test('QM-EXT-11: two compactions give two markers, in order', () => {
  const rows = [user('one'), user(SUMMARY), user('two'), user('three'), user(SUMMARY)]
  expect(compactMarks(rows)).toEqual([1, 3])
})

test('QM-EXT-11: without a compaction there is no marker', () => {
  expect(compactMarks(HISTORY)).toEqual([])
  expect(compactMarks([])).toEqual([])
})

test('QM-LIST-11: question numbers count questions only, not summaries', () => {
  const rows = [...LIVE, user('Reply with only the word elderberry'), claude('elderberry')]
  const pairs = pairUp(rows)
  expect(pairs.length).toBe(6)
  expect(rowParts(5, pairs.length, pairs[5]!, 60).number).toBe('6')
})

// Where the list shows a marker (QM-LIST-10, QM-WIN-15): a mark on the
// newest question before it, never a line of its own. (Amended 2026-12-16:
// the marker was a line between the newer and the older rows.)

test('QM-LIST-10, QM-WIN-15: a marker after question 5 marks question 5, the newest before it', () => {
  expect(compactMarkRows([5])).toEqual([4])
})

test('QM-LIST-10, QM-WIN-15: a marker at place 0 (no question before it, as after a resume) marks no row', () => {
  expect(compactMarkRows([0])).toEqual([])
})

test('QM-LIST-10, QM-WIN-15: a marker after the last question (no question after it) marks the last question', () => {
  expect(compactMarkRows([2])).toEqual([1])
})

test('QM-LIST-10, QM-WIN-15: two markers at one place mark the row once; at two places, two rows', () => {
  expect(compactMarkRows([1, 1])).toEqual([0])
  expect(compactMarkRows([1, 3])).toEqual([0, 2])
})

test('QM-LIST-10, QM-LIST-11: the marked row keeps its own question number', () => {
  const rows = [...LIVE, user('Reply with only the word elderberry'), claude('elderberry')]
  const pairs = pairUp(rows)
  const [marked] = compactMarkRows(compactMarks(rows))
  expect(marked).toBe(4)
  expect(rowParts(marked!, pairs.length, pairs[marked!]!, 60, true).number).toBe('5')
})

// When the pane redraws after a compaction (QM-REF-5).

const DONE = { messages: [user(SUMMARY), claude('42')] }

test('QM-REF-5: a finished compaction of the main conversation redraws, for /compact, auto and plugin', () => {
  for (const trigger of ['manual', 'auto', 'plugin'] as const) {
    expect(redrawsAfterCompact({ trigger }, DONE)).toBe(true)
  }
})

test('QM-REF-5: a precompute compaction does not redraw', () => {
  expect(redrawsAfterCompact({ trigger: 'precompute' }, DONE)).toBe(false)
})

test("QM-REF-5: a subagent's compaction does not redraw, whatever the trigger", () => {
  for (const trigger of ['manual', 'auto', 'plugin', 'precompute'] as const) {
    expect(redrawsAfterCompact({ trigger, agentId: 'a1' }, DONE)).toBe(false)
  }
})

test('QM-REF-5: a skipped compaction does not redraw', () => {
  for (const trigger of ['manual', 'auto', 'plugin', 'precompute'] as const) {
    expect(redrawsAfterCompact({ trigger }, { skip: 'blocked' })).toBe(false)
  }
})
