import { expect, test } from 'claude-code/testing'
import type { SessionMessage } from 'claude-code'

// The resize keys' hints on all four surfaces (SPEC QM-LIST-3, QM-DET-4/12/14,
// QM-NAV-11): "{ wider · } narrower" is drawn only while the pane is docked,
// which is the terminal with the `dock` placement; off the terminal there is
// no dock, so no such hint, whatever placement the surface reports. The keys
// themselves are unit tested (`resize.unit.test.ts`): the harness cannot raise
// `ui.key`.

const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const

const pane = (bodyColumns: number, placement: 'dock' | 'inline' = 'dock') =>
  ({
    plugin: 'eddie',
    component: 'Pane',
    requestId: 'eddie',
    // 20 body rows: too short for the split view (QM-SPLIT-1/2), so the list is drawn as without it.
    props: { title: 'Prompts', isFocused: true, bodyColumns, placement, scroll: { offset: 0, bodyRows: 20 }, view: {} },
  }) as const

const user = (text: string): SessionMessage => ({ role: 'user', text, toolUses: [] })
const claude = (text: string): SessionMessage => ({ role: 'assistant', text, toolUses: [] })
const MESSAGES = Array.from({ length: 50 }, (_, i) => [user(`prompt ${i + 1}`), claude(`answer ${i + 1}`)]).flat()

type Node = { type: string; props?: Record<string, unknown>; children?: (Node | string)[] }
const textOf = (n: Node | string): string => (typeof n === 'string' ? n : (n.children ?? []).map(textOf).join(''))

function storedState(on: (event: never, fn: never) => void, stored: Record<string, unknown>) {
  on('state.get' as never, ((_: unknown, e: { key: string }) => ({ value: { value: stored[e.key], version: 1 } })) as never)
  on('state.set' as never, ((_: unknown, e: { key: string; value: unknown }) => {
    stored[e.key] = e.value
    return { value: { isSet: true, version: 2 } }
  }) as never)
}

/** The frame's children (the root is a column-reverse stack of [frame, title], QM-FRM-3). */
async function frameKids(ui: { drawn: () => Promise<unknown> }) {
  const root = (await ui.drawn()) as Node
  return (((root.children ?? [])[0] as Node).children ?? []) as Node[]
}

/** The list's footer: everything after the rows' scroll Box (the rule, the note, the hint lines). */
async function footer(ui: { drawn: () => Promise<unknown> }) {
  const kids = await frameKids(ui)
  const rows = kids.findIndex(k => k.type === 'Box' && k.props?.overflowY !== undefined)
  // Off the terminal the scroll prop is dropped: the rows' Box is the third child either way.
  return kids.slice((rows === -1 ? 2 : rows) + 1).map(k => (k.type === 'Text' ? textOf(k) : `<${k.type}>`))
}

const THREE = ['Enter opens · / filter · [ latest · ] oldest', '{ wider · } narrower', 'Esc to prompt · Alt+E close']
const rule = (w: number) => '─'.repeat(w)

const BOLD = {
  terminal: { bold: true },
  desktop: { bold: true, weight: 'semibold' },
  vscode: { bold: true, weight: 'semibold' },
  mobile: { bold: true, weight: 'semibold' },
} as const

const piece = (c: Node | string) => (typeof c === 'string' ? c : { text: textOf(c), props: c.props })
const selectedAt = (index: number) => ({ selected: { shape: 'selected-1', value: index } })

for (const surface of SURFACES) {
  const docked = surface === 'terminal'
  const KEY = (text: string) => ({ text, props: { ...BOLD[surface], color: 'suggestion' } })
  const DESC = (text: string) => ({ text, props: { color: 'text' } })
  const SEP = { text: ' · ', props: { dimColor: true } }

  test(`QM-LIST-3, QM-NAV-11: docked in a 71-column body the list hint is three lines with "{ wider · } narrower" on the terminal, and as before elsewhere (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    const ui = await $.ui.mount({ ...pane(71), surface })

    expect(await footer(ui)).toEqual(
      docked
        ? [rule(67), 'Newest first · the last few prompts are usually what matters', ...THREE]
        : [rule(67), 'Newest first · the last few prompts are usually what matters', 'Enter opens · / filter · [ latest · ] oldest', 'Esc to prompt · Alt+E close'],
    )
    await ui.unmount()
  })

  test(`QM-LIST-3: docked at 48, 56 and 71 the footer is the same number of lines, the hint three on the terminal (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    const lengths: number[] = []
    for (const w of [48, 56, 71]) {
      const ui = await $.ui.mount({ ...pane(w), surface })
      const foot = await footer(ui)
      if (docked) expect(foot.slice(-3)).toEqual(THREE)
      lengths.push(foot.length)
      await ui.unmount()
    }
    expect(lengths).toEqual(docked ? [5, 5, 5] : [4, 4, 4])
  })

  test(`QM-LIST-3, QM-FLT-11: docked with a filter in the field the clearing hint is padded to the docked hint's three lines (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    storedState(on as never, {
      filter: { shape: 'filter-1', value: 'prompt' },
      inFilter: { shape: 'inFilter-1', value: true },
      highlight: { shape: 'highlight-1', value: 'filter' },
    })
    const ui = await $.ui.mount({ ...pane(71), surface })

    expect((await footer(ui)).slice(2)).toEqual(
      docked ? ['Enter opens · Esc clears filter · Alt+E close', ' ', ' '] : ['Enter opens · Esc clears filter · Alt+E close', ' '],
    )
    await ui.unmount()
  })

  test(`QM-LIST-3, QM-NAV-11: inline there is no "{ wider · } narrower" (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    const ui = await $.ui.mount({ ...pane(71, 'inline'), surface })

    expect((await footer(ui)).slice(2)).toEqual(['Enter opens · / filter · [ latest · ] oldest', 'Esc to prompt · Alt+E close'])
    expect(await ui.find({ type: 'Text', text: /wider/ })).toBe(undefined)
    await ui.unmount()
  })

  test(`QM-DET-4, QM-DET-12, QM-DET-14: docked in a 71-column body the answer bar has { wider · } narrower on a line of its own in the bar's key colours on the terminal (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    storedState(on as never, selectedAt(4))
    const ui = await $.ui.mount({ ...pane(71), surface })
    const bar = (await frameKids(ui)).slice(5)

    if (docked) {
      expect(bar.map(textOf)).toEqual([
        'b back · ←/→ prev/next · [ latest · ] oldest',
        '{ wider · } narrower',
        `Esc prompt · Alt+E close${' '.repeat(37)}5 / 50`,
      ])
      expect((bar[1]!.children ?? []).map(piece)).toEqual([KEY('{'), DESC(' wider'), SEP, KEY('}'), DESC(' narrower')])
      expect((bar[2]!.children ?? []).map(piece)).toEqual([
        KEY('Esc'),
        DESC(' prompt'),
        SEP,
        KEY('Alt+E'),
        DESC(' close'),
        ' '.repeat(37),
        { text: '5 / 50', props: { dimColor: true } },
      ])
    } else {
      expect(bar.map(textOf)).toEqual(['b back · ←/→ prev/next · [ latest · ] oldest · Esc prompt', `Alt+E close${' '.repeat(50)}5 / 50`])
    }
    await ui.unmount()
  })

  test(`QM-DET-14: docked at 63, 56, 55, 51 and 48 the answer bar is the same three lines, the unit alone, on the terminal (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    storedState(on as never, selectedAt(4))
    const barAt = async (body: number) => {
      const ui = await $.ui.mount({ ...pane(body), surface })
      const bar = (await frameKids(ui)).slice(5).map(textOf)
      await ui.unmount()
      return bar
    }
    const bar56 = await barAt(56)
    const bar48 = await barAt(48)

    if (docked) {
      const three = (spaces: number) => ['b back · ←/→ prev/next · [ latest · ] oldest', '{ wider · } narrower', `Esc prompt · Alt+E close${' '.repeat(spaces)}5 / 50`]
      expect(await barAt(63)).toEqual(three(29))
      expect(bar56).toEqual(three(22))
      expect(await barAt(55)).toEqual(three(21))
      expect(await barAt(51)).toEqual(three(17))
      expect(bar48).toEqual(three(14))
    } else {
      expect(bar56).toEqual(['b back · ←/→ prev/next · [ latest · ] oldest', `Esc prompt · Alt+E close${' '.repeat(22)}5 / 50`])
      expect(bar48).toEqual(['b back · ←/→ prev/next · [ latest', `] oldest · Esc prompt · Alt+E close${' '.repeat(3)}5 / 50`])
    }
  })

  test(`QM-DET-4, QM-NAV-11: inline the answer bar has no { wider · } narrower (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    storedState(on as never, selectedAt(4))
    const ui = await $.ui.mount({ ...pane(71, 'inline'), surface })

    expect((await frameKids(ui)).slice(5).map(textOf)).toEqual(['b back · ←/→ prev/next · [ latest · ] oldest · Esc prompt', `Alt+E close${' '.repeat(54)}5 / 50`])
    expect(await ui.find({ type: 'Text', text: /wider/ })).toBe(undefined)
    await ui.unmount()
  })

  test(`QM-LIST-1, QM-NAV-11: "No prompts yet." docked draws no hint, so no "{ wider" (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: [] }))
    const ui = await $.ui.mount({ ...pane(71), surface })

    expect(await ui.find({ type: 'Text', text: /wider/ })).toBe(undefined)
    await ui.unmount()
  })
}
