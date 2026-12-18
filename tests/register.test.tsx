import { expect, test } from 'claude-code/testing'
import type { SessionMessage } from 'claude-code'

const PANE = {
  plugin: 'eddie',
  component: 'Pane',
  requestId: 'eddie',
  props: {
    title: 'Prompts',
    isFocused: true,
    bodyColumns: 50,
    placement: 'dock',
    // 20 body rows: too short for the split view (QM-SPLIT-1/2), so the list is drawn as without it.
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

const MESSAGES: SessionMessage[] = [
  { role: 'user', text: 'what is rewind?<system-reminder>noise</system-reminder>', toolUses: [] },
  { role: 'assistant', text: 'Rewind lists your prompts.', toolUses: [] },
  { role: 'user', text: '', toolUses: [], toolResults: [{ tool_use_id: 'x', text: 'r', isError: false }] },
  { role: 'assistant', text: 'More detail.', toolUses: [] },
  { role: 'user', text: 'can I bind it?', toolUses: [] },
  { role: 'assistant', text: 'No, use Esc Esc.', toolUses: [] },
]

test('QM-LIST-4, QM-LIST-7, QM-DET-5: lists numbered prompts with tags, opens an answer', async ($, on) => {
  on('session.messages', () => ({ value: MESSAGES }))

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const first = await ui.find({ type: 'Button', text: /what is rewind\?/ })
  expect(first?.text).toBe(`1 what is rewind?${' '.repeat(23)}text`)
  expect((await ui.find({ type: 'Button', text: /can I bind/ }))?.text).toBe(`2 can I bind it?${' '.repeat(24)}text`)

  await ui.press({ key: 'q0' })
  expect((await ui.find({ type: 'Text', text: /^what is rewind\?$/ }))?.text).toBe('what is rewind?')
  expect(await ui.find({ type: 'Text', text: /Q1 of 2/ })).toBe(undefined)
  const md = await ui.find({ type: 'Markdown' })
  expect(String(md?.props.text)).toBe('Rewind lists your prompts.\n\nMore detail.')

  await ui.unmount()
})

