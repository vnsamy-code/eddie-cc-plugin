import { expect, test } from 'claude-code/testing'
import { filterAfterBack, filterMatches, filterPlaceholder, matchingIndexes } from '../hooks/register'

// The fuzzy filter (SPEC §3.6, QM-FLT-16..18)

const SCHEMA = 'Give me the Postgres schema for the ledger'

test('QM-FLT-17: on, a term whose letters appear in order, not adjacent, matches', () => {
  expect(filterMatches(SCHEMA, 'pgsch', true)).toBe(true)
})

test('QM-FLT-17: on, a term that is a plain substring still matches', () => {
  expect(filterMatches(SCHEMA, 'schema', true)).toBe(true)
})

test('QM-FLT-17: on, letters out of order do not match ("hcs" is not in "schema" in order)', () => {
  expect(filterMatches('schema', 'hcs', true)).toBe(false)
})

test('QM-FLT-17: on, a term whose letters are not all there does not match', () => {
  expect(filterMatches(SCHEMA, 'pgx', true)).toBe(false)
})

test('QM-FLT-17: on, the match is case-insensitive both ways', () => {
  expect(filterMatches(SCHEMA, 'PGSCH', true)).toBe(true)
  expect(filterMatches('GIVE ME THE POSTGRES SCHEMA', 'pgsch', true)).toBe(true)
})

test('QM-FLT-17: on, every whitespace-separated term must match, each on its own', () => {
  expect(filterMatches(SCHEMA, 'pg ldg', true)).toBe(true)
  expect(filterMatches(SCHEMA, 'pg zz', true)).toBe(false)
})

test('QM-FLT-17: on, terms are matched independently, so their order in the filter does not matter', () => {
  expect(filterMatches(SCHEMA, 'ldg pg', true)).toBe(true)
})

test('QM-FLT-17: on, terms split on any whitespace run, tabs and newlines included', () => {
  expect(filterMatches(SCHEMA, '  pg \t\n ldg  ', true)).toBe(true)
})

test('QM-FLT-17: on, an empty filter matches every question', () => {
  expect(filterMatches(SCHEMA, '', true)).toBe(true)
})

test('QM-FLT-17: on, a filter of only whitespace has no terms and matches every question', () => {
  expect(filterMatches(SCHEMA, '   ', true)).toBe(true)
})

test('QM-FLT-17: on, a term is matched against the preview, whitespace collapsed', () => {
  expect(filterMatches('Postgres\n\n   schema', 'sch', true)).toBe(true)
  expect(filterMatches('a\n\n  b', 'a b', true)).toBe(true)
})

test('QM-FLT-2, QM-FLT-16: off, letters in order but not adjacent do not match', () => {
  expect(filterMatches(SCHEMA, 'pgsch', false)).toBe(false)
})

test('QM-FLT-2, QM-FLT-16: off, the substring match is unchanged: any case, whitespace collapsed', () => {
  expect(filterMatches(SCHEMA, 'POSTGRES SCHEMA', false)).toBe(true)
  expect(filterMatches('Postgres\n  schema', 'postgres schema', false)).toBe(true)
})

test('QM-FLT-2, QM-FLT-16: off, the filter is one string, not terms: words in another order do not match', () => {
  expect(filterMatches(SCHEMA, 'schema postgres', false)).toBe(false)
})

test('QM-FLT-2, QM-FLT-16: off, an empty filter matches every question', () => {
  expect(filterMatches(SCHEMA, '', false)).toBe(true)
})

const QUESTIONS = ['Give me the Postgres schema', 'Why is the build slow?', 'Show the Postgres schema again']

test('QM-FLT-18: on, the matches are unranked, in conversation order with their indexes among all questions (the list then shows them newest first)', () => {
  expect(matchingIndexes(QUESTIONS, 'pgsch', true)).toEqual([0, 2])
})

test('QM-FLT-18: on, a closer match later in the session does not move ahead of an earlier one', () => {
  expect(matchingIndexes(['p-o-s-t-g-r-e-s s-c-h', 'pgsch'], 'pgsch', true)).toEqual([0, 1])
})

test('QM-FLT-17: on, a filter matching nothing gives no rows', () => {
  expect(matchingIndexes(QUESTIONS, 'zqx', true)).toEqual([])
})

test('QM-FLT-16: matchingIndexes keeps the substring match when the mode is not given', () => {
  expect(matchingIndexes(QUESTIONS, 'pgsch')).toEqual([])
  expect(matchingIndexes(QUESTIONS, 'schema')).toEqual([0, 2])
})

test('QM-FLT-12, QM-FLT-18: on, Back keeps a filter the open question matches fuzzily', () => {
  expect(filterAfterBack('pgsch', QUESTIONS, 2, true)).toBe('pgsch')
})

test('QM-FLT-12, QM-FLT-18: on, Back clears a filter the open question does not match', () => {
  expect(filterAfterBack('pgsch', QUESTIONS, 1, true)).toBe('')
})

test('QM-FLT-12, QM-FLT-16: off, Back clears a filter that matches only fuzzily', () => {
  expect(filterAfterBack('pgsch', QUESTIONS, 2, false)).toBe('')
})

test('QM-FLT-1, QM-FLT-16: the placeholder reads "fuzzy filter" while the setting is on', () => {
  expect(filterPlaceholder(true)).toBe('fuzzy filter')
})

test('QM-FLT-1, QM-FLT-16: the placeholder reads "filter" while the setting is off', () => {
  expect(filterPlaceholder(false)).toBe('filter')
})
