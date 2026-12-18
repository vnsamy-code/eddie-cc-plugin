import { expect, test } from 'claude-code/testing'
import { contentColumns, NOTE_FORMS, noteText } from '../hooks/register'

// The list's note and its forms by width (SPEC §3.4 QM-LIST-12/13).

const FULL = 'Newest first · the last few prompts are usually what matters'
const SHORT = 'Newest first · recent prompts matter'
const FIRST = 'Newest first'

test('QM-LIST-12, QM-LIST-13: the note has three forms, longest first, in the wording the author chose', () => {
  expect(NOTE_FORMS).toEqual([FULL, SHORT, FIRST])
})

test('QM-LIST-13: the forms are 60, 36 and 12 columns wide', () => {
  expect(NOTE_FORMS.map(f => f.length)).toEqual([60, 36, 12])
})

test('QM-LIST-13: in a 70-column dock body (content 66) the note is the full form', () => {
  expect(noteText(contentColumns(70, 'dock'))).toBe(FULL)
})

test('QM-LIST-13: in a 44-column dock body (content 40) the note is the short form', () => {
  expect(noteText(contentColumns(44, 'dock'))).toBe(SHORT)
})

test('QM-LIST-13: in a 44-column inline pane (content 44) the note is the short form', () => {
  expect(noteText(contentColumns(44, 'inline'))).toBe(SHORT)
})

test('QM-LIST-13: in a 30-column dock body (content 26) the note is "Newest first"', () => {
  expect(noteText(contentColumns(30, 'dock'))).toBe(FIRST)
})

test('QM-LIST-13: the full form shows at exactly its width, 60', () => {
  expect(noteText(60)).toBe(FULL)
})

test('QM-LIST-13: one column under the full form gives the short form', () => {
  expect(noteText(59)).toBe(SHORT)
})

test('QM-LIST-13: the short form shows at exactly its width, 36', () => {
  expect(noteText(36)).toBe(SHORT)
})

test('QM-LIST-13: one column under the short form gives "Newest first"', () => {
  expect(noteText(35)).toBe(FIRST)
})

test('QM-LIST-13: "Newest first" shows at exactly its width, 12', () => {
  expect(noteText(12)).toBe(FIRST)
})

test('QM-LIST-13: under 12 columns there is no note line', () => {
  expect(noteText(11)).toBe(undefined)
  expect(noteText(1)).toBe(undefined)
})

test('QM-LIST-13: the note is never wider than the content width, from 1 to 200 columns', () => {
  for (let w = 1; w <= 200; w++) {
    const t = noteText(w)
    if (t !== undefined) expect(t.length <= w).toBe(true)
  }
})

test('QM-LIST-13: a very wide pane still shows the full form, never anything longer', () => {
  expect(noteText(200)).toBe(FULL)
})
