import { expect, test } from 'claude-code/testing'
import { listArrowAction, openMoves, promptKeyAction, questionKey } from '../hooks/register'

const ALT_E = { key: 'e', meta: true }
const closed = (draft = '') => ({ draft, shown: false })
const shown = (draft = '') => ({ draft, shown: true })

test('QM-OPEN-4: Alt+E (Meta+E) at an empty prompt opens the pane', () => {
  expect(promptKeyAction(ALT_E, closed())).toBe('open')
})

test('QM-OPEN-4: Alt+E at the prompt opens the pane while it is closed, with text in the prompt', () => {
  expect(promptKeyAction(ALT_E, closed('hello world draft'))).toBe('open')
})

test('QM-OPEN-4: Alt+E at an empty prompt with the pane shown opens it again, so it gets the keyboard back', () => {
  expect(promptKeyAction(ALT_E, shown())).toBe('open')
})

test('QM-OPEN-10: Alt+E at the prompt with the pane shown and text in the prompt closes the pane', () => {
  expect(promptKeyAction(ALT_E, shown('hello world draft'))).toBe('close')
})

test('QM-OPEN-10: the drafts seen live (mid-line, two lines, the / menu, one space) all close a shown pane', () => {
  for (const draft of ['hello world draft', 'first line\nsecond line', '/', ' ']) {
    expect(promptKeyAction(ALT_E, shown(draft))).toBe('close')
  }
})

test('QM-OPEN-4/10: with text kept in the prompt, Alt+E opens, then closes, then opens again', () => {
  const draft = 'hello world draft'
  let isShown = false
  const seen: string[] = []
  for (let press = 0; press < 3; press++) {
    const action = promptKeyAction(ALT_E, { draft, shown: isShown })
    seen.push(action)
    if (action === 'open') isShown = true
    if (action === 'close') isShown = false
  }
  expect(seen).toEqual(['open', 'close', 'open'])
})

// Meta+E bound to Claude Code's ctrl+x tab action in the person's keybindings.json (QM-OPEN-11)
const ALT_E_FOCUS = { key: 'e', meta: true, action: 'abovePrompt:focus' }

test('QM-OPEN-11: Alt+E carrying abovePrompt:focus with the pane shown and text in the prompt enters the pane', () => {
  expect(promptKeyAction(ALT_E_FOCUS, shown('hello world draft'))).toBe('enter')
})

test('QM-OPEN-11: the drafts seen live (mid-line, two lines, the / menu, one space) all enter a shown pane with the binding', () => {
  for (const draft of ['hello world draft', 'first line\nsecond line', '/comp', ' ']) {
    expect(promptKeyAction(ALT_E_FOCUS, shown(draft))).toBe('enter')
  }
})

test('QM-OPEN-4/11: Alt+E carrying abovePrompt:focus opens a closed pane, with text in the prompt', () => {
  expect(promptKeyAction(ALT_E_FOCUS, closed('hello world draft'))).toBe('open')
})

test('QM-OPEN-4/11: Alt+E carrying abovePrompt:focus at an empty prompt opens the pane, shown or not', () => {
  expect(promptKeyAction(ALT_E_FOCUS, closed())).toBe('open')
  expect(promptKeyAction(ALT_E_FOCUS, shown())).toBe('open')
})

test('QM-OPEN-10/11: Alt+E carrying another action with the pane shown over text closes the pane', () => {
  expect(promptKeyAction({ ...ALT_E, action: 'abovePrompt:toggle' }, shown('hello world draft'))).toBe('close')
})

test('QM-OPEN-4/11: with the binding and text kept in the prompt, Alt+E opens, then enters the pane', () => {
  const draft = 'hello world draft'
  let isShown = false
  const seen: string[] = []
  for (let press = 0; press < 2; press++) {
    const action = promptKeyAction(ALT_E_FOCUS, { draft, shown: isShown })
    seen.push(action)
    if (action === 'open') isShown = true
  }
  expect(seen).toEqual(['open', 'enter'])
})

test('QM-OPEN-7: plain e carrying an action at the prompt is passed on', () => {
  expect(promptKeyAction({ key: 'e', action: 'abovePrompt:focus' }, shown('text'))).toBe('pass')
})

test('QM-OPEN-7: plain e at the prompt is passed on', () => {
  expect(promptKeyAction({ key: 'e' }, closed())).toBe('pass')
  expect(promptKeyAction({ key: 'e' }, shown('text'))).toBe('pass')
})

test('QM-OPEN-7: Ctrl+Alt+E at the prompt is passed on', () => {
  expect(promptKeyAction({ key: 'e', meta: true, ctrl: true }, closed())).toBe('pass')
  expect(promptKeyAction({ key: 'e', meta: true, ctrl: true }, shown('text'))).toBe('pass')
})

test('QM-OPEN-7: Alt+Q, the key before 2026-12-17, at the prompt is passed on, with or without text, shown or not', () => {
  for (const state of [closed(), shown(), closed('hello world draft'), shown('hello world draft')]) {
    expect(promptKeyAction({ key: 'q', meta: true }, state)).toBe('pass')
    expect(promptKeyAction({ key: 'q', meta: true, action: 'abovePrompt:focus' }, state)).toBe('pass')
  }
})

test('QM-OPEN-7: Alt with another key at the prompt is passed on', () => {
  expect(promptKeyAction({ key: 'w', meta: true }, closed())).toBe('pass')
  expect(promptKeyAction({ key: 'w', meta: true }, shown('text'))).toBe('pass')
})

// Arrow keys in the list (SPEC §3.6)

test('QM-NAV-6: down in the list moves the highlight to the next item, the next older row', () => {
  expect(listArrowAction({ key: 'down' }, -1)).toBe('abovePrompt:next')
})

test('QM-NAV-7: up in the list moves the highlight to the previous item, the next newer row', () => {
  expect(listArrowAction({ key: 'up' }, -1)).toBe('abovePrompt:previous')
})

test('QM-NAV-8: up and down in the detail view are passed on', () => {
  expect(listArrowAction({ key: 'down' }, 0)).toBe(undefined)
  expect(listArrowAction({ key: 'up' }, 2)).toBe(undefined)
})

test('QM-NAV-8: up and down with Ctrl, Meta or Shift are passed on', () => {
  expect(listArrowAction({ key: 'down', ctrl: true }, -1)).toBe(undefined)
  expect(listArrowAction({ key: 'up', meta: true }, -1)).toBe(undefined)
  expect(listArrowAction({ key: 'down', shift: true }, -1)).toBe(undefined)
})

test('QM-NAV-8: other keys in the list are passed on', () => {
  expect(listArrowAction({ key: 'left' }, -1)).toBe(undefined)
  expect(listArrowAction({ key: 'return' }, -1)).toBe(undefined)
})

// Back to the list (SPEC §3.5)

test('QM-DET-7: Back highlights the button of the question that was open', () => {
  expect(questionKey(0)).toBe('q0')
  expect(questionKey(2)).toBe('q2')
})

// Opening on the newest question, the top row (SPEC §3.2)

test('QM-OPEN-9: on open the rows are scrolled to the start and the newest question, the top row, is highlighted', () => {
  expect(openMoves(3)).toEqual({ scroll: 'start', focus: 'q2' })
  expect(openMoves(50)).toEqual({ scroll: 'start', focus: 'q49' })
})

test('QM-OPEN-9: with one question it is the one highlighted', () => {
  expect(openMoves(1)).toEqual({ scroll: 'start', focus: 'q0' })
})

test('QM-OPEN-9: with no questions nothing is scrolled or highlighted', () => {
  expect(openMoves(0)).toBe(undefined)
})
