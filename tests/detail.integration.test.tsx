import { expect, test } from 'claude-code/testing'
import type { SessionMessage } from 'claude-code'
import { backWrites } from '../hooks/register'

// The detail (answer) view on every surface (SPEC §3.5): the title, the bold
// question after a dim "> " with no number, a divider, a blank row, the answer
// after "⏺" alone in its scroll Box (terminal only), a divider, then the
// bottom bar with the position.

const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const

const POSTGRES =
  'Give me the Postgres schema for the idempotency table and the charges table, with constraints and indexes, and explain each column in a table.'

// 50 questions: question 5 is the long Postgres one, whose answer holds code;
// the last (50) has no answer yet.
const MESSAGES: SessionMessage[] = Array.from({ length: 50 }, (_, i): SessionMessage[] => {
  const question: SessionMessage = { role: 'user', text: i === 4 ? POSTGRES : `question ${i + 1}`, toolUses: [] }
  if (i === 49) return [question]
  const answer = i === 4 ? 'Here:\n\n```sql\nCREATE TABLE charges ();\n```' : `answer ${i + 1}`
  return [question, { role: 'assistant', text: answer, toolUses: [] }]
}).flat()

const pane = (bodyColumns: number, placement: 'dock' | 'inline' = 'dock') =>
  ({
    plugin: 'eddie',
    component: 'Pane',
    requestId: 'eddie',
    props: {
      title: 'Prompts',
      isFocused: true,
      bodyColumns,
      placement,
      // 20 body rows: too short for the split view (QM-SPLIT-1/2), so the list is drawn as without it.
      scroll: { offset: 0, bodyRows: 20 },
      view: {},
    },
  }) as const

type Node = { type: string; props?: Record<string, unknown>; children?: (Node | string)[] }

const textOf = (n: Node | string): string =>
  typeof n === 'string' ? n : (n.children ?? []).map(textOf).join('')

/**
 * Stands in for session state with `stored`, so a test starts on a given
 * question (`selected`) with a given filter: the harness cannot press keys.
 */
function storedState(on: (event: never, fn: never) => void, stored: Record<string, unknown>) {
  on('state.get' as never, ((_: unknown, e: { key: string }) => ({ value: { value: stored[e.key], version: 1 } })) as never)
  on('state.set' as never, ((_: unknown, e: { key: string; value: unknown }) => {
    stored[e.key] = e.value
    return { value: { isSet: true, version: 2 } }
  }) as never)
}

const on_ = (index: number, filter = '') => ({
  selected: { shape: 'selected-1', value: index },
  filter: { shape: 'filter-1', value: filter },
})

/** The tree's root is a column-reverse stack of [frame, title] (QM-FRM-3). */
async function parts(ui: { drawn: () => Promise<unknown> }) {
  const root = (await ui.drawn()) as Node
  const [frame, title] = (root.children ?? []) as Node[]
  return { frame: frame!, title: title! }
}

// `bold` as each surface's table records it: off the terminal it adds the
// `weight` spelling.
const BOLD = {
  terminal: { bold: true },
  desktop: { bold: true, weight: 'semibold' },
  vscode: { bold: true, weight: 'semibold' },
  mobile: { bold: true, weight: 'semibold' },
} as const

// The answer's Box: a scroll area of its own on the terminal; off the
// terminal the surface's table drops `overflowY` (QM-DET-11, QM-DET-16).
const ANSWER_BOX = {
  terminal: { flexDirection: 'column', overflowY: 'scroll' },
  desktop: { flexDirection: 'column' },
  vscode: { flexDirection: 'column' },
  mobile: { flexDirection: 'column' },
} as const

/** The answer's gutter row inside its Box: "⏺" in the text colour, then `inner` in a Box `width` wide (QM-DET-11). */
const GUTTERED = (inner: Node, width: number) => ({
  type: 'Box',
  props: { flexDirection: 'row' },
  children: [
    { type: 'Box', props: { width: 2, flexShrink: 0 }, children: [{ type: 'Text', props: { color: 'text' }, children: ['⏺'] }] },
    { type: 'Box', props: { flexDirection: 'column', width }, children: [inner] },
  ],
})

/** One drawn child of a bar line: a plain string, or a Text's text and props. */
const piece = (c: Node | string) => (typeof c === 'string' ? c : { text: textOf(c), props: c.props })

for (const surface of SURFACES) {
  // Docked on the terminal the bar also names { wider · } narrower (QM-DET-4/14, QM-NAV-11).
  const docked = surface === 'terminal'
  const KEY = (text: string) => ({ text, props: { ...BOLD[surface], color: 'suggestion' } })
  const DESC = (text: string) => ({ text, props: { color: 'text' } })
  const SEP = { text: ' · ', props: { dimColor: true } }
  const POS = (text: string) => ({ text, props: { dimColor: true } })

  test(`QM-DET-1, QM-DET-10, QM-DET-11, QM-DET-4: inside the frame: the question, a divider, a blank row, the answer's Box holding only the answer, a divider, the bar (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    storedState(on as never, on_(4))

    const ui = await $.ui.mount({ ...pane(70), surface })
    const { frame } = await parts(ui)
    const kids = (frame.children ?? []) as Node[]

    expect(kids.map(k => k.type)).toEqual(['Text', 'Text', 'Text', 'Text', 'Box', 'Text', 'Text', 'Text', ...(docked ? ['Text'] : [])])
    expect(kids.slice(0, 2).map(textOf)).toEqual([
      '> Give me the Postgres schema for the idempotency table and the',
      '  charges table, with constraints and indexes, and explain each…',
    ])
    expect(textOf(kids[2]!)).toBe('─'.repeat(66))
    expect(kids[2]!.props).toEqual({ dimColor: true })
    // The blank row under the divider, outside the scroll Box (QM-DET-11).
    expect(kids[3]).toEqual({ type: 'Text', children: [' '] })
    expect(kids[4]!.props).toEqual(ANSWER_BOX[surface])
    expect(kids[4]!.children).toEqual([
      GUTTERED({ type: 'Markdown', props: { text: 'Here:\n\n```sql\nCREATE TABLE charges ();\n```' } }, 64),
    ])
    expect(textOf(kids[5]!)).toBe('─'.repeat(66))
    expect(kids[5]!.props).toEqual({ dimColor: true })
    expect(kids.slice(6).map(textOf)).toEqual(
      docked
        ? ['b back · ←/→ prev/next · [ latest · ] oldest', '{ wider · } narrower', `Esc prompt · Alt+E close${' '.repeat(36)}5 / 50`]
        : ['b back · ←/→ prev/next · [ latest · ] oldest · Esc prompt', `Alt+E close${' '.repeat(49)}5 / 50`],
    )
    await ui.unmount()
  })

  test(`QM-DET-3: the title is " Prompts ", with no number, as in the list (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    storedState(on as never, on_(4))

    const ui = await $.ui.mount({ ...pane(70), surface })
    const { title } = await parts(ui)

    expect(textOf(title)).toBe(' Prompts ')
    await ui.unmount()
  })

  test(`QM-DET-5, QM-DET-15, QM-DET-16: the question after a dim "> ", bold, not dimmed, no colour, wrapped at W − 2 in 2 lines, the second after two spaces, with no number (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    storedState(on as never, on_(4))

    const ui = await $.ui.mount({ ...pane(70), surface })
    const [first, second] = ((await parts(ui)).frame.children ?? []) as Node[]

    expect(first).toEqual({
      type: 'Text',
      props: { maxLines: 1 },
      children: [
        { type: 'Text', props: { dimColor: true }, children: ['> '] },
        { type: 'Text', props: BOLD[surface], children: ['Give me the Postgres schema for the idempotency table and the'] },
      ],
    })
    expect(second).toEqual({
      type: 'Text',
      props: { maxLines: 1 },
      children: ['  ', { type: 'Text', props: BOLD[surface], children: ['charges table, with constraints and indexes, and explain each…'] }],
    })
    expect(await ui.find({ type: 'Text', text: /^\d+ Give/ })).toBe(undefined)
    await ui.unmount()
  })

  test(`QM-DET-1: there is no "Answer" heading (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    storedState(on as never, on_(4))

    const ui = await $.ui.mount({ ...pane(70), surface })

    expect(await ui.find({ type: 'Text', text: /^Answer$/ })).toBe(undefined)
    await ui.unmount()
  })

  test(`QM-DET-12, QM-DET-13: keys bold in suggestion, descriptions in the text colour, separators dim, then spaces and the dim position "5 / 50" (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    storedState(on as never, on_(4))

    const ui = await $.ui.mount({ ...pane(70), surface })
    const [bar1, bar2, bar3] = ((await parts(ui)).frame.children ?? []).slice(6) as Node[]

    expect([bar1!.props, bar2!.props]).toEqual([undefined, undefined])
    expect((bar1!.children ?? []).map(piece)).toEqual([
      KEY('b'),
      DESC(' back'),
      SEP,
      KEY('←/→'),
      DESC(' prev/next'),
      SEP,
      KEY('['),
      DESC(' latest'),
      SEP,
      KEY(']'),
      DESC(' oldest'),
      ...(docked ? [] : [SEP, KEY('Esc'), DESC(' prompt')]),
    ])
    if (docked) {
      // "{ wider · } narrower" on a line of its own, its separator dim too (QM-DET-12/14).
      expect((bar2!.children ?? []).map(piece)).toEqual([KEY('{'), DESC(' wider'), SEP, KEY('}'), DESC(' narrower')])
      expect(bar3!.props).toBe(undefined)
      expect((bar3!.children ?? []).map(piece)).toEqual([KEY('Esc'), DESC(' prompt'), SEP, KEY('Alt+E'), DESC(' close'), ' '.repeat(36), POS('5 / 50')])
    } else {
      expect(bar3).toBe(undefined)
      expect((bar2!.children ?? []).map(piece)).toEqual([KEY('Alt+E'), DESC(' close'), ' '.repeat(49), POS('5 / 50')])
    }
    await ui.unmount()
  })

  test(`QM-DET-14: in a 44-column body the hint wraps at a " · " and the position stays on the last line (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    storedState(on as never, on_(4))

    const ui = await $.ui.mount({ ...pane(44), surface })
    const kids = ((await parts(ui)).frame.children ?? []) as Node[]

    expect(kids.length).toBe(docked ? 10 : 9)
    // The question at W − 2 = 38 (QM-DET-15).
    expect(kids.slice(0, 2).map(textOf)).toEqual(['> Give me the Postgres schema for the', '  idempotency table and the charges…'])
    if (docked) {
      // Docked below a 48-column body the first group wraps at W = 40, the unit keeps its own line (QM-DET-14).
      expect((kids[6]!.children ?? []).map(piece)).toEqual([KEY('b'), DESC(' back'), SEP, KEY('←/→'), DESC(' prev/next'), SEP, KEY('['), DESC(' latest')])
      expect((kids[7]!.children ?? []).map(piece)).toEqual([KEY(']'), DESC(' oldest')])
      expect((kids[8]!.children ?? []).map(piece)).toEqual([KEY('{'), DESC(' wider'), SEP, KEY('}'), DESC(' narrower')])
      expect((kids[9]!.children ?? []).map(piece)).toEqual([KEY('Esc'), DESC(' prompt'), SEP, KEY('Alt+E'), DESC(' close'), ' '.repeat(10), POS('5 / 50')])
    } else {
      expect((kids[6]!.children ?? []).map(piece)).toEqual([KEY('b'), DESC(' back'), SEP, KEY('←/→'), DESC(' prev/next')])
      expect((kids[7]!.children ?? []).map(piece)).toEqual([
        KEY('['),
        DESC(' latest'),
        SEP,
        KEY(']'),
        DESC(' oldest'),
        SEP,
        KEY('Esc'),
        DESC(' prompt'),
      ])
      expect((kids[8]!.children ?? []).map(piece)).toEqual([KEY('Alt+E'), DESC(' close'), ' '.repeat(23), POS('5 / 50')])
    }
    expect(textOf(kids[2]!)).toBe('─'.repeat(40))
    expect(textOf(kids[5]!)).toBe('─'.repeat(40))
    // The answer's Markdown 2 columns narrower than the content width (QM-DET-11).
    expect(((kids[4]!.children![0] as Node).children![1] as Node).props).toEqual({ flexDirection: 'column', width: 38 })
    await ui.unmount()
  })

  test(`QM-DET-13: the total is every question, whatever the filter shows (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    storedState(on as never, on_(4, 'Postgres'))

    const ui = await $.ui.mount({ ...pane(70), surface })

    expect((await ui.find({ type: 'Text', text: /^5 \/ 50$/ }))?.props).toEqual({ dimColor: true })
    await ui.unmount()
  })

  test(`QM-DET-13: the last question reads "50 / 50" (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    storedState(on as never, on_(49))

    const ui = await $.ui.mount({ ...pane(70), surface })

    expect((await ui.find({ type: 'Text', text: /^\d+ \/ \d+$/ }))?.text).toBe('50 / 50')
    await ui.unmount()
  })

  test(`QM-DET-6, QM-DET-11: with no answer the answer's Box holds only "(no answer yet)", dimmed, after the "⏺" gutter (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    storedState(on as never, on_(49))

    const ui = await $.ui.mount({ ...pane(70), surface })
    const kids = ((await parts(ui)).frame.children ?? []) as Node[]
    const box = kids[3]!

    expect(kids.slice(0, 3).map(textOf)).toEqual(['> question 50', '─'.repeat(66), ' '])
    expect(box.props).toEqual(ANSWER_BOX[surface])
    expect(box.children).toEqual([GUTTERED({ type: 'Text', props: { dimColor: true }, children: ['(no answer yet)'] }, 64)])
    await ui.unmount()
  })

  test(`QM-DET-2, QM-NAV-3: the same focusable elements (none) on the first, a middle and the last question (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    const stored: Record<string, unknown> = on_(0)
    storedState(on as never, stored)

    const focusable = async () => {
      const ui = await $.ui.mount({ ...pane(70), surface })
      const found = [...(await ui.findAll({ type: 'Button' })), ...(await ui.findAll({ type: 'Input' }))]
      const shown = (await ui.find({ type: 'Text', text: /^\d+ \/ 50$/ }))?.text
      await ui.unmount()
      return { shown, focusable: found.map(f => f.key) }
    }

    expect(await focusable()).toEqual({ shown: '1 / 50', focusable: [] })
    stored.selected = { shape: 'selected-1', value: 24 }
    expect(await focusable()).toEqual({ shown: '25 / 50', focusable: [] })
    stored.selected = { shape: 'selected-1', value: 49 }
    expect(await focusable()).toEqual({ shown: '50 / 50', focusable: [] })
  })

  test(`QM-LIST-7, QM-DET-1: a question's button opens the detail view drawn as above (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES.slice(0, 4) }))

    const ui = await $.ui.mount({ ...pane(70), surface })
    await ui.press({ key: 'q1' })
    const kids = ((await parts(ui)).frame.children ?? []) as Node[]

    expect(kids.map(textOf)).toEqual([
      '> question 2',
      '─'.repeat(66),
      ' ',
      '⏺',
      '─'.repeat(66),
      ...(docked
        ? ['b back · ←/→ prev/next · [ latest · ] oldest', '{ wider · } narrower', `Esc prompt · Alt+E close${' '.repeat(37)}2 / 2`]
        : ['b back · ←/→ prev/next · [ latest · ] oldest · Esc prompt', `Alt+E close${' '.repeat(50)}2 / 2`]),
    ])
    expect(String((await ui.find({ type: 'Markdown' }))?.props.text)).toBe('answer 2')
    await ui.unmount()
  })

  test(`QM-DET-7, QM-FLT-12: the list drawn after Back's writes keeps the filter and has the open question's row to highlight (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    const questions = Array.from({ length: 50 }, (_, i) => (i === 4 ? POSTGRES : `question ${i + 1}`))
    const back = backWrites(4, 'Postgres', questions, false)
    storedState(on as never, on_(back.selected, back.filter ?? 'Postgres'))

    const ui = await $.ui.mount({ ...pane(70), surface })

    expect((await ui.findAll({ type: 'Button' })).map(b => b.key)).toEqual([back.focus])
    expect((await ui.find({ type: 'Input' }))?.props.value).toBe('Postgres')
    await ui.unmount()
  })

  test(`QM-DET-7, QM-FLT-12: the list drawn after Back's writes from a question the filter hides shows the window holding the question, with the field empty (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    const questions = Array.from({ length: 50 }, (_, i) => (i === 4 ? POSTGRES : `question ${i + 1}`))
    const back = backWrites(7, 'Postgres', questions, false, { start: 0, n: 5 })
    storedState(on as never, { ...on_(back.selected, back.filter ?? 'Postgres'), start: { shape: 'start-1', value: back.start } })

    const ui = await $.ui.mount({ ...pane(70), surface })

    // The window rolled to hold question 8 as its bottom row (QM-WIN-12).
    expect(back.focus).toBe('q7')
    expect((await ui.findAll({ type: 'Button' })).map(b => b.key)).toEqual(['q11', 'q10', 'q9', 'q8', 'q7', 'older', 'newer'])
    expect((await ui.find({ type: 'Input' }))?.props.value).toBe('')
    await ui.unmount()
  })

  test(`QM-DET-16, QM-FRM-7: inline, the detail view has the same rows in the whole body width (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    storedState(on as never, on_(4))

    const ui = await $.ui.mount({ ...pane(70, 'inline'), surface })
    const { frame: body, title } = await parts(ui)
    const kids = (body.children ?? []) as Node[]

    expect(textOf(title)).toBe('Prompts')
    expect(kids.map(k => k.type)).toEqual(['Text', 'Text', 'Text', 'Text', 'Box', 'Text', 'Text', 'Text'])
    expect(kids.slice(0, 2).map(textOf)).toEqual([
      '> Give me the Postgres schema for the idempotency table and the',
      '  charges table, with constraints and indexes, and explain each colum…',
    ])
    expect(textOf(kids[2]!)).toBe('─'.repeat(70))
    expect(kids[3]).toEqual({ type: 'Text', children: [' '] })
    expect(kids[4]!.props).toEqual(ANSWER_BOX[surface])
    expect(((kids[4]!.children![0] as Node).children![1] as Node).props).toEqual({ flexDirection: 'column', width: 68 })
    expect(kids.slice(6).map(textOf)).toEqual(['b back · ←/→ prev/next · [ latest · ] oldest · Esc prompt', `Alt+E close${' '.repeat(53)}5 / 50`])
    await ui.unmount()
  })
}
