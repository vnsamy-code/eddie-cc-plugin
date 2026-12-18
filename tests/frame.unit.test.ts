import { expect, test } from 'claude-code/testing'
import { contentColumns, isFramed, rowParts, titleLook } from '../hooks/register'

// Content width (SPEC §3.7)

test('QM-FRM-2: while framed, the content width is the body width minus 4 (border and padding)', () => {
  expect(contentColumns(30, 'dock')).toBe(26)
  expect(contentColumns(62, 'dock')).toBe(58)
})

test("QM-FRM-2: at the dock's narrowest body (24 columns) the content width is 20", () => {
  expect(contentColumns(24, 'dock')).toBe(20)
})

test('QM-FRM-2: the content width is never less than 1', () => {
  expect(contentColumns(5, 'dock')).toBe(1)
  expect(contentColumns(4, 'dock')).toBe(1)
  expect(contentColumns(0, 'dock')).toBe(1)
})

test('QM-FRM-2, QM-LIST-4: a full row ends 2 columns inside the content width', () => {
  const row = rowParts(0, 1, { question: 'x'.repeat(50), answer: 'a' }, contentColumns(30, 'dock'))
  expect(`${row.number} ${row.preview}${row.pad}${row.tag}`.length).toBe(24)
})

test('QM-FRM-2, QM-LIST-4: a short row is padded so its tag ends 2 columns inside the content width', () => {
  const row = rowParts(0, 3, { question: 'first question', answer: 'a' }, contentColumns(30, 'dock'))
  expect(row.pad).toBe('    ')
  expect(`${row.number} ${row.preview}${row.pad}${row.tag}`.length).toBe(24)
})

test('QM-FRM-2, QM-LIST-6: the preview limit counts from the content width, not the body width', () => {
  // 30 - 4 = 26 content columns; 26 - 2 (number width of 12) - 8 = 16
  expect(rowParts(0, 12, { question: 'abcdefghijklmnopqrstuvwxyz', answer: '' }, contentColumns(30, 'dock')).preview).toBe(
    'abcdefghijklmno…',
  )
})

test("QM-FRM-2, QM-LIST-4, QM-LIST-6: at the dock's narrowest body a row with a two-digit number fits inside the frame", () => {
  // 24 - 4 = 20 content columns; preview limit max(10, 20 - 2 - 8) = 10; row 2 + 1 + 10 + 1 + 4 = 18
  const row = rowParts(9, 12, { question: 'a long question about frames', answer: '```\nx\n```' }, contentColumns(24, 'dock'))
  expect(row.preview).toBe('a long qu…')
  expect(row.pad).toBe(' ')
  expect(`${row.number} ${row.preview}${row.pad}${row.tag}`.length).toBe(18)
})

test('QM-FRM-2, QM-FRM-7: seated inline, the content width is the whole body width', () => {
  expect(contentColumns(30, 'inline')).toBe(30)
  expect(contentColumns(0, 'inline')).toBe(1)
})

test('QM-FRM-2: the widget and full seats are framed like the dock', () => {
  expect(contentColumns(30, 'widget')).toBe(26)
  expect(contentColumns(30, 'full')).toBe(26)
})

test('QM-FRM-2, QM-FRM-7: inline, a row is laid out against the whole body width', () => {
  const row = rowParts(0, 3, { question: 'first question', answer: 'a' }, contentColumns(30, 'inline'))
  expect(`${row.number} ${row.preview}${row.pad}${row.tag}`.length).toBe(28)
})

// Which seats get the mod's frame (SPEC §3.7)

test('QM-FRM-1: the frame is drawn in the dock, widget and full seats', () => {
  expect(isFramed('dock')).toBe(true)
  expect(isFramed('widget')).toBe(true)
  expect(isFramed('full')).toBe(true)
})

test('QM-FRM-7: no frame is drawn inline, where Claude Code draws its own border', () => {
  expect(isFramed('inline')).toBe(false)
})

// Title placement (SPEC §3.7)

test('QM-FRM-3, QM-FRM-4: framed on the terminal, " Prompts " is pulled 1 row down onto the top edge, 2 columns in', () => {
  expect(titleLook('terminal', 'dock')).toEqual({ text: ' Prompts ', margins: { marginLeft: 2, marginBottom: -1 } })
})

test('QM-FRM-3, QM-FRM-4: framed off the terminal, " Prompts " is a row above the frame, 2 columns in', () => {
  for (const surface of ['desktop', 'vscode', 'mobile']) {
    expect(titleLook(surface, 'dock')).toEqual({ text: ' Prompts ', margins: { marginLeft: 2 } })
  }
})

test('QM-FRM-7: inline, on any surface, the title is "Prompts" as the first row, no indent', () => {
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile']) {
    expect(titleLook(surface, 'inline')).toEqual({ text: 'Prompts', margins: {} })
  }
})
