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

const MESSAGES: SessionMessage[] = [
  { role: 'user', text: 'first question', toolUses: [] },
  { role: 'assistant', text: 'Like this:\n\n```sh\nls\n```', toolUses: [] },
  { role: 'user', text: 'second question', toolUses: [] },
  { role: 'assistant', text: 'In prose.', toolUses: [] },
  { role: 'user', text: 'Third Thing', toolUses: [] },
]

const FOCUSABLE = new Set(['Button', 'Input', 'Select', 'Client'])

type Finder = { findAll: (q: object) => Promise<{ type: string; key?: string }[]> }

/** The keys of the pane's focusable elements, in tree (document) order: the order of its focus ring. */
async function ring(ui: Finder) {
  return (await ui.findAll({})).filter(n => FOCUSABLE.has(n.type)).map(n => n.key)
}

/**
 * The filter field's place in the pane's focus ring. Claude Code keeps a
 * pane's ring as that index across redraws, not as the element's key, so if
 * the index moves the keyboard leaves the field (SPEC §4).
 */
async function filterOrdinal(ui: Finder) {
  return (await ring(ui)).indexOf('filter')
}

for (const surface of SURFACES) {
  test(`QM-FLT-13: the filter field keeps its place in the focus ring as the filter changes (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    const before = await filterOrdinal(ui)
    expect(before).toBe(0)

    // One match, no match, all again, two matches: rows leave and come back each time.
    for (const text of ['second', 'zebra', '', 'question']) {
      await ui.input({ key: 'filter', text, kind: 'change' })
      expect(await filterOrdinal(ui)).toBe(before)
    }
    await ui.unmount()
  })

  test(`QM-FLT-13: the filter field keeps its place when a finished turn adds a matching question (${surface})`, async ($, on) => {
    let messages = MESSAGES.slice(0, 4)
    on('session.messages', () => ({ value: messages }))
    on('turn.complete', () => ({ text: '' }))

    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.input({ key: 'filter', text: 'question', kind: 'change' })
    const before = await filterOrdinal(ui)

    messages = [...MESSAGES, { role: 'user', text: 'fourth question', toolUses: [] }]
    // The finished turn bumps the tick (QM-REF-1); its redraw reads the conversation again (QM-REF-3, amended 2026-12-17).
    await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' } as never)
    await ui.input({ key: 'filter', text: 'questio', kind: 'change' }) // a redraw that sees the new turn
    expect((await ui.findAll({ type: 'Button' })).map(b => b.key)).toEqual(['q3', 'q1', 'q0'])
    expect(await filterOrdinal(ui)).toBe(before)
    await ui.unmount()
  })

  test(`QM-NAV-9, QM-WIN-3: the focus ring is the filter field, then the shown questions top to bottom, newest to oldest, then the older and the newer edge rows (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await ring(ui)).toEqual(['filter', 'q2', 'q1', 'q0', 'older', 'newer'])

    await ui.input({ key: 'filter', text: 'question', kind: 'change' })
    expect(await ring(ui)).toEqual(['filter', 'q1', 'q0'])
    await ui.unmount()
  })
  test(`QM-FRM-8, QM-NAV-9: with the window in the rows' scroll Box the filter field is still first in the ring, docked and inline (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    for (const placement of ['dock', 'inline'] as const) {
      const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, placement }, surface })
      expect(await ring(ui)).toEqual(['filter', 'q2', 'q1', 'q0', 'older', 'newer'])
      await ui.unmount()
    }
  })
}
