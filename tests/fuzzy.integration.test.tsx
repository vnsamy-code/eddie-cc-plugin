import { expect, test } from 'claude-code/testing'
import type { SessionMessage } from 'claude-code'

// The fuzzy filter setting (SPEC §3.6, QM-FLT-1, QM-FLT-16..18), driven
// through the harness with the plugin's userConfig values.

const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const

const ON = { options: { fuzzyFilter: true } } as const
const OFF = { options: { fuzzyFilter: false } } as const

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

// "pgsch" is a subsequence of the first and third questions only.
const MESSAGES: SessionMessage[] = [
  { role: 'user', text: 'Give me the Postgres schema', toolUses: [] },
  { role: 'assistant', text: 'First schema.', toolUses: [] },
  { role: 'user', text: 'Why is the build slow?', toolUses: [] },
  { role: 'assistant', text: 'Caching.', toolUses: [] },
  { role: 'user', text: 'Show the Postgres schema again', toolUses: [] },
  { role: 'assistant', text: 'Second schema.', toolUses: [] },
]

const keys = async (ui: { findAll: (q: { type: 'Button' }) => Promise<{ key?: string }[]> }) =>
  (await ui.findAll({ type: 'Button' })).map(b => b.key)

for (const surface of SURFACES) {
  test(`QM-FLT-17, QM-FLT-18, QM-FLT-4: on, "pgsch" narrows to the questions holding its letters in order, newest first, with the count (${surface})`, ON, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.input({ key: 'filter', text: 'pgsch', kind: 'change' })

    expect(await keys(ui)).toEqual(['q2', 'q0'])
    expect((await ui.find({ key: 'q0' }))?.text).toBe(`1 Give me the Postgres schema${' '.repeat(21)}text`)
    expect((await ui.find({ key: 'q2' }))?.text).toBe(`3 Show the Postgres schema again${' '.repeat(18)}text`)
    expect((await ui.find({ type: 'Text', text: /match/ }))?.text).toBe('2 matches')
    await ui.unmount()
  })

  test(`QM-FLT-17: on, every term must match: "pg again" narrows to one question (${surface})`, ON, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.input({ key: 'filter', text: 'pg again', kind: 'change' })

    expect(await keys(ui)).toEqual(['q2'])
    expect((await ui.find({ type: 'Text', text: /match/ }))?.text).toBe('1 match')
    await ui.unmount()
  })

  test(`QM-FLT-2, QM-FLT-16: off, "pgsch" matches nothing, as a substring filter (${surface})`, OFF, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.input({ key: 'filter', text: 'pgsch', kind: 'change' })

    expect(await keys(ui)).toEqual([])
    expect((await ui.find({ type: 'Text', text: /match/ }))?.text).toBe('0 matches')
    await ui.unmount()
  })

  test(`QM-FLT-2, QM-FLT-16: with no option given (the default), "pgsch" matches nothing (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.input({ key: 'filter', text: 'pgsch', kind: 'change' })

    expect(await keys(ui)).toEqual([])
    await ui.unmount()
  })

  test(`QM-FLT-1, QM-FLT-16: on, the filter field's placeholder reads "fuzzy filter" (${surface})`, ON, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })

    expect((await ui.find({ type: 'Input' }))?.props).toEqual({ key: 'filter', placeholder: 'fuzzy filter', value: '' })
    await ui.unmount()
  })

  test(`QM-FLT-1, QM-FLT-16: off, the filter field's placeholder reads "filter" (${surface})`, OFF, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })

    expect((await ui.find({ type: 'Input' }))?.props).toEqual({ key: 'filter', placeholder: 'filter', value: '' })
    await ui.unmount()
  })

  test(`QM-FLT-18, QM-FLT-10, QM-FLT-20: on, Enter that reaches the field opens the newest fuzzy match, the first shown row (${surface})`, ON, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.input({ key: 'filter', text: 'pgsch', kind: 'change' })
    await ui.input({ key: 'filter', text: 'pgsch' })

    expect((await ui.find({ type: 'Text', text: /^Show the Postgres schema again$/ }))?.text).toBe('Show the Postgres schema again')
    expect((await ui.find({ type: 'Text', text: /^\d+ \/ \d+$/ }))?.text).toBe('3 / 3')
    expect(String((await ui.find({ type: 'Markdown' }))?.props.text)).toBe('Second schema.')
    await ui.unmount()
  })
}

test('QM-FLT-17, QM-FLT-5: on, clearing the filter shows every question again with no count', ON, async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.input({ key: 'filter', text: 'pgsch', kind: 'change' })
  await ui.input({ key: 'filter', text: '', kind: 'change' })

  expect(await keys(ui)).toEqual(['q2', 'q1', 'q0', 'older', 'newer'])
  expect(await ui.find({ type: 'Text', text: /match/ })).toBe(undefined)
  await ui.unmount()
})

test('QM-FLT-17, QM-FLT-4: on, a filter of only spaces has no terms: every question shows, with the count', ON, async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.input({ key: 'filter', text: '  ', kind: 'change' })

  expect(await keys(ui)).toEqual(['q2', 'q1', 'q0'])
  expect((await ui.find({ type: 'Text', text: /match/ }))?.text).toBe('3 matches')
  await ui.unmount()
})

test('QM-FLT-18, QM-LIST-4: on, a matched row is the same single button, with no highlighted letters', ON, async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.input({ key: 'filter', text: 'pgsch', kind: 'change' })

  const parts = ((await ui.find({ key: 'q0' }))?.children ?? []).map(c =>
    typeof c === 'string' ? c : { text: (c as { children: unknown[] }).children.join(''), props: (c as { props: unknown }).props },
  )
  expect(parts).toEqual([
    { text: '1', props: { dimColor: true } },
    ' ',
    'Give me the Postgres schema',
    ' '.repeat(21),
    { text: 'text', props: { dimColor: true } },
  ])
  await ui.unmount()
})
