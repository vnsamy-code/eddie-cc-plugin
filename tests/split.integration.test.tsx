import { expect, test } from 'claude-code/testing'
import type { SessionMessage } from 'claude-code'

// The split view on all four surfaces (SPEC §3.13 QM-SPLIT-1..13, with
// QM-FRM-5/8, QM-NAV-9, QM-LIST-7, QM-REF-3 as amended for it): thirty
// questions, "prompt 1" .. "prompt 30", every third (1, 4 .. 28) also saying
// "ledger" (ten matches); answer k is "answer k". N = 5 unless the option
// says 10. Docked on the terminal with 43 body rows (160x50) the list view
// is split; off the terminal there is no dock, and inline it never is. The
// keys are unit tested (`split.unit.test.ts`): the harness cannot raise `ui.key`.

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

type Node = { type: string; props?: Record<string, unknown>; children?: (Node | string)[] }
const textOf = (n: Node | string): string => (typeof n === 'string' ? n : (n.children ?? []).map(textOf).join(''))

/** One label per drawn row in screen order: [Button], <filter> for the filter row, a Text's text, <scroll> for a scroll Box. */
function screenRows(n: Node | string): string[] {
  if (typeof n === 'string') return [n]
  if (n.type === 'Button') return [`[${textOf(n)}]`]
  if (n.type === 'Text') return [textOf(n)]
  if (n.type === 'Markdown') return [`<md ${String(n.props?.text)}>`]
  // A row Box: the filter row (it holds the Input), or the answer's gutter row read as one line, "⏺" then the answer.
  if (n.type === 'Box' && n.props?.flexDirection === 'row')
    return JSON.stringify(n).includes('"Input"') ? ['<filter>'] : [(n.children ?? []).flatMap(screenRows).join('')]
  const kids = n.children ?? []
  const rows = (n.props?.flexDirection === 'column-reverse' ? [...kids].reverse() : kids).flatMap(screenRows)
  return n.props?.overflowY === 'scroll' ? [`<scroll ${rows.join(' | ')}>`] : rows
}

/** The rows' labels with each question button reduced to its number: `#5`. */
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

const on_ = (at: string) => ({ highlight: { shape: 'highlight-1', value: at }, inFilter: { shape: 'inFilter-1', value: at === 'filter' } })
/** The reveal flag set: the person has pressed Enter on a row since the open (QM-SPLIT-14). */
const REVEALED = { revealed: { shape: 'revealed-1', value: true } }
const PREVIEW = '> Enter to preview an answer'
/** The blank row between the question and the answer (QM-SPLIT-3). */
const BLANK = ' '
/** The blank row while an answer shows: "h hide" at its right end, the line W columns (QM-SPLIT-17). */
const HIDE = (w = W) => `${' '.repeat(w - 6)}h hide`
/** The question's line as drawn: the dim "> " gutter, then the bold question (QM-SPLIT-3, QM-DET-5). */
const ECHO = (question: string) => `> ${question}`
/** The answer Box as screen rows label it: "⏺" before the answer (QM-SPLIT-3, QM-DET-11). */
const ANSWER = (text: string) => `<scroll ⏺<md ${text}>>`
const FILTERED = (text: string, start = 0) => ({ filter: { shape: 'filter-1', value: text }, start: { shape: 'start-1', value: start } })

/** The split view at the latest: the answer of `answerOf` below, or the preview hint and an empty answer Box with none shown. */
const SPLIT_TOP = (answerOf?: number) => [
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
  ...(answerOf === undefined ? [PREVIEW, BLANK, '<scroll >'] : [ECHO(QUESTION(answerOf - 1)), HIDE(), ANSWER(`answer ${answerOf}`)]),
  '─'.repeat(W),
  NOTE,
  ...HINT,
]

/** The hide hint's Text: spaces, then the key "h" bold in `suggestion` and " hide" in `text` (QM-SPLIT-17). */
const HIDE_TEXT = (w: number) => ({
  type: 'Text',
  children: [
    ' '.repeat(w - 6),
    { type: 'Text', props: { bold: true, color: 'suggestion' }, children: ['h'] },
    { type: 'Text', props: { color: 'text' }, children: [' hide'] },
  ],
})

// ---------------------------------------------------------------- the terminal's dock

test('QM-SPLIT-1, QM-SPLIT-3, QM-SPLIT-4, QM-SPLIT-15, QM-FRM-5: docked with room, as opened: the list, the split divider, the preview hint and an empty answer Box, then the footer', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })

  expect(await screen(ui)).toEqual(SPLIT_TOP())
  await ui.unmount()
})

test('QM-SPLIT-4, QM-SPLIT-14, QM-OPEN-9: the top row highlighted by the open, no Enter on a row yet: no answer, the preview hint', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  storedState(on as never, on_('q29'))
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })

  expect(await screen(ui)).toEqual(SPLIT_TOP())
  expect(await ui25Markdown(ui)).toBe(false)
  await ui.unmount()
})

test('QM-SPLIT-1, QM-SPLIT-3, QM-SPLIT-4, QM-FRM-5: once the flag is set, the top row highlighted: its question in bold and its answer below', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  storedState(on as never, { ...on_('q29'), ...REVEALED })
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })

  expect(await screen(ui)).toEqual(SPLIT_TOP(30))
  await ui.unmount()
})

test('QM-SPLIT-15, QM-SPLIT-3: the preview hint is one dim Text, not bold, after the "> " gutter; the blank row; the answer Box holds nothing', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })

  const kids = await frameKids(ui)
  expect(kids.map(k => k.type)).toEqual(['Box', 'Text', 'Box', 'Text', 'Text', 'Text', 'Box', 'Text', 'Text', 'Text', 'Text', 'Text'])
  expect(kids[4]!.props).toEqual({ dimColor: true })
  expect(kids[4]!.children).toEqual(['> Enter to preview an answer'])
  expect(kids[5]!).toEqual({ type: 'Text', children: [' '] })
  expect(kids[6]!.props).toEqual({ flexDirection: 'column', overflowY: 'scroll' })
  expect(textOf(kids[6]!)).toBe('')
  expect(await ring(ui)).toEqual(['filter', 'q29', 'q28', 'q27', 'q26', 'q25', 'older', 'newer'])
  await ui.unmount()
})

test('QM-SPLIT-15: a dock too narrow for the long form shows the short one', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  // Body 31, content width W = 27: after the "> " gutter, 25 columns, one short of the long form.
  const ui = await $.ui.mount({ ...pane(43, 'dock', 31), surface: 'terminal' })

  expect(await ui.find({ type: 'Text', text: /^> Enter preview$/ })).not.toBe(undefined)
  expect(await ui.find({ type: 'Text', text: /to preview an answer/ })).toBe(undefined)
  await ui.unmount()
})

test('QM-SPLIT-14 a: a drawing while the pane does not hold the keyboard shows no answer, the flag set or not', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  storedState(on as never, { ...on_('q27'), ...REVEALED })
  const away = await $.ui.mount({ ...pane(43, 'dock', 71, false), surface: 'terminal' })
  expect((await screen(away)).slice(11, 14)).toEqual([PREVIEW, BLANK, '<scroll >'])
  await away.unmount()
})

test('QM-SPLIT-3, QM-SPLIT-5, QM-FRM-8: the list block is in no scroll Box; the answer Box is the one scroll Box and holds only the answer', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  storedState(on as never, { ...on_('q29'), ...REVEALED })
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })

  const kids = await frameKids(ui)
  expect(kids.map(k => k.type)).toEqual(['Box', 'Text', 'Box', 'Text', 'Text', 'Text', 'Box', 'Text', 'Text', 'Text', 'Text', 'Text'])
  const [, divider, block, split, question, blank, answer, rule] = kids
  expect(block!.props).toEqual({ flexDirection: 'column', flexShrink: 0 })
  expect(divider!.props).toEqual({ dimColor: true })
  expect(textOf(split!)).toBe('─'.repeat(W))
  expect(split!.props).toEqual({ dimColor: true })
  // The question as the transcript draws a prompt: the dim "> " gutter, then the bold text (QM-SPLIT-3, QM-DET-5).
  expect(question).toEqual({
    type: 'Text',
    props: { maxLines: 1 },
    children: [
      { type: 'Text', props: { dimColor: true }, children: ['> '] },
      { type: 'Text', props: { bold: true }, children: ['prompt 30'] },
    ],
  })
  expect(blank).toEqual(HIDE_TEXT(W))
  // The answer after the "⏺" gutter, in the theme's text colour, the Markdown W − 2 wide (QM-SPLIT-3, QM-DET-11).
  expect(answer!.props).toEqual({ flexDirection: 'column', overflowY: 'scroll' })
  expect(answer!.children).toEqual([
    {
      type: 'Box',
      props: { flexDirection: 'row' },
      children: [
        { type: 'Box', props: { width: 2, flexShrink: 0 }, children: [{ type: 'Text', props: { color: 'text' }, children: ['⏺'] }] },
        { type: 'Box', props: { flexDirection: 'column', width: W - 2 }, children: [{ type: 'Markdown', props: { text: 'answer 30' } }] },
      ],
    },
  ])
  expect(textOf(rule!)).toBe('─'.repeat(W))
  const scrolls = JSON.stringify(await ui.drawn()).match(/"overflowY":"scroll"/g) ?? []
  expect(scrolls.length).toBe(1)
  await ui.unmount()
})

test('QM-SPLIT-3, QM-NAV-9: the answer area adds no focusable element: the ring is the field, the rows, older, newer', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })

  expect(await ring(ui)).toEqual(['filter', 'q29', 'q28', 'q27', 'q26', 'q25', 'older', 'newer'])
  await ui.unmount()
})

test('QM-SPLIT-4: the highlighted row shows its answer below once the person has moved', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  storedState(on as never, { ...on_('q27'), ...REVEALED })
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })

  expect((await screen(ui)).slice(11, 14)).toEqual([ECHO('prompt 28 ledger'), HIDE(), ANSWER('answer 28')])
  await ui.unmount()
})

test('QM-SPLIT-4, QM-SPLIT-15: on the field, the older or the newer edge row, no answer: the preview hint, though the person has moved', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  const stored: Record<string, unknown> = { ...on_('filter'), start: { shape: 'start-1', value: 4 }, ...REVEALED }
  storedState(on as never, stored)
  for (const at of ['filter', 'older', 'newer']) {
    Object.assign(stored, on_(at))
    const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })
    expect((await screen(ui)).slice(11, 14)).toEqual([PREVIEW, BLANK, '<scroll >'])
    await ui.unmount()
  }
})

test('QM-SPLIT-3, QM-DET-6: a question with no answer yet shows "(no answer yet)" dimmed after the "⏺" gutter', async ($, on) => {
  on('session.messages', () => ({ value: [...MESSAGES, user('prompt 31')] }))
  storedState(on as never, { ...on_('q30'), ...REVEALED })
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })

  const kids = await frameKids(ui)
  expect(kids[6]!.children).toEqual([
    {
      type: 'Box',
      props: { flexDirection: 'row' },
      children: [
        { type: 'Box', props: { width: 2, flexShrink: 0 }, children: [{ type: 'Text', props: { color: 'text' }, children: ['⏺'] }] },
        { type: 'Box', props: { flexDirection: 'column', width: W - 2 }, children: [{ type: 'Text', props: { dimColor: true }, children: ['(no answer yet)'] }] },
      ],
    },
  ])
  await ui.unmount()
})

test('QM-SPLIT-3, QM-SPLIT-2, QM-DET-15: a long question takes 2 lines at W − 2, the second after two spaces and cut with "…"; then the blank row and the answer', async ($, on) => {
  // 2 lines at W − 2 = 65; past 2 lines, the second cut to at most 64 columns and ended with "…".
  const long =
    'Give me the Postgres schema for the idempotency table and the charges table, with constraints and indexes, and explain each column in a table, then the migration.'
  on('session.messages', () => ({ value: [...MESSAGES, user(long), claude('the schema')] }))
  storedState(on as never, { ...on_('q30'), ...REVEALED })
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })

  const kids = await frameKids(ui)
  expect(kids.map(k => k.type)).toEqual(['Box', 'Text', 'Box', 'Text', 'Text', 'Text', 'Text', 'Box', 'Text', 'Text', 'Text', 'Text', 'Text'])
  expect(kids[4]).toEqual({
    type: 'Text',
    props: { maxLines: 1 },
    children: [
      { type: 'Text', props: { dimColor: true }, children: ['> '] },
      { type: 'Text', props: { bold: true }, children: ['Give me the Postgres schema for the idempotency table and the'] },
    ],
  })
  expect(kids[5]).toEqual({
    type: 'Text',
    props: { maxLines: 1 },
    children: ['  ', { type: 'Text', props: { bold: true }, children: ['charges table, with constraints and indexes, and explain each…'] }],
  })
  expect((await screen(ui)).slice(11, 15)).toEqual([
    '> Give me the Postgres schema for the idempotency table and the',
    '  charges table, with constraints and indexes, and explain each…',
    HIDE(),
    ANSWER('the schema'),
  ])
  await ui.unmount()
})

test('QM-SPLIT-1, QM-SPLIT-2: the threshold: split at 25 body rows (8 answer rows), not at 24', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  const at25 = await $.ui.mount({ ...pane(25), surface: 'terminal' })
  expect(await splitDrawn(at25)).toBe(true)
  await at25.unmount()
  const at24 = await $.ui.mount({ ...pane(24), surface: 'terminal' })
  expect(await splitDrawn(at24)).toBe(false)
  // Without the split, the rows sit in the one scroll Box, as before.
  expect((await frameKids(at24))[2]!.props).toEqual({ flexDirection: 'column', overflowY: 'scroll' })
  await at24.unmount()
})

test('QM-SPLIT-2, QM-SPLIT-1: the threshold counts the question lines and the blank row: at 25 body rows a two-line question still splits', async ($, on) => {
  const long = 'Give me the Postgres schema for the idempotency table and the charges table, with constraints and indexes'
  on('session.messages', () => ({ value: [...MESSAGES, user(long), claude('the schema')] }))
  storedState(on as never, { ...on_('q30'), ...REVEALED })
  const at25 = await $.ui.mount({ ...pane(25), surface: 'terminal' })
  expect(await splitDrawn(at25)).toBe(true)
  expect((await screen(at25)).slice(11, 15)).toEqual([
    '> Give me the Postgres schema for the idempotency table and the',
    '  charges table, with constraints and indexes',
    HIDE(),
    ANSWER('the schema'),
  ])
  await at25.unmount()
})

test('QM-SPLIT-17, QM-SPLIT-3: while an answer shows, the blank row holds "h hide" at its right end, the key in suggestion, the word in text', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  storedState(on as never, { ...on_('q27'), ...REVEALED })
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })

  const kids = await frameKids(ui)
  expect(kids[5]).toEqual(HIDE_TEXT(W))
  expect(textOf(kids[5]!).length).toBe(W)
  expect(await ring(ui)).toEqual(['filter', 'q29', 'q28', 'q27', 'q26', 'q25', 'older', 'newer'])
  await ui.unmount()
})

test('QM-SPLIT-17, QM-SPLIT-15: with no answer showing (before the first Enter, on the field or an edge row, without the keyboard) the blank row is one space, with no hint', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  const stored: Record<string, unknown> = { ...on_('q27') }
  storedState(on as never, stored)
  const before = await $.ui.mount({ ...pane(), surface: 'terminal' })
  expect((await frameKids(before))[5]).toEqual({ type: 'Text', children: [' '] })
  expect(await before.find({ type: 'Text', text: /hide/ })).toBe(undefined)
  await before.unmount()
  Object.assign(stored, REVEALED)
  for (const at of ['filter', 'older', 'newer']) {
    Object.assign(stored, on_(at))
    const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })
    expect((await frameKids(ui))[5]).toEqual({ type: 'Text', children: [' '] })
    await ui.unmount()
  }
  Object.assign(stored, on_('q27'))
  const away = await $.ui.mount({ ...pane(43, 'dock', 71, false), surface: 'terminal' })
  expect((await frameKids(away))[5]).toEqual({ type: 'Text', children: [' '] })
  await away.unmount()
})

test('QM-SPLIT-17, QM-SPLIT-2: the hint keeps the rows: the frame has the same children, revealed or not, and the footer keeps its three hint lines', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  const stored: Record<string, unknown> = { ...on_('q27') }
  storedState(on as never, stored)
  const hidden = await $.ui.mount({ ...pane(), surface: 'terminal' })
  const before = await screen(hidden)
  await hidden.unmount()
  Object.assign(stored, REVEALED)
  const shown = await $.ui.mount({ ...pane(), surface: 'terminal' })
  const after = await screen(shown)
  expect(after.length).toBe(before.length)
  expect(after.slice(-3)).toEqual(HINT)
  expect(before.slice(-3)).toEqual(HINT)
  await shown.unmount()
})

test('QM-SPLIT-17, QM-SPLIT-3: with a two-line question the hint is on the blank row under the second line, at 71 and at a 48-column dock', async ($, on) => {
  const long = 'Give me the Postgres schema for the idempotency table and the charges table, with constraints and indexes'
  on('session.messages', () => ({ value: [...MESSAGES, user(long), claude('the schema')] }))
  storedState(on as never, { ...on_('q30'), ...REVEALED })
  const wide = await $.ui.mount({ ...pane(), surface: 'terminal' })
  expect((await screen(wide)).slice(11, 15)).toEqual([
    '> Give me the Postgres schema for the idempotency table and the',
    '  charges table, with constraints and indexes',
    HIDE(),
    ANSWER('the schema'),
  ])
  await wide.unmount()
  // Body 48, W = 44: the question wraps at 42.
  const narrow = await $.ui.mount({ ...pane(43, 'dock', 48), surface: 'terminal' })
  const rows = await screen(narrow)
  const at = rows.indexOf(HIDE(44))
  expect(at).toBeGreaterThan(0)
  expect(rows[at - 2]!.startsWith('> Give me the Postgres schema')).toBe(true)
  expect(rows[at - 1]!.startsWith('  ')).toBe(true)
  expect(rows[at + 1]).toBe(ANSWER('the schema'))
  expect((await frameKids(narrow)).find(k => textOf(k) === HIDE(44))).toEqual(HIDE_TEXT(44))
  await narrow.unmount()
})

test('QM-SPLIT-17, QM-SPLIT-1: without the split view (inline, off the terminal) there is no hide hint', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  storedState(on as never, { ...on_('q27'), ...REVEALED })
  for (const mount of [{ ...pane(43, 'inline'), surface: 'terminal' as const }, { ...pane(), surface: 'desktop' as const }]) {
    const ui = await $.ui.mount(mount)
    expect(await ui.find({ type: 'Text', text: /hide/ })).toBe(undefined)
    await ui.unmount()
  }
})

async function ui25Markdown(ui: { find: (q: object) => Promise<unknown> }) {
  return (await ui.find({ type: 'Markdown' })) !== undefined
}

/** Whether the split view is drawn: the list block's Box (QM-SPLIT-5), revealed or not. */
async function splitDrawn(ui: { drawn: () => Promise<unknown> }) {
  return (await frameKids(ui)).some(k => k.type === 'Box' && k.props?.flexShrink === 0)
}

test('QM-SPLIT-1, QM-SPLIT-2: with recentCount "10" the list block is 12 lines: split at 30 body rows, not at 29', { options: { recentCount: '10' } }, async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  const at30 = await $.ui.mount({ ...pane(30), surface: 'terminal' })
  expect(await splitDrawn(at30)).toBe(true)
  expect((await screen(at30)).slice(3, 15)).toEqual(['[latest]', '#30', '#29', '#28', '#27', '#26', '#25', '#24', '#23', '#22', '#21', '[··· 20 older · ↓ or Enter · ] oldest]'])
  await at30.unmount()
  const at29 = await $.ui.mount({ ...pane(29), surface: 'terminal' })
  expect(await splitDrawn(at29)).toBe(false)
  await at29.unmount()
})

test('QM-SPLIT-2, QM-STASH-13: the draft note takes the note line, and the split view stays', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  storedState(on as never, { stashed: { shape: 'stashed-1', value: true } })
  const ui = await $.ui.mount({ ...pane(25), surface: 'terminal' })

  expect((await screen(ui)).slice(-4)).toEqual(['Esc returns your draft', ...HINT])
  expect(await splitDrawn(ui)).toBe(true)
  await ui.unmount()
})

test('QM-SPLIT-1, QM-FRM-7: inline the list is drawn as before, with no answer below, however tall', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  const ui = await $.ui.mount({ ...pane(43, 'inline'), surface: 'terminal' })

  expect(await ui25Markdown(ui)).toBe(false)
  expect(await ui.find({ type: 'Text', text: /^prompt 30$/ })).toBe(undefined)
  await ui.unmount()
})

test('QM-SPLIT-1, QM-LIST-1: "No prompts yet." docked is drawn as before', async ($, on) => {
  on('session.messages', () => ({ value: [] }))
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })

  expect((await screen(ui)).slice(1)).toEqual(['No prompts yet.'])
  await ui.unmount()
})

test('QM-SPLIT-1: the detail view docked is drawn as before (one question, its bar)', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  storedState(on as never, { selected: { shape: 'selected-1', value: 4 } })
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })

  const kids = await frameKids(ui)
  expect(kids.map(k => k.type)).toEqual(['Text', 'Text', 'Text', 'Box', 'Text', 'Text', 'Text', 'Text'])
  expect(textOf(kids[0]!)).toBe('> prompt 5')
  await ui.unmount()
})

// ---------------------------------------------------------------- under a filter (QM-SPLIT-5/6)

test('QM-SPLIT-6: under a filter the matches roll in a window of five between edge rows, with no "earlier" rule', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  storedState(on as never, { ...FILTERED('ledger'), ...on_('filter') })
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })

  expect((await screen(ui)).slice(3, 14)).toEqual([
    '[newest match]',
    '#28',
    '#25',
    '#22',
    '#19',
    '#16',
    '[··· 5 older matches · ↓ or Enter · ] oldest]',
    '─'.repeat(W),
    PREVIEW,
    BLANK,
    '<scroll >',
  ])
  expect(await ui.find({ type: 'Text', text: /earlier/ })).toBe(undefined)
  expect(await ui.find({ type: 'Text', text: /^10 matches$/ })).not.toBe(undefined)
  expect(await ring(ui)).toEqual(['filter', 'q27', 'q24', 'q21', 'q18', 'q15', 'older', 'newer'])
  await ui.unmount()
})

test('QM-SPLIT-6: a rolled match window counts the newer and the older matches', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  storedState(on as never, { ...FILTERED('ledger', 2), ...on_('q15'), ...REVEALED })
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })

  expect((await screen(ui)).slice(3, 14)).toEqual([
    '[··· 2 newer matches · ↑ or Enter · [ latest]',
    '#22',
    '#19',
    '#16',
    '#13',
    '#10',
    '[··· 3 older matches · ↓ or Enter · ] oldest]',
    '─'.repeat(W),
    ECHO('prompt 16 ledger'),
    HIDE(),
    ANSWER('answer 16'),
  ])
  await ui.unmount()
})

test('QM-SPLIT-5: fewer matches than N are padded with empty lines below the older edge row, so the answer keeps its rows', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  storedState(on as never, { ...FILTERED('prompt 1 '), ...on_('filter') })
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })

  // "prompt 1 ledger" only (prompt 10..19 have no space after the 1).
  expect((await screen(ui)).slice(3, 12)).toEqual(['[newest match]', '#1', '[oldest match]', ' ', ' ', ' ', ' ', '─'.repeat(W), PREVIEW])
  expect(await ring(ui)).toEqual(['filter', 'q0', 'older', 'newer'])
  await ui.unmount()
})

test('QM-SPLIT-5, QM-SPLIT-6, QM-SPLIT-15: with no match, no row and no edge row: seven empty lines, the preview hint and an empty answer Box', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  storedState(on as never, { ...FILTERED('zzz'), ...on_('filter') })
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })

  expect((await screen(ui)).slice(3, 15)).toEqual([' ', ' ', ' ', ' ', ' ', ' ', ' ', '─'.repeat(W), PREVIEW, BLANK, '<scroll >', '─'.repeat(W)])
  expect(await ring(ui)).toEqual(['filter'])
  await ui.unmount()
})

test('QM-SPLIT-6, QM-WIN-6: a press on the match window older edge row rolls it N older', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  const stored: Record<string, unknown> = { ...FILTERED('ledger'), ...on_('older') }
  storedState(on as never, stored)
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })
  await ui.press({ key: 'older' })

  expect(stored.start).toEqual({ shape: 'start-1', value: 5 })
  await ui.unmount()
})

// ---------------------------------------------------------------- presses (QM-SPLIT-9, QM-LIST-7)

test('QM-SPLIT-9, QM-LIST-7: a press on a row in the split view does not open it', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  const stored: Record<string, unknown> = {}
  storedState(on as never, stored)
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })
  await ui.press({ key: 'q27' })

  expect(stored.selected).toBe(undefined)
  expect(await splitDrawn(ui)).toBe(true)
  await ui.unmount()
})

test('QM-SPLIT-9, QM-SPLIT-14 c: a press on a row in the split view (a click) before the first Enter leaves the reveal flag unset: the preview hint stays', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  const stored: Record<string, unknown> = { ...on_('q29') }
  storedState(on as never, stored)
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })
  await ui.press({ key: 'q27' })

  expect(stored.revealed).toBe(undefined)
  expect(stored.selected).toBe(undefined)
  expect(await ui.find({ type: 'Text', text: /^> Enter to preview an answer$/ })).not.toBe(undefined)
  await ui.unmount()
})

test('QM-SPLIT-9, QM-SPLIT-14 c: a press on a row once the flag is set keeps it, and opens nothing', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  const stored: Record<string, unknown> = { ...on_('q29'), ...REVEALED }
  storedState(on as never, stored)
  const ui = await $.ui.mount({ ...pane(), surface: 'terminal' })
  await ui.press({ key: 'q27' })

  expect(stored.revealed).toEqual({ shape: 'revealed-1', value: true })
  expect(stored.selected).toBe(undefined)
  await ui.unmount()
})

test('QM-LIST-7, QM-SPLIT-14: without the split view a press on a row opens it and leaves the reveal flag unset', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  const stored: Record<string, unknown> = {}
  storedState(on as never, stored)
  const ui = await $.ui.mount({ ...pane(20), surface: 'terminal' })
  await ui.press({ key: 'q27' })

  expect(stored.selected).toEqual({ shape: 'selected-1', value: 27 })
  expect(stored.revealed).toBe(undefined)
  await ui.unmount()
})

test('QM-LIST-7: without the split view a press on a row still opens it', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))
  const stored: Record<string, unknown> = {}
  storedState(on as never, stored)
  const ui = await $.ui.mount({ ...pane(20), surface: 'terminal' })
  await ui.press({ key: 'q27' })

  expect(stored.selected).toEqual({ shape: 'selected-1', value: 27 })
  await ui.unmount()
})

// ---------------------------------------------------------------- the read (QM-REF-3, QM-SPLIT-13)

test('QM-REF-3, QM-SPLIT-13: a drawing with the same tick uses the last read; a new tick reads again', async ($, on) => {
  let reads = 0
  on('session.messages', () => {
    reads++
    return { value: MESSAGES }
  })
  const stored: Record<string, unknown> = { tick: { shape: 'tick-1', value: 3 } }
  storedState(on as never, stored)
  const first = await $.ui.mount({ ...pane(), surface: 'terminal' })
  await first.unmount()
  expect(reads).toBe(1)
  Object.assign(stored, on_('q20'))
  const again = await $.ui.mount({ ...pane(), surface: 'terminal' })
  await again.unmount()
  expect(reads).toBe(1)
  stored.tick = { shape: 'tick-1', value: 4 }
  Object.assign(stored, on_('q29'), REVEALED)
  const next = await $.ui.mount({ ...pane(), surface: 'terminal' })
  expect((await screen(next)).slice(11, 14)).toEqual([ECHO('prompt 30'), HIDE(), ANSWER('answer 30')])
  await next.unmount()
  expect(reads).toBe(2)
})

// The harness cannot answer a `session.load` with the `{ id }` only core may
// give (a test's hook may only skip it), so the reset after a swap is unit
// tested (`loadResets`, `viewAfterSwap`) and checked live; a skipped swap is tested here.
test('QM-REF-3: a skipped session.load keeps the held conversation and view: no read, no write', async ($, on) => {
  let reads = 0
  on('session.messages', () => {
    reads++
    return { value: MESSAGES }
  })
  on('session.load', () => ({ skip: 'no' }))
  const stored: Record<string, unknown> = { tick: { shape: 'tick-1', value: 3 }, filter: { shape: 'filter-1', value: 'ledger' } }
  storedState(on as never, stored)
  const first = await $.ui.mount({ ...pane(), surface: 'terminal' })
  await first.unmount()
  expect(reads).toBe(1)
  const before = JSON.stringify(stored)

  await $.session.load({ id: '00000000-0000-4000-8000-000000000002' }).catch(() => undefined)
  const again = await $.ui.mount({ ...pane(), surface: 'terminal' })
  await again.unmount()

  expect(reads).toBe(1)
  expect(JSON.stringify(stored)).toBe(before)
})

// ---------------------------------------------------------------- off the terminal (no dock)

for (const surface of ['desktop', 'vscode', 'mobile'] as const) {
  test(`QM-SPLIT-1: off the terminal there is no dock, so the list is drawn as before, with no answer below (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    const ui = await $.ui.mount({ ...pane(), surface })

    expect(await ui25Markdown(ui)).toBe(false)
    expect((await frameKids(ui)).map(k => k.type)).toEqual(['Box', 'Text', 'Box', 'Text', 'Text', 'Text', 'Text'])
    await ui.unmount()
  })
}
