import { expect, test } from 'claude-code/testing'
import {
USAGE_LOOK,
fiveHour,
usageChanged,
usageClock,
usageForms,
usageLevel,
usagePercent,
usageRoom,
usageText,
} from '../hooks/register'

// Session usage in the title (SPEC §3.11, QM-USE-1..8). Times are built in
// the local time zone, so the tests hold wherever they run (QM-USE-5).

const NOW = new Date(2026, 11, 16, 13, 48) // Wed 16 Dec 2026, 1:48 pm local
const AT_3PM = new Date(2026, 11, 16, 15, 0).toISOString()
const FRI_9AM = new Date(2026, 11, 18, 9, 0).toISOString()

// `null`: no reset time at all (a default parameter would take `undefined` as "not given").
const five = (percentUsed: number, resetsAt: string | null = AT_3PM) =>
  resetsAt === null ? { kind: 'five_hour', percentUsed } : { kind: 'five_hour', percentUsed, resetsAt }
const week = (percentUsed: number) => ({ kind: 'seven_day', percentUsed, resetsAt: FRI_9AM })

// QM-USE-1: the session usage is the five_hour window only
test('QM-USE-1: the five_hour entry is taken from the windows', () => {
  expect(fiveHour([week(16), five(25)])).toEqual({ percentUsed: 25, resetsAt: AT_3PM })
})

test('QM-USE-1: a higher weekly window is never taken', () => {
  expect(fiveHour([week(99), five(50)])).toEqual({ percentUsed: 50, resetsAt: AT_3PM })
  expect(fiveHour([week(99)])).toBe(undefined)
})

test('QM-USE-1: empty windows (an API key) or none give no usage', () => {
  expect(fiveHour([])).toBe(undefined)
  expect(fiveHour(undefined)).toBe(undefined)
})

test('QM-USE-1: an entry with no numeric percentUsed is not taken', () => {
  expect(fiveHour([{ kind: 'five_hour', percentUsed: undefined as never }])).toBe(undefined)
  expect(fiveHour([{ kind: 'five_hour', percentUsed: Number.NaN }])).toBe(undefined)
})

test('QM-USE-1: an entry with no resetsAt keeps no reset time', () => {
  expect(fiveHour([five(82, null)])).toEqual({ percentUsed: 82 })
})

// QM-USE-3, QM-USE-6: the percentage and its level
test('QM-USE-3: the percentage is rounded half up to a whole number', () => {
  expect(usagePercent({ percentUsed: 79.4 })).toBe(79)
  expect(usagePercent({ percentUsed: 79.5 })).toBe(80)
  expect(usagePercent({ percentUsed: 94.5 })).toBe(95)
})

test('QM-USE-3: below 80 there is no level, so nothing is shown', () => {
  expect(usageLevel(0)).toBe(undefined)
  expect(usageLevel(79)).toBe(undefined)
})

test('QM-USE-6: 80 to 94 is the warning level', () => {
  expect(usageLevel(80)).toBe('warn')
  expect(usageLevel(94)).toBe('warn')
})

test('QM-USE-6: 95 and more is the top level, 100 and past it too', () => {
  expect(usageLevel(95)).toBe('crit')
  expect(usageLevel(100)).toBe('crit')
  expect(usageLevel(104)).toBe('crit')
})

test('QM-USE-6: the warning level is the theme warning colour, the top level the error colour in bold, never dim', () => {
  expect(USAGE_LOOK).toEqual({ warn: { color: 'warning' }, crit: { color: 'error', bold: true } })
})

// QM-USE-5: the reset clock in local time
test('QM-USE-5: today reads the 12-hour time, two-digit minutes and am or pm', () => {
  expect(usageClock(new Date(2026, 11, 16, 15, 0), NOW)).toBe('3:00 pm')
  expect(usageClock(new Date(2026, 11, 16, 14, 5), NOW)).toBe('2:05 pm')
  expect(usageClock(new Date(2026, 11, 16, 12, 30), NOW)).toBe('12:30 pm')
  expect(usageClock(new Date(2026, 11, 16, 23, 59), NOW)).toBe('11:59 pm')
})

test('QM-USE-5: midnight and the hour after it read 12, am', () => {
  expect(usageClock(new Date(2026, 11, 17, 0, 5), new Date(2026, 11, 17, 0, 1))).toBe('12:05 am')
  expect(usageClock(new Date(2026, 11, 16, 9, 0), new Date(2026, 11, 16, 8, 0))).toBe('9:00 am')
})

test('QM-USE-5: another day is preceded by its weekday', () => {
  expect(usageClock(new Date(2026, 11, 18, 9, 0), NOW)).toBe('Fri 9:00 am')
  expect(usageClock(new Date(2026, 11, 17, 1, 0), NOW)).toBe('Thu 1:00 am')
  expect(usageClock(new Date(2026, 11, 20, 18, 0), NOW)).toBe('Sun 6:00 pm')
})

// QM-USE-4, QM-USE-7: the forms, longest first
test('QM-USE-4: with a reset time the five forms drop "resets", the label, then the time', () => {
  expect(usageForms(five(82), NOW)).toEqual([
    'session 82% used · resets 3:00 pm',
    'session 82% used · 3:00 pm',
    '82% used · 3:00 pm',
    'session 82% used',
    '82% used',
  ])
})

test('QM-USE-7: at 100% and past it the forms say "limit reached"', () => {
  expect(usageForms(five(100), NOW)).toEqual([
    'session limit reached · resets 3:00 pm',
    'session limit reached · 3:00 pm',
    'limit reached · 3:00 pm',
    'session limit reached',
    'limit reached',
  ])
  expect(usageForms(five(103.5), NOW)[0]).toBe('session limit reached · resets 3:00 pm')
})

test('QM-USE-4, QM-USE-5: without a reset time only the two forms with no time are tried', () => {
  expect(usageForms(five(82, null), NOW)).toEqual(['session 82% used', '82% used'])
})

test('QM-USE-5: a reset time that does not parse is treated as missing', () => {
  expect(usageForms(five(82, 'soon'), NOW)).toEqual(['session 82% used', '82% used'])
})

test('QM-USE-5: a reset on another day carries the weekday', () => {
  expect(usageForms(five(97, FRI_9AM), NOW)[0]).toBe('session 97% used · resets Fri 9:00 am')
})

test('QM-USE-3: below 80% there are no forms', () => {
  expect(usageForms(five(79), NOW)).toEqual([])
  expect(usageForms(undefined, NOW)).toEqual([])
})

// QM-USE-8: the room, and the text that fits it
test('QM-USE-8: framed, the room is the body width less 17; inline, less 9', () => {
  expect(usageRoom(70, 'dock')).toBe(53)
  expect(usageRoom(44, 'dock')).toBe(27)
  expect(usageRoom(70, 'inline')).toBe(61)
  expect(usageRoom(44, 'inline')).toBe(35)
})

test('QM-USE-4, QM-USE-8: at 70 columns docked the longest form fits', () => {
  expect(usageText(five(82), NOW, usageRoom(70, 'dock'))).toBe('session 82% used · resets 3:00 pm')
  expect(usageText(five(97), NOW, usageRoom(70, 'dock'))).toBe('session 97% used · resets 3:00 pm')
  expect(usageText(five(100), NOW, usageRoom(70, 'dock'))).toBe('session limit reached · resets 3:00 pm')
})

test('QM-USE-4, QM-USE-8: at 44 columns docked (room 27) the shorter forms', () => {
  expect(usageText(five(82), NOW, 27)).toBe('session 82% used · 3:00 pm')
  expect(usageText(five(97), NOW, 27)).toBe('session 97% used · 3:00 pm')
  expect(usageText(five(100), NOW, 27)).toBe('limit reached · 3:00 pm')
})

test('QM-USE-4: narrower still drops the label, then the time, then everything', () => {
  expect(usageText(five(82), NOW, 25)).toBe('82% used · 3:00 pm')
  expect(usageText(five(82), NOW, 17)).toBe('session 82% used')
  expect(usageText(five(82), NOW, 15)).toBe('82% used')
  expect(usageText(five(82), NOW, 7)).toBe('')
  expect(usageText(five(82), NOW, -3)).toBe('')
})

test('QM-USE-4: each form is used exactly at its own width', () => {
  for (const form of usageForms(five(82), NOW)) expect(usageText(five(82), NOW, form.length)).toBe(form)
})

test('QM-USE-3: below 80% the text is empty at any width', () => {
  expect(usageText(five(79.4), NOW, 200)).toBe('')
  expect(usageText(undefined, NOW, 200)).toBe('')
})

// QM-USE-2: when a new reading redraws the pane
test('QM-USE-2: a change of the rounded percentage, the level or the reset time redraws', () => {
  expect(usageChanged(undefined, { percentUsed: 82, resetsAt: AT_3PM })).toBe(true)
  expect(usageChanged({ percentUsed: 82, resetsAt: AT_3PM }, undefined)).toBe(true)
  expect(usageChanged({ percentUsed: 82, resetsAt: AT_3PM }, { percentUsed: 83, resetsAt: AT_3PM })).toBe(true)
  expect(usageChanged({ percentUsed: 82, resetsAt: AT_3PM }, { percentUsed: 82, resetsAt: FRI_9AM })).toBe(true)
  expect(usageChanged({ percentUsed: 82 }, { percentUsed: 82, resetsAt: AT_3PM })).toBe(true)
})

test('QM-USE-2: the same reading, or a move that rounds the same, does not', () => {
  expect(usageChanged(undefined, undefined)).toBe(false)
  expect(usageChanged({ percentUsed: 82, resetsAt: AT_3PM }, { percentUsed: 82, resetsAt: AT_3PM })).toBe(false)
  expect(usageChanged({ percentUsed: 82.1, resetsAt: AT_3PM }, { percentUsed: 82.4, resetsAt: AT_3PM })).toBe(false)
})

