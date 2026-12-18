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

type Node = { type: string; props: Record<string, unknown>; children?: (Node | string)[] }

const FRAME_PROPS = {
  flexDirection: 'column',
  borderStyle: 'round',
  borderColor: 'claude',
  borderDimColor: true,
  paddingX: 1,
}

// The Box holding the shown rows (QM-FRM-8): a scroll area of its own on the
// terminal. Off the terminal `overflowY` is not supported yet (the whole tree
// scrolls), and the surface's table drops the prop.
const ROWS_PROPS = {
  terminal: { flexDirection: 'column', overflowY: 'scroll' },
  desktop: { flexDirection: 'column' },
  vscode: { flexDirection: 'column' },
  mobile: { flexDirection: 'column' },
} as const

const TITLE_MARGINS = {
  terminal: { marginLeft: 2, marginBottom: -1 },
  desktop: { marginLeft: 2 },
  vscode: { marginLeft: 2 },
  mobile: { marginLeft: 2 },
} as const

// The title Text drawn with `weight="bold"`, as each surface's table records it
// (off the terminal the table adds the older `bold` spelling). Never dimmed.
const TITLE_TEXT_PROPS = {
  terminal: { weight: 'bold', color: 'claude' },
  desktop: { weight: 'bold', color: 'claude', bold: true },
  vscode: { weight: 'bold', color: 'claude', bold: true },
  mobile: { weight: 'bold', color: 'claude', bold: true },
} as const

/** The drawn tree's root: a column-reverse stack of [frame, title]. */
async function parts(ui: { drawn: () => Promise<unknown> }) {
  const root = (await ui.drawn()) as Node
  const [frame, title] = (root.children ?? []) as Node[]
  return { root, frame: frame!, title: title! }
}

const textOf = (n: Node | string): string =>
  typeof n === 'string' ? n : (n.children ?? []).map(textOf).join('')

/** Every Box in the drawn tree that scrolls on its own (`overflowY: 'scroll'`), in tree order. */
function scrollBoxes(n: Node | string): Node[] {
  if (typeof n === 'string') return []
  const own = n.type === 'Box' && n.props?.overflowY === 'scroll' ? [n] : []
  return [...own, ...(n.children ?? []).flatMap(scrollBoxes)]
}

/**
 * The frame's contents in screen order, top to bottom, as nodes: Buttons,
 * Texts and the filter row (a row Box). A `column-reverse` Box shows its
 * children last first, so they are read in reverse: inside the frame the
 * recent window is one, with the newer edge row last (QM-WIN-3).
 */
function screenNodes(n: Node | string): (Node | string)[] {
  if (typeof n === 'string' || n.type !== 'Box' || n.props?.flexDirection === 'row') return [n]
  const kids = n.children ?? []
  return (n.props?.flexDirection === 'column-reverse' ? [...kids].reverse() : kids).flatMap(screenNodes)
}

/** One label per row inside the frame, in screen order: [Button text], <filter row>, or a Text's text. */
const frameRows = (frame: Node) =>
  (frame.children ?? []).flatMap(screenNodes).map(c => {
    if (typeof c === 'string') return c
    if (c.type === 'Button') return `[${textOf(c)}]`
    if (c.type === 'Box') return '<filter row>'
    return textOf(c)
  })

for (const surface of SURFACES) {
  test(`QM-FRM-1: the list view is drawn inside a rounded, dimmed claude-coloured frame with 1 column of padding (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    const { root, frame } = await parts(ui)

    expect(root.type).toBe('Box')
    expect(root.props).toEqual({ flexDirection: 'column-reverse' })
    expect(root.children?.length).toBe(2)
    expect(frame.type).toBe('Box')
    expect(frame.props).toEqual(FRAME_PROPS)
    await ui.unmount()
  })

  test(`QM-FRM-1: the answer view is drawn inside the same frame (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'q1' })
    const { root, frame } = await parts(ui)

    expect(root.props).toEqual({ flexDirection: 'column-reverse' })
    expect(frame.props).toEqual(FRAME_PROPS)
    expect(await ui.findAll({ type: 'Button' })).toEqual([])
    await ui.unmount()
  })

  test(`QM-FRM-1: "No prompts yet." is drawn inside the same frame (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: [] }))

    const ui = await $.ui.mount({ ...PANE, surface })
    const { frame } = await parts(ui)

    expect(frame.props).toEqual(FRAME_PROPS)
    expect(frameRows(frame)).toEqual(['No prompts yet.'])
    await ui.unmount()
  })

  test(`QM-FRM-3, QM-FRM-4: the list view's title is " Prompts ", bold claude, not dim, after the frame, placed for the surface (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    const { title } = await parts(ui)

    expect(title.type).toBe('Box')
    expect(title.props).toEqual(TITLE_MARGINS[surface])
    const text = (title.children ?? [])[0] as Node
    expect(text.type).toBe('Text')
    expect(text.props).toEqual(TITLE_TEXT_PROPS[surface])
    expect(textOf(text)).toBe(' Prompts ')
    await ui.unmount()
  })

  test(`QM-FRM-3, QM-FRM-4: the answer view has the same title, placed the same way (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'q0' })
    const { title } = await parts(ui)

    expect(title.props).toEqual(TITLE_MARGINS[surface])
    const text = (title.children ?? [])[0] as Node
    expect(text.props).toEqual(TITLE_TEXT_PROPS[surface])
    expect(textOf(text)).toBe(' Prompts ')
    await ui.unmount()
  })

  test(`QM-FRM-3: "No prompts yet." has the same title (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: [] }))

    const ui = await $.ui.mount({ ...PANE, surface })
    const { title } = await parts(ui)

    expect(title.props).toEqual(TITLE_MARGINS[surface])
    expect(textOf(title)).toBe(' Prompts ')
    await ui.unmount()
  })

  test(`QM-FRM-6: "Prompts" is drawn once in the pane (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })

    expect((await ui.findAll({ type: 'Text', text: /Prompts/ })).map(t => t.text)).toEqual([' Prompts '])
    await ui.unmount()
  })

  test(`QM-FRM-5, QM-FLT-1, QM-LIST-3, QM-LIST-12: inside the frame: the filter row, the dim divider, the edge rows around the rows newest first, the dim footer rule, the note, then the hint's lines last (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    const { frame } = await parts(ui)

    expect(frameRows(frame)).toEqual([
      '<filter row>',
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
    const nodes = (frame.children ?? []).flatMap(screenNodes)
    for (const at of [1, 7]) {
      expect((nodes[at] as Node).type).toBe('Text')
      expect((nodes[at] as Node).props).toEqual({ dimColor: true })
    }
    await ui.unmount()
  })

  test(`QM-FLT-1, QM-FRM-5, QM-FLT-13, QM-FRM-8, QM-WIN-3: in the tree, as on screen but for the window's column-reverse stack: the filter row, the divider, the rows' Box holding the window, the footer rule, the note, the hint's lines (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    const { frame } = await parts(ui)

    const kids = (frame.children ?? []) as Node[]
    expect(kids.map(k => [k.type, k.props?.flexDirection])).toEqual([
      ['Box', 'row'],
      ['Text', undefined],
      ['Box', 'column'],
      ['Text', undefined],
      ['Text', undefined],
      ['Text', undefined],
      ['Text', undefined],
      ['Text', undefined],
      ['Text', undefined],
      ...(surface === 'terminal' ? [['Text', undefined]] : []),
    ])
    const [, divider, rows, rule, note, ...hint] = kids
    expect(rows!.props).toEqual(ROWS_PROPS[surface])
    expect((rows!.children ?? []).length).toBe(1)
    const win = (rows!.children ?? [])[0] as Node
    expect(win.props).toEqual({ flexDirection: 'column-reverse' })
    expect(textOf(divider!)).toBe('─'.repeat(26))
    const [body, newer] = (win!.children ?? []) as Node[]
    expect((body!.children ?? []).map(c => [(c as Node).type, (c as Node).props.key])).toEqual([
      ['Button', 'q2'],
      ['Button', 'q1'],
      ['Button', 'q0'],
      ['Button', 'older'],
    ])
    expect([newer!.type, newer!.props.key]).toEqual(['Button', 'newer'])
    expect(textOf(rule!)).toBe('─'.repeat(26))
    expect(textOf(note!)).toBe('Newest first')
    expect(hint.map(textOf)).toEqual([
      'Enter opens · / filter',
      '[ latest · ] oldest',
      // Docked on the terminal the hint names { and } too, a group of its own (QM-LIST-3, QM-NAV-11).
      ...(surface === 'terminal' ? ['{ wider · } narrower'] : []),
      'Esc to prompt',
      'Alt+E close',
    ])
    await ui.unmount()
  })

  test(`QM-FRM-8: with the filter empty the list's only scroll Box holds the window and nothing else; the title, divider, filter line and hint are outside it (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    const { root, frame, title } = await parts(ui)
    const boxes = scrollBoxes(root)

    if (surface !== 'terminal') {
      expect(boxes).toEqual([]) // other surfaces scroll the whole tree (SPEC §4)
    } else {
      expect(boxes.length).toBe(1)
      const rows = boxes[0]!
      expect(rows.props).toEqual({ flexDirection: 'column', overflowY: 'scroll' })
      expect((rows.children ?? []).map(c => (c as Node).props)).toEqual([{ flexDirection: 'column-reverse' }])
      // Everything else in the frame is drawn outside the scroll Box.
      const kids = (frame.children ?? []) as Node[]
      expect(kids[2]).toBe(rows)
      for (const at of [0, 1, 3, 4, 5]) expect(scrollBoxes(kids[at]!)).toEqual([])
      expect(scrollBoxes(title)).toEqual([])
      expect(textOf(title)).toBe(' Prompts ')
    }
    await ui.unmount()
  })

  test(`QM-FRM-8, QM-FLT-2: while filtered, the scroll Box holds only the matching buttons (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.input({ key: 'filter', text: 'question', kind: 'change' })
    const boxes = scrollBoxes((await parts(ui)).root)

    if (surface !== 'terminal') {
      expect(boxes).toEqual([])
    } else {
      expect(boxes.length).toBe(1)
      expect((boxes[0]!.children ?? []).map(textOf)).toEqual(['2 second question   text', '1 first question    code'])
    }
    await ui.unmount()
  })

  test(`QM-FRM-8, QM-DET-11: the answer view's one scroll Box holds the answer alone, on the terminal (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'q0' })
    const boxes = scrollBoxes((await parts(ui)).root)

    if (surface !== 'terminal') {
      expect(boxes).toEqual([])
    } else {
      expect(boxes.length).toBe(1)
      // The answer after its "⏺" gutter, the Markdown W − 2 wide: 30 − 4 − 2 (QM-DET-11).
      expect(boxes[0]!.children).toEqual([
        {
          type: 'Box',
          props: { flexDirection: 'row' },
          children: [
            { type: 'Box', props: { width: 2, flexShrink: 0 }, children: [{ type: 'Text', props: { color: 'text' }, children: ['⏺'] }] },
            {
              type: 'Box',
              props: { flexDirection: 'column', width: 24 },
              children: [{ type: 'Markdown', props: { text: 'Like this:\n\n```sh\nls\n```' } }],
            },
          ],
        },
      ])
    }
    await ui.unmount()
  })

  test(`QM-FRM-8: "No prompts yet." has no scroll Box (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: [] }))

    const ui = await $.ui.mount({ ...PANE, surface })

    expect(scrollBoxes((await parts(ui)).root)).toEqual([])
    await ui.unmount()
  })

  test(`QM-FRM-5, QM-LIST-12: while the filter hides every row the divider stays under the filter row, and the footer rule, note and hint below it (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.input({ key: 'filter', text: 'zebra', kind: 'change' })
    const { frame } = await parts(ui)

    expect(frameRows(frame)).toEqual([
      '<filter row>',
      '─'.repeat(26),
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

  test(`QM-FRM-5, QM-DET-10: the answer view has two dividers across the 26-column content width (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'q0' })

    expect((await ui.findAll({ type: 'Text', text: /^─+$/ })).map(t => t.text)).toEqual(['─'.repeat(26), '─'.repeat(26)])
    await ui.unmount()
  })

  test(`QM-FRM-2, QM-LIST-4: at a 24-column body (the dock's narrowest) previews are cut and each tag ends 2 columns inside the 20-column content width (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns: 24 }, surface })

    // Preview limit: max(10, 20 - 1 - 8) = 11; each row is 18 columns, 2 short of 20.
    expect((await ui.find({ key: 'q0' }))?.text).toBe('1 first ques… code')
    expect((await ui.find({ key: 'q1' }))?.text).toBe('2 second que… text')
    expect((await ui.find({ key: 'q2' }))?.text).toBe('3 Third Thing')
    expect((await ui.find({ type: 'Text', text: /^─+$/ }))?.text).toBe('─'.repeat(20))
    await ui.unmount()
  })

  // Seated inline, Claude Code draws a rounded border of its own (QM-FRM-7).
  const INLINE = { ...PANE, props: { ...PANE.props, placement: 'inline' } } as const

  test(`QM-FRM-7: inline, the list view has no frame of its own and "Prompts" is the first row (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...INLINE, surface })
    const { root, frame: body, title } = await parts(ui)

    expect(root.props).toEqual({ flexDirection: 'column-reverse' })
    expect(body.props).toEqual({ flexDirection: 'column' })
    expect(title.props).toBe(undefined) // a Box with no margins: drawn with no props
    const text = (title.children ?? [])[0] as Node
    expect(text.props).toEqual(TITLE_TEXT_PROPS[surface])
    expect(textOf(text)).toBe('Prompts')
    await ui.unmount()
  })

  test(`QM-FRM-8, QM-FRM-7: inline, the window is in the same scroll Box, and so are a filter's matches, on the terminal (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...INLINE, surface })
    const windowBoxes = scrollBoxes((await parts(ui)).root)
    await ui.input({ key: 'filter', text: 'i', kind: 'change' })
    const boxes = scrollBoxes((await parts(ui)).root)

    if (surface !== 'terminal') {
      expect([windowBoxes, boxes]).toEqual([[], []])
    } else {
      expect(windowBoxes.map(b => [b.props, (b.children ?? []).map(c => (c as Node).props)])).toEqual([
        [{ flexDirection: 'column', overflowY: 'scroll' }, [{ flexDirection: 'column-reverse' }]],
      ])
      expect(boxes.length).toBe(1)
      expect(boxes[0]!.props).toEqual({ flexDirection: 'column', overflowY: 'scroll' })
      expect((boxes[0]!.children ?? []).map(textOf)).toEqual([
        '3 Third Thing',
        '2 second question       text',
        '1 first question        code',
      ])
    }
    await ui.unmount()
  })

  test(`QM-FRM-7: inline, the answer view has no frame of its own either (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...INLINE, surface })
    await ui.press({ key: 'q0' })
    const { frame: body, title } = await parts(ui)

    expect(body.props).toEqual({ flexDirection: 'column' })
    expect(textOf(title)).toBe('Prompts')
    await ui.unmount()
  })

  test(`QM-FRM-2, QM-FRM-5, QM-FRM-7: inline, rows, the divider and the footer rule use the whole 30-column body (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))

    const ui = await $.ui.mount({ ...INLINE, surface })
    const { frame: body } = await parts(ui)

    expect(frameRows(body)).toEqual([
      '<filter row>',
      '─'.repeat(30),
      '[latest]',
      '[3 Third Thing]',
      '[2 second question       text]',
      '[1 first question        code]',
      '[start of session]',
      '─'.repeat(30),
      'Newest first',
      'Enter opens · / filter',
      '[ latest · ] oldest',
      'Esc to prompt · Alt+E close',
    ])
    await ui.unmount()
  })
}
