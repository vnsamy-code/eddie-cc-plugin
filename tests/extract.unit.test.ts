import { expect, test } from 'claude-code/testing'
import type { SessionMessage } from 'claude-code'
import { pairUp } from '../hooks/register'

const user = (text: string, extra: Partial<SessionMessage> = {}): SessionMessage => ({
  role: 'user',
  text,
  toolUses: [],
  ...extra,
})
const claude = (text: string): SessionMessage => ({ role: 'assistant', text, toolUses: [] })

// A background agent's notification, as Claude Code writes it into the main conversation (made-up ids and name).
const TASK_NOTIFICATION = [
  '<task-notification>',
  '<task-id>a000000000000000a</task-id>',
  '<tool-use-id>toolu_00000000000000000000000000</tool-use-id>',
  '<output-file>/tmp/tasks/a000000000000000a.output</output-file>',
  '<status>completed</status>',
  '<summary>Agent "Example task" finished</summary>',
  '<result>I wrote the notes.</result>',
  '</task-notification>',
].join('\n')

// Claude Code's own notice, also a task-notification.
const NOTICE =
  '<task-notification>\nThe permission mode turned on mod hot-reloading for this session.\n</task-notification>'

// The output of a `!` shell command.
const BASH_STDOUT = '<bash-stdout>/path/to/eddie</bash-stdout><bash-stderr></bash-stderr>'

// Extracting questions and answers (SPEC §3.3), as built before QM-EXT-8/9

test('QM-EXT-1: each user message is a candidate question, in conversation order', () => {
  expect(pairUp([user('one'), user('two'), user('three')]).map(p => p.question)).toEqual(['one', 'two', 'three'])
})

test('QM-EXT-2: a user message carrying tool results is not a question', () => {
  const result = user('', { toolResults: [{ tool_use_id: 't', text: 'out', isError: false }] })
  expect(pairUp([user('ask'), result]).map(p => p.question)).toEqual(['ask'])
})

test('QM-EXT-3: injected text is removed from a question and the rest trimmed', () => {
  expect(pairUp([user('  what is rewind?<system-reminder>noise</system-reminder>\n')])[0]?.question).toBe(
    'what is rewind?',
  )
})

test('QM-EXT-3: every kind of injected block is removed with its contents', () => {
  const text =
    '<command-name>/x</command-name><command-message>x</command-message><command-args>a</command-args>' +
    '<local-command-stdout>out</local-command-stdout><local-command-caveat>c</local-command-caveat>' +
    // A pasted block's closing tag repeats its attributes, as in real transcripts.
    '<pasted_content id="da20">pasted</pasted_content id="da20">kept'
  expect(pairUp([user(text)])[0]?.question).toBe('kept')
})

test('QM-EXT-4: a user message empty after cleaning is not a question', () => {
  expect(pairUp([user('<system-reminder>only this</system-reminder>'), user('  ')])).toEqual([])
})

test('QM-EXT-4: a slash command with only its injected wrapper is not a question', () => {
  const slash = '<command-name>/compact</command-name>\n  <command-message>compact</command-message>\n  <command-args></command-args>'
  expect(pairUp([user(slash), user('<local-command-stdout>Compacted</local-command-stdout>')])).toEqual([])
})

test('QM-EXT-5: the answer joins the trimmed, non-empty assistant texts after a question with a blank line', () => {
  expect(pairUp([user('q'), claude('  first  '), claude(''), claude('second\n')])).toEqual([
    { question: 'q', answer: 'first\n\nsecond' },
  ])
})

test('QM-EXT-5: an answer stops at the next question', () => {
  expect(pairUp([user('q1'), claude('a1'), user('q2'), claude('a2')])).toEqual([
    { question: 'q1', answer: 'a1' },
    { question: 'q2', answer: 'a2' },
  ])
})

test('QM-EXT-6: tool calls and tool output are left out of the answer', () => {
  const call: SessionMessage = {
    role: 'assistant',
    text: '',
    toolUses: [{ id: 't', name: 'Bash', input: {} } as never],
  }
  const result = user('', { toolResults: [{ tool_use_id: 't', text: 'tool output', isError: false }] })
  expect(pairUp([user('q'), call, result, claude('done')])).toEqual([{ question: 'q', answer: 'done' }])
})

test('QM-EXT-7: assistant text before the first question is discarded', () => {
  expect(pairUp([claude('hello'), user('q'), claude('a')])).toEqual([{ question: 'q', answer: 'a' }])
})

// Automated messages (SPEC §3.3 QM-EXT-8/9)

test('QM-EXT-8: a task-notification message is not a question', () => {
  expect(pairUp([user('ask'), user(TASK_NOTIFICATION)]).map(p => p.question)).toEqual(['ask'])
})

test("QM-EXT-8: Claude Code's own task-notification notice is not a question", () => {
  expect(pairUp([user(NOTICE)])).toEqual([])
})

test('QM-EXT-8: a task-notification with whitespace before it is still not a question', () => {
  expect(pairUp([user(`\n  ${TASK_NOTIFICATION}\n`)])).toEqual([])
})

test("QM-EXT-8: a ! shell command's output is not a question", () => {
  expect(pairUp([user(BASH_STDOUT)])).toEqual([])
})

test('QM-EXT-8: a prompt that mentions <task-notification> after other text is still a question', () => {
  expect(pairUp([user('why do <task-notification> rows show up?')]).map(p => p.question)).toEqual([
    'why do <task-notification> rows show up?',
  ])
})

test('QM-EXT-8: a prompt that mentions task-notification without the tag at its start is still a question', () => {
  expect(pairUp([user('task-notification messages: hide them')]).map(p => p.question)).toEqual([
    'task-notification messages: hide them',
  ])
})

test('QM-EXT-8: a prompt that mentions <bash-stdout> after other text is still a question', () => {
  expect(pairUp([user('what is <bash-stdout>?')]).map(p => p.question)).toEqual(['what is <bash-stdout>?'])
})

test("QM-EXT-8: a ! shell command the person typed is still a question (it is not an automated message)", () => {
  expect(pairUp([user('<bash-input>pwd</bash-input>')]).map(p => p.question)).toEqual(['<bash-input>pwd</bash-input>'])
})

test("QM-EXT-9: Claude's reply after a notification joins the answer of the question before it", () => {
  expect(pairUp([user('run it in the background'), claude('Started.'), user(TASK_NOTIFICATION), claude('It finished: all green.')])).toEqual([
    { question: 'run it in the background', answer: 'Started.\n\nIt finished: all green.' },
  ])
})

test('QM-EXT-9: a notification between a question and its first answer does not split them', () => {
  expect(pairUp([user('q'), user(TASK_NOTIFICATION), claude('a')])).toEqual([{ question: 'q', answer: 'a' }])
})

test('QM-EXT-9: a notification does not merge two questions: the next real question starts a new answer', () => {
  expect(pairUp([user('q1'), claude('a1'), user(NOTICE), claude('noted'), user('q2'), claude('a2')])).toEqual([
    { question: 'q1', answer: 'a1\n\nnoted' },
    { question: 'q2', answer: 'a2' },
  ])
})

test('QM-EXT-9, QM-EXT-7: a reply to a notification before the first question is discarded', () => {
  expect(pairUp([user(NOTICE), claude('noted'), user('q'), claude('a')])).toEqual([{ question: 'q', answer: 'a' }])
})

test("QM-EXT-9: a shell command's output does not end the answer before it", () => {
  expect(pairUp([user('q'), claude('a'), user(BASH_STDOUT), claude('more')])).toEqual([{ question: 'q', answer: 'a\n\nmore' }])
})

test('QM-EXT-9, QM-EXT-4: a message holding only injected text does not end the answer before it', () => {
  expect(pairUp([user('q'), claude('a'), user('<system-reminder>r</system-reminder>'), claude('b')])).toEqual([
    { question: 'q', answer: 'a\n\nb' },
  ])
})

// ---- QM-EXT-12: control sequences and control characters (found in a security review) ----

const ESC = '\u001b'
const BEL = '\u0007'

test('QM-EXT-12: an SGR colour sequence is removed from a question, its text kept', () => {
  expect(pairUp([user(`make it ${ESC}[31mred${ESC}[0m please`)])[0]?.question).toBe('make it red please')
})

test('QM-EXT-12: an OSC 8 link keeps only its label', () => {
  const link = `${ESC}]8;;https://example.com${ESC}\\here${ESC}]8;;${ESC}\\`
  expect(pairUp([user(`click ${link} now`)])[0]?.question).toBe('click here now')
})

test('QM-EXT-12: an OSC 52 clipboard write is removed whole, ended by BEL or by ESC \\', () => {
  expect(pairUp([user(`a${ESC}]52;c;aGVsbG8=${BEL}b`)])[0]?.question).toBe('ab')
  expect(pairUp([user(`a${ESC}]52;c;aGVsbG8=${ESC}\\b`)])[0]?.question).toBe('ab')
})

test('QM-EXT-12: DCS, SOS, PM and APC strings are removed whole', () => {
  for (const intro of ['P', 'X', '^', '_']) {
    expect(pairUp([user(`a${ESC}${intro}payload${ESC}\\b`)])[0]?.question).toBe('ab')
  }
})

test('QM-EXT-12: a lone ESC, BEL, NUL, DEL, CR and C1 controls are removed; line feed and tab kept', () => {
  expect(pairUp([user(`one${ESC}\u0000\u007f${BEL}\r\ntwo\tthree\u0085\u009b\u009c`)])[0]?.question).toBe('one\ntwo\tthree')
})

test('QM-EXT-12: an OSC with no terminator leaves no ESC behind', () => {
  const q = pairUp([user(`a${ESC}]0;title`)])[0]?.question ?? ''
  expect(q).toBe('a]0;title')
})

test('QM-EXT-12: a message holding only control sequences is no question', () => {
  expect(pairUp([user(`${ESC}[2J${ESC}[H`)])).toEqual([])
})

test('QM-EXT-12: control sequences are removed from answers too', () => {
  expect(pairUp([user('q'), claude(`${ESC}[1mbold${ESC}[22m and ${ESC}]52;c;eA==${BEL}done\r`)])[0]?.answer).toBe('bold and done')
})

test('QM-EXT-12, QM-EXT-3: the ESC inside a local-command-stdout block goes with the block', () => {
  const text = `<local-command-stdout>${ESC}[2mCompacted${ESC}[22m</local-command-stdout>kept`
  expect(pairUp([user(text)])[0]?.question).toBe('kept')
})

// ---- QM-EXT-13: injected text removed in linear time (found in a security review) ----

test('QM-EXT-13: an opening tag with no closing tag of its kind is left as it is', () => {
  expect(pairUp([user('<system-reminder>not closed')])[0]?.question).toBe('<system-reminder>not closed')
  expect(pairUp([user('a <command-name>b</command-args> c')])[0]?.question).toBe('a <command-name>b</command-args> c')
})

test('QM-EXT-13: a block ends at the first closing tag of its kind', () => {
  expect(pairUp([user('<system-reminder>a</system-reminder>kept<system-reminder>b</system-reminder>')])[0]?.question).toBe('kept')
  expect(pairUp([user('<system-reminder>a <command-name>x</command-name> b</system-reminder>kept')])[0]?.question).toBe('kept')
})

test('QM-EXT-13: a pasted block ends at the first </pasted_content, whatever its attributes', () => {
  expect(pairUp([user('<pasted_content id="1">p</pasted_content id="1">one')])[0]?.question).toBe('one')
  expect(pairUp([user('<pasted_content id="1">p</pasted_content>two')])[0]?.question).toBe('two')
  expect(pairUp([user('<pasted_content_2>p</pasted_content_2>three')])[0]?.question).toBe('three')
})

test('QM-EXT-13: a closing tag runs to the next >; with none after it, the opening is left', () => {
  expect(pairUp([user('<system-reminder>a</system-reminder')])[0]?.question).toBe('<system-reminder>a</system-reminder')
})

const timed = (text: string) => {
  const started = performance.now()
  pairUp([user(text)])
  return performance.now() - started
}

test('QM-EXT-13: 20,000 unclosed <system-reminder> openings (360 kB) are cleaned in under 200 ms', () => {
  expect(timed('<system-reminder>x'.repeat(20_000))).toBeLessThan(200)
})

test('QM-EXT-13: 20,000 unclosed <pasted_content openings with no > (320 kB) are cleaned in under 200 ms', () => {
  expect(timed('<pasted_contenta'.repeat(20_000))).toBeLessThan(200)
})

test('QM-EXT-13: 20,000 pasted openings, each with its own attributes and none closed, are cleaned in under 200 ms', () => {
  let text = ''
  for (let i = 0; i < 20_000; i++) text += `<pasted_content id="${i}">x`
  expect(timed(text)).toBeLessThan(200)
})

test('QM-EXT-13: one opening then 20,000 closing tags with no > (340 kB) is cleaned in under 200 ms', () => {
  // The earlier pattern scanned to the end from every closing tag: about 1.5 s here.
  expect(timed('<system-reminder>' + '</system-reminder'.repeat(20_000))).toBeLessThan(200)
})

test('QM-EXT-13: one pasted opening then 20,000 </pasted_content with no > (320 kB) is cleaned in under 200 ms', () => {
  expect(timed('<pasted_content>' + '</pasted_content'.repeat(20_000))).toBeLessThan(200)
})

test('QM-EXT-12/13: 20,000 unterminated OSC openings are cleaned in under 200 ms', () => {
  expect(timed(`${ESC}]52;c;`.repeat(20_000))).toBeLessThan(200)
})
