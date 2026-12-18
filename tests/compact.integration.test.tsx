import { expect, test } from 'claude-code/testing'
import type { SessionMessage } from 'claude-code'

const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const

const PANE = {
  plugin: 'eddie',
  component: 'Pane',
  requestId: 'eddie',
  props: {
    title: 'Prompts',
    isFocused: true,
    bodyColumns: 60,
    placement: 'dock',
    // 20 body rows: too short for the split view (QM-SPLIT-1/2), so the list is drawn as without it.
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

const user = (text: string): SessionMessage => ({ role: 'user', text, toolUses: [] })
const claude = (text: string): SessionMessage => ({ role: 'assistant', text, toolUses: [] })

// The compaction summary as Claude Code 2.1.346 wrote it (opening seen live; the rest abridged).
const SUMMARY =
  'This session is being continued from a previous conversation that ran out of context. The summary below covers the earlier portion of the conversation.\n\nSummary:\n1. Primary Request and Intent: single words.'

// A running session after /compact and one more prompt, as `$.session.messages()` returned it live.
const MESSAGES: SessionMessage[] = [
  user('Reply with only the word apple'),
  claude('apple'),
  user('Reply with only the word banana'),
  claude('banana'),
  user('Reply with only a one-line Python code block that prints hi, nothing else'),
  claude('```python\nprint("hi")\n```'),
  user('Reply with only the word cherry'),
  claude('cherry'),
  user('Reply with only the number 42'),
  user(SUMMARY),
  claude('42'),
  user('<command-name>/compact</command-name>\n            <command-message>compact</command-message>\n            <command-args></command-args>'),
  user('<local-command-stdout>\u001b[2mCompacted (ctrl+o to see full summary)\u001b[22m</local-command-stdout>'),
  user('Reply with only the word elderberry'),
  claude('elderberry'),
]

const MARKER = '— compacted —'
const FOCUSABLE = new Set(['Button', 'Input', 'Select', 'Client'])

type Node = { type: string; props?: Record<string, unknown>; children?: (Node | string)[] }

const textOf = (n: Node | string): string =>
  typeof n === 'string' ? n : (n.children ?? []).map(textOf).join('')

/** The drawn rows in screen order: `column-reverse` Boxes are read in reverse (see list.integration.test.tsx). */
function screenRows(n: Node | string): string[] {
  if (typeof n === 'string') return [n]
  if (n.type === 'Button') return [`[${textOf(n)}]`]
  if (n.type === 'Input') return ['<filter>']
  if (n.type === 'Text') return [textOf(n)]
  const kids = n.children ?? []
  const ordered = n.props?.flexDirection === 'column-reverse' ? [...kids].reverse() : kids
  return ordered.flatMap(screenRows)
}

/** The rows between the divider and the footer rule: the list's buttons and edge rows, top to bottom (QM-FRM-5). */
async function listRows(ui: { drawn: () => Promise<unknown> }) {
  const rows = screenRows((await ui.drawn()) as Node)
  const divider = rows.findIndex(r => r.startsWith('─'))
  const rule = rows.findIndex((r, i) => i > divider && r.startsWith('─'))
  return rows.slice(divider + 1, rule)
}

function scrollBoxes(n: Node | string): Node[] {
  if (typeof n === 'string') return []
  const own = n.type === 'Box' && n.props?.overflowY === 'scroll' ? [n] : []
  return [...own, ...(n.children ?? []).flatMap(scrollBoxes)]
}

for (const surface of SURFACES) {
  test(`QM-LIST-10, QM-LIST-11, QM-EXT-10, QM-LIST-4, QM-WIN-15: newest first, the list is prompt 6, then 5 with the compaction mark, then 4 down to 1, with no summary row (${surface})`, { options: { recentCount: '10' } }, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })

    const rows = (await listRows(ui)).map(r => r.replace(/\s+(code|text)\]$/, ']'))
    expect(rows).toEqual([
      '[latest]',
      '[6 Reply with only the word elderberry]',
      `[5 ${MARKER} Reply with only the number 42]`,
      '[4 Reply with only the word cherry]',
      '[3 Reply with only a one-line Python code block t…]',
      '[2 Reply with only the word banana]',
      '[1 Reply with only the word apple]',
      '[start of session]',
    ])
    await ui.unmount()
  })

  test(`QM-LIST-10, QM-WIN-15: the mark is one dimmed Text inside question 5's Button, not a Button of its own (${surface})`, { options: { recentCount: '10' } }, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })

    const marks = await ui.findAll({ type: 'Text', text: `${MARKER} ` })
    expect(marks.map(m => [m.type, m.props])).toEqual([['Text', { dimColor: true }]])
    expect((await ui.find({ key: 'q4' }))?.text.startsWith(`5 ${MARKER} `)).toBe(true)
    // Six questions and the two edge rows (QM-WIN-3).
    expect((await ui.findAll({ type: 'Button' })).length).toBe(8)
    await ui.unmount()
  })

  test(`QM-LIST-10, QM-FLT-13, QM-NAV-9: with a marker the focus ring is unchanged: the field, then the questions, then the edge rows (${surface})`, { options: { recentCount: '10' } }, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    const ring = async () => (await ui.findAll({})).filter(n => FOCUSABLE.has(n.type)).map(n => n.key)

    expect(await ring()).toEqual(['filter', 'q5', 'q4', 'q3', 'q2', 'q1', 'q0', 'older', 'newer'])
    // Filtering hides the marker; the field keeps its place.
    await ui.input({ key: 'filter', text: 'word', kind: 'change' })
    expect(await ring()).toEqual(['filter', 'q5', 'q3', 'q1', 'q0'])
    await ui.unmount()
  })

  test(`QM-LIST-10, QM-FLT-4: with the filter "word" the marker is hidden and the count is 4 (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.input({ key: 'filter', text: 'word', kind: 'change' })

    expect(await ui.find({ text: MARKER })).toBe(undefined)
    expect((await ui.find({ type: 'Text', text: /match/ }))?.text).toBe('4 matches')
    expect((await ui.findAll({ type: 'Button' })).map(b => b.key)).toEqual(['q5', 'q3', 'q1', 'q0'])
    await ui.unmount()
  })

  test(`QM-EXT-10, QM-DET-5: question 5's answer is the reply kept after the summary (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'q4' })

    expect((await ui.find({ type: 'Text', text: /^Reply with only the number 42$/ }))?.text).toBe('Reply with only the number 42')
    expect((await ui.find({ type: 'Markdown' }))?.props.text).toBe('42')
    expect(await ui.find({ text: '(no answer yet)' })).toBe(undefined)
    await ui.unmount()
  })
}

test('QM-FRM-8, QM-LIST-10: on the terminal, with the filter empty, the rows\' one scroll Box holds the window, whose rows are its buttons and the two edge rows only: the mark is inside a row', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  const boxes = scrollBoxes((await ui.drawn()) as Node)
  expect(boxes.length).toBe(1)
  const buttons = (n: Node | string): string[] =>
    typeof n === 'string' ? [] : n.type === 'Button' ? [String(n.props?.key)] : (n.children ?? []).flatMap(buttons)
  const texts = (n: Node | string): number =>
    typeof n === 'string' || n.type === 'Button' ? 0 : (n.type === 'Text' ? 1 : 0) + (n.children ?? []).reduce((k: number, c) => k + texts(c), 0)
  expect(buttons(boxes[0]!)).toEqual(['q5', 'q4', 'q3', 'q2', 'q1', 'older', 'newer'])
  expect(texts(boxes[0]!)).toBe(0)
  await ui.unmount()
})

// QM-REF-5: a finished compaction of the main conversation bumps the redraw counter.

const DONE = { messages: [user(SUMMARY), claude('42')], tokensBefore: 900, tokensAfter: 300 }

function standIns(on: (...args: any[]) => void, answer: unknown) {
  const writes: { key: string; value: unknown }[] = []
  const seen: unknown[] = []
  on('state.get', (_: unknown, e: { key: string }) => ({
    value: { value: e.key === 'tick' ? { shape: 'tick-1', value: 7 } : undefined, version: 1 },
  }))
  on('state.set', (_: unknown, e: { key: string; value: unknown }) => {
    writes.push({ key: e.key, value: e.value })
    return { value: { isSet: true, version: 2 } }
  })
  on('session.compact', (_: unknown, e: unknown) => {
    seen.push(e)
    return answer
  })
  return { writes, seen }
}

test('QM-REF-5: /compact of the main conversation redraws the pane', async ($, on) => {
  const { writes } = standIns(on, DONE)

  await $.session.compact({ trigger: 'manual', messages: MESSAGES })

  expect(writes).toEqual([{ key: 'tick', value: { shape: 'tick-1', value: 8 } }])
})

test('QM-REF-5: an automatic compaction redraws the pane too', async ($, on) => {
  const { writes } = standIns(on, DONE)

  await $.session.compact({ trigger: 'auto', messages: MESSAGES })

  expect(writes).toEqual([{ key: 'tick', value: { shape: 'tick-1', value: 8 } }])
})

test("QM-REF-5: a subagent's compaction does not redraw the pane", async ($, on) => {
  const { writes } = standIns(on, DONE)

  await $.session.compact({ trigger: 'auto', agentId: 'a1', messages: MESSAGES })

  expect(writes).toEqual([])
})

test('QM-REF-5: a precompute compaction does not redraw the pane', async ($, on) => {
  const { writes } = standIns(on, DONE)

  await $.session.compact({ trigger: 'precompute', messages: MESSAGES })

  expect(writes).toEqual([])
})

test('QM-REF-5: a skipped compaction does not redraw the pane', async ($, on) => {
  const { writes } = standIns(on, { skip: 'blocked' })

  const result = await $.session.compact({ trigger: 'manual', messages: MESSAGES })

  expect(result).toEqual({ skip: 'blocked' })
  expect(writes).toEqual([])
})

test('QM-REF-5, QM-GEN-1: the mod passes the compaction on and hands its result up unchanged', async ($, on) => {
  const { seen } = standIns(on, DONE)
  const input = { trigger: 'manual', instructions: 'keep the numbers', messages: MESSAGES } as const

  const result = await $.session.compact(input)

  expect(seen).toEqual([input])
  expect(result).toEqual(DONE)
})
