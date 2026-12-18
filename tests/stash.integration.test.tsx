import { expect, mock, test } from 'claude-code/testing'
import type { SessionMessage } from 'claude-code'

// The draft stash through the harness (SPEC §3.12): what it can raise is
// `session.start` (QM-STASH-11, a new process, a resume or a hot reload),
// `prompt.edit` (QM-STASH-10) and the clock behind the 150 ms check
// (QM-STASH-5); it stands in for the session id, the store, the prompt's
// read and fill, Claude Code's panes and session state. It cannot raise
// `ui.key` or `ui.close` (the test's `$.ui` has neither), so Alt+E's stash (QM-STASH-1..4/9)
// and the put-backs on Esc and close (QM-STASH-6) are unit tested in
// stash.unit.test.ts and checked live.

// A made-up session id (no real session's).
const SID = '00000000-0000-4000-8000-000000000001'
const SID2 = '00000000-0000-4000-8000-000000000002'
const KEY = `draft:${SID}`
const DRAFT = { text: 'abc def', cursor: 3 }

type Box = { text: string; cursor: number }
type Pane = { id: string; title: string; isShown: boolean; isFocused: boolean; isPlaced: boolean }

const pane = (isFocused: boolean): Pane => ({ id: 'eddie', title: 'Prompts', isShown: true, isFocused, isPlaced: true })

/**
 * The world beneath the mod: a store, a prompt box, Claude Code's panes and
 * session state, each in memory, and a clock that moves only when the test
 * moves it. `fillAnswer` decides each fill's answer (the box after it).
 */
function world(on: (...args: any[]) => void, start: { store?: Record<string, unknown>; box?: Box; panes?: Pane[] } = {}) {
  const store: Record<string, unknown> = { ...(start.store ?? {}) }
  const box: Box = { ...(start.box ?? { text: '', cursor: 0 }) }
  const w = {
    store,
    box,
    panes: start.panes ?? [],
    fills: [] as { text: string; mode?: string; cursor?: number }[],
    deletes: [] as string[],
    writes: [] as { key: string; value: unknown }[],
    refuse: false,
    /** Whether the store refuses a delete (its lock not got in time). */
    refuseDelete: false,
    /** The session id `$.session.id()` answers now. */
    sid: SID,
    /** How many times the mod read Claude Code's panes. */
    panesReads: 0,
    /** What the prompt holds after a fill that took: the fill's text, unless a test changes it. */
    afterFill: undefined as Box | undefined,
    /** What the box does to a fill's text, as Claude Code drops the code points a terminal draws as nothing. */
    takes: (text: string) => text,
  }
  on('session.id', () => ({ value: w.sid }))
  on('store.keys', () => ({ value: Object.keys(store) }))
  on('store.get', (_: unknown, e: { key: string }) => ({ value: store[e.key] }))
  on('store.set', (_: unknown, e: { key: string; value: unknown }) => {
    store[e.key] = e.value
    return { value: undefined }
  })
  on('store.delete', (_: unknown, e: { key: string }) => {
    w.deletes.push(e.key)
    if (w.refuseDelete) throw new Error('store locked')
    delete store[e.key]
    return { value: undefined }
  })
  on('prompt.read', () => ({ value: { ...box } }))
  on('prompt.fill', (_: unknown, e: { text: string; mode?: string; cursor?: number }) => {
    w.fills.push({ text: e.text, mode: e.mode, cursor: e.cursor })
    if (w.refuse) return { isFilled: false, refusal: 'dialog', text: box.text, cursor: box.cursor }
    const text = w.takes(e.text)
    Object.assign(box, w.afterFill ?? { text, cursor: Math.min(e.cursor ?? text.length, text.length) })
    return { isFilled: true, text: box.text, cursor: box.cursor }
  })
  on('ui.panes', () => {
    w.panesReads++
    return { value: w.panes }
  })
  on('state.get', () => ({ value: { value: undefined, version: 0 } }))
  on('state.set', (_: unknown, e: { key: string; value: unknown }) => {
    w.writes.push({ key: e.key, value: e.value })
    return { value: { isSet: true, version: 1 } }
  })
  on('command.register', (_: unknown, e: { name: string }) => ({ value: { command: e.name } }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  return w
}

const START = { cwd: '/', surface: 'terminal', isInteractive: true } as const

type Edit = { origin: { kind: 'composer' }; text: string; cursor: number; start: number; end: number; inputText: string }
/** Raises `prompt.edit` as the person's typing does: the test's `$` carries it, though its types leave it out. */
const edit = ($: unknown, e: Edit) =>
  ($ as { prompt: { edit: (e: Edit) => Promise<{ text: string; cursor: number }> } }).prompt.edit(e)
const stashedWrites = (w: { writes: { key: string; value: unknown }[] }) =>
  w.writes.filter(x => x.key === 'stashed').map(x => (x.value as { value: boolean }).value)

test('QM-STASH-11/7/8: a session start with a draft saved for it and no pane holding the keyboard puts it back exactly, then deletes the copy', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on, { store: { [KEY]: DRAFT } })

  await $.session.start(START)
  await clock.settle()

  expect(w.fills).toEqual([{ text: 'abc def', mode: 'replace', cursor: 3 }])
  expect(w.box).toEqual({ text: 'abc def', cursor: 3 })
  expect(w.deletes).toEqual([KEY])
  expect(w.store[KEY]).toBe(undefined)
  expect(stashedWrites(w)).toEqual([true, false])
})

test('QM-STASH-11/7: what the prompt holds at the start is merged at the draft\'s cursor', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on, { store: { [KEY]: DRAFT }, box: { text: 'x', cursor: 1 } })

  await $.session.start(START)
  await clock.settle()

  expect(w.fills).toEqual([{ text: 'abcx def', mode: 'replace', cursor: 4 }])
  expect(w.store[KEY]).toBe(undefined)
})

test('QM-STASH-12: a draft saved under another session\'s key is not put back, and is left in the store', async ($, on) => {
  const clock = mock.clock(on)
  const other = 'draft:another-session'
  const saved = { ...DRAFT, savedAt: clock.now() - 1000 }
  const w = world(on, { store: { [other]: saved } })

  await $.session.start(START)
  await clock.settle()
  await clock.advance(450)

  expect(w.fills).toEqual([])
  expect(w.store[other]).toEqual(saved)
  expect(w.deletes).toEqual([])
})

test('QM-STASH-11: a session start with nothing saved touches neither the prompt nor the store', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on, { box: { text: 'typed', cursor: 5 } })

  await $.session.start(START)
  await clock.settle()
  await clock.advance(450)

  expect(w.fills).toEqual([])
  expect(w.deletes).toEqual([])
  expect(stashedWrites(w)).toEqual([])
})

test('QM-STASH-11/5/6: a hot reload with the pane holding the keyboard keeps the draft, and the 150 ms check puts it back once the keyboard leaves', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on, { store: { [KEY]: DRAFT }, panes: [pane(true)] })

  await $.session.start(START)
  await clock.settle()
  await clock.advance(450)

  expect(w.fills).toEqual([])
  expect(w.store[KEY]).toEqual(DRAFT)
  expect(stashedWrites(w)).toEqual([true])

  w.panes = [pane(false)] // a click into the prompt: no event, only the record changes
  await clock.advance(150)

  expect(w.fills).toEqual([{ text: 'abc def', mode: 'replace', cursor: 3 }])
  expect(w.store[KEY]).toBe(undefined)
  expect(stashedWrites(w)).toEqual([true, false])

  await clock.advance(600)
  expect(w.fills.length).toBe(1)
})

test('QM-STASH-5/6: the 150 ms check also puts the draft back once the pane is closed', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on, { store: { [KEY]: DRAFT }, panes: [pane(true)] })

  await $.session.start(START)
  await clock.settle()
  w.panes = []
  await clock.advance(150)

  expect(w.fills).toEqual([{ text: 'abc def', mode: 'replace', cursor: 3 }])
  expect(w.store[KEY]).toBe(undefined)
})

test('QM-STASH-7: a refused fill (a dialog) keeps the draft saved, and the check fills again until it takes', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on, { store: { [KEY]: DRAFT } })
  w.refuse = true

  await $.session.start(START)
  await clock.settle()
  await clock.advance(300)

  expect(w.fills.length).toBe(3)
  expect(w.store[KEY]).toEqual(DRAFT)
  expect(w.deletes).toEqual([])

  w.refuse = false
  await clock.advance(150)

  expect(w.box).toEqual({ text: 'abc def', cursor: 3 })
  expect(w.store[KEY]).toBe(undefined)
  await clock.advance(450)
  expect(w.fills.length).toBe(4)
})

test('QM-STASH-8: a draft with a zero-width space, which the box drops, is back on the fill\'s answer: the copy deleted, the stash ended', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on, { store: { [KEY]: { text: 'pasted\u200B text', cursor: 12 } } })
  w.takes = text => text.replace(/\u200B/g, '')

  await $.session.start(START)
  await clock.settle()

  expect(w.fills).toEqual([{ text: 'pasted\u200B text', mode: 'replace', cursor: 11 }])
  expect(w.box).toEqual({ text: 'pasted text', cursor: 11 })
  expect(w.store[KEY]).toBe(undefined)
  expect(stashedWrites(w)).toEqual([true, false])
})

test('QM-STASH-8, QM-STASH-5: once the draft is back the 150 ms check ends', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on, { store: { [KEY]: { text: 'pasted\u200B text', cursor: 12 } } })
  w.takes = text => text.replace(/\u200B/g, '')

  await $.session.start(START)
  await clock.settle()
  await clock.advance(150)
  const reads = w.panesReads
  await clock.advance(1500)

  expect(w.panesReads).toBe(reads)
  expect(w.fills.length).toBe(1)
})

test('QM-STASH-8/11: a session start after the draft is back fills nothing: it is never filled twice', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on, { store: { [KEY]: { text: 'pasted\u200B text', cursor: 12 } } })
  w.takes = text => text.replace(/\u200B/g, '')

  await $.session.start(START)
  await clock.settle()
  await $.session.start(START) // a hot reload, a /config change or a resume
  await clock.settle()
  await clock.advance(600)

  expect(w.fills.length).toBe(1)
  expect(w.box).toEqual({ text: 'pasted text', cursor: 11 })
})

test('QM-STASH-8: a fill whose box differs at once (the person deleted part of it) is still back: the copy deleted, no second fill', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on, { store: { [KEY]: DRAFT } })
  w.afterFill = { text: 'abc', cursor: 3 }

  await $.session.start(START)
  await clock.settle()
  await clock.advance(600)

  expect(w.fills.length).toBe(1)
  expect(w.store[KEY]).toBe(undefined)
  expect(stashedWrites(w)).toEqual([true, false])
})

test('QM-STASH-8: a refused delete ends the stash at once and is tried again by the 150 ms check, with no second fill', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on, { store: { [KEY]: DRAFT } })
  w.refuseDelete = true

  await $.session.start(START)
  await clock.settle()

  expect(w.fills.length).toBe(1)
  expect(stashedWrites(w)).toEqual([true, false])
  expect(w.store[KEY]).toEqual(DRAFT)

  await clock.advance(300)
  expect(w.deletes).toEqual([KEY, KEY, KEY])

  w.refuseDelete = false
  await clock.advance(150)
  expect(w.store[KEY]).toBe(undefined)
  const deletes = w.deletes.length
  await clock.advance(600)
  expect(w.deletes.length).toBe(deletes)
  expect(w.fills.length).toBe(1)
})

test('QM-STASH-11/8: a saved draft the prompt already holds (a refused delete, then a hot reload) is not filled again; the copy is deleted', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on, { store: { [KEY]: { text: 'pasted\u200B text', cursor: 12 } }, box: { text: 'pasted text', cursor: 11 } })

  await $.session.start(START)
  await clock.settle()
  await clock.advance(450)

  expect(w.fills).toEqual([])
  expect(w.box).toEqual({ text: 'pasted text', cursor: 11 })
  expect(w.store[KEY]).toBe(undefined)
})

test('QM-STASH-17: a saved cursor that is not a whole number within the text is put back as the nearest one', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on, { store: { [KEY]: { text: 'abc def', cursor: 3.7 } } })

  await $.session.start(START)
  await clock.settle()

  expect(w.fills).toEqual([{ text: 'abc def', mode: 'replace', cursor: 3 }])
  expect(w.store[KEY]).toBe(undefined)
})

test('QM-STASH-12: the key is read from the session id at each use: after the id changes, a session start looks under the new one', async ($, on) => {
  const clock = mock.clock(on)
  const key2 = `draft:${SID2}`
  const w = world(on, { store: { [key2]: { ...DRAFT, savedAt: 0 } } })

  await $.session.start(START)
  await clock.settle()
  expect(w.fills).toEqual([])

  // /clear, /resume or /branch in the process: a new id, no session start; then a hot reload.
  w.sid = SID2
  await $.session.start(START)
  await clock.settle()

  expect(w.fills).toEqual([{ text: 'abc def', mode: 'replace', cursor: 3 }])
  expect(w.store[key2]).toBe(undefined)
})

// The harness cannot answer a `session.load` with the `{ id }` only core may
// give (a test's hook may only skip it), so the look after a swap is unit
// tested through `loadPlan` and checked live; a skipped swap is tested here.
test('QM-STASH-11: a session.load that is skipped looks for no draft', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on, { store: { [KEY]: DRAFT }, panes: [pane(true)] })
  on('session.load', () => ({ skip: 'no' }))

  await $.session.start(START)
  await clock.settle()
  w.store[`draft:${SID2}`] = DRAFT
  w.sid = SID2
  const reads = w.writes.length
  await $.session.load({ id: SID2 }).catch(() => undefined)
  await clock.settle()

  expect(w.fills).toEqual([])
  expect(w.writes.length).toBe(reads)
})

// ---- QM-STASH-15: other sessions' drafts after 7 days ----

test('QM-STASH-15: a session start deletes other sessions\' drafts saved more than 7 days ago and keeps newer ones', async ($, on) => {
  const clock = mock.clock(on)
  const now = clock.now()
  const old = { ...DRAFT, savedAt: now - 604_800_001 }
  const recent = { ...DRAFT, savedAt: now - 604_800_000 }
  const w = world(on, { store: { 'draft:old': old, 'draft:recent': recent, other: 'kept' } })

  await $.session.start(START)
  await clock.settle()

  expect(Object.keys(w.store).sort()).toEqual(['draft:recent', 'other'])
  expect(w.store['draft:recent']).toEqual(recent)
  expect(w.fills).toEqual([])
})

test('QM-STASH-15: another session\'s draft with no save time is given the time now, and deleted only 7 days later', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on, { store: { 'draft:legacy': DRAFT } })
  const now = clock.now()

  await $.session.start(START)
  await clock.settle()
  expect(w.store['draft:legacy']).toEqual({ ...DRAFT, savedAt: now })

  await clock.set(now + 604_800_001)
  await $.session.start(START)
  await clock.settle()
  expect(w.store['draft:legacy']).toBe(undefined)
})

test('QM-STASH-15: another session\'s draft saved in the future (a clock set back) is given the time now, kept, and deleted only 7 days later', async ($, on) => {
  const clock = mock.clock(on)
  const now = clock.now()
  const ahead = { ...DRAFT, savedAt: now + 30 * 86_400_000 }
  const w = world(on, { store: { 'draft:ahead': ahead, 'draft:junk': { savedAt: now + 1 } } })

  await $.session.start(START)
  await clock.settle()
  expect(w.store['draft:ahead']).toEqual({ ...DRAFT, savedAt: now })
  expect(w.store['draft:junk']).toBe(undefined)
  expect(w.fills).toEqual([])

  await clock.set(now + 604_800_000)
  await $.session.start(START)
  await clock.settle()
  expect(w.store['draft:ahead']).toEqual({ ...DRAFT, savedAt: now })

  await clock.set(now + 604_800_001)
  await $.session.start(START)
  await clock.settle()
  expect(w.store['draft:ahead']).toBe(undefined)
})

test('QM-STASH-15/17: an entry under a draft: key that is not a draft is deleted at a session start', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on, { store: { 'draft:junk': 'text', [KEY]: { cursor: 3 } } })

  await $.session.start(START)
  await clock.settle()

  expect(w.store).toEqual({})
  expect(w.fills).toEqual([])
})

test('QM-STASH-15: the current session\'s own draft is put back, never deleted for its age', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on, { store: { [KEY]: { ...DRAFT, savedAt: 0 } } })

  await $.session.start(START)
  await clock.settle()

  expect(w.fills).toEqual([{ text: 'abc def', mode: 'replace', cursor: 3 }])
})

test('QM-STASH-10/8: typing that reaches the prompt while stashed is merged at the draft\'s cursor, then the copy is deleted with no fill', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on, { store: { [KEY]: DRAFT }, panes: [pane(true)] })
  // Beneath the mod, the editor applies the splice to the draft it is handed.
  on('prompt.edit', (_: unknown, e: { text: string; start: number; end: number; inputText: string }) => ({
    text: e.text.slice(0, e.start) + e.inputText + e.text.slice(e.end),
    cursor: e.start + e.inputText.length,
  }))

  await $.session.start(START)
  await clock.settle()

  // A letter the pane passed on leaves the pane and is typed into the empty prompt.
  const typed = await edit($, { origin: { kind: 'composer' }, text: '', cursor: 0, start: 0, end: 0, inputText: 'z' })
  expect(typed).toEqual({ text: 'abcz def', cursor: 4 })

  Object.assign(w.box, typed)
  w.panes = [pane(false)]
  await clock.advance(150)

  expect(w.fills).toEqual([])
  expect(w.store[KEY]).toBe(undefined)
  expect(stashedWrites(w)).toEqual([true, false])

  // Typing after that is the person's own.
  const next = await edit($, { origin: { kind: 'composer' }, text: 'abcz def', cursor: 4, start: 4, end: 4, inputText: 'y' })
  expect(next).toEqual({ text: 'abczy def', cursor: 5 })
})

test('QM-STASH-10: with nothing stashed, every edit passes through unchanged', async ($, on) => {
  const clock = mock.clock(on)
  world(on)
  on('prompt.edit', (_: unknown, e: { text: string; start: number; end: number; inputText: string }) => ({
    text: e.text.slice(0, e.start) + e.inputText + e.text.slice(e.end),
    cursor: e.start + e.inputText.length,
  }))

  await $.session.start(START)
  await clock.settle()

  const typed = await edit($, { origin: { kind: 'composer' }, text: 'hello', cursor: 5, start: 5, end: 5, inputText: '!' })
  expect(typed).toEqual({ text: 'hello!', cursor: 6 })
})

// ---- QM-STASH-13: the draft note ----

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
const MESSAGES: SessionMessage[] = [user('alpha'), claude('One.'), user('bravo'), claude('Two.')]

type Node = { type: string; props?: Record<string, unknown>; children?: (Node | string)[] }
const textOf = (n: Node | string): string => (typeof n === 'string' ? n : (n.children ?? []).map(textOf).join(''))

/** Stands in for session state: `stashed` as given, `selected` as given (-1, the list), the rest unset. */
function stateWith(on: (...args: any[]) => void, stashed: boolean, selected = -1) {
  const values: Record<string, unknown> = {
    stashed: { shape: 'stashed-1', value: stashed },
    selected: { shape: 'selected-1', value: selected },
  }
  on('state.get', (_: unknown, e: { key: string }) => ({ value: { value: values[e.key], version: 1 } }))
}

/** The frame's children (the drawn root is a column-reverse stack of [frame, title]). */
async function frameKids(ui: { drawn: () => Promise<unknown> }) {
  const root = (await ui.drawn()) as Node
  return (((root.children ?? [])[0] as Node).children ?? []) as Node[]
}

for (const surface of SURFACES) {
  test(`QM-STASH-13, QM-LIST-12: while a draft is stashed the note's line reads "Esc returns your draft", dimmed (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    stateWith(on, true)

    const ui = await $.ui.mount({ ...PANE, surface })
    const kids = await frameKids(ui)
    const note = kids[4]!

    // Docked on the terminal the hint is three lines, naming { and } (QM-LIST-3, QM-NAV-11).
    expect(kids.map(k => k.type)).toEqual(['Box', 'Text', 'Box', 'Text', 'Text', 'Text', 'Text', ...(surface === 'terminal' ? ['Text'] : [])])
    expect(textOf(note)).toBe('Esc returns your draft')
    expect(note.props).toEqual({ dimColor: true })
    await ui.unmount()
  })

  test(`QM-STASH-13, QM-LIST-12: with no draft stashed the note is the usual one (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    stateWith(on, false)

    const ui = await $.ui.mount({ ...PANE, surface })
    const kids = await frameKids(ui)

    expect(textOf(kids[4]!)).toBe('Newest first · the last few prompts are usually what matters')
    await ui.unmount()
  })

  test(`QM-STASH-13: inline at 18 columns the short draft note "Esc: your draft" (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    stateWith(on, true)

    const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns: 18, placement: 'inline' }, surface })

    expect((await ui.findAll({ type: 'Text', text: /^Esc: your draft$/ })).length).toBe(1)
    expect((await ui.findAll({ type: 'Text', text: /Newest first/ })).length).toBe(0)
    await ui.unmount()
  })

  test(`QM-STASH-13: no draft note in the detail view (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: MESSAGES }))
    stateWith(on, true, 1)

    const ui = await $.ui.mount({ ...PANE, surface })

    expect((await ui.findAll({ type: 'Text', text: /your draft/ })).length).toBe(0)
    await ui.unmount()
  })

  test(`QM-STASH-13: no draft note on "No prompts yet." (${surface})`, async ($, on) => {
    on('session.messages', () => ({ value: [] }))
    stateWith(on, true)

    const ui = await $.ui.mount({ ...PANE, surface })

    expect((await ui.findAll({ type: 'Text', text: /your draft/ })).length).toBe(0)
    await ui.unmount()
  })
}
