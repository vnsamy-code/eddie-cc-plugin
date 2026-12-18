import { expect, test } from 'claude-code/testing'

const DESCRIPTION = "Browse your prompts and Claude's answers this session"
// What the engine passes when the person types `/eddie` at the prompt.
const TYPED = {
  command: 'eddie',
  args: '',
  origin: { kind: 'composer' },
  presentation: { isFullscreen: true, columns: 160 },
} as const

test('QM-OPEN-1: registers /eddie with its description, and no other command', async ($, on) => {
  const registered: { name: string; description?: string }[] = []
  on('command.register', (_, e) => {
    registered.push({ name: e.name, description: e.description })
    return { value: { command: e.name } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  expect(registered).toEqual([{ name: 'eddie', description: DESCRIPTION }])
})

test('QM-OPEN-2: /eddie opens the pane on the list view, with keyboard focus', async ($, on) => {
  on('session.messages', () => ({ value: [] }))
  const opened: { id: string; title?: string; focus?: boolean }[] = []
  const writes: { plugin: string; key: string; value: unknown }[] = []
  on('ui.open', (_, e) => {
    opened.push({ id: e.id, title: e.title, focus: e.focus })
    return { value: { isPlaced: true } }
  })
  // The person was reading question 3 (index 2) before running the command.
  on('state.get', () => ({ value: { value: 2, version: 1 } }))
  on('state.set', (_, e) => {
    writes.push({ plugin: e.plugin, key: e.key, value: e.value })
    return { value: { isSet: true, version: 2 } }
  })

  await $.command.run(TYPED)

  expect(writes).toEqual([
    { plugin: 'eddie', key: 'selected', value: { shape: 'selected-1', value: -1 } },
    { plugin: 'eddie', key: 'filter', value: { shape: 'filter-1', value: '' } },
    { plugin: 'eddie', key: 'start', value: { shape: 'start-1', value: 0 } },
    { plugin: 'eddie', key: 'inFilter', value: { shape: 'inFilter-1', value: false } },
    { plugin: 'eddie', key: 'highlight', value: { shape: 'highlight-1', value: '' } },
    { plugin: 'eddie', key: 'revealed', value: { shape: 'revealed-1', value: false } },
  ])
  expect(opened).toEqual([{ id: 'eddie', title: 'Prompts', focus: true }])
})

test('QM-OPEN-3: /eddie answers with no text, so it writes no reply to the transcript', async ($, on) => {
  on('session.messages', () => ({ value: [] }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('state.set', () => ({ value: { isSet: true, version: 1 } }))

  const result = await $.command.run(TYPED)

  expect(result.text).toBe(undefined)
})

test('QM-OPEN-3, QM-GEN-1: /eddie\'s result is empty: no text, no context for the model, nothing added to the conversation', async ($, on) => {
  on('session.messages', () => ({ value: [] }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('state.set', () => ({ value: { isSet: true, version: 1 } }))

  const result = await $.command.run(TYPED)

  expect(result).toEqual({})
})

test('QM-OPEN-8, QM-FLT-14: /eddie empties the filter and clears a stale record of the highlight on the field', async ($, on) => {
  on('session.messages', () => ({ value: [] }))
  const stored: Record<string, unknown> = {
    selected: { shape: 'selected-1', value: -1 },
    filter: { shape: 'filter-1', value: 'old filter' },
    inFilter: { shape: 'inFilter-1', value: true },
    highlight: { shape: 'highlight-1', value: 'filter' },
  }
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('state.get', (_, e) => ({ value: { value: stored[e.key], version: 1 } }))
  on('state.set', (_, e) => {
    stored[e.key] = e.value
    return { value: { isSet: true, version: 2 } }
  })

  await $.command.run(TYPED)

  expect(stored.filter).toEqual({ shape: 'filter-1', value: '' })
  expect(stored.inFilter).toEqual({ shape: 'inFilter-1', value: false })
  expect(stored.highlight).toEqual({ shape: 'highlight-1', value: '' })
})

test('QM-OPEN-8: /eddie run again while an answer is open goes back to the list', async ($, on) => {
  on('session.messages', () => ({ value: [] }))
  const stored: Record<string, unknown> = { selected: { shape: 'selected-1', value: 1 } }
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('state.get', (_, e) => ({ value: { value: stored[e.key], version: 1 } }))
  on('state.set', (_, e) => {
    stored[e.key] = e.value
    return { value: { isSet: true, version: 2 } }
  })

  await $.command.run(TYPED)

  expect(stored.selected).toEqual({ shape: 'selected-1', value: -1 })
})

test('QM-OPEN-8, QM-WIN-13: /eddie returns a rolled window to the latest', async ($, on) => {
  on('session.messages', () => ({ value: [] }))
  const stored: Record<string, unknown> = { start: { shape: 'start-1', value: 7 } }
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('state.get', (_, e) => ({ value: { value: stored[e.key], version: 1 } }))
  on('state.set', (_, e) => {
    stored[e.key] = e.value
    return { value: { isSet: true, version: 2 } }
  })

  await $.command.run(TYPED)

  expect(stored.start).toEqual({ shape: 'start-1', value: 0 })
})

test('QM-OPEN-8, QM-SPLIT-14 a: /eddie clears the reveal flag, so the split view opens with no answer shown', async ($, on) => {
  on('session.messages', () => ({ value: [] }))
  const stored: Record<string, unknown> = { revealed: { shape: 'revealed-1', value: true } }
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('state.get', (_, e) => ({ value: { value: stored[e.key], version: 1 } }))
  on('state.set', (_, e) => {
    stored[e.key] = e.value
    return { value: { isSet: true, version: 2 } }
  })

  await $.command.run(TYPED)

  expect(stored.revealed).toEqual({ shape: 'revealed-1', value: false })
})
