import { expect, test } from 'claude-code/testing'
import {
  DRAFT_MAX_AGE,
  DRAFT_NOTE_FORMS,
  afterFill,
  boxCursor,
  editPlan,
  loadPlan,
  openKeyPlan,
  draftInBox,
  draftKey,
  draftNote,
  emptied,
  savedDraft,
  staleDrafts,
  toDraft,
  visible,
  hasImageChip,
  isShellHint,
  mergeAtCursor,
  mergeEdit,
  noteLine,
  oneAtATime,
  putBackStep,
  restoreOn,
  restoresFirst,
  startPlan,
  stashRefusal,
} from '../hooks/register'

// The draft stash (SPEC §3.12, QM-STASH-1..14): every decision is a pure
// function, as the harness cannot raise `ui.key` or `ui.close`.

const ALT_E = { key: 'e', meta: true }
const ALT_E_FOCUS = { key: 'e', meta: true, action: 'abovePrompt:focus' }
const plain = { shell: false, saved: false }

// ---- QM-STASH-1/2: stash or refuse ----

test('QM-STASH-1: a draft at the prompt may be stashed', () => {
  expect(stashRefusal({ text: 'hello world draft', ...plain })).toBe(undefined)
})

test('QM-STASH-2: an empty prompt is never stashed', () => {
  expect(stashRefusal({ text: '', ...plain })).toBe('empty')
})

test('QM-STASH-2: a shell-mode draft is never stashed', () => {
  expect(stashRefusal({ text: 'ls -la', shell: true, saved: false })).toBe('shell')
})

test('QM-STASH-2: a draft holding an image chip is never stashed', () => {
  expect(stashRefusal({ text: 'look at [Image #2] please', ...plain })).toBe('image')
})

test('QM-STASH-2: a pasted-text chip is stashed (it comes back with its content)', () => {
  expect(stashRefusal({ text: 'before [Pasted text #1 +29 lines] after', ...plain })).toBe(undefined)
})

test('QM-STASH-2: a draft is not stashed over a saved one', () => {
  expect(stashRefusal({ text: 'new text', shell: false, saved: true })).toBe('saved')
})

test('QM-STASH-2: the reasons in order: empty, saved, shell, image', () => {
  expect(stashRefusal({ text: '', shell: true, saved: true })).toBe('empty')
  expect(stashRefusal({ text: '[Image #1]', shell: true, saved: true })).toBe('saved')
  expect(stashRefusal({ text: '[Image #1]', shell: true, saved: false })).toBe('shell')
})

test('QM-STASH-2: an image chip is [Image #<n>]; other bracketed text is not one', () => {
  expect(hasImageChip('[Image #1]')).toBe(true)
  expect(hasImageChip('a [Image #12] b')).toBe(true)
  expect(hasImageChip('[Image #]')).toBe(false)
  expect(hasImageChip('[Pasted text #1 +3 lines]')).toBe(false)
  expect(hasImageChip('Image #1')).toBe(false)
})

test('QM-STASH-2: shell mode is read from the PromptHint drawing', () => {
  expect(isShellHint({ isShellMode: true })).toBe(true)
  expect(isShellHint({})).toBe(false)
  expect(isShellHint({ isShellMode: undefined })).toBe(false)
})

// ---- QM-STASH-1, QM-OPEN-4/10/11: Alt+E at the prompt ----

test('QM-STASH-1: Alt+E with text stashes, the pane closed or shown, with or without the binding', () => {
  for (const shown of [false, true]) {
    for (const key of [ALT_E, ALT_E_FOCUS]) {
      expect(openKeyPlan(key, { text: 'hello world draft', shown, ...plain })).toBe('stash')
    }
  }
})

test('QM-STASH-1: the drafts seen live (mid-line, multi-line, a pasted chip, the / menu, a space) are stashed', () => {
  for (const text of ['abc def', 'line one\nline two\nline three', 'before [Pasted text #1 +29 lines] after', '/comp', ' ']) {
    expect(openKeyPlan(ALT_E, { text, shown: false, ...plain })).toBe('stash')
  }
})

test('QM-OPEN-4: Alt+E at an empty prompt opens the pane, shown or not', () => {
  expect(openKeyPlan(ALT_E, { text: '', shown: false, ...plain })).toBe('open')
  expect(openKeyPlan(ALT_E, { text: '', shown: true, ...plain })).toBe('open')
  expect(openKeyPlan(ALT_E_FOCUS, { text: '', shown: true, ...plain })).toBe('open')
})

test('QM-STASH-2, QM-OPEN-4/10: a shell-mode draft falls back: opens a closed pane, closes a shown one', () => {
  expect(openKeyPlan(ALT_E, { text: 'ls -la', shown: false, shell: true, saved: false })).toBe('open')
  expect(openKeyPlan(ALT_E, { text: 'ls -la', shown: true, shell: true, saved: false })).toBe('close')
})

test('QM-STASH-2, QM-OPEN-11: a shell-mode draft with the binding enters a shown pane', () => {
  expect(openKeyPlan(ALT_E_FOCUS, { text: 'ls -la', shown: true, shell: true, saved: false })).toBe('enter')
})

test('QM-STASH-2, QM-OPEN-10: an image draft falls back the same way', () => {
  expect(openKeyPlan(ALT_E, { text: 'look at [Image #2]', shown: false, ...plain })).toBe('open')
  expect(openKeyPlan(ALT_E, { text: 'look at [Image #2]', shown: true, ...plain })).toBe('close')
})

test('QM-OPEN-7: a key other than Alt+E passes on', () => {
  expect(openKeyPlan({ key: 'e' }, { text: 'abc', shown: false, ...plain })).toBe('pass')
  expect(openKeyPlan({ key: 'e', meta: true, ctrl: true }, { text: 'abc', shown: false, ...plain })).toBe('pass')
})

test('QM-OPEN-7, QM-STASH-1: Alt+Q, the key before 2026-12-17, stashes nothing and passes on, with or without text or a binding', () => {
  for (const text of ['', 'hello world draft']) {
    for (const shown of [false, true]) {
      expect(openKeyPlan({ key: 'q', meta: true }, { text, shown, ...plain })).toBe('pass')
      expect(openKeyPlan({ key: 'q', meta: true, action: 'abovePrompt:focus' }, { text, shown, ...plain })).toBe('pass')
    }
  }
})

test('QM-STASH-9: with a saved draft and text in the prompt, Alt+E puts the saved draft back first', () => {
  expect(restoresFirst({ text: 'typed', saved: true })).toBe(true)
  expect(openKeyPlan(ALT_E, { text: 'typed', shown: true, shell: false, saved: true })).toBe('close')
  expect(openKeyPlan(ALT_E, { text: 'typed', shown: false, shell: false, saved: true })).toBe('open')
})

test('QM-STASH-9: with a saved draft and an empty prompt, Alt+E opens the pane and the draft stays stashed', () => {
  expect(restoresFirst({ text: '', saved: true })).toBe(false)
  expect(openKeyPlan(ALT_E, { text: '', shown: false, shell: false, saved: true })).toBe('open')
})

test('QM-STASH-9: with nothing saved there is nothing to put back first', () => {
  expect(restoresFirst({ text: 'typed', saved: false })).toBe(false)
})

// ---- QM-STASH-3: the empty step ----

test('QM-STASH-1: the empty step holds when the fill reports an empty prompt', () => {
  expect(emptied({ isFilled: true, text: '', cursor: 0 })).toBe(true)
})

test('QM-STASH-3: a refused fill (a dialog) is not an empty prompt', () => {
  expect(emptied({ isFilled: false, refusal: 'dialog', text: 'abc', cursor: 3 })).toBe(false)
})

test('QM-STASH-3: a fill that hands back text is not an empty prompt', () => {
  expect(emptied({ isFilled: true, text: 'x', cursor: 1 })).toBe(false)
})

// ---- QM-STASH-7/10: merge at the cursor ----

test('QM-STASH-7: an empty prompt gives back exactly the draft and its cursor', () => {
  expect(mergeAtCursor({ text: 'hello world draft', cursor: 11 }, { text: '', cursor: 0 })).toEqual({ text: 'hello world draft', cursor: 11 })
})

test('QM-STASH-7: the cursor at the end, mid-line, at the start', () => {
  expect(mergeAtCursor({ text: 'abc', cursor: 3 }, { text: '', cursor: 0 })).toEqual({ text: 'abc', cursor: 3 })
  expect(mergeAtCursor({ text: 'abc def', cursor: 3 }, { text: 'x', cursor: 1 })).toEqual({ text: 'abcx def', cursor: 4 })
  expect(mergeAtCursor({ text: 'abc', cursor: 0 }, { text: 'zz', cursor: 2 })).toEqual({ text: 'zzabc', cursor: 2 })
})

test('QM-STASH-7: multi-line drafts keep their lines', () => {
  const draft = { text: 'line one\nline two\nline three', cursor: 17 }
  expect(mergeAtCursor(draft, { text: '', cursor: 0 })).toEqual(draft)
  expect(mergeAtCursor(draft, { text: 'X\nY', cursor: 3 })).toEqual({ text: 'line one\nline twoX\nY\nline three', cursor: 20 })
})

test('QM-STASH-7: the prompt\'s own cursor counts, not its length', () => {
  expect(mergeAtCursor({ text: 'ab', cursor: 1 }, { text: 'xyz', cursor: 1 })).toEqual({ text: 'axyzb', cursor: 2 })
})

test('QM-STASH-7: a pasted-text chip in the draft is kept as it is', () => {
  const draft = { text: 'before [Pasted text #1 +29 lines] after', cursor: 39 }
  expect(mergeAtCursor(draft, { text: '', cursor: 0 })).toEqual(draft)
})

test('QM-STASH-10: an edit is answered with the draft merged around the box after it', () => {
  const merged = mergeEdit({ text: 'abc def', cursor: 3 }, { text: 'z', cursor: 1 })
  expect(merged).toEqual({ text: 'abcz def', cursor: 4 })
})

test('QM-STASH-10: the edit\'s decorations move with its text', () => {
  const merged = mergeEdit({ text: 'abc def', cursor: 3 }, { text: 'z', cursor: 1, decorations: [{ start: 0, end: 1, bold: true }] })
  expect(merged).toEqual({ text: 'abcz def', cursor: 4, decorations: [{ start: 3, end: 4, bold: true }] })
})

// ---- QM-STASH-8: back on the fill's own answer ----

test('QM-STASH-8: a fill the prompt took puts the draft back, whatever text the box then holds', () => {
  expect(afterFill({ isFilled: true, text: 'abc def', cursor: 3 })).toBe('back')
  // Claude Code drops the zero-width space from the fill: still back.
  expect(afterFill({ isFilled: true, text: 'ab', cursor: 1 })).toBe('back')
})

test('QM-STASH-7/8: a refused fill keeps the draft stashed', () => {
  expect(afterFill({ isFilled: false, refusal: 'dialog', text: '', cursor: 0 })).toBe('keep')
  expect(afterFill({ isFilled: false, text: '', cursor: 0 })).toBe('keep')
})

test('QM-STASH-7/8: a draft not yet put back is filled; once back only the delete is left, never a second fill', () => {
  const draft = { text: 'abc def', cursor: 3 }
  expect(putBackStep({ draft, filled: false }, { text: 'x', cursor: 1 })).toEqual({ do: 'fill', text: 'abcx def', cursor: 4 })
  expect(putBackStep({ draft, filled: true }, { text: 'abcx def', cursor: 4 })).toEqual({ do: 'delete' })
  expect(putBackStep({ draft, filled: true }, { text: '', cursor: 0 })).toEqual({ do: 'delete' })
})

test('QM-STASH-7: the fill\'s cursor is counted as the box counts it: a zero-width space before it left out', () => {
  const draft = { text: 'a\u200Bbc', cursor: 4 }
  expect(putBackStep({ draft, filled: false }, { text: '', cursor: 0 })).toEqual({ do: 'fill', text: 'a\u200Bbc', cursor: 3 })
  expect(putBackStep({ draft: { text: 'a\u200Bb', cursor: 1 }, filled: false }, { text: 'xy', cursor: 2 })).toEqual({
    do: 'fill',
    text: 'axy\u200Bb',
    cursor: 3,
  })
})

test('QM-STASH-7: the cursor counts accents as NFC: e and a combining acute is one', () => {
  expect(boxCursor('e\u0301x', 2)).toBe(1)
  expect(boxCursor('abc', 3)).toBe(3)
  expect(boxCursor('\uFEFF\u2060ab\u200B', 5)).toBe(2)
  expect(boxCursor('', 0)).toBe(0)
})

test('QM-STASH-11: the hidden code points a terminal draws as nothing are left out, accents as NFC, the rest kept', () => {
  expect(visible('a\u200Bb\u200Ec\u200Fd\u2060e\uFEFFf\u00ADg')).toBe('abcdefg')
  // Joiners stay: they hold an emoji sequence or a script's letters together, and are drawn with them.
  expect(visible('\u{1F468}\u200D\u{1F469} a\u200Cb')).toBe('\u{1F468}\u200D\u{1F469} a\u200Cb')
  expect(visible('e\u0301')).toBe('\u00E9')
  expect(visible('line one\n\ttab [Pasted text #1 +29 lines] 😀')).toBe('line one\n\ttab [Pasted text #1 +29 lines] 😀')
})

test('QM-STASH-3/11: the prompt holding the draft, compared without hidden code points and as NFC, holds it', () => {
  const draft = { text: 'abc def', cursor: 3 }
  expect(draftInBox(draft, { text: 'abc def', cursor: 3 })).toBe(true)
  expect(draftInBox(draft, { text: 'abcxyz def', cursor: 6 })).toBe(true)
  expect(draftInBox({ text: 'a\u200Bbc', cursor: 2 }, { text: 'abc', cursor: 1 })).toBe(true)
  expect(draftInBox({ text: 'cafe\u0301', cursor: 5 }, { text: 'caf\u00E9', cursor: 4 })).toBe(true)
})

test('QM-STASH-3/11: an empty prompt, or one without the draft, does not hold it', () => {
  const draft = { text: 'abc def', cursor: 3 }
  expect(draftInBox(draft, { text: '', cursor: 0 })).toBe(false)
  expect(draftInBox(draft, { text: 'abc', cursor: 3 })).toBe(false)
  expect(draftInBox(draft, { text: 'xbc def', cursor: 3 })).toBe(false)
  expect(draftInBox(draft, { text: 'abc de', cursor: 3 })).toBe(false)
  // "aa" with the cursor at 1: "a" before, "a" after; a lone "a" is not the draft.
  expect(draftInBox({ text: 'aa', cursor: 1 }, { text: 'a', cursor: 1 })).toBe(false)
})

// ---- QM-STASH-10/16: edits while stashed, and in flight ----

test('QM-STASH-10: with nothing stashed every edit passes', () => {
  expect(editPlan(undefined)).toBe('pass')
})

test('QM-STASH-10: a stashed draft not yet back and not in flight is merged into the edit', () => {
  expect(editPlan({ filled: false, inFlight: false })).toBe('merge')
})

test('QM-STASH-16: while a fill is in flight every edit passes unchanged', () => {
  expect(editPlan({ filled: false, inFlight: true })).toBe('pass')
})

test('QM-STASH-7/10: a draft already back is never merged again', () => {
  expect(editPlan({ filled: true, inFlight: false })).toBe('pass')
  expect(editPlan({ filled: true, inFlight: true })).toBe('pass')
})

// ---- QM-STASH-1 a, QM-STASH-17: the saved value ----

test('QM-STASH-1: the saved value is the draft\'s text, cursor and the time it is saved', () => {
  expect(savedDraft({ text: 'abc def', cursor: 3 }, 1_797_000_000_000)).toEqual({ text: 'abc def', cursor: 3, savedAt: 1_797_000_000_000 })
})

test('QM-STASH-17: a stored value with a string text is a draft, its cursor kept when a whole number within the text', () => {
  expect(toDraft({ text: 'abc', cursor: 0 })).toEqual({ text: 'abc', cursor: 0 })
  expect(toDraft({ text: 'abc', cursor: 3 })).toEqual({ text: 'abc', cursor: 3 })
  expect(toDraft({ text: 'abc', cursor: 2, savedAt: 5 })).toEqual({ text: 'abc', cursor: 2 })
})

test('QM-STASH-17: a cursor out of range or not whole is the nearest whole number within the text', () => {
  expect(toDraft({ text: 'abc', cursor: -4 })).toEqual({ text: 'abc', cursor: 0 })
  expect(toDraft({ text: 'abc', cursor: 99 })).toEqual({ text: 'abc', cursor: 3 })
  expect(toDraft({ text: 'abc', cursor: 1.5 })).toEqual({ text: 'abc', cursor: 1 })
})

test('QM-STASH-17: a cursor that is not a finite number is the text\'s end', () => {
  expect(toDraft({ text: 'abc', cursor: '1' })).toEqual({ text: 'abc', cursor: 3 })
  expect(toDraft({ text: 'abc' })).toEqual({ text: 'abc', cursor: 3 })
  expect(toDraft({ text: 'abc', cursor: null })).toEqual({ text: 'abc', cursor: 3 })
})

test('QM-STASH-17: a value without a string text is not a draft', () => {
  for (const value of [undefined, null, 'abc', 3, [], { cursor: 1 }, { text: 5, cursor: 0 }]) {
    expect(toDraft(value)).toBe(undefined)
  }
})

// ---- QM-STASH-15: other sessions' drafts after 7 days ----

const NOW = 1_797_500_000_000
const DAY = 86_400_000

test('QM-STASH-15: 7 days are 604,800,000 ms', () => {
  expect(DRAFT_MAX_AGE).toBe(604_800_000)
})

test('QM-STASH-15: another session\'s draft saved more than 7 days ago is deleted; at 7 days or less it is kept', () => {
  const plan = staleDrafts(
    [
      { key: 'draft:old', value: { text: 'a', cursor: 1, savedAt: NOW - 7 * DAY - 1 } },
      { key: 'draft:edge', value: { text: 'b', cursor: 1, savedAt: NOW - 7 * DAY } },
      { key: 'draft:new', value: { text: 'c', cursor: 1, savedAt: NOW - DAY } },
    ],
    'draft:mine',
    NOW,
  )
  expect(plan).toEqual({ remove: ['draft:old'], stamp: [] })
})

test('QM-STASH-15: the current session\'s own draft is never deleted for its age', () => {
  const plan = staleDrafts([{ key: 'draft:mine', value: { text: 'a', cursor: 1, savedAt: NOW - 30 * DAY } }], 'draft:mine', NOW)
  expect(plan).toEqual({ remove: [], stamp: [] })
})

test('QM-STASH-15: another session\'s draft with no save time is stamped now, not deleted', () => {
  const plan = staleDrafts([{ key: 'draft:legacy', value: { text: 'a', cursor: 1 } }], 'draft:mine', NOW)
  expect(plan).toEqual({ remove: [], stamp: ['draft:legacy'] })
})

test('QM-STASH-15/17: an entry under a draft: key that is not a draft is deleted, the current session\'s too', () => {
  const plan = staleDrafts(
    [
      { key: 'draft:junk', value: 'text' },
      { key: 'draft:mine', value: { cursor: 3 } },
    ],
    'draft:mine',
    NOW,
  )
  expect(plan).toEqual({ remove: ['draft:junk', 'draft:mine'], stamp: [] })
})

test('QM-STASH-15: keys not under draft: are left alone', () => {
  const plan = staleDrafts([{ key: 'other', value: 1 }, { key: 'drafts', value: null }], 'draft:mine', NOW)
  expect(plan).toEqual({ remove: [], stamp: [] })
})

test('QM-STASH-15: another session\'s draft saved in the future is not a valid save time: stamped now, not deleted', () => {
  const plan = staleDrafts(
    [
      { key: 'draft:ahead', value: { text: 'a', cursor: 1, savedAt: NOW + 1 } },
      { key: 'draft:far', value: { text: 'b', cursor: 1, savedAt: NOW + 30 * DAY } },
      { key: 'draft:now', value: { text: 'c', cursor: 1, savedAt: NOW } },
    ],
    'draft:mine',
    NOW,
  )
  expect(plan).toEqual({ remove: [], stamp: ['draft:ahead', 'draft:far'] })
})

test('QM-STASH-15: a future-dated draft and a non-draft together: the draft stamped, the non-draft deleted', () => {
  const plan = staleDrafts(
    [
      { key: 'draft:ahead', value: { text: 'a', cursor: 1, savedAt: NOW + DAY } },
      { key: 'draft:junk', value: { savedAt: NOW + DAY } },
    ],
    'draft:mine',
    NOW,
  )
  expect(plan).toEqual({ remove: ['draft:junk'], stamp: ['draft:ahead'] })
})

test('QM-STASH-15: the current session\'s own draft saved in the future is kept', () => {
  const plan = staleDrafts([{ key: 'draft:mine', value: { text: 'a', cursor: 1, savedAt: NOW + DAY } }], 'draft:mine', NOW)
  expect(plan).toEqual({ remove: [], stamp: [] })
})

test('QM-STASH-15: a save time that is not a finite number counts as none: stamped', () => {
  const plan = staleDrafts([{ key: 'draft:odd', value: { text: 'a', cursor: 1, savedAt: 'yesterday' } }], 'draft:mine', NOW)
  expect(plan).toEqual({ remove: [], stamp: ['draft:odd'] })
})

// ---- QM-STASH-4/6/11: when the draft goes back ----

test('QM-STASH-6: Esc passed on, Alt+E close and any close put the draft back', () => {
  expect(restoreOn({ kind: 'leave' })).toBe('restore')
  expect(restoreOn({ kind: 'close' })).toBe('restore')
  expect(restoreOn({ kind: 'closed' })).toBe('restore')
})

test('QM-STASH-5/6: the 150 ms check keeps the draft while the pane holds the keyboard, and puts it back once it does not', () => {
  expect(restoreOn({ kind: 'watch', focused: true })).toBe('keep')
  expect(restoreOn({ kind: 'watch', focused: false })).toBe('restore')
})

test('QM-STASH-4: after the open, a pane without the keyboard puts the draft back at once', () => {
  expect(restoreOn({ kind: 'opened', focused: false })).toBe('restore')
  expect(restoreOn({ kind: 'opened', focused: true })).toBe('keep')
})

test('QM-STASH-11: at a session start, nothing saved does nothing', () => {
  expect(startPlan({ stored: false, focused: false, inBox: false })).toBe('none')
  expect(startPlan({ stored: false, focused: true, inBox: true })).toBe('none')
})

test('QM-STASH-11: a hot reload with the pane holding the keyboard keeps the draft (and the check restarts)', () => {
  expect(startPlan({ stored: true, focused: true, inBox: false })).toBe('keep')
})

test('QM-STASH-11: a new process or a resume with the pane not holding the keyboard puts the draft back', () => {
  expect(startPlan({ stored: true, focused: false, inBox: false })).toBe('restore')
})

test('QM-STASH-11/8: a saved draft the prompt already holds is back, never filled a second time', () => {
  expect(startPlan({ stored: true, focused: false, inBox: true })).toBe('back')
  expect(startPlan({ stored: true, focused: true, inBox: true })).toBe('back')
})

// ---- QM-STASH-12: keyed by session ----

test('QM-STASH-11: after a swap of the conversation (session.load) with nothing stashed, the new session\'s draft is looked for', () => {
  expect(loadPlan({ id: 'b' }, false)).toBe('look')
})

test('QM-STASH-11: a skipped swap, or one while a draft is stashed, looks for nothing', () => {
  expect(loadPlan({ skip: 'no' }, false)).toBe('none')
  expect(loadPlan({ id: 'b' }, true)).toBe('none')
})


test('QM-STASH-12: the saved draft\'s key is draft: and the session id', () => {
  expect(draftKey('00000000-0000-4000-8000-000000000001')).toBe('draft:00000000-0000-4000-8000-000000000001')
})

test('QM-STASH-12: two sessions never share a key', () => {
  expect(draftKey('a')).not.toBe(draftKey('b'))
})

// ---- QM-STASH-7: one put-back at a time ----

test('QM-STASH-7: a put-back asked while one runs is dropped; the next one after it runs', async () => {
  let runs = 0
  let release: () => void = () => undefined
  const job = async () => {
    runs++
    await new Promise<void>(r => (release = r))
  }
  const once = oneAtATime()
  const first = once.run(job)
  const second = once.run(job)
  expect(runs).toBe(1)
  release()
  await first
  await second
  expect(runs).toBe(1)
  const third = once.run(job)
  expect(runs).toBe(2)
  release()
  await third
})

test('QM-STASH-7: a put-back that fails lets the next one run', async () => {
  let runs = 0
  const job = async () => {
    runs++
    throw new Error('refused')
  }
  const once = oneAtATime()
  await once.run(job)
  await once.run(job)
  expect(runs).toBe(2)
})

// ---- QM-STASH-13: the draft note ----

test('QM-STASH-13: the draft note\'s forms, longest first', () => {
  expect(DRAFT_NOTE_FORMS).toEqual(['Esc returns your draft', 'Esc: your draft'])
})

test('QM-STASH-13: the draft note at 66, 22, 21, 15 and 14 columns', () => {
  expect(draftNote(66)).toBe('Esc returns your draft')
  expect(draftNote(22)).toBe('Esc returns your draft')
  expect(draftNote(21)).toBe('Esc: your draft')
  expect(draftNote(15)).toBe('Esc: your draft')
  expect(draftNote(14)).toBe(undefined)
})

test('QM-STASH-13, QM-LIST-12: the note line is the draft note while stashed, the note otherwise', () => {
  expect(noteLine(66, true)).toBe('Esc returns your draft')
  expect(noteLine(66, false)).toBe('Newest first · the last few prompts are usually what matters')
  expect(noteLine(40, false)).toBe('Newest first · recent prompts matter')
  expect(noteLine(14, true)).toBe(undefined)
})

// ---- sequences through the pure parts ----

/**
 * A model prompt and store, driven by the pure functions as the hooks drive
 * them. Its fill takes the text as Claude Code's box does: without the code
 * points a terminal draws as nothing, accents as NFC.
 */
function model(text: string, cursor: number) {
  const box = { text, cursor }
  const store = new Map<string, unknown>()
  let stash: { draft: { text: string; cursor: number }; filled: boolean; inFlight: boolean } | undefined
  const key = draftKey('s1')
  let fills = 0
  const fill = (text: string, cursor: number) => {
    fills++
    box.text = visible(text)
    box.cursor = Math.min(cursor, box.text.length)
    return { isFilled: true, text: box.text, cursor: box.cursor }
  }
  return {
    box,
    store,
    get stash() {
      return stash
    },
    get fills() {
      return fills
    },
    altE(shown = false) {
      const plan = openKeyPlan(ALT_E, { text: box.text, shown, shell: false, saved: stash !== undefined })
      if (plan !== 'stash') return plan
      const draft = { text: box.text, cursor: box.cursor }
      store.set(key, savedDraft(draft, NOW))
      box.text = ''
      box.cursor = 0
      stash = { draft, filled: false, inFlight: false }
      return plan
    },
    type(s: string) {
      const after = { text: box.text.slice(0, box.cursor) + s + box.text.slice(box.cursor), cursor: box.cursor + s.length }
      if (editPlan(stash) === 'merge') {
        Object.assign(box, mergeEdit(stash!.draft, after))
        stash!.filled = true
        this.putBack()
      } else Object.assign(box, after)
    },
    /** A put-back whose fill answers only after `during` has run (typing in flight). */
    putBack(during?: () => void) {
      if (stash === undefined) return
      const step = putBackStep(stash, box)
      if (step.do === 'fill') {
        stash.inFlight = true
        const filled = fill(step.text, step.cursor)
        during?.()
        stash.inFlight = false
        if (afterFill(filled) === 'keep') return
        stash.filled = true
      }
      store.delete(key)
      stash = undefined
    },
    /** A session start: a saved draft is held as stashed and put back, unless the prompt already holds it. */
    start() {
      const saved = toDraft(store.get(key))
      const plan = startPlan({ stored: saved !== undefined, focused: false, inBox: saved !== undefined && draftInBox(saved, box) })
      if (plan === 'back') store.delete(key)
      if (plan !== 'restore') return
      stash = { draft: saved!, filled: false, inFlight: false }
      this.putBack()
    },
  }
}

test('QM-STASH-1/6/7/8: stash, Esc: the draft comes back exactly and its saved copy is gone', () => {
  const m = model('abc def', 3)
  expect(m.altE()).toBe('stash')
  expect(m.box).toEqual({ text: '', cursor: 0 })
  expect(m.store.get('draft:s1')).toEqual({ text: 'abc def', cursor: 3, savedAt: NOW })
  if (restoreOn({ kind: 'leave' }) === 'restore') m.putBack()
  expect(m.box).toEqual({ text: 'abc def', cursor: 3 })
  expect(m.store.size).toBe(0)
  expect(m.stash).toBe(undefined)
})

test('QM-STASH-10/8: stash, a letter reaches the prompt: merged at the cursor, then the check confirms it without a second fill', () => {
  const m = model('abc def', 3)
  m.altE()
  m.type('z')
  expect(m.box).toEqual({ text: 'abcz def', cursor: 4 })
  m.type('w')
  expect(m.box).toEqual({ text: 'abczw def', cursor: 5 })
  if (restoreOn({ kind: 'watch', focused: false }) === 'restore') m.putBack()
  expect(m.box).toEqual({ text: 'abczw def', cursor: 5 })
  expect(m.store.size).toBe(0)
})

test('QM-STASH-6/7: Esc and the 150 ms check both firing put the draft back once', () => {
  const m = model('hello', 5)
  m.altE()
  m.putBack()
  m.putBack()
  expect(m.box).toEqual({ text: 'hello', cursor: 5 })
})

test('QM-STASH-2/9: a second Alt+E while a draft is stashed never writes over it', () => {
  const m = model('first', 5)
  m.altE()
  m.box.text = 'second'
  m.box.cursor = 6
  expect(m.altE(true)).toBe('close')
  expect(m.store.get('draft:s1')).toEqual({ text: 'first', cursor: 5, savedAt: NOW })
})

test('QM-STASH-8: a draft with a zero-width space comes back without it, the stash ends and the copy is gone', () => {
  const m = model('pasted\u200B text', 12)
  m.altE()
  m.putBack()
  expect(m.box).toEqual({ text: 'pasted text', cursor: 11 })
  expect(m.stash).toBe(undefined)
  expect(m.store.size).toBe(0)
  // Alt+E may stash again.
  expect(m.altE()).toBe('stash')
})

test('QM-STASH-8/11: once back, a later session start fills nothing, and the draft is never doubled', () => {
  const m = model('pasted\u200B text', 12)
  m.altE()
  m.putBack()
  m.start()
  m.start()
  expect(m.fills).toBe(1)
  expect(m.box).toEqual({ text: 'pasted text', cursor: 11 })
})

test('QM-STASH-11/8: a copy left saved after the draft went back (a refused delete, then a hot reload) is not filled again', () => {
  const m = model('', 0)
  m.box.text = 'pasted text'
  m.box.cursor = 11
  m.store.set('draft:s1', { text: 'pasted\u200B text', cursor: 12, savedAt: NOW })
  m.start()
  expect(m.fills).toBe(0)
  expect(m.box).toEqual({ text: 'pasted text', cursor: 11 })
  expect(m.store.size).toBe(0)
})

test('QM-STASH-16: a letter typed while the put-back\'s fill is in flight passes through, and the draft is not doubled', () => {
  const m = model('abc def', 3)
  m.altE()
  m.putBack(() => m.type('z'))
  expect(m.box).toEqual({ text: 'abcz def', cursor: 4 })
  expect(m.stash).toBe(undefined)
  expect(m.store.size).toBe(0)
})
