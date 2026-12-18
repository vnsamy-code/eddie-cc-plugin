import { expect, test } from 'claude-code/testing'
import type { SessionMessage } from 'claude-code'

// The recent window on all four surfaces (SPEC §3.10 QM-WIN-1..17, with
// QM-LIST-3/4/10, QM-FRM-5/8, QM-NAV-9, QM-DET-4/14 as amended for it):
// twelve questions, "prompt 1" .. "prompt 12", N = 5 unless the option says 10.

const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const

const pane = (bodyColumns = 70, placement: 'dock' | 'inline' = 'dock') =>
  ({
    plugin: 'eddie',
    component: 'Pane',
    requestId: 'eddie',
    // 20 body rows: too short for the split view (QM-SPLIT-1/2), so the list is drawn as without it.
    props: { title: 'Prompts', isFocused: true, bodyColumns, placement, scroll: { offset: 0, bodyRows: 20 }, view: {} },
  }) as const

const user = (text: string): SessionMessage => ({ role: 'user', text, toolUses: [] })
const claude = (text: string): SessionMessage => ({ role: 'assistant', text, toolUses: [] })

const SUMMARY =
  'This session is being continued from a previous conversation that ran out of context. The summary below covers the earlier portion.'

const twelve = (): SessionMessage[] => Array.from({ length: 12 }, (_, i) => [user(`prompt ${i + 1}`), claude(`answer ${i + 1}`)]).flat()

const MESSAGES = twelve()

// Twelve questions, a compaction after the third.
const COMPACTED = [...MESSAGES.slice(0, 6), user(SUMMARY), claude('kept'), ...MESSAGES.slice(6)]
// A resumed session: the summary comes first (SPEC §4).
const RESUMED = [user(SUMMARY), claude('kept'), ...MESSAGES]

const NOTE = 'Newest first · the last few prompts are usually what matters'
const HINT_1 = 'Enter opens · / filter · [ latest · ] oldest'
const HINT_2 = 'Esc to prompt · Alt+E close'
// Docked on the terminal the hint names { and } too, a group of its own (QM-LIST-3, QM-NAV-11).
const RESIZE = (surface: string) => (surface === 'terminal' ? ['{ wider · } narrower'] : [])
const MORE = (surface: string) => RESIZE(surface).map(() => 'Text')

type Node = { type: string; props?: Record<string, unknown>; children?: (Node | string)[] }

const textOf = (n: Node | string): string => (typeof n === 'string' ? n : (n.children ?? []).map(textOf).join(''))

/** One label per drawn row in screen order: [Button], <filter> for the filter row, a Text's text. */
function screenRows(n: Node | string): string[] {
  if (typeof n === 'string') return [n]
  if (n.type === 'Button') return [`[${textOf(n)}]`]
  if (n.type === 'Text') return [textOf(n)]
  if (n.type === 'Box' && n.props?.flexDirection === 'row') return ['<filter>']
  const kids = n.children ?? []
  return (n.props?.flexDirection === 'column-reverse' ? [...kids].reverse() : kids).flatMap(screenRows)
}

/** The rows' labels with each question button reduced to its number: `#5`. */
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

async function frameKids(ui: { drawn: () => Promise<unknown> }) {
  const root = (await ui.drawn()) as Node
  const frame = (root.children ?? [])[0] as Node
  return (frame.children ?? []) as Node[]
}

/** Stands in for session state with `stored`: a window start, a filter, a record, a view. */
function storedState(on: (event: never, fn: never) => void, stored: Record<string, unknown>) {
  on('state.get' as never, ((_: unknown, e: { key: string }) => ({ value: { value: stored[e.key], version: 1 } })) as never)
  on('state.set' as never, ((_: unknown, e: { key: string; value: unknown }) => {
    stored[e.key] = e.value
    return { value: { isSet: true, version: 2 } }
  }) as never)
}

const at = (start: number) => ({ start: { shape: 'start-1', value: start } })

// The rows' Box (QM-FRM-8): a scroll area of its own on the terminal; off
// the terminal the surface's table drops `overflowY`.
const ROWS = {
  terminal: { flexDirection: 'column', overflowY: 'scroll' },
  desktop: { flexDirection: 'column' },
  vscode: { flexDirection: 'column' },
  mobile: { flexDirection: 'column' },
} as const

for (const surface of SURFACES) {
  test(`QM-WIN-3, QM-WIN-16, QM-FRM-5, QM-FRM-8: the tree is the filter row, the divider, the rows' scroll Box holding only the window's column-reverse stack, the rule, the note and the hint's lines (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    const ui = await $.ui.mount({ ...pane(), surface })

    const kids = await frameKids(ui)
    expect(kids.map(k => k.type)).toEqual(['Box', 'Text', 'Box', 'Text', 'Text', 'Text', 'Text', ...MORE(surface)])
    const [, , rows, rule, note, ...hints] = kids
    expect(rows!.props).toEqual(ROWS[surface])
    expect((rows!.children ?? []).length).toBe(1)
    const win = (rows!.children as Node[])[0]
    expect(win!.props).toEqual({ flexDirection: 'column-reverse' })
    const [body, newer] = (win!.children ?? []) as Node[]
    expect(body!.props).toEqual({ flexDirection: 'column' })
    expect((body!.children as Node[]).map(c => c.type)).toEqual(['Button', 'Button', 'Button', 'Button', 'Button', 'Button'])
    expect(newer!.type).toBe('Button')
    expect(textOf(rule!)).toBe('─'.repeat(66))
    expect(textOf(note!)).toBe(NOTE)
    expect(hints.map(textOf)).toEqual([HINT_1, ...RESIZE(surface), HINT_2])
    expect(hints.map(h => h.props)).toEqual(hints.map(() => ({ color: 'suggestion' })))
    await ui.unmount()
  })

  test(`QM-WIN-2, QM-WIN-3, QM-WIN-4, QM-WIN-5, QM-LIST-4: at the latest the screen shows "latest", the newest five, then the older edge row (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    const ui = await $.ui.mount({ ...pane(), surface })

    expect(await screen(ui)).toEqual([
      ' Prompts ',
      '<filter>',
      '─'.repeat(66),
      '[latest]',
      '#12',
      '#11',
      '#10',
      '#9',
      '#8',
      '[··· 7 older · ↓ or Enter · ] oldest]',
      '─'.repeat(66),
      NOTE,
      HINT_1,
      ...RESIZE(surface),
      HINT_2,
    ])
    await ui.unmount()
  })

  test(`QM-WIN-3, QM-NAV-9: the focus ring is the field, the five rows newest to oldest, the older edge row, then the newer one (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    const ui = await $.ui.mount({ ...pane(), surface })

    expect(await ring(ui)).toEqual(['filter', 'q11', 'q10', 'q9', 'q8', 'q7', 'older', 'newer'])
    await ui.unmount()
  })

  test(`QM-WIN-2, QM-WIN-17: a window start held in session state draws that window, with both counts (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    storedState(on as never, { ...at(3) })
    const ui = await $.ui.mount({ ...pane(), surface })

    expect((await screen(ui)).slice(3, 10)).toEqual([
      '[··· 3 newer · ↑ or Enter · [ latest]',
      '#9',
      '#8',
      '#7',
      '#6',
      '#5',
      '[··· 4 older · ↓ or Enter · ] oldest]',
    ])
    expect(await ring(ui)).toEqual(['filter', 'q8', 'q7', 'q6', 'q5', 'q4', 'older', 'newer'])
    await ui.unmount()
  })

  test(`QM-WIN-5, QM-WIN-2: at the oldest the window ends with prompt 1 and the older edge row reads "start of session" (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    storedState(on as never, { ...at(7) })
    const ui = await $.ui.mount({ ...pane(), surface })

    expect((await screen(ui)).slice(3, 10)).toEqual(['[··· 7 newer · ↑ or Enter · [ latest]', '#5', '#4', '#3', '#2', '#1', '[start of session]'])
    await ui.unmount()
  })

  test(`QM-WIN-2: a start past the oldest is drawn as the oldest (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    storedState(on as never, { ...at(40) })
    const ui = await $.ui.mount({ ...pane(), surface })

    expect((await screen(ui)).slice(4, 10)).toEqual(['#5', '#4', '#3', '#2', '#1', '[start of session]'])
    await ui.unmount()
  })

  test(`QM-WIN-3: each edge row is a plain Button holding one dimmed Text (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    const ui = await $.ui.mount({ ...pane(), surface })

    const win = ((await frameKids(ui))[2]!.children as Node[])[0]!
    const [body, newer] = (win.children ?? []) as Node[]
    const older = (body!.children as Node[]).at(-1)!
    for (const edge of [newer!, older]) {
      expect(edge.props?.plain).toBe(true)
      expect((edge.children as Node[]).map(c => [c.type, c.props])).toEqual([['Text', { dimColor: true }]])
    }
    await ui.unmount()
  })

  test(`QM-WIN-4, QM-WIN-5: in a 44-column dock body (W = 40) the edge rows keep their words (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    storedState(on as never, { ...at(3) })
    const ui = await $.ui.mount({ ...pane(44), surface })

    const rows = await screen(ui)
    expect(rows[3]).toBe('[··· 3 newer · ↑ or Enter · [ latest]')
    expect(rows[9]).toBe('[··· 4 older · ↓ or Enter · ] oldest]')
    await ui.unmount()
  })

  test(`QM-WIN-4, QM-WIN-5: in a 30-column dock body (W = 26) the edge rows drop "↑ or Enter" and "↓ or Enter" (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    storedState(on as never, { ...at(3) })
    const ui = await $.ui.mount({ ...pane(30), surface })

    const rows = await screen(ui)
    expect(rows[3]).toBe('[··· 3 newer · [ latest]')
    expect(rows[9]).toBe('[··· 4 older · ] oldest]')
    await ui.unmount()
  })

  test(`QM-LIST-3: in a 44-column dock body the hint is three lines, the bracket words kept together (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    const ui = await $.ui.mount({ ...pane(44), surface })

    expect((await screen(ui)).slice(-3 - RESIZE(surface).length)).toEqual(['Enter opens · / filter', '[ latest · ] oldest', ...RESIZE(surface), HINT_2])
    await ui.unmount()
  })

  test(`QM-LIST-3, QM-FLT-11: with a filter in the field the hint names Esc clearing it and keeps the footer's height with an empty line (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    storedState(on as never, {
      filter: { shape: 'filter-1', value: 'prompt' },
      inFilter: { shape: 'inFilter-1', value: true },
      highlight: { shape: 'highlight-1', value: 'filter' },
    })
    const ui = await $.ui.mount({ ...pane(), surface })

    // Docked on the terminal the usual hint is three lines, so two empty ones (QM-LIST-3).
    expect((await screen(ui)).slice(-2 - RESIZE(surface).length)).toEqual(['Enter opens · Esc clears filter · Alt+E close', ' ', ...RESIZE(surface).map(() => ' ')])
    await ui.unmount()
  })

  test(`QM-WIN-14, QM-FRM-8: with a filter every match shows, newest first, the centred "earlier in the conversation" rule above those older than the newest five, and no edge rows (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    storedState(on as never, { filter: { shape: 'filter-1', value: 'prompt' }, ...at(4) })
    const ui = await $.ui.mount({ ...pane(), surface })

    const rule = `${'─'.repeat(18)} earlier in the conversation ${'─'.repeat(19)}`
    expect((await screen(ui)).slice(3, 16)).toEqual(['#12', '#11', '#10', '#9', '#8', rule, '#7', '#6', '#5', '#4', '#3', '#2', '#1'])
    expect(await ring(ui)).toEqual(['filter', 'q11', 'q10', 'q9', 'q8', 'q7', 'q6', 'q5', 'q4', 'q3', 'q2', 'q1', 'q0'])
    const kids = await frameKids(ui)
    expect(kids.map(k => k.type)).toEqual(['Box', 'Text', 'Box', 'Text', 'Text', 'Text', 'Text', ...MORE(surface)])
    expect(kids[2]!.props).toEqual(ROWS[surface])
    const ruleText = (kids[2]!.children as Node[])[5]!
    expect([ruleText.type, ruleText.props]).toEqual(['Text', { dimColor: true }])
    await ui.unmount()
  })

  test(`QM-WIN-14: a filter whose matches are all among the newest five draws no rule (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    storedState(on as never, { filter: { shape: 'filter-1', value: 'prompt 12' } })
    const ui = await $.ui.mount({ ...pane(), surface })

    expect((await screen(ui)).slice(3, 5)).toEqual(['#12', '─'.repeat(66)])
    await ui.unmount()
  })

  test(`QM-WIN-14: with matches on both sides of the newest five, the rule sits once between them (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    storedState(on as never, { filter: { shape: 'filter-1', value: 'prompt 1' } })
    const ui = await $.ui.mount({ ...pane(), surface })

    // "prompt 1" matches 1, 10, 11 and 12: 12, 11 and 10 are among the newest five, 1 is not.
    expect((await screen(ui)).slice(3, 8)).toEqual(['#12', '#11', '#10', `${'─'.repeat(18)} earlier in the conversation ${'─'.repeat(19)}`, '#1'])
    await ui.unmount()
  })

  test(`QM-WIN-14: in a 44-column dock body (W = 40) the rule is the label centred, five ─ left and six right (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    storedState(on as never, { filter: { shape: 'filter-1', value: 'prompt 1' } })
    const ui = await $.ui.mount({ ...pane(44), surface })

    expect((await screen(ui)).slice(3, 8)).toEqual(['#12', '#11', '#10', `${'─'.repeat(5)} earlier in the conversation ${'─'.repeat(6)}`, '#1'])
    await ui.unmount()
  })

  test(`QM-WIN-15, QM-LIST-10: the newest prompt before a compaction carries the dimmed mark, and no line is added (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: COMPACTED }))
    storedState(on as never, { ...at(7) })
    const ui = await $.ui.mount({ ...pane(), surface })

    const rows = screenRows((await ui.drawn()) as Node)
    expect(rows.slice(4, 9).map(r => r.replace(/ +(text|code)\]$/, ']'))).toEqual([
      '[ 5 prompt 5]',
      '[ 4 prompt 4]',
      '[ 3 — compacted — prompt 3]',
      '[ 2 prompt 2]',
      '[ 1 prompt 1]',
    ])
    expect(await ring(ui)).toEqual(['filter', 'q4', 'q3', 'q2', 'q1', 'q0', 'older', 'newer'])
    const mark = await ui.find({ text: /^— compacted — $/ })
    expect([mark?.type, mark?.props]).toEqual(['Text', { dimColor: true }])
    await ui.unmount()
  })

  test(`QM-WIN-15: the window has the same number of lines with the marked row in it as without (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: COMPACTED }))
    storedState(on as never, { ...at(7) })
    const ui = await $.ui.mount({ ...pane(), surface })
    const marked = (await screen(ui)).length
    await ui.unmount()
    expect(marked).toBe(14 + RESIZE(surface).length)
  })

  test(`QM-WIN-15: a marker with no question before it makes the older edge row read "— compacted —" at the oldest (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: RESUMED }))
    storedState(on as never, { ...at(7) })
    const ui = await $.ui.mount({ ...pane(), surface })

    expect((await screen(ui))[9]).toBe('[— compacted —]')
    await ui.unmount()
  })

  test(`QM-WIN-15, QM-LIST-10: under a filter no mark is drawn (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: COMPACTED }))
    storedState(on as never, { filter: { shape: 'filter-1', value: 'prompt 3' } })
    const ui = await $.ui.mount({ ...pane(), surface })

    expect(await ui.find({ text: /compacted/ })).toBe(undefined)
    await ui.unmount()
  })

  test(`QM-DET-4, QM-DET-14: the answer view's bar names [ latest and ] oldest, two lines at 70 columns, three docked (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    storedState(on as never, { selected: { shape: 'selected-1', value: 4 } })
    const ui = await $.ui.mount({ ...pane(), surface })

    const kids = await frameKids(ui)
    const bar = kids.slice(surface === 'terminal' ? -3 : -2).map(textOf)
    expect(bar).toEqual(
      surface === 'terminal'
        ? ['b back · ←/→ prev/next · [ latest · ] oldest', '{ wider · } narrower', `Esc prompt · Alt+E close${' '.repeat(36)}5 / 12`]
        : ['b back · ←/→ prev/next · [ latest · ] oldest · Esc prompt', `Alt+E close${' '.repeat(49)}5 / 12`],
    )
    await ui.unmount()
  })
}

for (const surface of SURFACES) {
  test(`QM-WIN-1: with recentCount "10" the window holds ten prompts and counts two older (${surface})`, { options: { recentCount: '10' } }, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    const ui = await $.ui.mount({ ...pane(), surface })

    expect((await screen(ui)).slice(3, 15)).toEqual([
      '[latest]',
      '#12',
      '#11',
      '#10',
      '#9',
      '#8',
      '#7',
      '#6',
      '#5',
      '#4',
      '#3',
      '[··· 2 older · ↓ or Enter · ] oldest]',
    ])
    await ui.unmount()
  })

  test(`QM-WIN-1: with recentCount "5" the window holds five prompts (${surface})`, { options: { recentCount: '5' } }, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    const ui = await $.ui.mount({ ...pane(), surface })

    expect((await ring(ui)).length).toBe(8)
    await ui.unmount()
  })
}

test('QM-WIN-6: pressing the older edge row writes the window start N older and nothing else', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  const stored: Record<string, unknown> = {}
  storedState(on as never, stored)
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })
  await ui.press({ key: 'older' })

  expect(stored).toEqual({ start: { shape: 'start-1', value: 5 } })
  await ui.unmount()
})

test('QM-WIN-6: pressing the newer edge row writes the window start N newer', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  const stored: Record<string, unknown> = { ...at(7) }
  storedState(on as never, stored)
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })
  await ui.press({ key: 'newer' })

  expect(stored.start).toEqual({ shape: 'start-1', value: 2 })
  await ui.unmount()
})

test('QM-WIN-6: pressing an edge row at its end writes nothing', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  const stored: Record<string, unknown> = {}
  storedState(on as never, stored)
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })
  await ui.press({ key: 'newer' })

  expect(stored).toEqual({})
  await ui.unmount()
})

test('QM-WIN-13: emptying the filter by editing returns the window to the latest', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  const stored: Record<string, unknown> = { filter: { shape: 'filter-1', value: 'p' }, ...at(6) }
  storedState(on as never, stored)
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })
  await ui.input({ key: 'filter', text: '', kind: 'change' })

  expect([stored.filter, stored.start]).toEqual([{ shape: 'filter-1', value: '' }, { shape: 'start-1', value: 0 }])
  await ui.unmount()
})

test('QM-WIN-13 (amended 2026-12-17): typing in the filter sets the window start to 0, the newest match', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  const stored: Record<string, unknown> = { ...at(6) }
  storedState(on as never, stored)
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })
  await ui.input({ key: 'filter', text: 'p', kind: 'change' })

  expect(stored.start).toEqual({ shape: 'start-1', value: 0 })
  await ui.unmount()
})

test('QM-WIN-13, QM-FLT-20: an Enter that reaches the field empties the filter and returns the window to the latest', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  const stored: Record<string, unknown> = { filter: { shape: 'filter-1', value: 'prompt 3' }, ...at(6) }
  storedState(on as never, stored)
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })
  await ui.input({ key: 'filter', text: 'prompt 3' })

  expect([stored.selected, stored.filter, stored.start]).toEqual([
    { shape: 'selected-1', value: 2 },
    { shape: 'filter-1', value: '' },
    { shape: 'start-1', value: 0 },
  ])
  await ui.unmount()
})

test('QM-WIN-14, QM-FRM-7: inline at 44 columns (W = 44) the rule is the label centred, seven ─ left and eight right', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  storedState(on as never, { filter: { shape: 'filter-1', value: 'prompt 1' } })
  const ui = await $.ui.mount({ ...pane(44, 'inline'), surface: 'terminal' })

  expect((await screen(ui)).slice(3, 8)).toEqual(['#12', '#11', '#10', `${'─'.repeat(7)} earlier in the conversation ${'─'.repeat(8)}`, '#1'])
  await ui.unmount()
})

test('QM-WIN-16, QM-FRM-7, QM-FRM-8: inline the window is the same stack in the same scroll Box, and no frame', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  const ui = await $.ui.mount({ ...pane(44, 'inline'), surface: 'terminal' })

  const root = (await ui.drawn()) as Node
  const column = (root.children ?? [])[0] as Node
  expect(column.props).toEqual({ flexDirection: 'column' })
  const kids = (column.children ?? []) as Node[]
  expect(kids[2]!.props).toEqual(ROWS.terminal)
  expect((kids[2]!.children as Node[]).map(c => c.props)).toEqual([{ flexDirection: 'column-reverse' }])
  expect(await ring(ui)).toEqual(['filter', 'q11', 'q10', 'q9', 'q8', 'q7', 'older', 'newer'])
  await ui.unmount()
})
