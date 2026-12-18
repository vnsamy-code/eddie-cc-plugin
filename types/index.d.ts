declare module 'claude-code' {
  interface PluginState {
    'eddie': {
      /** Index of the question being read, or -1 for the list. */
      selected: Shaped<number>
      /** Bumped after each turn so the pane re-reads the transcript. */
      tick: Shaped<number>
      /** The list's filter text; empty shows the recent window (QM-FLT-6, QM-WIN-2). */
      filter: Shaped<string>
      /** Whether the pane's keyboard highlight is on the filter field (QM-FLT-9). */
      inFilter: Shaped<boolean>
      /** The key of the element the pane's keyboard highlight is on, '' for none (QM-FLT-9, QM-NAV-6). */
      highlight: Shaped<string>
      /** The recent window's start: how many of the newest questions it skips, 0 at the latest (QM-WIN-17). */
      start: Shaped<number>
      /** Whether a draft is stashed in the mod's store while the pane holds the keyboard (QM-STASH-14). */
      stashed: Shaped<boolean>
      /** Whether the person has pressed Enter on a row in the split view (or come Back from the detail view) since the pane was opened or entered, so the split view shows answers (QM-SPLIT-14). */
      revealed: Shaped<boolean>
    }
  }
}

export type Pair = { question: string; answer: string }
