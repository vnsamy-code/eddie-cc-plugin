import { expect, test } from 'claude-code/testing'
import type { SessionMessage } from 'claude-code'

// Session usage in the title row (SPEC §3.11, QM-USE-1..8; QM-FRM-3/4/7 and
// QM-DET-3 as amended), on all four surfaces. The usage comes in through the
// harness's `$.session.measure(...)` (the engine's `session.measure` event)
// or its `session.usage` stand-in on open, and the clock through `clock.now`.

const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const

const pane = (bodyColumns = 70, placement: 'dock' | 'inline' = 'dock') =>
  ({
    plugin: 'eddie',
    component: 'Pane',
    requestId: 'eddie',
    // 20 body rows: too short for the split view (QM-SPLIT-1/2), so the list is drawn as without it.
    props: { title: 'Prompts', isFocused: true, bodyColumns, placement, scroll: { offset: 0, bodyRows: 20 }, view: {} },
  }) as const

const MESSAGES: SessionMessage[] = [
  { role: 'user', text: 'first question', toolUses: [] },
  { role: 'assistant', text: 'One.', toolUses: [] },
  { role: 'user', text: 'second question', toolUses: [] },
  { role: 'assistant', text: 'Two.', toolUses: [] },
]

// Local times, so the expected clock holds in any time zone (QM-USE-5).
const NOW = new Date(2026, 11, 16, 13, 48).getTime()
const AT_3PM = new Date(2026, 11, 16, 15, 0).toISOString()
const FRI_9AM = new Date(2026, 11, 18, 9, 0).toISOString()

const CONTEXT = { maxTokens: 200000, rawMaxTokens: 200000 } as never

const reading = (rateLimits: { kind: string; percentUsed: number; resetsAt?: string }[]) => ({
  context: CONTEXT,
  rateLimits,
  changed: ['rateLimits' as const],
})
const five = (percentUsed: number, resetsAt: string | null = AT_3PM) =>
  resetsAt === null ? { kind: 'five_hour', percentUsed } : { kind: 'five_hour', percentUsed, resetsAt }

/** The engine's answer to `session.measure` under the mod: `{ changed }` echoed. */
const ENGINE_ECHO = (_: unknown, e: { changed: string[] }) => ({ changed: e.changed })

type Node = { type: string; props?: Record<string, unknown>; children?: (Node | string)[] }

const textOf = (n: Node | string): string => (typeof n === 'string' ? n : (n.children ?? []).map(textOf).join(''))

/** The title's Box: the second child of the root's column-reverse stack (QM-FRM-3). */
async function titleBox(ui: { drawn: () => Promise<unknown> }) {
  const root = (await ui.drawn()) as Node
  return (root.children ?? [])[1] as Node
}

/** The title row's Texts as [text, props]. */
async function titleTexts(ui: { drawn: () => Promise<unknown> }) {
  return ((await titleBox(ui)).children ?? []).map(c => [textOf(c), (c as Node).props])
}

// `bold` and `weight` as each surface's table records them.
const TITLE_PROPS = {
  terminal: { weight: 'bold', color: 'claude' },
  desktop: { weight: 'bold', color: 'claude', bold: true },
  vscode: { weight: 'bold', color: 'claude', bold: true },
  mobile: { weight: 'bold', color: 'claude', bold: true },
} as const
const CRIT_PROPS = {
  terminal: { color: 'error', bold: true },
  desktop: { color: 'error', bold: true, weight: 'semibold' },
  vscode: { color: 'error', bold: true, weight: 'semibold' },
  mobile: { color: 'error', bold: true, weight: 'semibold' },
} as const
const ROW_PROPS = {
  terminal: { flexDirection: 'row', justifyContent: 'space-between', marginLeft: 2, marginRight: 2, marginBottom: -1 },
  desktop: { flexDirection: 'row', justifyContent: 'space-between', marginLeft: 2, marginRight: 2 },
  vscode: { flexDirection: 'row', justifyContent: 'space-between', marginLeft: 2, marginRight: 2 },
  mobile: { flexDirection: 'row', justifyContent: 'space-between', marginLeft: 2, marginRight: 2 },
} as const
const PLAIN_TITLE_BOX = {
  terminal: { marginLeft: 2, marginBottom: -1 },
  desktop: { marginLeft: 2 },
  vscode: { marginLeft: 2 },
  mobile: { marginLeft: 2 },
} as const

for (const surface of SURFACES) {
  test(`QM-USE-3, QM-USE-6, QM-USE-8, QM-FRM-4: at 82% the title row spreads " Prompts " and " session 82% used · resets 3:00 pm " in the warning colour (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    on('clock.now', () => ({ value: NOW }))
    on('session.measure', ENGINE_ECHO as never)
    await $.session.measure(reading([five(82)]))

    const ui = await $.ui.mount({ ...pane(), surface })

    expect((await titleBox(ui)).props).toEqual(ROW_PROPS[surface])
    expect(await titleTexts(ui)).toEqual([
      [' Prompts ', TITLE_PROPS[surface]],
      [' session 82% used · resets 3:00 pm ', { color: 'warning' }],
    ])
    await ui.unmount()
  })

  test(`QM-USE-6: at 97% the usage text is in the error colour, bold (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    on('clock.now', () => ({ value: NOW }))
    on('session.measure', ENGINE_ECHO as never)
    await $.session.measure(reading([five(97)]))

    const ui = await $.ui.mount({ ...pane(), surface })

    expect((await titleTexts(ui))[1]).toEqual([' session 97% used · resets 3:00 pm ', CRIT_PROPS[surface]])
    await ui.unmount()
  })

  test(`QM-USE-7: at 100% the usage text reads "session limit reached" (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    on('clock.now', () => ({ value: NOW }))
    on('session.measure', ENGINE_ECHO as never)
    await $.session.measure(reading([five(100)]))

    const ui = await $.ui.mount({ ...pane(), surface })

    expect((await titleTexts(ui))[1]).toEqual([' session limit reached · resets 3:00 pm ', CRIT_PROPS[surface]])
    await ui.unmount()
  })

  test(`QM-USE-4, QM-USE-8: in a 44-column dock body the usage text is the form that fits 27 columns (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    on('clock.now', () => ({ value: NOW }))
    on('session.measure', ENGINE_ECHO as never)
    await $.session.measure(reading([five(82)]))

    const ui = await $.ui.mount({ ...pane(44), surface })

    expect((await titleTexts(ui)).map(t => t[0])).toEqual([' Prompts ', ' session 82% used · 3:00 pm '])
    await ui.unmount()
  })

  test(`QM-USE-3: below 80% there is no usage text and the title is drawn as before (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    on('clock.now', () => ({ value: NOW }))
    on('session.measure', ENGINE_ECHO as never)
    await $.session.measure(reading([five(79.4), { kind: 'seven_day', percentUsed: 99, resetsAt: FRI_9AM }]))

    const ui = await $.ui.mount({ ...pane(), surface })

    expect((await titleBox(ui)).props).toEqual(PLAIN_TITLE_BOX[surface])
    expect((await titleTexts(ui)).map(t => t[0])).toEqual([' Prompts '])
    await ui.unmount()
  })

  test(`QM-USE-1: with no five_hour window (an API key's empty list) there is no usage text (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    on('clock.now', () => ({ value: NOW }))
    on('session.measure', ENGINE_ECHO as never)
    await $.session.measure(reading([five(90)]))
    await $.session.measure(reading([]))

    const ui = await $.ui.mount({ ...pane(), surface })

    expect((await titleTexts(ui)).map(t => t[0])).toEqual([' Prompts '])
    await ui.unmount()
  })

  test(`QM-USE-3, QM-DET-3: the detail view's title row carries the same usage text (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    on('clock.now', () => ({ value: NOW }))
    on('session.measure', ENGINE_ECHO as never)
    await $.session.measure(reading([five(82, FRI_9AM)]))

    const ui = await $.ui.mount({ ...pane(), surface })
    await ui.press({ key: 'q0' })

    expect((await titleTexts(ui)).map(t => t[0])).toEqual([' Prompts ', ' session 82% used · resets Fri 9:00 am '])
    await ui.unmount()
  })

  test(`QM-USE-3: "No prompts yet." has the usage text too (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: [] }))
    on('clock.now', () => ({ value: NOW }))
    on('session.measure', ENGINE_ECHO as never)
    await $.session.measure(reading([five(82)]))

    const ui = await $.ui.mount({ ...pane(), surface })

    expect((await titleTexts(ui)).map(t => t[0])).toEqual([' Prompts ', ' session 82% used · resets 3:00 pm '])
    await ui.unmount()
  })

  test(`QM-USE-8, QM-FRM-7: inline, the row holds "Prompts" and the usage text with no spaces added, room = body less 9 (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    on('clock.now', () => ({ value: NOW }))
    on('session.measure', ENGINE_ECHO as never)
    await $.session.measure(reading([five(82)]))

    const ui = await $.ui.mount({ ...pane(30, 'inline'), surface })

    expect((await titleBox(ui)).props).toEqual({ flexDirection: 'row', justifyContent: 'space-between' })
    // Room 21: "session 82% used · 3:00 pm" (26) does not fit, "82% used · 3:00 pm" (18) does.
    expect(await titleTexts(ui)).toEqual([
      ['Prompts', TITLE_PROPS[surface]],
      ['82% used · 3:00 pm', { color: 'warning' }],
    ])
    await ui.unmount()
  })
}

test('QM-USE-4: a dock too narrow for any form shows no usage text, and "Prompts" is never cut', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  on('clock.now', () => ({ value: NOW }))
  on('session.measure', ENGINE_ECHO as never)
  await $.session.measure(reading([five(82)]))

  const ui = await $.ui.mount({ ...pane(24), surface: 'terminal' })

  expect((await titleTexts(ui)).map(t => t[0])).toEqual([' Prompts '])
  await ui.unmount()
})

test('QM-USE-1: a higher seven_day window is never shown in place of the session', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  on('clock.now', () => ({ value: NOW }))
  on('session.measure', ENGINE_ECHO as never)
  await $.session.measure(reading([{ kind: 'seven_day', percentUsed: 99, resetsAt: FRI_9AM }, five(50)]))

  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })

  expect(await ui.find({ text: /used|limit/ })).toBe(undefined)
  await ui.unmount()
})

test('QM-USE-2: the measure hook passes the event on unchanged and hands back what came back', async ($, on) => {
  const seen: unknown[] = []
  on('session.measure', (_, e) => {
    seen.push(e)
    return { changed: e.changed }
  })
  const input = reading([five(82), { kind: 'seven_day', percentUsed: 16, resetsAt: FRI_9AM }])

  const result = await $.session.measure(input)

  expect(seen).toEqual([input])
  expect(result).toEqual({ changed: ['rateLimits'] })
})

test('QM-USE-2: a reading that changes what is shown bumps the redraw counter; the same reading again does not', async ($, on) => {
  const ticks: unknown[] = []
  on('state.set', ((_: unknown, e: { key: string; value: unknown }, next: (e: unknown) => unknown) => {
    if (e.key === 'tick') ticks.push(e.value)
    return next(e)
  }) as never)
  on('session.measure', ENGINE_ECHO as never)

  await $.session.measure(reading([five(10)]))
  await $.session.measure(reading([five(82)]))
  const afterChange = ticks.length
  await $.session.measure(reading([five(82.3)]))
  await $.session.measure(reading([five(82)]))

  expect(afterChange).toBeGreaterThan(0)
  expect(ticks.length).toBe(afterChange)
})

test('QM-USE-1: opening the pane reads $.session.usage() and shows what it holds', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  on('clock.now', () => ({ value: NOW }))
  on('session.measure', ENGINE_ECHO as never)
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.usage', () => ({ value: { startedAt: 0, context: CONTEXT, rateLimits: [five(97)] } }))
  await $.session.measure(reading([]))

  await $.command.run({
    command: 'eddie',
    args: '',
    origin: { kind: 'composer' },
    presentation: { isFullscreen: true, columns: 160 },
  })
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })

  expect((await titleTexts(ui)).map(t => t[0])).toEqual([' Prompts ', ' session 97% used · resets 3:00 pm '])
  await ui.unmount()
})

test('QM-USE-1: if the read on open fails, the usage held from the last measure stays', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  on('clock.now', () => ({ value: NOW }))
  on('session.measure', ENGINE_ECHO as never)
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.usage', () => ({ deny: 'no usage here' }) as never)
  await $.session.measure(reading([five(82)]))

  await $.command.run({
    command: 'eddie',
    args: '',
    origin: { kind: 'composer' },
    presentation: { isFullscreen: true, columns: 160 },
  })
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })

  expect((await titleTexts(ui)).map(t => t[0])).toEqual([' Prompts ', ' session 82% used · resets 3:00 pm '])
  await ui.unmount()
})
