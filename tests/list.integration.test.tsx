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
    bodyColumns: 30,
    placement: 'dock',
    // 20 body rows: too short for the split view (QM-SPLIT-1/2), so the list is drawn as without it.
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

// Three questions: answered with code, answered in prose, not answered yet.
const MESSAGES: SessionMessage[] = [
  { role: 'user', text: 'first question', toolUses: [] },
  { role: 'assistant', text: 'Like this:\n\n```sh\nls\n```', toolUses: [] },
  { role: 'user', text: 'second question', toolUses: [] },
  { role: 'assistant', text: 'In prose.', toolUses: [] },
  { role: 'user', text: 'Third Thing', toolUses: [] },
]

type Node = { type: string; props?: Record<string, unknown>; children?: (Node | string)[] }

const textOf = (n: Node | string): string =>
  typeof n === 'string' ? n : (n.children ?? []).map(textOf).join('')

/**
 * The drawn rows in screen order, top to bottom: buttons, the filter field
 * and texts outside buttons. A `column-reverse` Box shows its children last
 * first, so they are read in reverse: the title (drawn after the frame,
 * QM-FRM-3) comes first. Inside the frame, tree order is screen order
 * (QM-FLT-1, QM-FRM-5): the filter line, the divider, the rows newest first,
 * the footer rule, the note and the hint.
 */
function screenRows(n: Node | string): string[] {
  if (typeof n === 'string') return [n]
  if (n.type === 'Button') return [`[${textOf(n)}]`]
  if (n.type === 'Input') return ['<filter>']
  if (n.type === 'Text') return [textOf(n)]
  const kids = n.children ?? []
  const ordered = n.props?.flexDirection === 'column-reverse' ? [...kids].reverse() : kids
  return ordered.flatMap(screenRows)
}

async function layout(ui: { drawn: () => Promise<unknown> }) {
  return screenRows((await ui.drawn()) as Node)
}

for (const surface of SURFACES) {
  test(`QM-LIST-4, QM-LIST-8, QM-LIST-9: rows show number, preview and tag (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })

    expect((await ui.find({ key: 'q0' }))?.text).toBe('1 first question    code')
    expect((await ui.find({ key: 'q1' }))?.text).toBe('2 second question   text')
    expect((await ui.find({ key: 'q2' }))?.text).toBe('3 Third Thing')
    await ui.unmount()
  })

  test(`QM-LIST-4, QM-LIST-8: the number is dim, code is in the warning colour, text is dim (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })

    const parts = async (key: string) =>
      ((await ui.find({ key }))?.children ?? []).map(c =>
        typeof c === 'string' ? c : { text: (c as { children: unknown[] }).children.join(''), props: (c as { props: unknown }).props },
      )
    expect(await parts('q0')).toEqual([
      { text: '1', props: { dimColor: true } },
      ' ',
      'first question',
      '    ',
      { text: 'code', props: { color: 'warning' } },
    ])
    expect(await parts('q1')).toEqual([
      { text: '2', props: { dimColor: true } },
      ' ',
      'second question',
      '   ',
      { text: 'text', props: { dimColor: true } },
    ])
    expect(await parts('q2')).toEqual([{ text: '3', props: { dimColor: true } }, ' ', 'Third Thing'])
    await ui.unmount()
  })

  test(`QM-LIST-3, QM-LIST-4, QM-LIST-12, QM-FLT-1, QM-FRM-5: on screen: the title, the filter line, the divider, rows newest first, the footer rule, the note, then the hint (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })

    expect(await layout(ui)).toEqual([
      ' Prompts ',
      '/',
      '<filter>',
      '─'.repeat(26),
      '[latest]',
      '[3 Third Thing]',
      '[2 second question   text]',
      '[1 first question    code]',
      '[start of session]',
      '─'.repeat(26),
      'Newest first',
      'Enter opens · / filter',
      '[ latest · ] oldest',
      // Docked on the terminal the hint names { and } too, a group of its own (QM-LIST-3, QM-NAV-11).
      ...(surface === 'terminal' ? ['{ wider · } narrower'] : []),
      'Esc to prompt',
      'Alt+E close',
    ])
    await ui.unmount()
  })

  test(`QM-FLT-1: the filter line is a / in the suggestion colour and an empty field with a placeholder (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })

    expect((await ui.find({ type: 'Text', text: '/' }))?.props.color).toBe('suggestion')
    expect((await ui.find({ type: 'Input' }))?.props).toEqual({ key: 'filter', placeholder: 'filter', value: '' })
    await ui.unmount()
  })

  test(`QM-LIST-3, QM-FRM-5: the hint is in the suggestion colour, not dimmed; the divider is dim (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })

    const hint = await ui.find({ type: 'Text', text: /Enter opens/ })
    expect(hint?.props.color).toBe('suggestion')
    expect(hint?.props.dimColor).toBe(undefined)
    expect((await ui.find({ type: 'Text', text: /^─+$/ }))?.props.dimColor).toBe(true)
    await ui.unmount()
  })

  test(`QM-FLT-2, QM-FLT-3, QM-FLT-4: typing narrows the rows case-insensitively, keeping numbers, with a dim count (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.input({ key: 'filter', text: 'SECOND', kind: 'change' })

    expect(await layout(ui)).toEqual([
      ' Prompts ',
      '/',
      '<filter>',
      '1 match',
      '─'.repeat(26),
      '[2 second question   text]',
      '─'.repeat(26),
      'Newest first',
      'Enter opens · / filter',
      '[ latest · ] oldest',
      // Docked on the terminal the hint names { and } too, a group of its own (QM-LIST-3, QM-NAV-11).
      ...(surface === 'terminal' ? ['{ wider · } narrower'] : []),
      'Esc to prompt',
      'Alt+E close',
    ])
    expect((await ui.find({ key: 'q1' }))?.text).toBe('2 second question   text')
    expect((await ui.find({ type: 'Text', text: '1 match' }))?.props.dimColor).toBe(true)
    await ui.unmount()
  })

  test(`QM-FLT-4: several matches read "<n> matches", none reads "0 matches" with no rows (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.input({ key: 'filter', text: 'question', kind: 'change' })
    expect((await ui.find({ type: 'Text', text: /match/ }))?.text).toBe('2 matches')

    await ui.input({ key: 'filter', text: 'zebra', kind: 'change' })
    expect((await ui.findAll({ type: 'Button' })).length).toBe(0)
    expect((await ui.find({ type: 'Text', text: /match/ }))?.text).toBe('0 matches')
    await ui.unmount()
  })

  test(`QM-FLT-5, QM-WIN-13: clearing the filter shows the recent window again, with its edge rows, and no count (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.input({ key: 'filter', text: 'third', kind: 'change' })
    await ui.input({ key: 'filter', text: '', kind: 'change' })

    expect((await ui.findAll({ type: 'Button' })).map(b => b.key)).toEqual(['q2', 'q1', 'q0', 'older', 'newer'])
    expect(await ui.find({ type: 'Text', text: /match/ })).toBe(undefined)
    await ui.unmount()
  })

  test(`QM-LIST-1: with no questions the pane says "No prompts yet." and shows no filter (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: [] }))

    const ui = await $.ui.mount({ ...PANE, surface })

    expect(await layout(ui)).toEqual([' Prompts ', 'No prompts yet.'])
    await ui.unmount()
  })
}

test('QM-FLT-6: the filter is kept in session state and drawn back into the field', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))

  const first = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await first.input({ key: 'filter', text: 'third', kind: 'change' })
  await first.unmount()

  const again = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await again.findAll({ type: 'Button' })).map(b => b.key)).toEqual(['q2'])
  expect((await again.find({ type: 'Input' }))?.props.value).toBe('third')
  await again.unmount()
})

for (const surface of SURFACES) {
  test(`QM-FLT-10, QM-FLT-20: Enter that reaches the filter field opens the answer to the newest matching question (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.input({ key: 'filter', text: 'question', kind: 'change' })
    await ui.input({ key: 'filter', text: 'question' })

    expect((await ui.find({ type: 'Text', text: /^second question$/ }))?.text).toBe('second question')
    expect(String((await ui.find({ type: 'Markdown' }))?.props.text)).toBe('In prose.')
    expect(await ui.find({ type: 'Input' })).toBe(undefined)
    await ui.unmount()
  })

  test(`QM-FLT-20: Enter that reaches the filter field with no match stays on the list and empties the filter, as Claude Code empties the field (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.input({ key: 'filter', text: 'zebra', kind: 'change' })
    await ui.input({ key: 'filter', text: 'zebra' })

    expect(await ui.find({ type: 'Markdown' })).toBe(undefined)
    expect((await ui.findAll({ type: 'Button' })).map(b => b.key)).toEqual(['q2', 'q1', 'q0', 'older', 'newer'])
    expect((await ui.find({ type: 'Input' }))?.props.value).toBe('')
    expect(await ui.find({ type: 'Text', text: /match/ })).toBe(undefined)
    await ui.unmount()
  })
}

test('QM-FLT-10, QM-FLT-20: Enter that reaches an empty filter field opens the newest question', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.input({ key: 'filter', text: '' })

  expect((await ui.find({ type: 'Text', text: /^Third Thing$/ }))?.text).toBe('Third Thing')
  await ui.unmount()
})

/**
 * Records every session-state write on its way to the harness's own store,
 * so the tests can check what Enter and Back write (QM-FLT-15, QM-FLT-20):
 * the harness keeps no text of its own in a field, so it cannot show Claude
 * Code emptying the field on Enter (SPEC §4).
 */
function stateLog(on: (event: 'state.set', fn: (...a: never[]) => unknown) => void) {
  const writes: { key: string; value: unknown }[] = []
  on('state.set', ((_: unknown, e: { key: string; value: unknown }, next: (e: unknown) => unknown) => {
    writes.push({ key: e.key, value: e.value })
    return next(e)
  }) as never)
  return writes
}

/** Every `value` the filter field is drawn with, one per draw of the list. */
function fieldDraws(ui: { drawn: () => Promise<unknown> }) {
  return async () => {
    const find = (n: Node | string): unknown[] =>
      typeof n === 'string' ? [] : n.type === 'Input' ? [n.props?.value] : (n.children ?? []).flatMap(find)
    return find((await ui.drawn()) as Node)
  }
}

test('QM-FLT-20: Enter that reaches the field opens the newest match and then empties the filter, with no other writes', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  const writes = stateLog(on as never)

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.input({ key: 'filter', text: 'question', kind: 'change' })
  writes.length = 0
  await ui.input({ key: 'filter', text: 'question' })

  expect(writes).toEqual([
    { key: 'selected', value: { shape: 'selected-1', value: 1 } },
    { key: 'filter', value: { shape: 'filter-1', value: '' } },
  ])
  await ui.unmount()
})

test('QM-FLT-20: Enter that reaches the field with no match writes only the empty filter', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  const writes = stateLog(on as never)

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.input({ key: 'filter', text: 'zebra', kind: 'change' })
  writes.length = 0
  await ui.input({ key: 'filter', text: 'zebra' })

  expect(writes).toEqual([{ key: 'filter', value: { shape: 'filter-1', value: '' } }])
  await ui.unmount()
})

test('QM-FLT-15: the field is drawn with the filter after every change of it, and with nothing else', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const field = fieldDraws(ui)
  const seen: unknown[] = [...(await field())]
  for (const text of ['s', 'se', 'zebra', '', 'third']) {
    await ui.input({ key: 'filter', text, kind: 'change' })
    seen.push(...(await field()))
  }

  expect(seen).toEqual(['', 's', 'se', 'zebra', '', 'third'])
  await ui.unmount()
})

/**
 * Stands in for session state with `stored`, so a test can start with a
 * filter and a record of the highlight (QM-FLT-9) that the harness cannot
 * produce itself (it raises no `ui.focus`).
 */
function storedState(on: (event: never, fn: never) => void, stored: Record<string, unknown>) {
  on('state.get' as never, ((_: unknown, e: { key: string }) => ({ value: { value: stored[e.key], version: 1 } })) as never)
  on('state.set' as never, ((_: unknown, e: { key: string; value: unknown }) => {
    stored[e.key] = e.value
    return { value: { isSet: true, version: 2 } }
  }) as never)
}

const FILTERED_IN_FIELD = {
  filter: { shape: 'filter-1', value: 'second' },
  inFilter: { shape: 'inFilter-1', value: true },
  highlight: { shape: 'highlight-1', value: 'filter' },
}

for (const surface of SURFACES) {
  test(`QM-LIST-3, QM-FLT-11: with a filter in the field, the last lines are the hint "Enter opens · Esc clears filter · Alt+E close", then an empty line to keep the footer's height (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    storedState(on as never, { ...FILTERED_IN_FIELD })

    const ui = await $.ui.mount({ ...PANE, surface })

    expect(await layout(ui)).toEqual([
      ' Prompts ',
      '/',
      '<filter>',
      '1 match',
      '─'.repeat(26),
      '[2 second question   text]',
      '─'.repeat(26),
      'Newest first',
      'Enter opens',
      'Esc clears filter',
      'Alt+E close',
      ' ',
      // Docked on the terminal the usual hint is five lines at W = 26, so two empty ones (QM-LIST-3).
      ...(surface === 'terminal' ? [' '] : []),
    ])
    const hint = await ui.find({ type: 'Text', text: /Enter opens/ })
    expect(hint?.props.color).toBe('suggestion')
    expect(hint?.props.dimColor).toBe(undefined)
    await ui.unmount()
  })
}

test('QM-LIST-3: with a filter but a question highlighted, the hint is the usual one', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  storedState(on as never, {
    ...FILTERED_IN_FIELD,
    inFilter: { shape: 'inFilter-1', value: false },
    highlight: { shape: 'highlight-1', value: 'q1' },
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  expect((await ui.find({ type: 'Text', text: /Enter opens/ }))?.text).toBe('Enter opens · / filter')
  expect((await ui.find({ type: 'Text', text: /Esc to prompt/ }))?.text).toBe('Esc to prompt')
  await ui.unmount()
})

test('QM-LIST-3, QM-FLT-5, QM-FLT-11: as Esc leaves it (empty filter, field holding the keyboard): the field is empty, every row shows, and the hint is the usual one', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  storedState(on as never, { ...FILTERED_IN_FIELD, filter: { shape: 'filter-1', value: '' } })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  expect((await ui.findAll({ type: 'Button' })).map(b => b.key)).toEqual(['q2', 'q1', 'q0', 'older', 'newer'])
  expect((await ui.find({ type: 'Input' }))?.props.value).toBe('')
  expect(await ui.find({ type: 'Text', text: /match/ })).toBe(undefined)
  expect((await ui.find({ type: 'Text', text: /Enter opens/ }))?.text).toBe('Enter opens · / filter')
  expect((await ui.find({ type: 'Text', text: /Esc to prompt/ }))?.text).toBe('Esc to prompt')
  await ui.unmount()
})

// A session with a background task: its notification and Claude's reply to it.
const WITH_NOTIFICATION: SessionMessage[] = [
  { role: 'user', text: 'run the tests in the background', toolUses: [] },
  { role: 'assistant', text: 'Started.', toolUses: [] },
  {
    role: 'user',
    text: '<task-notification>\n<task-id>a1</task-id>\n<status>completed</status>\n<summary>Agent "Run tests" finished</summary>\n</task-notification>',
    toolUses: [],
  },
  { role: 'assistant', text: 'All green.', toolUses: [] },
  { role: 'user', text: '<bash-stdout>ok</bash-stdout><bash-stderr></bash-stderr>', toolUses: [] },
  { role: 'user', text: 'ship it?', toolUses: [] },
]

for (const surface of SURFACES) {
  test(`QM-EXT-8, QM-LIST-4: notifications and shell output are not rows, and the rows are numbered without them (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: WITH_NOTIFICATION }))

    const ui = await $.ui.mount({ ...PANE, surface })

    expect((await ui.findAll({ type: 'Button' })).map(b => b.text)).toEqual([
      '2 ship it?',
      '1 run the tests in… text',
      'start of session',
      'latest',
    ])
    await ui.unmount()
  })
}

test("QM-EXT-9, QM-DET-5: the answer view shows Claude's reply to a notification under the question before it", async ($, on) => {
  on('session.messages', () => ({ value: WITH_NOTIFICATION }))

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'q0' })

  expect(String((await ui.find({ type: 'Markdown' }))?.props.text)).toBe('Started.\n\nAll green.')
  expect((await ui.find({ type: 'Text', text: /^\d+ \/ \d+$/ }))?.text).toBe('1 / 2')
  await ui.unmount()
})

// A question and an answer holding escape sequences (QM-EXT-12, found in a security review):
// Claude Code refuses a tree with a control character in a text, so without
// the cleaning the pane drew nothing.
const WITH_ESCAPES: SessionMessage[] = [
  { role: 'user', text: 'make it \u001b[31mred\u001b[0m', toolUses: [] },
  { role: 'assistant', text: 'Done \u001b]52;c;aGk=\u0007here.', toolUses: [] },
  { role: 'user', text: 'see \u001b]8;;https://example.com\u001b\\link\u001b]8;;\u001b\\\u0007', toolUses: [] },
]

for (const surface of SURFACES) {
  test(`QM-EXT-12, QM-LIST-4: questions holding ESC, OSC 8 and BEL are drawn without them (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: WITH_ESCAPES }))

    const ui = await $.ui.mount({ ...PANE, surface })

    expect((await ui.find({ key: 'q0' }))?.text).toBe('1 make it red       text')
    expect((await ui.find({ key: 'q1' }))?.text).toBe('2 see link')
    await ui.unmount()
  })

  test(`QM-EXT-12, QM-DET-5: an answer holding an OSC 52 sequence is drawn without it (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: WITH_ESCAPES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'q0' })

    expect(String((await ui.find({ type: 'Markdown' }))?.props.text)).toBe('Done here.')
    await ui.unmount()
  })
}
