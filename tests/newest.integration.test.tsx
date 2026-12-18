import { expect, test } from 'claude-code/testing'
import type { SessionMessage } from 'claude-code'

// The newest-first list (SPEC QM-LIST-4/10/12/13, QM-FLT-1/10, QM-FRM-5/8,
// QM-NAV-9, QM-OPEN-9): rows newest first with their conversation numbers,
// the filter line under the title edge, the footer rule, the dim note above
// the hint, and the focus ring in the same order as the screen. Five
// questions fill the recent window of five (QM-WIN-2); the window itself is
// tested in window.integration.test.tsx.

const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const

const PANE = {
  plugin: 'eddie',
  component: 'Pane',
  requestId: 'eddie',
  props: {
    title: 'Prompts',
    isFocused: true,
    bodyColumns: 70,
    placement: 'dock',
    // 20 body rows: too short for the split view (QM-SPLIT-1/2), so the list is drawn as without it.
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

const user = (text: string): SessionMessage => ({ role: 'user', text, toolUses: [] })
const claude = (text: string): SessionMessage => ({ role: 'assistant', text, toolUses: [] })

const SUMMARY =
  'This session is being continued from a previous conversation that ran out of context. The summary below covers the earlier portion.'

// Five questions, a compaction after the third, two after it.
const MESSAGES: SessionMessage[] = [
  user('alpha ledger'),
  claude('One.'),
  user('bravo'),
  claude('Two.'),
  user('charlie ledger'),
  claude('Three.'),
  user(SUMMARY),
  claude('Three, kept.'),
  user('delta'),
  claude('Four.'),
  user('echo ledger'),
]

const FULL = 'Newest first · the last few prompts are usually what matters'
const HINT_1 = 'Enter opens · / filter · [ latest · ] oldest'
const HINT_2 = 'Esc to prompt · Alt+E close'
// Docked on the terminal the hint names { and } too, a group of its own (QM-LIST-3, QM-NAV-11).
const RESIZE = (surface: string) => (surface === 'terminal' ? ['{ wider · } narrower'] : [])

type Node = { type: string; props?: Record<string, unknown>; children?: (Node | string)[] }

const textOf = (n: Node | string): string =>
  typeof n === 'string' ? n : (n.children ?? []).map(textOf).join('')

/** One label per drawn row in screen order: [Button], <filter> for the filter row, a Text's text. */
function screenRows(n: Node | string): string[] {
  if (typeof n === 'string') return [n]
  if (n.type === 'Button') return [`[${textOf(n)}]`]
  if (n.type === 'Text') return [textOf(n)]
  if (n.type === 'Box' && n.props?.flexDirection === 'row') return ['<filter>']
  const kids = n.children ?? []
  return (n.props?.flexDirection === 'column-reverse' ? [...kids].reverse() : kids).flatMap(screenRows)
}

/** The rows' labels with each button reduced to its question number: `#5`. */
async function screen(ui: { drawn: () => Promise<unknown> }) {
  return screenRows((await ui.drawn()) as Node).map(r => {
    const m = /^\[\s*(\d+) /.exec(r)
    return m ? `#${m[1]}` : r
  })
}

const FOCUSABLE = new Set(['Button', 'Input', 'Select', 'Client'])

async function ring(ui: { findAll: (q: object) => Promise<{ type: string; key?: string }[]> }) {
  return (await ui.findAll({})).filter(n => FOCUSABLE.has(n.type)).map(n => n.key)
}

/** The drawn root: a column-reverse stack of [frame, title] (QM-FRM-3). */
async function parts(ui: { drawn: () => Promise<unknown> }) {
  const root = (await ui.drawn()) as Node
  const [frame, title] = (root.children ?? []) as Node[]
  return { root, frame: frame!, title: title! }
}

/** The question buttons' keys, without the edge rows (QM-WIN-3). */
const questionKeys = (buttons: { key?: string }[]) => buttons.map(b => b.key).filter(k => k?.startsWith('q'))

const ROWS_PROPS = {
  terminal: { flexDirection: 'column', overflowY: 'scroll' },
  desktop: { flexDirection: 'column' },
  vscode: { flexDirection: 'column' },
  mobile: { flexDirection: 'column' },
} as const

for (const surface of SURFACES) {
  test(`QM-FLT-1, QM-FRM-5, QM-FRM-8, QM-LIST-12, QM-LIST-3: in the tree: the filter row, the divider, the rows' Box holding the window, the footer rule, the note, the hint's two lines, with the title after the frame (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    const { root, frame, title } = await parts(ui)

    expect(root.props).toEqual({ flexDirection: 'column-reverse' })
    expect(textOf(title)).toBe(' Prompts ')
    const kids = (frame.children ?? []) as Node[]
    expect(kids.map(k => k.type)).toEqual(['Box', 'Text', 'Box', 'Text', 'Text', 'Text', 'Text', ...RESIZE(surface).map(() => 'Text')])
    const [filterRow, divider, rows, rule, note, ...hints] = kids
    const win = (rows!.children as Node[])[0]
    expect(filterRow!.props).toEqual({ flexDirection: 'row' })
    expect((filterRow!.children ?? []).map(c => (c as Node).type)).toEqual(['Text', 'Box'])
    expect(textOf(divider!)).toBe('─'.repeat(66))
    expect(divider!.props).toEqual({ dimColor: true })
    expect(win!.props).toEqual({ flexDirection: 'column-reverse' })
    expect(rows!.props).toEqual(ROWS_PROPS[surface])
    expect(textOf(rule!)).toBe('─'.repeat(66))
    expect(rule!.props).toEqual({ dimColor: true })
    expect(textOf(note!)).toBe(FULL)
    expect(hints.map(textOf)).toEqual([HINT_1, ...RESIZE(surface), HINT_2])
    await ui.unmount()
  })

  test(`QM-LIST-4, QM-LIST-10, QM-LIST-12, QM-FLT-1: on screen: the title, the filter, the divider, the edge rows around the rows newest first with their own numbers, the rule, the note, the hint (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })

    expect(await screen(ui)).toEqual([
      ' Prompts ',
      '<filter>',
      '─'.repeat(66),
      '[latest]',
      '#5',
      '#4',
      '#3',
      '#2',
      '#1',
      '[start of session]',
      '─'.repeat(66),
      FULL,
      HINT_1,
      ...RESIZE(surface),
      HINT_2,
    ])
    expect((await ui.find({ key: 'q2' }))?.text.startsWith('3 — compacted — charlie ledger')).toBe(true)
    await ui.unmount()
  })

  test(`QM-LIST-4: the top row is the newest question and keeps its number; nothing is renumbered (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    const buttons = await ui.findAll({ type: 'Button' })

    expect(questionKeys(buttons)).toEqual(['q4', 'q3', 'q2', 'q1', 'q0'])
    expect(buttons[0]!.text.startsWith('5 echo ledger')).toBe(true)
    expect(buttons[4]!.text.startsWith('1 alpha ledger')).toBe(true)
    await ui.unmount()
  })

  test(`QM-LIST-4, QM-FLT-2, QM-FLT-3, QM-FLT-4, QM-LIST-12: a filter shows the matches newest first, the same count, and the note still shows (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.input({ key: 'filter', text: 'ledger', kind: 'change' })

    expect(await screen(ui)).toEqual([
      ' Prompts ',
      '<filter>',
      '─'.repeat(66),
      '#5',
      '#3',
      '#1',
      '─'.repeat(66),
      FULL,
      HINT_1,
      ...RESIZE(surface),
      HINT_2,
    ])
    expect((await ui.find({ type: 'Text', text: /match/ }))?.text).toBe('3 matches')
    await ui.unmount()
  })

  test(`QM-LIST-12: the note is one dimmed Text, not focusable, with the full wording at content 66 (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    const notes = await ui.findAll({ type: 'Text', text: /^Newest first/ })

    expect(notes.map(n => [n.text, n.props])).toEqual([[FULL, { dimColor: true }]])
    await ui.unmount()
  })

  test(`QM-LIST-13: at a 44-column dock body (content 40) the note is the short form (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns: 44 }, surface })

    expect((await ui.findAll({ type: 'Text', text: /^Newest first/ })).map(n => n.text)).toEqual([
      'Newest first · recent prompts matter',
    ])
    await ui.unmount()
  })

  test(`QM-LIST-13: at a 30-column dock body (content 26) the note is "Newest first" (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns: 30 }, surface })

    expect((await ui.findAll({ type: 'Text', text: /^Newest first/ })).map(n => n.text)).toEqual(['Newest first'])
    await ui.unmount()
  })

  test(`QM-LIST-13, QM-LIST-3: at a 14-column dock body (content 10) there is no note line, and the hint follows the footer rule (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns: 14 }, surface })
    const { frame } = await parts(ui)
    const kids = (frame.children ?? []) as Node[]

    expect(await ui.findAll({ type: 'Text', text: /^Newest first/ })).toEqual([])
    expect(kids.map(k => k.type)).toEqual(['Box', 'Text', 'Box', 'Text', 'Text', 'Text', 'Text', 'Text', 'Text', ...RESIZE(surface).map(() => 'Text')])
    expect(textOf(kids[3]!)).toBe('─'.repeat(10))
    expect(kids.slice(4).map(textOf)).toEqual(['Enter opens', '/ filter', '[ latest · ] oldest', ...RESIZE(surface), 'Esc to prompt', 'Alt+E close'])
    await ui.unmount()
  })

  test(`QM-LIST-13: inline at 44 columns (content 44) the note is the short form (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns: 44, placement: 'inline' }, surface })

    expect((await ui.findAll({ type: 'Text', text: /^Newest first/ })).map(n => n.text)).toEqual([
      'Newest first · recent prompts matter',
    ])
    await ui.unmount()
  })

  test(`QM-LIST-12, QM-LIST-1: with no questions there is no note, only "No prompts yet." (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: [] }))

    const ui = await $.ui.mount({ ...PANE, surface })

    expect(await screen(ui)).toEqual([' Prompts ', 'No prompts yet.'])
    await ui.unmount()
  })

  test(`QM-LIST-12: the detail view shows no note (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'q2' })

    expect(await ui.findAll({ type: 'Text', text: /Newest first/ })).toEqual([])
    await ui.unmount()
  })

  test(`QM-NAV-9, QM-FLT-13: the focus ring is the filter field, then the rows newest to oldest, the same order as the screen (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await ring(ui)).toEqual(['filter', 'q4', 'q3', 'q2', 'q1', 'q0', 'older', 'newer'])

    await ui.input({ key: 'filter', text: 'ledger', kind: 'change' })
    expect(await ring(ui)).toEqual(['filter', 'q4', 'q2', 'q0'])
    await ui.unmount()
  })

  test(`QM-FLT-10, QM-FLT-20: Enter that reaches the field opens the newest match, the first shown row (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.input({ key: 'filter', text: 'ledger', kind: 'change' })
    const first = (await ui.findAll({ type: 'Button' }))[0]!.key
    await ui.input({ key: 'filter', text: 'ledger' })

    expect(first).toBe('q4')
    expect((await ui.find({ type: 'Text', text: /^\d+ \/ \d+$/ }))?.text).toBe('5 / 5')
    await ui.unmount()
  })
}
