import { expect, test } from 'claude-code/testing'
import type { SessionMessage } from 'claude-code'

// The recent window for N = 1, 2, 3 and the others (SPEC §3.10 QM-WIN-1..17,
// with QM-LIST-3/4/10, QM-FRM-5/8, QM-NAV-9, QM-SPLIT-2):
// twelve questions, "prompt 1" .. "prompt 12"; the window size N is each value the option can hold.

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

const RULE = `${'─'.repeat(18)} earlier in the conversation ${'─'.repeat(19)}`
const older = (k: number) => `[··· ${k} older · ↓ or Enter · ] oldest]`

for (const surface of SURFACES) {
  for (const n of [1, 2, 3]) {
    test(`QM-WIN-1, QM-WIN-2, QM-WIN-3, QM-WIN-5, QM-WIN-16: with recentCount "${n}" the window holds ${n} prompt(s) between the two edge rows (${surface})`, { options: { recentCount: String(n) } }, async ($, on) => {
      on('session.messages', () => ({ value: MESSAGES }))
      const ui = await $.ui.mount({ ...pane(), surface })

      const rows = Array.from({ length: n }, (_, k) => `#${12 - k}`)
      expect((await screen(ui)).slice(3, 3 + n + 2)).toEqual(['[latest]', ...rows, older(12 - n)])
      await ui.unmount()
    })

    test(`QM-WIN-1, QM-NAV-9: with recentCount "${n}" the ring is the field, the ${n} row(s), the older edge row, then the newer (${surface})`, { options: { recentCount: String(n) } }, async ($, on) => {
      on('session.messages', () => ({ value: MESSAGES }))
      const ui = await $.ui.mount({ ...pane(), surface })

      const keys = Array.from({ length: n }, (_, k) => `q${11 - k}`)
      expect(await ring(ui)).toEqual(['filter', ...keys, 'older', 'newer'])
      await ui.unmount()
    })
  }

  test(`QM-WIN-1: with recentCount "5" and "10" the window is as before (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    const ui = await $.ui.mount({ ...pane(), surface })
    expect((await ring(ui)).length).toBe(8)
    await ui.unmount()
  })

  for (const bad of ['0', '11', 'abc', '', '3.5']) {
    test(`QM-WIN-1: recentCount "${bad}" is not a whole number from 1 to 10, so the window holds five (${surface})`, { options: { recentCount: bad } }, async ($, on) => {
      on('session.messages', () => ({ value: MESSAGES }))
      const ui = await $.ui.mount({ ...pane(), surface })

      expect((await ring(ui)).length).toBe(8)
      await ui.unmount()
    })
  }

  test(`QM-WIN-2: with recentCount "2" at the oldest the window holds the two oldest and the older edge row says "start of session" (${surface})`, { options: { recentCount: '2' } }, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    storedState(on as never, at(10))
    const ui = await $.ui.mount({ ...pane(), surface })

    expect((await screen(ui)).slice(3, 7)).toEqual(['[··· 10 newer · ↑ or Enter · [ latest]', '#2', '#1', '[start of session]'])
    await ui.unmount()
  })

  test(`QM-WIN-14: with recentCount "2" and a filter every match shows with the rule above those older than the newest two (${surface})`, { options: { recentCount: '2' } }, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    storedState(on as never, { filter: { shape: 'filter-1', value: 'prompt' } })
    const ui = await $.ui.mount({ ...pane(), surface })

    expect((await screen(ui)).slice(3, 8)).toEqual(['#12', '#11', RULE, '#10', '#9'])
    expect((await ring(ui)).slice(0, 4)).toEqual(['filter', 'q11', 'q10', 'q9'])
    await ui.unmount()
  })
}

for (const [n, first] of [[1, 1], [2, 2], [3, 3]] as const) {
  test(`QM-WIN-6: with recentCount "${n}" pressing the older edge row writes the window start ${first}`, { options: { recentCount: String(n) } }, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    const stored: Record<string, unknown> = {}
    storedState(on as never, stored)
    const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })
    await ui.press({ key: 'older' })

    expect(stored).toEqual({ start: { shape: 'start-1', value: first } })
    await ui.unmount()
  })

  test(`QM-WIN-6: with recentCount "${n}" pressing the newer edge row from start 5 writes ${5 - first}`, { options: { recentCount: String(n) } }, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    const stored: Record<string, unknown> = { ...at(5) }
    storedState(on as never, stored)
    const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })
    await ui.press({ key: 'newer' })

    expect(stored.start).toEqual({ shape: 'start-1', value: 5 - first })
    await ui.unmount()
  })
}

test('QM-WIN-2: a start held from before, past the oldest for N = 1, is brought into range', { options: { recentCount: '1' } }, async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  storedState(on as never, at(40))
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })

  expect((await screen(ui)).slice(3, 6)).toEqual(['[··· 11 newer · ↑ or Enter · [ latest]', '#1', '[start of session]'])
  await ui.unmount()
})

// The thirty-question session of the split view, docked on the terminal.
const THIRTY = Array.from({ length: 30 }, (_, i) => [user(`prompt ${i + 1}`), claude(`answer ${i + 1}`)]).flat()
const splitPane = (bodyRows: number) => ({ ...pane(), props: { ...pane().props, scroll: { offset: 0, bodyRows } } })
const splitDrawn = async (ui: { drawn: () => Promise<unknown> }) => (await frameKids(ui)).some(k => k.type === 'Box' && k.props?.flexShrink === 0)

for (const [n, from] of [[1, 21], [2, 22], [3, 23], [10, 30]] as const) {
  test(`QM-SPLIT-1, QM-SPLIT-2: with recentCount "${n}" the split view shows from N + 20 body rows: at ${from} body rows, not at ${from - 1}`, { options: { recentCount: String(n) } }, async ($, on) => {
    on('session.messages', () => ({ value: THIRTY }))
    const yes = await $.ui.mount({ ...splitPane(from), surface: 'terminal' })
    expect(await splitDrawn(yes)).toBe(true)
    await yes.unmount()
    const no = await $.ui.mount({ ...splitPane(from - 1), surface: 'terminal' })
    expect(await splitDrawn(no)).toBe(false)
    await no.unmount()
  })
}
