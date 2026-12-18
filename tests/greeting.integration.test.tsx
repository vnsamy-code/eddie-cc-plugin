import { expect, test } from 'claude-code/testing'
import type { SessionMessage } from 'claude-code'

// The split view's seasonal greeting (SPEC QM-SPLIT-18), with QM-SPLIT-2/3/15,
// QM-NAV-9 and QM-FRM-5 as amended for it: thirty questions, "prompt 1" ..
// "prompt 30", every third also saying "ledger"; answer k is "answer k".
// N = 5. Docked on the terminal with 43 body rows (160x50) the list view is
// split. The clock is stood in through `clock.now` with times built in the
// local zone, so the tests hold in any zone and on any real date. The keys
// that spend the greeting are unit tested (`greeting.unit.test.ts`): the
// harness cannot raise `ui.key` or `ui.close`.

const pane = (bodyRows = 43, placement: 'dock' | 'inline' = 'dock', bodyColumns = 71, isFocused = true) =>
  ({
    plugin: 'eddie',
    component: 'Pane',
    requestId: 'eddie',
    props: { title: 'Prompts', isFocused, bodyColumns, placement, scroll: { offset: 0, bodyRows }, view: {} },
  }) as const

const user = (text: string): SessionMessage => ({ role: 'user', text, toolUses: [] })
const claude = (text: string): SessionMessage => ({ role: 'assistant', text, toolUses: [] })
const QUESTION = (i: number) => `prompt ${i + 1}${i % 3 === 0 ? ' ledger' : ''}`
const MESSAGES = Array.from({ length: 30 }, (_, i) => [user(QUESTION(i)), claude(`answer ${i + 1}`)]).flat()

const W = 67
const NOTE = 'Newest first · the last few prompts are usually what matters'
const HINT = ['Enter opens · / filter · [ latest · ] oldest', '{ wider · } narrower', 'Esc to prompt · Alt+E close']
const PREVIEW = '> Enter to preview an answer'
const BLANK = ' '
const GREETING = '  🎄 🌟  Merry Christmas  🎅 🎁'
/** The answer Box as screen rows label it: holding the greeting, or nothing. */
const GREETED = `<scroll ${GREETING}>`
const EMPTY = '<scroll >'

/** Local times (QM-SPLIT-18: local month and day). */
const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime()
const DEC_17 = at(2026, 12, 17)

type Node = { type: string; props?: Record<string, unknown>; children?: (Node | string)[] }
const textOf = (n: Node | string): string => (typeof n === 'string' ? n : (n.children ?? []).map(textOf).join(''))

/** One label per drawn row in screen order (as `split.integration.test.tsx`). */
function screenRows(n: Node | string): string[] {
  if (typeof n === 'string') return [n]
  if (n.type === 'Button') return [`[${textOf(n)}]`]
  if (n.type === 'Text') return [textOf(n)]
  if (n.type === 'Markdown') return [`<md ${String(n.props?.text)}>`]
  if (n.type === 'Box' && n.props?.flexDirection === 'row')
    return JSON.stringify(n).includes('"Input"') ? ['<filter>'] : [(n.children ?? []).flatMap(screenRows).join('')]
  const kids = n.children ?? []
  const rows = (n.props?.flexDirection === 'column-reverse' ? [...kids].reverse() : kids).flatMap(screenRows)
  return n.props?.overflowY === 'scroll' ? [`<scroll ${rows.join(' | ')}>`] : rows
}

async function screen(ui: { drawn: () => Promise<unknown> }) {
  return screenRows((await ui.drawn()) as Node).map(r => {
    const m = /^\[\s*(\d+) /.exec(r)
    return m ? `#${m[1]}` : r
  })
}

async function frameKids(ui: { drawn: () => Promise<unknown> }) {
  const root = (await ui.drawn()) as Node
  return (((root.children ?? [])[0] as Node).children ?? []) as Node[]
}

/** The answer Box: the one scroll Box in the split view. */
async function answerBox(ui: { drawn: () => Promise<unknown> }) {
  return (await frameKids(ui)).find(k => k.props?.overflowY === 'scroll')!
}

const FOCUSABLE = new Set(['Button', 'Input', 'Select', 'Client'])
async function ring(ui: { findAll: (q: object) => Promise<{ type: string; key?: string }[]> }) {
  return (await ui.findAll({})).filter(n => FOCUSABLE.has(n.type)).map(n => n.key)
}

/** Stands in for session state with `stored`. */
function storedState(on: (event: never, fn: never) => void, stored: Record<string, unknown>) {
  on('state.get' as never, ((_: unknown, e: { key: string }) => ({ value: { value: stored[e.key], version: 1 } })) as never)
  on('state.set' as never, ((_: unknown, e: { key: string; value: unknown }) => {
    stored[e.key] = e.value
    return { value: { isSet: true, version: 2 } }
  }) as never)
}

const on_ = (key: string) => ({ highlight: { shape: 'highlight-1', value: key }, inFilter: { shape: 'inFilter-1', value: key === 'filter' } })
const REVEALED = { revealed: { shape: 'revealed-1', value: true } }
const FILTERED = (text: string) => ({ filter: { shape: 'filter-1', value: text }, start: { shape: 'start-1', value: 0 } })

/** The split view at the latest with no answer shown, the answer Box as given. */
const SPLIT = (box: string) => [
  ' Prompts ',
  '<filter>',
  '─'.repeat(W),
  '[latest]',
  '#30',
  '#29',
  '#28',
  '#27',
  '#26',
  '[··· 25 older · ↓ or Enter · ] oldest]',
  '─'.repeat(W),
  PREVIEW,
  BLANK,
  box,
  '─'.repeat(W),
  NOTE,
  ...HINT,
]

// ---------------------------------------------------------------- shown

test('QM-SPLIT-18, QM-SPLIT-15, QM-SPLIT-3: on the first open in season, the row below the blank row holds the greeting; the hint line and blank row unchanged', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  on('clock.now', () => ({ value: DEC_17 }))
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })
  expect(await screen(ui)).toEqual(SPLIT(GREETED))
  await ui.unmount()
})

test('QM-SPLIT-18: the greeting is one Text in the answer Box: the indent and "🎄 🌟", the words dimmed, then "🎅 🎁", no colour on the emoji', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  on('clock.now', () => ({ value: DEC_17 }))
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })
  expect((await answerBox(ui)).children).toEqual([
    {
      type: 'Text',
      children: ['  🎄 🌟  ', { type: 'Text', props: { dimColor: true }, children: ['Merry Christmas'] }, '  🎅 🎁'],
    },
  ])
  await ui.unmount()
})

test('QM-SPLIT-18: the emoji are in the order 🎄 🌟 … 🎅 🎁', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  on('clock.now', () => ({ value: DEC_17 }))
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })
  const line = textOf(await answerBox(ui))
  expect([...line].filter(c => c.codePointAt(0)! > 0xffff)).toEqual(['🎄', '🌟', '🎅', '🎁'])
  await ui.unmount()
})

test('QM-SPLIT-18, QM-NAV-12: at a 48-column dock (W = 44) it fits, the same line', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  on('clock.now', () => ({ value: DEC_17 }))
  const ui = await $.ui.mount({ ...pane(43, 'dock', 48), surface: 'terminal' })
  const rows = await screen(ui)
  expect(rows.slice(11, 14)).toEqual([PREVIEW, BLANK, GREETED])
  expect(rows[10]).toBe('─'.repeat(44))
  await ui.unmount()
})

test('QM-SPLIT-18: December 1, 00:00 local, shows it', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  on('clock.now', () => ({ value: at(2026, 12, 1, 0, 0) }))
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })
  expect(await screen(ui)).toEqual(SPLIT(GREETED))
  await ui.unmount()
})

test('QM-SPLIT-18: December 26, 23:59 local, shows it', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  on('clock.now', () => ({ value: at(2026, 12, 26, 23, 59) }))
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })
  expect(await screen(ui)).toEqual(SPLIT(GREETED))
  await ui.unmount()
})

test('QM-SPLIT-18, QM-SPLIT-4: on the filter field, the edge rows and a filter with or without matches (no answer shown), it stays', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  on('clock.now', () => ({ value: DEC_17 }))
  const stored: Record<string, unknown> = {}
  storedState(on, stored)
  for (const state of [on_('filter'), on_('older'), on_('newer'), on_('q27'), { ...FILTERED('ledger'), ...on_('filter') }, { ...FILTERED('zzz'), ...on_('filter') }]) {
    for (const k of Object.keys(stored)) delete stored[k]
    Object.assign(stored, state)
    const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })
    expect(textOf(await answerBox(ui))).toBe(GREETING)
    await ui.unmount()
  }
})

// ---------------------------------------------------------------- absent

for (const [name, when] of [
  ['November 30, 23:59', at(2026, 11, 30, 23, 59)],
  ['December 27, 00:00', at(2026, 12, 27, 0, 0)],
  ['January 1', at(2027, 1, 1)],
] as const) {
  test(`QM-SPLIT-18: ${name} local: out of season, the answer Box holds nothing`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    on('clock.now', () => ({ value: when }))
    const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })
    expect(await screen(ui)).toEqual(SPLIT(EMPTY))
    await ui.unmount()
  })
}

test('QM-SPLIT-18: the clock not read: nothing', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  on('clock.now', () => {
    throw new Error('no clock')
  })
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })
  expect(await screen(ui)).toEqual(SPLIT(EMPTY))
  await ui.unmount()
})

test('QM-SPLIT-18, QM-SPLIT-4: while an answer shows, no greeting', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  on('clock.now', () => ({ value: DEC_17 }))
  storedState(on, { ...on_('q29'), ...REVEALED })
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })
  expect(JSON.stringify(await ui.drawn()).includes('Merry')).toBe(false)
  expect(textOf(await answerBox(ui))).toBe('⏺')
  await ui.unmount()
})

test('QM-SPLIT-18 a: a drawing without the keyboard shows none and spends it: the next drawing with the keyboard shows none', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  on('clock.now', () => ({ value: DEC_17 }))
  const away = await $.ui.mount({ ...pane(43, 'dock', 71, false), surface: 'terminal' })
  expect(await screen(away)).toEqual(SPLIT(EMPTY))
  await away.unmount()
  const back = await $.ui.mount({ ...pane(), surface: 'terminal' })
  expect(await screen(back)).toEqual(SPLIT(EMPTY))
  await back.unmount()
})

test('QM-SPLIT-18 a: a drawing of the detail view spends it: back on the list, none', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  on('clock.now', () => ({ value: DEC_17 }))
  const stored: Record<string, unknown> = { selected: { shape: 'selected-1', value: 29 } }
  storedState(on, stored)
  const detail = await $.ui.mount({ ...pane(), surface: 'terminal' })
  expect(JSON.stringify(await detail.drawn()).includes('Merry')).toBe(false)
  await detail.unmount()
  stored.selected = { shape: 'selected-1', value: -1 }
  const list = await $.ui.mount({ ...pane(), surface: 'terminal' })
  expect(await screen(list)).toEqual(SPLIT(EMPTY))
  await list.unmount()
})

test('QM-SPLIT-18 b: redrawn with the keyboard (as after ↓ or a click), it stays', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  on('clock.now', () => ({ value: DEC_17 }))
  for (let k = 0; k < 3; k++) {
    const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })
    expect(textOf(await answerBox(ui))).toBe(GREETING)
    await ui.unmount()
  }
})

test('QM-SPLIT-18, QM-SPLIT-1: without the split view (inline, a short dock, off the terminal) no greeting', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  on('clock.now', () => ({ value: DEC_17 }))
  for (const mount of [
    { ...pane(43, 'inline'), surface: 'terminal' as const },
    { ...pane(24), surface: 'terminal' as const },
    { ...pane(), surface: 'desktop' as const },
    { ...pane(), surface: 'vscode' as const },
    { ...pane(), surface: 'mobile' as const },
  ]) {
    const ui = await $.ui.mount(mount)
    expect([mount.surface, mount.props.placement, JSON.stringify(await ui.drawn()).includes('Merry')]).toEqual([
      mount.surface,
      mount.props.placement,
      false,
    ])
    await ui.unmount()
  }
})

test('QM-SPLIT-18: on "No prompts yet." no greeting', async ($, on) => {
  on('session.messages', () => ({ value: [] }))
  on('clock.now', () => ({ value: DEC_17 }))
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })
  expect(JSON.stringify(await ui.drawn()).includes('Merry')).toBe(false)
  await ui.unmount()
})

// ---------------------------------------------------------------- nothing else moves

test('QM-SPLIT-18, QM-NAV-9: the focus ring is the same with the greeting as without it', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  let now = DEC_17
  on('clock.now', () => ({ value: now }))
  const shown = await $.ui.mount({ ...pane(), surface: 'terminal' })
  const withIt = await ring(shown)
  expect(textOf(await answerBox(shown))).toBe(GREETING)
  await shown.unmount()
  now = at(2026, 12, 27, 0, 0)
  const none = await $.ui.mount({ ...pane(), surface: 'terminal' })
  expect(withIt).toEqual(await ring(none))
  expect(withIt).toEqual(['filter', 'q29', 'q28', 'q27', 'q26', 'q25', 'older', 'newer'])
  await none.unmount()
})

test('QM-SPLIT-18, QM-SPLIT-2, QM-FRM-5: the frame keeps its children and the footer its lines, with the greeting or without', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  let now = DEC_17
  on('clock.now', () => ({ value: now }))
  const shown = await $.ui.mount({ ...pane(), surface: 'terminal' })
  const withIt = await screen(shown)
  const kidsWith = (await frameKids(shown)).map(k => k.type)
  await shown.unmount()
  now = at(2027, 1, 1)
  const none = await $.ui.mount({ ...pane(), surface: 'terminal' })
  const without = await screen(none)
  expect(kidsWith).toEqual((await frameKids(none)).map(k => k.type))
  expect(withIt.length).toBe(without.length)
  expect(withIt.slice(-5)).toEqual(['─'.repeat(W), NOTE, ...HINT])
  expect(without.slice(-5)).toEqual(withIt.slice(-5))
  expect(withIt.filter(r => r !== GREETED)).toEqual(without.filter(r => r !== EMPTY))
  await none.unmount()
})
