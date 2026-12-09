/**
 * The two buttons above the prompt: review first, then compact (CLAUDE.md §3a/§5).
 * `review` — a review was recommended; `review-laeuft` — the review order was sent;
 * `compact` — the last answer asks to compact (or the review reported its findings).
 */
export type Hinweis = {
  phase: 'review' | 'review-laeuft' | 'compact'
  reviewBefehl: string | null
  compactBefehl: string | null
  reviewErledigt: boolean
  /** The recommendation says "Parallel: Yes" (since 2026-12-09): its review runs in the background, the next stage goes on. Absent: no. */
  parallel?: boolean
}

/**
 * A review started with "Parallel: Yes": the order sent and when, the subagents of the main loop that ran
 * before it, and, once the review's own turn has ended, the ones it started (the reviewer).
 */
export type ReviewHintergrund = { befehl: string; seit: number; vorher?: string[]; reviewer?: string[] }

/**
 * A model switch the last "**Next:**" hint recommends (CLAUDE.md §3; the former "**Weiter:**" counts
 * too): which model and effort, whether a /compact comes first and is still to run, and the plan
 * file the hint names.
 */
export type Modellwahl = {
  modell: 'opus' | 'sonnet' | 'fable'
  effort: 'low' | 'medium' | 'high' | 'xhigh'
  compactBefehl: string | null
  compactOffen: boolean
  plan: string | null
  /** The switch comes before a planning (line `Phase: planning`): the order then says to plan, not to implement. */
  planung: boolean
}

/** The model and effort the session ran on before the first switch: what the "↺" button restores. */
export type Vorher = { modell: string; effort: string | null }

/** The panel's language: German when the `language` setting says so, English otherwise. */
export type Sprache = 'de' | 'en'

declare module 'claude-code' {
  interface PluginState {
    'may-kit-panel': {
      hinweis: Shaped<Hinweis | null>
      /** A review running in the background (since 2026-12-09), beside the row's phase; null when none runs. */
      reviewHintergrund: ReviewHintergrund | null
      /** The recommended model switch, until it ran or the person sent the next prompt. */
      modellwahl: Modellwahl | null
      /** Set by the first switch, cleared by the reset button. */
      vorher: Vorher | null
      /** True while a compaction runs: the row shows a spinner instead of the button. */
      komprimiert: boolean
      /** The repo's working mode from `.claude/working-mode` (or `.claude/arbeitsmodus`); null where the repo has none. */
      modus: 'schnell' | 'sorgfaeltig' | null
      /** Whether the repo has `scripts/merge.ps1`: only then the row shows the Live button. */
      hatRelease: boolean
      /** Whether the repo has the session-lock hook `.claude/hooks/sperren.mjs`: only then the row shows the heavy-load button. */
      hatSperren: boolean
      /** True while this machine's `.claude/sperren.local` switches the heavy-load lock ("schwerlast") off. */
      schwerlastAus: boolean
      /** True while a release the Live button (or a typed order) started still runs. */
      releaseLaeuft: boolean
      /** Whether the "?" button has the explanations open beneath the row. */
      hilfe: boolean
      /** The language of the panel's texts and orders, from the `language` setting; "en" until read. */
      sprache: Sprache
      /** Auto mode for this chat (since 2026-12-05 per chat, kept with the conversation). */
      auto: boolean
      /**
       * The pause: the row's copy of the store's switch, which holds for every chat on this machine. False,
       * or its kind since 2026-12-09: "netz" (the internet may go), "konto" (an account switch).
       */
      pause: false | 'netz' | 'konto'
    }
  }
}
