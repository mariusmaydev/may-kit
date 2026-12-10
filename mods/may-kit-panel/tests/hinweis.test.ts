import { expect, test } from 'claude-code/testing'

import {
  aktualisieren,
  antwortDerRunde,
  AUTO_MAX,
  autoAusfuehren,
  autoNeu,
  autoSchritte,
  eskaliert,
  offeneFrage,
  vonPerson,
  eingriff,
  compactAnweisung,
  compactAus,
  gehtWeiter,
  installerPruefen,
  kitFinden,
  kontextZeile,
  meldung,
  komprimieren,
  modellAus,
  nachBefehl,
  updateEntscheidung,
  updateFaellig,
  UPDATE_ABSTAND_MS,
  modellWechseln,
  modellRang,
  modusAus,
  modusBefehl,
  nachAntwort,
  releaseBefehl,
  reviewAus,
  schwerlastAusAus,
  schwerlastUmschalten,
  spracheAus,
  startetRelease,
  startetReview,
  umsetzBefehl,
  wahlNachAntwort,
  weiterBefehl,
  hinweisArt,
  protokollNeu,
  PROTOKOLL_MAX,
  reviewInfo,
  startetParallelReview,
  andereAgenten,
  hintergrundVorbei,
  reviewerFestlegen,
  nachParallelStart,
  pauseWert,
} from '../hooks/register'

const REVIEW = [
  'Done: E12.c on dev.',
  '```',
  'REVIEW RECOMMENDATION',
  '- Opus review recommended: Yes',
  '- Model / Effort: Opus / xhigh',
  '- Reasoning: Art. 18',
  '- Commits: 3f2a1b9 7c0d4e2',
  '```',
].join('\n')

// The markers before 2026-11-03 (German): answers from old transcripts and projects still use them.
const REVIEW_DE = [
  'Fertig: E12.c auf Dev.',
  '```',
  'REVIEW-EMPFEHLUNG',
  '- Opus-Review empfohlen: Ja',
  '- Modell / Effort: Opus / xhigh',
  '- Begründung: Art. 18',
  '- Commits: 3f2a1b9 7c0d4e2',
  '```',
].join('\n')

const COMPACT = [
  '**Compact now:** E12.c done, state in the plan.',
  '',
  '```',
  '/compact Continue e-mail: E12.d; basis docs/plans/x.md §G',
  '```',
].join('\n')

const COMPACT_DE = [
  '**Jetzt komprimieren:** E12.c fertig, Stand im Plan.',
  '',
  '```',
  '/compact Weiter E-Mail: E12.d; Grundlage docs/plans/x.md §G',
  '```',
].join('\n')

const ORDER_EN = 'Start review: commits 3f2a1b9 7c0d4e2, subagent Opus/xhigh. Findings per CLAUDE.md §5: fix Low/Medium in your files, test, commit; write Critical/High into the plan and escalate, on Opus decide yourself.'
const ORDER_DE = 'Review starten: Commits 3f2a1b9 7c0d4e2, Subagent Opus/xhigh. Befunde nach CLAUDE.md §5: Low/Medium in deinen Dateien beheben, testen, committen; Critical/High in den Plan schreiben und eskalieren, auf Opus selbst entscheiden.'

test('the panel speaks German only when the language setting says so', async () => {
  for (const wert of ['german', 'German', 'deutsch', 'de', 'de-DE']) expect(spracheAus(wert)).toBe('de')
  for (const wert of ['english', 'czech', 'french', '', undefined, null, 7]) expect(spracheAus(wert)).toBe('en')
})

test('the review order names exactly the commits, model and effort of the block, in the panel language', async () => {
  expect(reviewAus(REVIEW)).toBe(ORDER_EN)
  expect(reviewAus(REVIEW, 'de')).toBe(ORDER_DE)
  // the former German block is still read; the order goes out in the panel language
  expect(reviewAus(REVIEW_DE)).toBe(ORDER_EN)
  expect(reviewAus(REVIEW_DE, 'de')).toBe(ORDER_DE)
})

// 2026-11-08: the Stop hook model-line.mjs blocked the turn after the recommendation, the model
// added a lone model line, and the Review button read only that line ("no review").
test('a model line the Stop hook asked for does not hide the review of the same turn', async () => {
  const MODELLZEILE = '**Model:** Opus xhigh fits, because the design decisions were made during the implementation.'
  const ru = (role: 'user' | 'assistant', text: string, toolResults?: unknown[]) => ({ role, text, toolResults })
  const runde = [
    ru('user', 'Build the new area kind.'),
    ru('assistant', 'Reading the code first.'),
    ru('user', '', [{ tool_use_id: 't1', text: 'ok' }]),
    ru('assistant', REVIEW),
    ru('user', 'Stop hook feedback:\nmay-kit, CLAUDE.md §3: this turn changed files, but no answer of it carries the model line.'),
    ru('assistant', MODELLZEILE),
  ]
  expect(antwortDerRunde(runde)).toBe(REVIEW)
  expect(reviewAus(antwortDerRunde(runde))).toBe(ORDER_EN)
  // the hook's text alone marks it, should the engine word the feedback differently
  runde[4] = ru('user', 'may-kit, CLAUDE.md §3: this turn changed files, but no answer of it carries the model line.')
  expect(antwortDerRunde(runde)).toBe(REVIEW)
  // a review result table after a forced model line still counts as the review's report
  const bericht = '| Finding | Result |\n|---|---|\n| H1 | fixed |'
  expect(antwortDerRunde([ru('user', 'Start review'), ru('assistant', bericht), ru('assistant', MODELLZEILE)])).toBe(bericht)
})

test('a review of an earlier turn is not read again once the person asked something new', async () => {
  const runde = [ru2('user', 'Build it.'), ru2('assistant', REVIEW), ru2('user', 'And now the colours?'), ru2('assistant', 'The colours are done.')]
  expect(antwortDerRunde(runde)).toBe('The colours are done.')
  // a turn without any text falls back to the answer before it, as before
  expect(antwortDerRunde([ru2('user', 'Build it.'), ru2('assistant', 'Done.'), ru2('user', 'Go on.'), ru2('assistant', '')])).toBe('Done.')
  expect(antwortDerRunde([])).toBe('')
})
const ru2 = (role: 'user' | 'assistant', text: string) => ({ role, text })

test('a review without commits gives no order (it would review other sessions)', async () => {
  expect(reviewAus(REVIEW.replace(' 3f2a1b9 7c0d4e2', ''))).toBe(null)
  expect(reviewAus(REVIEW_DE.replace(' 3f2a1b9 7c0d4e2', ''))).toBe(null)
  expect(reviewAus('No review needed.')).toBe(null)
})

test('the order and /code-review both count as starting the review, in either language', async () => {
  expect(startetReview('Start review: commits 3f2a1b9, subagent Opus/high.')).toBe(true)
  expect(startetReview('Review starten: Commits 3f2a1b9, Subagent Opus/high.')).toBe(true)
  expect(startetReview('', 'code-review')).toBe(true)
  expect(startetReview('How was the review?')).toBe(false)
  expect(startetReview('Wie war das Review?')).toBe(false)
})

test('the compact command is the /compact line, inline mentions do not count', async () => {
  expect(compactAus(COMPACT)).toBe('/compact Continue e-mail: E12.d; basis docs/plans/x.md §G')
  expect(compactAus(COMPACT_DE)).toBe('/compact Weiter E-Mail: E12.d; Grundlage docs/plans/x.md §G')
  expect(compactAus('Use `/compact` later, when everything is done.')).toBe(null)
})

test('review first, even when the same answer offers /compact', async () => {
  const h = nachAntwort(null, `${REVIEW}\n\n${COMPACT}`)
  expect(h?.phase).toBe('review')
  expect(h?.compactBefehl).toBe('/compact Continue e-mail: E12.d; basis docs/plans/x.md §G')
})

test('after the review ran, a compact hint makes compact due with review ticked', async () => {
  const laeuft = { phase: 'review-laeuft' as const, reviewBefehl: '/code-review xhigh 3f2a1b9', compactBefehl: null, reviewErledigt: false }
  for (const hinweis of [COMPACT, COMPACT_DE]) {
    const h = nachAntwort(laeuft, hinweis)
    expect(h?.phase).toBe('compact')
    expect(h?.reviewErledigt).toBe(true)
  }
})

test('the result table of a running review ticks it off, even without a compact hint', async () => {
  const laeuft = { phase: 'review-laeuft' as const, reviewBefehl: 'Start review: commits 3f2a1b9', compactBefehl: null, reviewErledigt: false }
  for (const tabelle of ['| Finding | Result |\n|---|---|\n| 1 | fixed |', '| Befund | Ergebnis |\n|---|---|\n| 1 | behoben |']) {
    const h = nachAntwort(laeuft, tabelle)
    expect(h?.phase).toBe('compact')
    expect(h?.reviewErledigt).toBe(true)
  }
  // the same table without a running review changes nothing
  expect(nachAntwort(null, '| Finding | Result |')).toBe(null)
})

// 2026-11-03: the review ended without a result table (no such commit) and the spinner stayed.
test('a running review ends when no subagent works any more, even without a result table', async () => {
  const laeuft = { phase: 'review-laeuft' as const, reviewBefehl: 'Start review: commits 3f2a1b9', compactBefehl: null, reviewErledigt: false }
  const antwort = 'I did not start a review, because the commit does not exist.'
  // the reviewer still runs in the background: keep the spinner
  expect(nachAntwort(laeuft, 'The review is running.', true)).toEqual(laeuft)
  // nothing runs any more: the row goes neutral, no tick
  expect(nachAntwort(laeuft, antwort, false)).toBe(null)
})

test('a compact hint while the review is still open keeps review due', async () => {
  const offen = { phase: 'review' as const, reviewBefehl: '/code-review high 3f2a1b9', compactBefehl: null, reviewErledigt: false }
  expect(nachAntwort(offen, COMPACT)?.phase).toBe('review')
})

test('the compact button passes only the instructions after /compact', async () => {
  expect(compactAnweisung('/compact Continue e-mail: E12.d')).toBe('Continue e-mail: E12.d')
  expect(compactAnweisung('/compact ')).toBe(undefined)
  expect(compactAnweisung(null)).toBe(undefined)
})

test('an answer without a hint leaves the state as it was', async () => {
  expect(nachAntwort(null, 'All done.')).toBe(null)
})

// Review 2026-11-03 (H2, N1): the test engine has no SDK session, so the fallback is driven
// through a stand-in for `$` holding just what komprimieren calls.
function attrappe(fehler: string, runFehler?: string) {
  const befehle: unknown[] = []
  const toasts: string[] = []
  const $ = {
    session: { compact: () => Promise.reject(new Error(fehler)) },
    command: {
      run: (a: unknown) => (befehle.push(a), runFehler ? Promise.reject(new Error(runFehler)) : Promise.resolve({ text: '' })),
    },
    ui: { toast: (t: string) => void toasts.push(t) },
  }
  return { $: $ as unknown as Parameters<typeof komprimieren>[0], befehle, toasts }
}

test('a headless refusal runs /compact as a command, with the instructions', async () => {
  const a = attrappe('Compaction is not available in a headless (-p / SDK) session')
  await komprimieren(a.$, '/compact Continue with E12.d')
  expect(a.befehle).toEqual([{ command: 'compact', args: 'Continue with E12.d' }])
  expect(a.toasts).toEqual([])
})

test('any other error, even one naming the SDK, is reported, not retried', async () => {
  const a = attrappe('@anthropic-ai/sdk: 529 overloaded')
  await komprimieren(a.$, null)
  expect(a.befehle).toEqual([])
  expect(a.toasts).toEqual(['Not compacted: @anthropic-ai/sdk: 529 overloaded'])
  // the same report in the panel's German
  const de = attrappe('@anthropic-ai/sdk: 529 overloaded')
  await komprimieren(de.$, null, undefined, 'de')
  expect(de.toasts).toEqual(['Nicht komprimiert: @anthropic-ai/sdk: 529 overloaded'])
})

test('a refused /compact command is reported', async () => {
  const a = attrappe('not available in a headless (-p / SDK) session', 'unknown command')
  await komprimieren(a.$, null)
  expect(a.befehle).toEqual([{ command: 'compact', args: '' }])
  expect(a.toasts).toEqual(['Not compacted: unknown command'])
})

// 2026-11-10: after the button's compaction the person had to write "compacted" before work went on.
test('the compact button goes on by itself only right after a compact hint without a pending switch', async () => {
  expect(gehtWeiter(COMPACT, false)).toBe(true)
  expect(gehtWeiter(COMPACT_DE, false)).toBe(true)
  // no hint in the last answer: the person just compacts
  expect(gehtWeiter('All done.', false)).toBe(false)
  // a model switch is due: going on is the "Model + Effort" button's part
  expect(gehtWeiter(COMPACT, true)).toBe(false)
  expect(gehtWeiter(WEITER, false)).toBe(false)
})

test('after a compaction that ran the order to go on is sent; a skipped one sends nothing', async () => {
  const a = wechselAttrappe({ mitEffort: true })
  await komprimieren(a.$, '/compact Continue with E12.d', undefined, 'en', true)
  expect(a.schritte).toEqual([{ compact: { instructions: 'Continue with E12.d' } }, { submit: 'Compacted. Continue with the next section.' }])
  const de = wechselAttrappe({ mitEffort: true })
  await komprimieren(de.$, '/compact Weiter mit E12.d', undefined, 'de', true)
  expect(de.schritte.slice(-1)).toEqual([{ submit: 'Komprimiert. Weiter mit dem nächsten Abschnitt.' }])
  expect(weiterBefehl('de')).toBe('Komprimiert. Weiter mit dem nächsten Abschnitt.')
  // without the flag (no hint, or a switch pending) the button only compacts
  const ohne = wechselAttrappe({ mitEffort: true })
  await komprimieren(ohne.$, '/compact Continue with E12.d')
  expect(ohne.schritte).toEqual([{ compact: { instructions: 'Continue with E12.d' } }])
  const skip = wechselAttrappe({ mitEffort: true, compactSkip: 'nothing to compact' })
  await komprimieren(skip.$, '/compact Continue with E12.d', undefined, 'en', true)
  expect(skip.schritte).toHaveLength(1)
  expect(skip.toasts).toEqual(['Not compacted: nothing to compact'])
})

test('the mode file: only "fast" (or the former "schnell") is fast, anything else careful', async () => {
  expect(modusAus(`fast${String.fromCharCode(10)}`)).toBe('schnell')
  expect(modusAus('schnell')).toBe('schnell')
  expect(modusAus('careful')).toBe('sorgfaeltig')
  expect(modusAus('sorgfaeltig')).toBe('sorgfaeltig')
  expect(modusAus('Fast')).toBe('sorgfaeltig')
  expect(modusAus('Schnell')).toBe('sorgfaeltig')
})

// Projects' CLAUDE.md files name the German orders: with `language: german` they stay as they were.
test('the orders the panel sends follow the panel language; the German ones are unchanged', async () => {
  expect(modusBefehl('schnell')).toBe('Mode careful')
  expect(modusBefehl('sorgfaeltig')).toBe('Mode fast')
  expect(modusBefehl('schnell', 'de')).toBe('Modus sorgfältig')
  expect(modusBefehl('sorgfaeltig', 'de')).toBe('Modus schnell')
  expect(releaseBefehl()).toBe('Release to production')
  expect(releaseBefehl('de')).toBe('Release nach production')
})

const WEITER = [
  '**Next:** first `/compact`, then `/model` → Sonnet, Effort high. The plan is binding.',
  'Plan: `docs/plans/2026-11-03-x.md` · then Opus review',
  '',
  '```',
  '/compact Implement stage 4; basis docs/plans/2026-11-03-x.md §3',
  '```',
].join('\n')

const WEITER_DE = [
  '**Weiter:** erst `/compact`, dann `/model` → Sonnet, Effort high. Plan ist bindend.',
  'Plan: `docs/plans/2026-11-03-x.md` · danach Opus-Review',
  '',
  '```',
  '/compact Etappe 4 umsetzen; Grundlage docs/plans/2026-11-03-x.md §3',
  '```',
].join('\n')

test('a Next hint gives model, effort, its compaction and the plan', async () => {
  expect(modellAus(WEITER)).toEqual({
    modell: 'sonnet',
    effort: 'high',
    compactBefehl: '/compact Implement stage 4; basis docs/plans/2026-11-03-x.md §3',
    compactOffen: true,
    plan: 'docs/plans/2026-11-03-x.md',
    planung: false,
  })
  expect(modellAus('**Next:** `/model` → Opus, Effort xhigh. Cause unclear.')).toEqual({
    modell: 'opus',
    effort: 'xhigh',
    compactBefehl: null,
    compactOffen: false,
    plan: null,
    planung: false,
  })
})

// 2026-12-05: before the planning of a new task the hint switches (up, mostly) and says so in its own line.
const PLANUNG = '**Next:** `/model` → Opus, Effort xhigh. The architecture is still open.\nPhase: planning'

test('a Next hint before a planning says so; Fable is read as a model', async () => {
  expect(modellAus(PLANUNG)).toEqual({ modell: 'opus', effort: 'xhigh', compactBefehl: null, compactOffen: false, plan: null, planung: true })
  expect(modellAus('**Next:** `/model` → Opus, Effort xhigh. Open.\n  phase:  Planning')?.planung).toBe(true)
  // the word in running prose is no marker, nor a status line, nor a line before the hint
  expect(modellAus('**Next:** `/model` → Opus, Effort xhigh. Next phase: planning the rollout.')?.planung).toBe(false)
  expect(modellAus('**Next:** `/model` → Opus, Effort xhigh. Open.\nPhase: planning done')?.planung).toBe(false)
  expect(modellAus('Phase: planning\n\n**Next:** `/model` → Sonnet, Effort high. The plan stands.')?.planung).toBe(false)
  expect(modellAus('**Next:** `/model` → Fable, Effort high. Open.')?.modell).toBe('fable')
  const wahl = modellAus(PLANUNG)!
  expect(umsetzBefehl(wahl)).toBe('Plan the task (now Opus xhigh).')
  expect(umsetzBefehl(wahl, 'de')).toBe('Planen (jetzt Opus xhigh).')
  expect(umsetzBefehl({ ...wahl, modell: 'fable', effort: 'high' })).toBe('Plan the task (now Fable high).')
  // the same switch once to plan, once to implement: two different hints
  const umsetzend = { ...wahl, planung: false }
  expect(wahlNachAntwort(umsetzend, PLANUNG)).toEqual(wahl)
  expect(wahlNachAntwort(wahl, PLANUNG)).toBe(wahl)
  // a switch stored by 0.6.0 has no planung: the same hint read again keeps it (its compaction ran)
  const alt060 = { ...modellAus(WEITER)!, compactOffen: false } as Partial<typeof wahl>
  delete alt060.planung
  expect(wahlNachAntwort(alt060 as typeof wahl, WEITER)).toBe(alt060)
})

test('the former Weiter hint is read the same way', async () => {
  expect(modellAus(WEITER_DE)).toEqual({
    modell: 'sonnet',
    effort: 'high',
    compactBefehl: '/compact Etappe 4 umsetzen; Grundlage docs/plans/2026-11-03-x.md §3',
    compactOffen: true,
    plan: 'docs/plans/2026-11-03-x.md',
    planung: false,
  })
})

test('staying on the model, or a compact-only hint, is no switch', async () => {
  expect(modellAus('**Model:** Opus xhigh fits, because the cause is unclear.')).toBe(null)
  expect(modellAus('**Modell:** Opus xhigh passt, weil die Ursache unklar ist.')).toBe(null)
  expect(modellAus(COMPACT)).toBe(null)
})

// After the switch's compaction the same hint is read again: it must not compact a second time.
test('the same hint read again keeps the stored switch, a new hint replaces it', async () => {
  const erledigt = { ...modellAus(WEITER)!, compactOffen: false }
  expect(wahlNachAntwort(erledigt, WEITER)).toBe(erledigt)
  expect(wahlNachAntwort(erledigt, 'All clear.')).toBe(erledigt)
  expect(wahlNachAntwort(erledigt, '**Next:** `/model` → Opus, Effort xhigh.')?.modell).toBe('opus')
})

function wechselAttrappe(opts: { mitEffort: boolean; compactSkip?: string }) {
  const schritte: unknown[] = []
  const toasts: string[] = []
  const $ = {
    session: {
      compact: (a: unknown) => (schritte.push({ compact: a }), Promise.resolve(opts.compactSkip ? { skip: opts.compactSkip } : {})),
    },
    command: {
      run: (a: unknown) => (schritte.push(a), Promise.resolve({ text: '' })),
      list: () => Promise.resolve(opts.mitEffort ? [{ name: 'model' }, { name: 'effort' }] : [{ name: 'model' }]),
    },
    prompt: { submit: (a: { text: string }) => (schritte.push({ submit: a.text }), Promise.resolve({})) },
    state: { update: () => Promise.resolve(), read: () => Promise.resolve(null) },
    ui: { toast: (t: string) => void toasts.push(t) },
  }
  return { $: $ as unknown as Parameters<typeof modellWechseln>[0], schritte, toasts }
}

test('the switch compacts first, then sets model and effort, then sends the order', async () => {
  const a = wechselAttrappe({ mitEffort: true })
  const wahl = modellAus(WEITER)!
  await modellWechseln(a.$, wahl)
  expect(a.schritte).toEqual([
    { compact: { instructions: 'Implement stage 4; basis docs/plans/2026-11-03-x.md §3' } },
    { command: 'model', args: 'sonnet' },
    { command: 'effort', args: 'high' },
    { submit: umsetzBefehl(wahl) },
  ])
  expect(umsetzBefehl(wahl)).toBe('Implement per plan docs/plans/2026-11-03-x.md (now Sonnet high).')
  expect(umsetzBefehl(wahl, 'de')).toBe('Umsetzen nach Plan docs/plans/2026-11-03-x.md (jetzt Sonnet high).')
  expect(umsetzBefehl({ ...wahl, plan: null })).toBe('Implement (now Sonnet high).')
})

test('a skipped compaction stops the switch: nothing runs on the wrong model', async () => {
  const a = wechselAttrappe({ mitEffort: true, compactSkip: 'nothing to compact' })
  await modellWechseln(a.$, modellAus(WEITER)!)
  expect(a.schritte).toHaveLength(1)
  expect(a.toasts).toEqual(['Not compacted: nothing to compact'])
})

test('without an /effort command the effort is named, the switch goes on', async () => {
  const a = wechselAttrappe({ mitEffort: false })
  await modellWechseln(a.$, { ...modellAus(WEITER)!, compactOffen: false })
  expect(a.schritte).toEqual([{ command: 'model', args: 'sonnet' }, { submit: 'Implement per plan docs/plans/2026-11-03-x.md (now Sonnet high).' }])
  expect(a.toasts).toEqual(['Effort not set: high, please use /config'])
  // in German the order and the report are what the panel always sent
  const de = wechselAttrappe({ mitEffort: false })
  await modellWechseln(de.$, { ...modellAus(WEITER)!, compactOffen: false }, undefined, undefined, 'de')
  expect(de.schritte).toEqual([{ command: 'model', args: 'sonnet' }, { submit: 'Umsetzen nach Plan docs/plans/2026-11-03-x.md (jetzt Sonnet high).' }])
  expect(de.toasts).toEqual(['Effort nicht gesetzt: high bitte per /config'])
})

test('a typed or sent release order counts as a release start, in either language', async () => {
  expect(startetRelease('Release to production')).toBe(true)
  expect(startetRelease('Release nach production')).toBe(true)
  expect(startetRelease('When does the release to production come?')).toBe(false)
  expect(startetRelease('Wann kommt der Release nach production?')).toBe(false)
})

// The heavy-load button rewrites `.claude/sperren.local` (per machine, never tracked): only the
// "schwerlast" entry and an "aus" line change, other areas and lines stay.
test('the override file: reading whether the heavy-load lock is off', () => {
  expect(schwerlastAusAus('')).toBe(false)
  expect(schwerlastAusAus('ohne: pakete\n')).toBe(false)
  expect(schwerlastAusAus('ohne: schwerlast\n')).toBe(true)
  expect(schwerlastAusAus('ohne: pakete, schwerlast')).toBe(true)
  expect(schwerlastAusAus('aus\n')).toBe(true)
  expect(schwerlastAusAus('ohne: schwerlast-extra')).toBe(false)
})

test('the override file: the button switches only schwerlast', () => {
  expect(schwerlastUmschalten('')).toBe('ohne: schwerlast\n')
  expect(schwerlastUmschalten('ohne: schwerlast\n')).toBe('')
  expect(schwerlastUmschalten('ohne: pakete\n')).toBe('ohne: pakete, schwerlast\n')
  expect(schwerlastUmschalten('ohne: pakete, schwerlast\n')).toBe('ohne: pakete\n')
  expect(schwerlastUmschalten('# Haupt-PC\nohne: schwerlast\n')).toBe('# Haupt-PC\n')
  // "aus" switched every area off: the button ends that and keeps the listed areas as they were
  expect(schwerlastUmschalten('aus\n')).toBe('')
  expect(schwerlastUmschalten('aus\nohne: pakete\n')).toBe('ohne: pakete\n')
  // pressing twice returns to the start
  expect(schwerlastUmschalten(schwerlastUmschalten('ohne: pakete\n'))).toBe('ohne: pakete\n')
  expect(schwerlastUmschalten('ohne: pakete\r\n')).toBe('ohne: pakete, schwerlast\n')
})

// 2026-11-08: the line beside each prompt names model and effort, so Claude can tell "stays" from a switch.
test('the prompt line names the running model and effort, or only the rule', () => {
  const regel = 'A new task that needs planning (CLAUDE.md §1) and every turn that changes files start with the model choice (§3, for planning §2): pick by the criteria as if nothing ran, then compare — same model → **Model:** line and carry on; other model, either way → **Next:** (before planning with the line Phase: planning). The panel\'s order "… (now <model> <effort>)." has settled the choice for its phase. At a cut point end with **Compact now:** (§3a); a review recommendation or an open question does not block it.'
  expect(kontextZeile({ modell: 'claude-opus-5-5', effort: 'high' })).toBe(`may-kit: running Opus high. ${regel}`)
  expect(kontextZeile({ modell: 'sonnet', effort: null })).toBe(`may-kit: running Sonnet. ${regel}`)
  expect(kontextZeile(null)).toBe(`may-kit: ${regel}`)
})

test('/model and /effort update what the line names; other arguments change nothing', () => {
  const opusHigh = { modell: 'claude-opus-5-5', effort: 'high' }
  expect(nachBefehl(opusHigh, 'effort', 'xhigh')).toEqual({ modell: 'claude-opus-5-5', effort: 'xhigh' })
  expect(nachBefehl(opusHigh, 'effort', 'auto')).toEqual({ modell: 'claude-opus-5-5', effort: null })
  expect(nachBefehl(opusHigh, 'effort', '')).toBe(opusHigh)
  expect(nachBefehl(opusHigh, 'model', 'sonnet')).toEqual({ modell: 'sonnet', effort: 'high' })
  expect(nachBefehl(opusHigh, 'model', '')).toBe(opusHigh)
  expect(nachBefehl(null, 'model', 'Opus')).toEqual({ modell: 'opus', effort: null })
  expect(nachBefehl(null, 'effort', 'high')).toBe(null)
})

test('the daily check is due after a day, never before, and when the clock went back', () => {
  const jetzt = 1_800_000_000_000
  expect(updateFaellig(undefined, jetzt)).toBe(true)
  expect(updateFaellig({ at: 'gestern' }, jetzt)).toBe(true)
  expect(updateFaellig({ at: jetzt - 60 * 60 * 1000 }, jetzt)).toBe(false)
  expect(updateFaellig({ at: jetzt - UPDATE_ABSTAND_MS }, jetzt)).toBe(true)
  expect(updateFaellig({ at: jetzt + 2 * 60 * 60 * 1000 }, jetzt)).toBe(true)
})

test('only a clean main with nothing of its own ahead is pulled', () => {
  const lage = { branch: 'main', sauber: true, voraus: 0, zurueck: 2 }
  expect(updateEntscheidung(lage)).toBe('ziehen')
  expect(updateEntscheidung({ ...lage, zurueck: 0 })).toBe('aktuell')
  expect(updateEntscheidung({ ...lage, zurueck: 0, voraus: 3, sauber: false })).toBe('aktuell')
  expect(updateEntscheidung({ ...lage, branch: 'feature' })).toEqual({ grund: 'branch' })
  expect(updateEntscheidung({ ...lage, sauber: false })).toEqual({ grund: 'aenderungen' })
  expect(updateEntscheidung({ ...lage, voraus: 1 })).toEqual({ grund: 'voraus' })
})

test('an error toast shows git\'s fatal line or the message a PowerShell throw puts first', () => {
  expect(meldung('hint: Diverging branches can\'t be fast-forwarded\nfatal: Not possible to fast-forward, aborting.\n')).toBe(
    'fatal: Not possible to fast-forward, aborting.',
  )
  expect(meldung('Could not read settings.json\nIn C:\\kit\\install.ps1:70 Zeichen:5\n+ throw "x"\n    + FullyQualifiedErrorId : x\n')).toBe(
    'Could not read settings.json',
  )
  expect(meldung('')).toBe('')
})

type Antwort = { exitCode: number; stdout?: string; stderr?: string }
const JETZT = 1_800_000_000_000
const GIT: Record<string, Antwort> = {
  'git rev-parse --show-toplevel': { exitCode: 0, stdout: 'C:/kit\n' },
  'git ls-files': { exitCode: 0, stdout: 'install.ps1\nset-user-settings.cjs\n' },
  'git fetch': { exitCode: 0 },
  'git rev-list': { exitCode: 0, stdout: '0\t2\n' },
  'git rev-parse --abbrev-ref': { exitCode: 0, stdout: 'main\n' },
  'git status': { exitCode: 0, stdout: '' },
  'git log': { exitCode: 0, stdout: 'feat: neu\n' },
  'git merge': { exitCode: 0 },
  'git rev-parse HEAD:install.ps1': { exitCode: 0, stdout: 'aaa\r\nbbb\n' },
  'git ls-tree': { exitCode: 0, stdout: 'mods/may-kit-panel\n' },
  'powershell.exe': { exitCode: 0 },
}

/**
 * A `$` with store, clock, process and toast in memory. `fremd`: another session claims the key during
 * the pause; `wurf`: process.run rejects (a start failure or a timeout).
 */
function updateAttrappe(abweichend: Record<string, Antwort> = {}, opts: { store?: Record<string, unknown>; fremd?: boolean; wurf?: boolean; root?: string } = {}) {
  const antworten = { ...GIT, ...abweichend }
  const aufrufe: string[] = []
  const umgebung: unknown[] = []
  const toasts: string[] = []
  const speicher = new Map<string, unknown>(Object.entries(opts.store ?? {}))
  let letzterKey = ''
  const $ = {
    store: {
      get: (k: string) => Promise.resolve(speicher.get(k)),
      set: (k: string, v: unknown) => ((letzterKey = k), speicher.set(k, v), Promise.resolve()),
    },
    session: { id: () => Promise.resolve('s1') },
    clock: { sleep: () => (opts.fremd ? speicher.set(letzterKey, { von: 'andere' }) : undefined, Promise.resolve()) },
    plugin: { name: 'may-kit-panel', root: opts.root ?? 'C:\\kit\\mods\\may-kit-panel' },
    process: {
      run: (argv: readonly string[], init?: { env?: unknown }) => {
        if (opts.wurf) return Promise.reject(new Error('timed out'))
        // "-C <dir>" dropped and the installer path shortened, so the calls read as commands
        const teile: string[] = []
        for (let i = 0; i < argv.length; i++) {
          const a = argv[i] ?? ''
          if (a === '-C') i++
          else teile.push(a.endsWith('install.ps1') && a.includes('/') ? 'install.ps1' : a)
        }
        const zeile = teile.join(' ')
        aufrufe.push(zeile)
        umgebung.push(init?.env)
        const r = Object.entries(antworten)
          .sort(([a], [b]) => b.length - a.length)
          .find(([k]) => zeile.startsWith(k))?.[1] ?? { exitCode: 0 }
        return Promise.resolve({ exitCode: r.exitCode, stdout: r.stdout ?? '', stderr: r.stderr ?? '' })
      },
    },
    ui: { toast: (t: string) => void toasts.push(t) },
  }
  return { $: $ as unknown as Parameters<typeof aktualisieren>[0], aufrufe, umgebung, toasts, speicher }
}

test('the daily update fast-forwards a clean main without a second fetch and names what came in', async () => {
  const a = updateAttrappe()
  expect(await aktualisieren(a.$, 'C:/kit', 'en', JETZT, 0)).toBe('aktualisiert')
  expect(a.aufrufe.filter(z => z.startsWith('git fetch'))).toHaveLength(1)
  expect(a.aufrufe).toContain('git merge --ff-only --quiet @{u}')
  expect(a.aufrufe.some(z => z.startsWith('git pull'))).toBe(false)
  expect(a.toasts).toEqual(['may-kit updated (2 commits): feat: neu. New chats use it.'])
  expect((a.speicher.get('updateGeprueft') as { at: number }).at).toBe(JETZT)
  // git never asks for credentials in the background
  expect(a.umgebung[0]).toEqual({ GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' })
  // an hour later nothing is due: no process starts, no toast
  const b = updateAttrappe({}, { store: { updateGeprueft: { at: JETZT - 60 * 60 * 1000, von: 'x' } } })
  expect(await aktualisieren(b.$, 'C:/kit', 'en', JETZT, 0)).toBe('nicht-faellig')
  expect(b.aufrufe).toEqual([])
  expect(b.toasts).toEqual([])
})

test('local changes, another branch, own commits or a failed merge leave the clone alone with one toast', async () => {
  const fall = async (abweichend: Record<string, Antwort>, erwartet: string, toast: string) => {
    const a = updateAttrappe(abweichend)
    expect(await aktualisieren(a.$, 'C:/kit', 'en', JETZT, 0)).toBe(erwartet)
    expect(a.toasts).toEqual([toast])
    if (erwartet !== 'pull-fehler') expect(a.aufrufe.some(z => z.startsWith('git merge'))).toBe(false)
  }
  await fall({ 'git status': { exitCode: 0, stdout: ' M CLAUDE.md\n' } }, 'aenderungen', 'may-kit update waiting: local changes in the clone')
  await fall({ 'git rev-parse --abbrev-ref': { exitCode: 0, stdout: 'feature\n' } }, 'branch', 'may-kit update waiting: the clone is on feature, not on main')
  await fall({ 'git rev-list': { exitCode: 0, stdout: '1\t2\n' } }, 'voraus', 'may-kit update waiting: commits of its own in the clone, not pushed yet')
  await fall(
    { 'git merge': { exitCode: 128, stderr: 'hint: see git help\nfatal: Not possible to fast-forward, aborting.' } },
    'pull-fehler',
    'may-kit update waiting: git pull failed (fatal: Not possible to fast-forward, aborting.)',
  )
})

test('offline, no upstream, unreadable git output, a failing process or a parallel merge: silent', async () => {
  const still = async (abweichend: Record<string, Antwort>, erwartet: string, opts: { wurf?: boolean } = {}) => {
    const a = updateAttrappe(abweichend, opts)
    expect(await aktualisieren(a.$, 'C:/kit', 'en', JETZT, 0)).toBe(erwartet)
    expect(a.toasts).toEqual([])
    expect(a.aufrufe.some(z => z.startsWith('git merge')) && erwartet !== 'andere-session').toBe(false)
    return a
  }
  const offline = await still({ 'git fetch': { exitCode: 128, stderr: 'Could not resolve host' } }, 'offline')
  // the claim stands: the next try comes the next day, not with every turn
  expect((offline.speicher.get('updateGeprueft') as { at: number }).at).toBe(JETZT)
  await still({ 'git rev-list': { exitCode: 128, stderr: 'no upstream' } }, 'kein-upstream')
  await still({ 'git rev-list': { exitCode: 0, stdout: 'kaputt\n' } }, 'kein-upstream')
  await still({ 'git status': { exitCode: 128 } }, 'kein-upstream')
  await still({}, 'offline', { wurf: true })
  await still({ 'git merge': { exitCode: 128, stderr: "fatal: Unable to create 'C:/kit/.git/index.lock': File exists." } }, 'andere-session')
  const fremd = updateAttrappe({}, { fremd: true })
  expect(await aktualisieren(fremd.$, 'C:/kit', 'en', JETZT, 5)).toBe('andere-session')
  expect(fremd.aufrufe).toEqual([])
})

test('only the clone that holds the plugin under mods/ and tracks the installer is updated', async () => {
  expect(await kitFinden(updateAttrappe().$)).toBe('C:/kit')
  // a copy of the mod inside another repo (dotfiles): not ours
  expect(await kitFinden(updateAttrappe({}, { root: 'C:\\dotfiles\\claude\\may-kit-panel' }).$)).toBe(null)
  expect(await kitFinden(updateAttrappe({ 'git rev-parse --show-toplevel': { exitCode: 0, stdout: 'C:/dotfiles\n' } }).$)).toBe(null)
  expect(await kitFinden(updateAttrappe({ 'git ls-files': { exitCode: 1 } }).$)).toBe(null)
  expect(await kitFinden(updateAttrappe({ 'git rev-parse --show-toplevel': { exitCode: 128 } }).$)).toBe(null)
  expect(await kitFinden(updateAttrappe({}, { wurf: true }).$)).toBe(null)
})

test('the installer runs whenever its state differs from the last successful run, not only after a pull', async () => {
  // first check on a machine: nothing stored, the installer runs once and its state is kept
  const erst = updateAttrappe()
  expect(await installerPruefen(erst.$, 'C:/kit', 'en', JETZT, 0)).toBe('installiert')
  expect(erst.aufrufe).toContain('powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File install.ps1')
  const stand = erst.speicher.get('installiert') as { stand: string; ok: boolean }
  expect(stand).toEqual({ stand: 'aaa\nbbb\nmods/may-kit-panel', ok: true, at: JETZT })
  // the same state again: nothing runs
  const wieder = updateAttrappe({}, { store: { installiert: stand } })
  expect(await installerPruefen(wieder.$, 'C:/kit', 'en', JETZT, 0)).toBe('aktuell')
  expect(wieder.aufrufe.some(z => z.startsWith('powershell'))).toBe(false)
  // a pulled installer (by hand or by the panel) changes the blob: it runs again
  const neu = updateAttrappe({ 'git rev-parse HEAD:install.ps1': { exitCode: 0, stdout: 'ccc\nbbb\n' } }, { store: { installiert: stand } })
  expect(await installerPruefen(neu.$, 'C:/kit', 'en', JETZT, 0)).toBe('installiert')
})

test('a failed installer run is toasted and retried the next day, not at every start', async () => {
  const kaputt = updateAttrappe({ 'powershell.exe': { exitCode: 1, stderr: 'Could not read settings.json\n+ throw "x"\n' } })
  expect(await installerPruefen(kaputt.$, 'C:/kit', 'en', JETZT, 0)).toBe('installer-fehler')
  expect(kaputt.toasts).toEqual(['may-kit pulled, the installer reports: Could not read settings.json'])
  const versuch = kaputt.speicher.get('installiert') as Record<string, unknown>
  expect(versuch.ok).toBe(false)
  const gleichTag = updateAttrappe({ 'powershell.exe': { exitCode: 1 } }, { store: { installiert: versuch } })
  expect(await installerPruefen(gleichTag.$, 'C:/kit', 'en', JETZT + 60_000, 0)).toBe('aktuell')
  const naechsterTag = updateAttrappe({}, { store: { installiert: versuch } })
  expect(await installerPruefen(naechsterTag.$, 'C:/kit', 'en', JETZT + 25 * 60 * 60 * 1000, 0)).toBe('installiert')
  // elsewhere than Windows a toast asks for it, once per state
  const linux = updateAttrappe()
  expect(await installerPruefen(linux.$, '/home/u/may-kit', 'en', JETZT, 0)).toBe('selbst')
  expect(linux.toasts).toEqual(['may-kit changed: please run the installer yourself (INSTALL.md).'])
  expect(linux.aufrufe.some(z => z.startsWith('powershell'))).toBe(false)
})

// ---------- auto mode (2026-11-17) ----------
// The panel presses its own buttons after an answer. What it must never do: act on a hint kept from an
// earlier answer, pass over a question to the person or over what the person wrote meanwhile, run on in
// a loop, or carry on after a step failed.

const VORHER = { modell: 'claude-fable-5-2', effort: 'high' }
const COMPACT_BEFEHL = '/compact Continue e-mail: E12.d; basis docs/plans/x.md §G'
const lage = (antwort: string, mehr: Partial<Parameters<typeof autoSchritte>[0]> = {}) => {
  const alt = mehr.alt ?? null
  return { antwort, alt, neu: nachAntwort(alt, antwort), wahl: wahlNachAntwort(null, antwort), vorher: null, agentenLaufen: false, ...mehr }
}

// Review 2026-11-17 (P6): an Open point always stopped auto mode, a question followed by its options never did.
test('auto mode: an Open point that asks, or a question at the end, belongs to the person', () => {
  expect(offeneFrage('Shall I implement it this way?')).toBe(true)
  expect(offeneFrage('Done.\n**Open:** the push is blocked. Shall I push on your word?')).toBe(true)
  expect(offeneFrage('Fertig.\n**Offen:** Pushst du selbst, oder soll ich es tun?')).toBe(true)
  expect(offeneFrage('Done.\n**Open:**\n- Shall the old column go?\n- device test pending')).toBe(true)
  // an Open point that only notes what is pending hands over no decision (§3a: no blocker)
  expect(offeneFrage('Done.\n**Open:** device test on the iPhone pending.')).toBe(false)
  // the question stands before the hint: hint lines and code blocks are no prose
  expect(offeneFrage(`Shall I go on with stage 5?\n\n${COMPACT}`)).toBe(true)
  // a question, then its options or a closing sentence
  expect(offeneFrage('Which variant do you want?\n\n- A: fast\n- B: safe')).toBe(true)
  expect(offeneFrage('Which variant do you want?\n\n| Option | Consequence |\n|---|---|\n| A | fast |')).toBe(true)
  expect(offeneFrage('Proceed? (y/n)')).toBe(true)
  expect(offeneFrage('Shall I push? Until then nothing goes out.')).toBe(true)
  expect(offeneFrage(`${REVIEW}\n${COMPACT}`)).toBe(false)
  // Review 2026-11-19: where the question stands is no measure. Each of these was read as "no question"
  // while only the last two lines of prose counted, and auto mode compacted over it.
  const mitHinweis = (text: string) => `Stage 4 is committed.\n\n${text}\n\n${COMPACT}`
  expect(offeneFrage(mitHinweis('- **Open:** Soll die alte Spalte weg?'))).toBe(true)
  expect(offeneFrage(mitHinweis('**Open**: Soll die alte Spalte weg?\nBis dahin bleibt sie.\nDer Trigger schreibt sie weiter.'))).toBe(true)
  expect(offeneFrage(mitHinweis('Zwei Entscheidungen brauche ich von dir:\n1. Soll die alte Spalte weg?\n2. Soll der Trigger bleiben?'))).toBe(true)
  expect(offeneFrage(mitHinweis('Welche Variante willst du?\n\n| Option | Folge |\n|---|---|\n| A | schnell |\n| **B (empfohlen)** | sicher |\n\nIch empfehle B.\nA spart nur eine Migration.'))).toBe(true)
  expect(offeneFrage(mitHinweis('Soll ich die Migration auf Prod ausrollen?\nDev ist geprüft.\nDer Probelauf war sauber.'))).toBe(true)
  expect(offeneFrage(mitHinweis('**Frage:** Darf der Mieter die Nummer sehen?\n\n**Ursache:** Die Spalte ist öffentlich.\nSie steht im Portal-View.'))).toBe(true)
  expect(offeneFrage(mitHinweis('> Soll das so bleiben?'))).toBe(true)
  expect(offeneFrage(mitHinweis('Er schreibt: «Soll das so bleiben?» Das entscheidest du.'))).toBe(true)
  expect(offeneFrage(mitHinweis('| Punkt | Frage |\n|---|---|\n| Spalte | weg?|'))).toBe(true)
  // the price of reading wide: a question the answer puts to itself holds a step back as well
  expect(offeneFrage('Why did it fail?\n\nThe lock was never released.\n\nFixed and committed.\n\nThe tests are green.')).toBe(true)
  expect(offeneFrage(mitHinweis('**Open:** device test on the iPhone pending.'))).toBe(false)
  // code is no question: optional chaining, a ternary, a query string, the /compact command
  expect(offeneFrage('Fixed: `a?.b` no longer throws, `x ? y : z` stays.')).toBe(false)
  expect(offeneFrage('See https://example.com/a?b=1 for the log.')).toBe(false)
  expect(offeneFrage('Done.\n**Compact now:** stage done.\n```\n/compact next stage; open: push?\n```')).toBe(false)
})

test('auto mode: a Next hint is carried out, unless the answer asks the person something or a subagent works', () => {
  const plan = autoSchritte(lage(WEITER))
  expect(plan.wartet).toBe(null)
  expect(plan.schritte).toEqual([{ art: 'modell', wahl: modellAus(WEITER) }])
  expect(autoSchritte(lage(`Which of the two variants do you want?\n\n${WEITER}`))).toEqual({ schritte: [], wartet: 'frage' })
  expect(autoSchritte(lage(WEITER, { agentenLaufen: true }))).toEqual({ schritte: [], wartet: 'agenten' })
  // P8: the hint stood in a message before the turn's closing text, the question in that text
  expect(autoSchritte(lage(WEITER, { schluss: 'One thing first: shall the old table go?' }))).toEqual({ schritte: [], wartet: 'frage' })
  expect(autoSchritte(lage(WEITER, { schluss: 'The plan stands.' })).schritte).toHaveLength(1)
  // before a planning the same: one switch, which then sends the order to plan; a question holds it
  expect(autoSchritte(lage(PLANUNG))).toEqual({ schritte: [{ art: 'modell', wahl: modellAus(PLANUNG) }], wartet: null })
  expect(autoSchritte(lage(`Do you mean the web app or the panel?\n\n${PLANUNG}`))).toEqual({ schritte: [], wartet: 'frage' })
  expect(offeneFrage(PLANUNG)).toBe(false)
  // only the marker line is hidden from the question check: another "Phase:" line is prose
  expect(offeneFrage(`Phase: shall we split the migration?\n\n${PLANUNG}`)).toBe(true)
})

// Review 2026-11-17 (P4): every turn's end on the switched model went back up, the next answer down
// again, compacting each time. Since 2026-12-10 not even at a stage's end: review and compaction run on
// the model the session has; only an escalation goes back up.
test('auto mode: review and compaction stay on the session\'s model, a plain turn changes nothing', () => {
  const antwort = `${REVIEW}\n${COMPACT}`
  const plan = autoSchritte(lage(antwort, { vorher: VORHER }))
  expect(plan.schritte.map(s => s.art)).toEqual(['review'])
  expect(plan.schritte[0]).toMatchObject({ befehl: ORDER_EN })
  expect(autoSchritte(lage(COMPACT, { vorher: VORHER })).schritte.map(s => s.art)).toEqual(['compact'])
  // a question in between, a report on a run in the background, a plain result: the work stays where it is
  expect(autoSchritte(lage('Stage 4 is in.', { vorher: VORHER }))).toEqual({ schritte: [], wartet: null })
  expect(autoSchritte(lage('Which column did you mean?', { vorher: VORHER }))).toEqual({ schritte: [], wartet: null })
  expect(autoSchritte(lage('The tests run in the background.', { vorher: VORHER, agentenLaufen: true })).schritte).toEqual([])
  // a subagent of the turn still works: the review starts all the same
  expect(autoSchritte(lage(antwort, { vorher: VORHER, agentenLaufen: true })).schritte.map(s => s.art)).toEqual(['review'])
  expect(autoSchritte(lage('Stage 4 is in.')).schritte).toEqual([])
})

// 2026-12-05: a question no longer holds the compaction back, only the order to go on after it (§3a
// lets both stand together; the person had to press Compact by hand each time).
test('auto mode: a compact hint compacts and goes on; with a question it compacts and waits; a working subagent holds it back', () => {
  expect(autoSchritte(lage(COMPACT))).toEqual({ schritte: [{ art: 'compact', befehl: COMPACT_BEFEHL, weiter: true }], wartet: null })
  // an Open point that asks nothing does not block the compaction
  expect(autoSchritte(lage(`${COMPACT}\n\n**Open:** device test pending.`)).schritte.map(s => s.art)).toEqual(['compact'])
  expect(autoSchritte(lage(`**Open:** Shall I push?\n\n${COMPACT}`))).toEqual({ schritte: [{ art: 'compact', befehl: COMPACT_BEFEHL, weiter: false }], wartet: null })
  // no way back up at a compact hint, with or without the question
  expect(autoSchritte(lage(`**Open:** Shall I push?\n\n${COMPACT}`, { vorher: VORHER }))).toEqual({
    schritte: [{ art: 'compact', befehl: COMPACT_BEFEHL, weiter: false }],
    wartet: null,
  })
  // a Next hint with a question stays held: the plan approval is the person's
  expect(autoSchritte(lage(`Which of the two variants do you want?\n\n${WEITER}`)).wartet).toBe('frage')
  // P10: held back because a subagent works, and said so
  expect(autoSchritte(lage(COMPACT, { agentenLaufen: true }))).toEqual({ schritte: [], wartet: 'agenten' })
  expect(autoSchritte(lage(COMPACT, { agentenLaufen: true, vorher: VORHER }))).toEqual({ schritte: [], wartet: 'agenten' })
})

test('auto mode: the review result compacts with the hint that stood beside the recommendation', () => {
  const laeuft = { phase: 'review-laeuft' as const, reviewBefehl: ORDER_EN, compactBefehl: COMPACT_BEFEHL, reviewErledigt: false }
  const ergebnis = '| Finding | Result |\n|---|---|\n| lock renewed by 30 min | fixed |'
  expect(autoSchritte(lage(ergebnis, { alt: laeuft })).schritte).toEqual([{ art: 'compact', befehl: COMPACT_BEFEHL, weiter: true }])
  // without any compact command nothing is compacted on its own account
  expect(autoSchritte(lage(ergebnis, { alt: { ...laeuft, compactBefehl: null } })).schritte).toEqual([])
  // while the reviewer still works, an answer that quotes the recommendation starts no second review
  expect(autoSchritte(lage(REVIEW, { alt: laeuft, agentenLaufen: true })).schritte).toEqual([])
})

test('auto mode: a hint the row merely kept from an earlier answer is not carried out again', () => {
  const reviewDran = nachAntwort(null, REVIEW)
  expect(reviewDran?.phase).toBe('review')
  expect(autoSchritte(lage('A side question, answered.', { alt: reviewDran, vorher: VORHER })).schritte).toEqual([])
  const compactDran = nachAntwort(null, COMPACT)
  expect(compactDran?.phase).toBe('compact')
  expect(autoSchritte(lage('A side question, answered.', { alt: compactDran, vorher: VORHER })).schritte).toEqual([])
})

test('auto mode: an escalation goes back up with an order; on the stronger model it stays with the person', () => {
  const eskalation = 'OPUS ESCALATION RECOMMENDED\n- Problem: the plan assumes a column that does not exist'
  expect(eskaliert(eskalation)).toBe(true)
  // held back by a working subagent: said so, not passed over in silence
  expect(autoSchritte(lage(eskalation, { vorher: VORHER, agentenLaufen: true }))).toEqual({ schritte: [], wartet: 'agenten' })
  expect(autoSchritte(lage(eskalation, { agentenLaufen: true }))).toEqual({ schritte: [], wartet: null })
  expect(autoSchritte(lage(eskalation, { vorher: VORHER })).schritte.map(s => s.art)).toEqual(['zurueck', 'eskalation'])
  expect(autoSchritte(lage(eskalation)).schritte).toEqual([])
  // M1 (review 2026-12-10): a Next hint beside the escalation does not turn it into an order to implement
  const mitNext = `${eskalation}\n\n${WEITER}`
  expect(autoSchritte(lage(mitNext, { vorher: VORHER })).schritte.map(s => s.art)).toEqual(['zurueck', 'eskalation'])
  expect(autoSchritte(lage(mitNext)).schritte).toEqual([])
})

// What the chain runs on: the switch attrappe, with commands and compactions that can fail, a clock
// for the retry, and the writes to the plugin's state.
function autoAttrappe(opts: { modellFehler?: string; compactFehler?: string[]; vorher?: unknown } = {}) {
  const schritte: unknown[] = []
  const toasts: string[] = []
  const geschrieben: string[] = []
  const compactFehler = [...(opts.compactFehler ?? [])]
  const $ = {
    session: {
      compact: (a: unknown) => {
        schritte.push({ compact: a })
        const fehler = compactFehler.shift()
        return fehler ? Promise.reject(new Error(fehler)) : Promise.resolve({})
      },
    },
    command: {
      run: (a: { command: string }) => {
        schritte.push(a)
        return a.command === 'model' && opts.modellFehler ? Promise.reject(new Error(opts.modellFehler)) : Promise.resolve({ text: '' })
      },
      list: () => Promise.resolve([{ name: 'model' }, { name: 'effort' }]),
    },
    prompt: { submit: (a: { text: string }) => (schritte.push({ submit: a.text }), Promise.resolve({})) },
    state: {
      // read and update of 'claude-code' arrive here as get, and get then set
      get: (ref: { key: string }) => Promise.resolve({ value: ref.key === 'vorher' ? opts.vorher : undefined, version: 0 }),
      set: (ref: { key: string }, wert?: unknown) => {
        geschrieben.push(ref.key)
        if (ref.key === 'vorher') opts.vorher = wert
        return Promise.resolve({ isSet: true, version: 1 })
      },
      update: (ref: { key: string }) => (geschrieben.push(ref.key), Promise.resolve()),
      read: () => Promise.resolve(null),
    },
    clock: { sleep: (ms: number) => (schritte.push({ sleep: ms }), Promise.resolve()) },
    ui: { toast: (t: string) => void toasts.push(t) },
  }
  return { $: $ as unknown as Parameters<typeof modellWechseln>[0], schritte, toasts, geschrieben, vorher: () => opts.vorher ?? null }
}

test('auto mode: the steps run as their buttons do, in order', async () => {
  autoNeu()
  const a = wechselAttrappe({ mitEffort: true })
  // the review starts on the model the chat has, with no way back up (2026-12-10)
  await autoAusfuehren(a.$, autoSchritte(lage(`${REVIEW}\n${COMPACT}`, { vorher: VORHER })))
  expect(a.schritte).toEqual([{ submit: ORDER_EN }])
  expect(a.toasts).toEqual(['Auto: starting the review'])

  // an escalation goes back up first, then sends its order
  const e = wechselAttrappe({ mitEffort: true })
  await autoAusfuehren(e.$, autoSchritte(lage('OPUS ESCALATION RECOMMENDED\n- Problem: x', { vorher: VORHER })))
  expect(e.schritte.slice(0, 2)).toEqual([{ command: 'model', args: 'claude-fable-5-2' }, { command: 'effort', args: 'high' }])
  expect(e.schritte[2]).toHaveProperty('submit')
  expect(e.toasts[0]).toBe('Back to Fable high')

  const c = wechselAttrappe({ mitEffort: true })
  await autoAusfuehren(c.$, autoSchritte(lage(COMPACT)))
  expect(c.schritte).toEqual([{ compact: { instructions: 'Continue e-mail: E12.d; basis docs/plans/x.md §G' } }, { submit: weiterBefehl() }])

  const w = wechselAttrappe({ mitEffort: true })
  await autoAusfuehren(w.$, { schritte: [], wartet: 'frage' })
  await autoAusfuehren(w.$, { schritte: [], wartet: 'agenten' })
  expect(w.schritte).toEqual([])
  // a step held back for a subagent is not made up for later: the toast says what to do
  expect(w.toasts).toEqual(['Auto waits: the answer asks you a question', 'Auto skips this step: a subagent is still at work. The button stays, press it afterwards'])
})

// Review 2026-11-17 (P3): the way up failed, and review and compaction ran on the weaker model.
test('auto mode: when the way back up fails, nothing follows', async () => {
  autoNeu()
  const a = autoAttrappe({ modellFehler: 'unknown model' })
  await autoAusfuehren(a.$, autoSchritte(lage('OPUS ESCALATION RECOMMENDED\n- Problem: x', { vorher: VORHER })))
  expect(a.schritte).toEqual([{ command: 'model', args: 'claude-fable-5-2' }])
  expect(a.toasts).toEqual(['Not restored: unknown model'])
})

// Review 2026-11-17 (P1, P9): "Stop" typed into the turn was followed by the switch and the order;
// the chain could not be stopped and did not read "Auto off" between its steps.
test('auto mode: what the person wrote meanwhile, or Auto switched off, stops the chain before its next step', async () => {
  autoNeu()
  const vorDemStart = autoAttrappe()
  await autoAusfuehren(vorDemStart.$, autoSchritte(lage(WEITER)), 'en', async () => 'person')
  expect(vorDemStart.schritte).toEqual([])
  expect(vorDemStart.toasts).toEqual(['Auto stopped: you wrote yourself'])

  // during the switch's compaction: no /model, no order, and nothing saved to go back from
  autoNeu()
  const mitten = autoAttrappe()
  let gefragt = 0
  await autoAusfuehren(mitten.$, autoSchritte(lage(WEITER)), 'en', async () => (++gefragt > 1 ? 'aus' : null))
  expect(mitten.schritte).toEqual([{ compact: { instructions: 'Implement stage 4; basis docs/plans/2026-11-03-x.md §3' } }])
  expect(mitten.toasts.at(-1)).toBe('Auto stopped: switched off')
  expect(mitten.toasts.filter(t => t.startsWith('Auto stopped'))).toHaveLength(1)
  expect(mitten.geschrieben).not.toContain('vorher')

  // after /model and /effort, before the order
  autoNeu()
  const vorAuftrag = autoAttrappe()
  let n = 0
  await autoAusfuehren(vorAuftrag.$, autoSchritte(lage(WEITER)), 'en', async () => (++n > 2 ? 'person' : null))
  expect(vorAuftrag.schritte.map(s => (s as { command?: string }).command ?? Object.keys(s as object)[0])).toEqual(['compact', 'model', 'effort'])

  // during a stage's compaction: no order to go on
  autoNeu()
  const compact = autoAttrappe()
  let m = 0
  await autoAusfuehren(compact.$, autoSchritte(lage(COMPACT)), 'en', async () => (++m > 1 ? 'person' : null))
  expect(compact.schritte).toEqual([{ compact: { instructions: 'Continue e-mail: E12.d; basis docs/plans/x.md §G' } }])

  // nobody intervened: the whole switch, and the model from before is saved
  autoNeu()
  const frei = autoAttrappe()
  await autoAusfuehren(frei.$, autoSchritte(lage(WEITER)), 'en', async () => null)
  expect(frei.schritte.at(-1)).toEqual({ submit: umsetzBefehl(modellAus(WEITER)!) })
})

// Review 2026-11-17 (P2): the engine refuses a compaction while a turn runs; auto mode asks right after one.
test('auto mode: a compaction refused because a turn still runs is tried once more, a moment later', async () => {
  autoNeu()
  const a = autoAttrappe({ compactFehler: ['Cannot compact while a turn is running'] })
  await autoAusfuehren(a.$, autoSchritte(lage(COMPACT)))
  expect(a.schritte.map(s => Object.keys(s as object)[0])).toEqual(['compact', 'sleep', 'compact', 'submit'])
  // twice refused: said so, and no order to go on
  autoNeu()
  const b = autoAttrappe({ compactFehler: ['Cannot compact while a turn is running', 'Cannot compact while a turn is running'] })
  await autoAusfuehren(b.$, autoSchritte(lage(COMPACT)))
  expect(b.schritte.map(s => Object.keys(s as object)[0])).toEqual(['compact', 'sleep', 'compact'])
  expect(b.toasts.at(-1)).toBe('Not compacted: Cannot compact while a turn is running')
  // any other failure is not retried
  autoNeu()
  const c = autoAttrappe({ compactFehler: ['API error 529'] })
  await autoAusfuehren(c.$, autoSchritte(lage(COMPACT)))
  expect(c.schritte).toHaveLength(1)
})

test('auto mode: the same switch twice in a row pauses it; the person\'s prompt or a stage between resumes', async () => {
  autoNeu()
  const a = wechselAttrappe({ mitEffort: true })
  const plan = autoSchritte(lage(WEITER))
  await autoAusfuehren(a.$, plan)
  const einmal = a.schritte.length
  expect(einmal).toBeGreaterThan(0)
  await autoAusfuehren(a.$, plan)
  expect(a.schritte).toHaveLength(einmal)
  expect(a.toasts.at(-1)).toBe('Auto paused: the same model switch was recommended twice in a row')
  // a compaction between two switches: the next stage may name the same switch again
  await autoAusfuehren(a.$, autoSchritte(lage(COMPACT)))
  const vorDemZweiten = a.schritte.length
  await autoAusfuehren(a.$, plan)
  expect(a.schritte.length).toBe(vorDemZweiten + einmal)
  autoNeu()
  await autoAusfuehren(a.$, plan)
  expect(a.schritte.length).toBe(vorDemZweiten + 2 * einmal)
  // P4: the hint repeated with its /compact line worded anew is still the same switch
  const andersGesagt = WEITER.replace('/compact Implement stage 4;', '/compact Carry out stage 4;')
  expect(modellAus(andersGesagt)?.compactBefehl).not.toBe(modellAus(WEITER)?.compactBefehl)
  const vorher = a.schritte.length
  await autoAusfuehren(a.$, autoSchritte(lage(andersGesagt)))
  expect(a.schritte).toHaveLength(vorher)
  expect(a.toasts.at(-1)).toBe('Auto paused: the same model switch was recommended twice in a row')
})

test('auto mode: a review order is started once, a repeated recommendation is said and left', async () => {
  autoNeu()
  const a = wechselAttrappe({ mitEffort: true })
  const plan = autoSchritte(lage(REVIEW))
  await autoAusfuehren(a.$, plan)
  await autoAusfuehren(a.$, plan)
  expect(a.schritte).toEqual([{ submit: ORDER_EN }])
  expect(a.toasts.at(-1)).toBe('Auto: this review was already started')
})

test('auto mode: bounded by the orders sent since the person\'s last prompt', async () => {
  autoNeu()
  const a = wechselAttrappe({ mitEffort: true })
  const compact = autoSchritte(lage(COMPACT))
  for (let i = 0; i < AUTO_MAX; i++) await autoAusfuehren(a.$, compact)
  const voll = a.schritte.length
  await autoAusfuehren(a.$, compact)
  expect(a.schritte).toHaveLength(voll)
  expect(a.toasts.at(-1)).toBe(`Auto paused after ${AUTO_MAX} steps without you. Your next prompt resumes it.`)
  autoNeu()
  await autoAusfuehren(a.$, compact)
  expect(a.schritte.length).toBeGreaterThan(voll)
})

test('auto mode: only the person\'s own prompt starts the count over', () => {
  expect(vonPerson({})).toBe(true)
  expect(vonPerson({ origin: { kind: 'composer' } })).toBe(true)
  expect(vonPerson({ origin: { kind: 'sdk' } })).toBe(true)
  expect(vonPerson({ origin: { kind: 'plugin' } })).toBe(false)
  expect(vonPerson({ origin: { kind: 'task-notification' } })).toBe(false)
  expect(vonPerson({ isMeta: true })).toBe(false)
})

// Review 2026-11-19: /cost typed during a chain stopped it; a notification's turn between the turn's
// end and the chain was never read.
test('auto mode: who steps in on a chain: the person, another message, never the panel itself or a look', () => {
  expect(eingriff({ origin: { kind: 'composer' } })).toBe('person')
  expect(eingriff({ origin: { kind: 'slack-ping' } })).toBe('person')
  expect(eingriff({ origin: { kind: 'composer' }, command: { name: 'model' } })).toBe('person')
  expect(eingriff({ origin: { kind: 'composer' }, command: { name: 'compact' } })).toBe('person')
  expect(eingriff({ origin: { kind: 'composer' }, command: { name: 'code-review' } })).toBe('person')
  expect(eingriff({ origin: { kind: 'composer' }, command: { name: 'cost' } })).toBe(null)
  expect(eingriff({ origin: { kind: 'sdk' }, command: { name: 'context' } })).toBe(null)
  expect(eingriff({ isMeta: true, origin: { kind: 'task-notification' } })).toBe('andere')
  expect(eingriff({ origin: { kind: 'peer' } })).toBe('andere')
  expect(eingriff({ origin: { kind: 'plugin', name: 'another-mod' } })).toBe('andere')
  expect(eingriff({ origin: { kind: 'plugin', name: 'may-kit-panel' } })).toBe(null)
  expect(eingriff({ origin: { kind: 'plugin', name: 'may-kit-panel' }, command: { name: 'model' } })).toBe(null)
})

// 2026-12-05: with a question the compaction runs, but no order to go on follows; the toast says so.
test('auto mode: a compaction with a question sends no order to go on', async () => {
  autoNeu()
  const a = autoAttrappe()
  await autoAusfuehren(a.$, autoSchritte(lage(`**Open:** Shall I push?\n\n${COMPACT}`)), 'en', async () => null)
  expect(a.schritte).toEqual([{ compact: { instructions: 'Continue e-mail: E12.d; basis docs/plans/x.md §G' } }])
  expect(a.toasts).toEqual(['Auto: compacting, then the chat waits for your answer'])
})

// 2026-12-05: the pause stops a chain before anything that needs the network, but lets a switch that
// already compacted set /model and /effort, so the chat carries on on the right model afterwards.
test('auto mode: the pause holds the order, not the /model after a switch\'s compaction', async () => {
  autoNeu()
  const a = autoAttrappe()
  let gefragt = 0
  const pauseNachCompact = async (auftrag = true) => (++gefragt > 1 && auftrag ? ('pause' as const) : null)
  await autoAusfuehren(a.$, autoSchritte(lage(WEITER)), 'en', pauseNachCompact)
  expect(a.schritte.map(s => (s as { command?: string }).command ?? Object.keys(s as object)[0])).toEqual(['compact', 'model', 'effort'])
  expect(a.toasts.at(-1)).toBe('Auto stopped: pause')
  // before the first step: nothing at all
  autoNeu()
  const b = autoAttrappe()
  await autoAusfuehren(b.$, autoSchritte(lage(COMPACT)), 'en', async (auftrag = true) => (auftrag ? 'pause' : null))
  expect(b.schritte).toEqual([])
})

test('the protocol: the kind of hint, and at most the last entries', () => {
  expect(hinweisArt(`${REVIEW}\n${COMPACT}`)).toBe('review')
  expect(hinweisArt(COMPACT)).toBe('compact')
  expect(hinweisArt(WEITER)).toBe('next')
  expect(hinweisArt('OPUS ESCALATION RECOMMENDED\n- Problem: x')).toBe('eskalation')
  expect(hinweisArt('Stage 4 is in.')).toBe(null)
  const eintrag = (n: number) => ({ at: n, sitzung: 'abcd1234', art: 'compact' as const, grund: 'ok' as const, version: '0.6.0' })
  expect(protokollNeu(undefined, eintrag(1))).toEqual([eintrag(1)])
  expect(protokollNeu('kaputt', eintrag(1))).toEqual([eintrag(1)])
  let liste: unknown = []
  for (let i = 0; i < PROTOKOLL_MAX + 5; i++) liste = protokollNeu(liste, eintrag(i))
  expect((liste as unknown[]).length).toBe(PROTOKOLL_MAX)
  expect((liste as Array<{ at: number }>)[0]?.at).toBe(5)
})

test('the turn\'s own answer: without falling back to an earlier turn', () => {
  const vorher = [{ role: 'user', text: 'go' }, { role: 'assistant', text: COMPACT }, { role: 'user', text: 'and now?' }]
  expect(antwortDerRunde(vorher)).toBe(COMPACT)
  expect(antwortDerRunde(vorher, false)).toBe('')
  expect(antwortDerRunde([...vorher, { role: 'assistant', text: 'Done.' }], false)).toBe('Done.')
})

// Review 2026-11-19: /model failed after the model from before was saved; "back" then led to where the
// session already stood.
// 2026-12-05: Sonnet high → Opus xhigh for a planning leads back to the model from before the first
// switch. "↺" then has nothing to restore, and the next switch down saves Opus xhigh, not Opus high.
test('a switch back to the model from before forgets it; a further switch down keeps it', async () => {
  const opusHigh = { modell: 'claude-opus-5-5', effort: 'high' }
  const hoch = autoAttrappe({ vorher: opusHigh })
  await modellWechseln(hoch.$, modellAus(PLANUNG)!, undefined, { modell: 'sonnet', effort: 'high' })
  expect(hoch.schritte).toEqual([{ command: 'model', args: 'opus' }, { command: 'effort', args: 'xhigh' }, { submit: 'Plan the task (now Opus xhigh).' }])
  expect(hoch.vorher()).toBe(null)
  // up to Fable ranks as Opus: forgotten too
  const fable = autoAttrappe({ vorher: opusHigh })
  await modellWechseln(fable.$, { ...modellAus(PLANUNG)!, modell: 'fable' }, undefined, { modell: 'sonnet', effort: 'high' })
  expect(fable.vorher()).toBe(null)
  // Sonnet high → Sonnet medium: "back" still means Opus high
  const runter = autoAttrappe({ vorher: opusHigh })
  await modellWechseln(runter.$, { ...modellAus(WEITER)!, compactOffen: false, effort: 'medium' }, undefined, { modell: 'sonnet', effort: 'high' })
  expect(runter.vorher()).toEqual(opusHigh)
  expect(runter.geschrieben.filter(k => k === 'vorher')).toHaveLength(0)
  // the first switch saves what ran before, also when only the effort changes, and does not clear it again
  const erst = autoAttrappe()
  await modellWechseln(erst.$, modellAus(PLANUNG)!, undefined, opusHigh)
  expect(erst.vorher()).toEqual(opusHigh)
})

// Review ff09c6b: a first switch up saved the weaker model, and auto mode went "back up" to it, i.e. down,
// at every stage end that followed.
test('a first switch up saves nothing: there is no way back down', async () => {
  const a = autoAttrappe()
  await modellWechseln(a.$, modellAus(PLANUNG)!, undefined, { modell: 'claude-sonnet-5-5', effort: 'high' })
  expect(a.schritte.at(-1)).toEqual({ submit: 'Plan the task (now Opus xhigh).' })
  expect(a.vorher()).toBe(null)
  expect(a.geschrieben.filter(k => k === 'vorher')).toHaveLength(0)
  expect(modellRang('claude-opus-5-5')).toBeGreaterThan(modellRang('sonnet'))
  expect(modellRang('fable')).toBe(modellRang('opus'))
  expect(modellRang('sonnet')).toBeGreaterThan(modellRang('claude-haiku-5-5'))
})

test('a switch whose /model fails leaves nothing saved to go back to', async () => {
  const a = autoAttrappe({ modellFehler: 'unknown model' })
  await modellWechseln(a.$, { ...modellAus(WEITER)!, compactOffen: false }, undefined, VORHER)
  expect(a.schritte).toEqual([{ command: 'model', args: 'sonnet' }])
  expect(a.toasts).toEqual(['Model not switched: unknown model'])
  // saved, then taken back
  expect(a.geschrieben.filter(k => k === 'vorher')).toHaveLength(2)
  const gut = autoAttrappe()
  await modellWechseln(gut.$, { ...modellAus(WEITER)!, compactOffen: false }, undefined, VORHER)
  expect(gut.geschrieben.filter(k => k === 'vorher')).toHaveLength(1)
})

// 2026-12-09: "Parallel: Yes" in the block runs the review in the background while the next stage goes on.
const PARALLEL = REVIEW.replace('- Commits:', '- Parallel: Yes\n- Commits:')
const ORDER_PARALLEL_EN =
  'Start review (parallel): commits 3f2a1b9 7c0d4e2, subagent Opus/xhigh, in the background. Do not wait for it, end the turn with one line. When the result comes: findings per CLAUDE.md §5: fix Low/Medium in your files and commit them separately; write Critical/High into the plan and escalate, on Opus decide yourself.'
const ORDER_PARALLEL_DE =
  'Review starten (parallel): Commits 3f2a1b9 7c0d4e2, Subagent Opus/xhigh, im Hintergrund. Warte nicht darauf, beende die Runde mit einer Zeile. Kommt das Ergebnis: Befunde nach CLAUDE.md §5: Low/Medium in deinen Dateien beheben und getrennt committen; Critical/High in den Plan schreiben und eskalieren, auf Opus selbst entscheiden.'

test('parallel review: the field decides the order; without it, or with No, everything stays as in 0.7.0', () => {
  expect(reviewInfo(PARALLEL)).toEqual({ shas: ['3f2a1b9', '7c0d4e2'], modell: 'Opus', effort: 'xhigh', parallel: true })
  expect(reviewAus(PARALLEL)).toBe(ORDER_PARALLEL_EN)
  expect(reviewAus(PARALLEL, 'de')).toBe(ORDER_PARALLEL_DE)
  expect(reviewAus(REVIEW_DE.replace('- Commits:', '- Parallel: Ja\n- Commits:'), 'de')).toBe(ORDER_PARALLEL_DE)
  expect(reviewInfo(REVIEW)?.parallel).toBe(false)
  expect(reviewAus(REVIEW.replace('- Commits:', '- Parallel: No\n- Commits:'))).toBe(ORDER_EN)
  // the word in prose is no field
  expect(reviewAus(REVIEW.replace('- Reasoning: Art. 18', '- Reasoning: Parallel: Yes would not fit here'))).toBe(ORDER_EN)
  // the row: the flag only where the block says so, the old state object otherwise
  expect(nachAntwort(null, PARALLEL)).toEqual({ phase: 'review', reviewBefehl: ORDER_PARALLEL_EN, compactBefehl: null, reviewErledigt: false, parallel: true })
  expect(nachAntwort(null, REVIEW)).toEqual({ phase: 'review', reviewBefehl: ORDER_EN, compactBefehl: null, reviewErledigt: false })
  // both orders count as the review's start; only the one says background
  expect(startetReview(ORDER_PARALLEL_EN)).toBe(true)
  expect(startetReview(ORDER_PARALLEL_DE)).toBe(true)
  expect(startetParallelReview(ORDER_PARALLEL_EN)).toBe(true)
  expect(startetParallelReview(ORDER_PARALLEL_DE)).toBe(true)
  expect(startetParallelReview(ORDER_EN)).toBe(false)
})

test('parallel review: its start moves the row on to the compaction; its result later is no cut point', () => {
  const stand = nachAntwort(null, `${PARALLEL}\n${COMPACT}`)!
  expect(nachParallelStart(stand)).toEqual({ ...stand, phase: 'compact', reviewErledigt: false })
  expect(nachParallelStart({ ...stand, compactBefehl: null })).toBe(null)
  const tabelle = '| Finding | Result |\n|---|---|\n| M1 | fixed |'
  // the compaction is still due, or already ran: the table changes nothing
  expect(nachAntwort(nachParallelStart(stand), tabelle)).toEqual(nachParallelStart(stand))
  expect(nachAntwort(null, tabelle)).toBe(null)
  // only a compact hint of its own answer makes compact due
  expect(nachAntwort(null, `${tabelle}\n\n${COMPACT}`)?.phase).toBe('compact')
  // a turn of the next stage carries no hint: nothing to do
  expect(autoSchritte(lage(tabelle)).schritte).toEqual([])
})

test('parallel review in auto mode: review and compaction in one chain, on the session\'s model', () => {
  const antwort = `${PARALLEL}\n${COMPACT}`
  const plan = autoSchritte(lage(antwort))
  expect(plan.wartet).toBe(null)
  expect(plan.schritte.map(s => s.art)).toEqual(['review', 'compact'])
  expect(plan.schritte[1]).toEqual({ art: 'compact', befehl: COMPACT_BEFEHL, weiter: true })
  expect(autoSchritte(lage(antwort, { vorher: VORHER })).schritte.map(s => s.art)).toEqual(['review', 'compact'])
  // a question: compacted, but no order to go on
  expect(autoSchritte(lage(`**Open:** Shall I push?\n\n${antwort}`)).schritte[1]).toEqual({ art: 'compact', befehl: COMPACT_BEFEHL, weiter: false })
  // without a compact hint the review alone; without the field the compaction waits for the result, as before
  expect(autoSchritte(lage(PARALLEL)).schritte.map(s => s.art)).toEqual(['review'])
  expect(autoSchritte(lage(`${REVIEW}\n${COMPACT}`)).schritte.map(s => s.art)).toEqual(['review'])
})

test('parallel review: the reviewer is what its own turn started; any other agent still holds the chain', () => {
  // its own turn still runs: one new agent is taken for the reviewer, one that ran before never
  const start = { befehl: 'x', seit: 1, vorher: ['x1'] }
  expect(andereAgenten([], start)).toBe(false)
  expect(andereAgenten(['r1'], start)).toBe(false)
  expect(andereAgenten(['x1', 'r1'], start)).toBe(true)
  expect(andereAgenten(['r1', 'r2'], start)).toBe(true)
  // its turn ended: the agents it started are the reviewer (review 2026-12-09, M4)
  const fest = reviewerFestlegen(start, ['x1', 'r1'])
  expect(fest.reviewer).toEqual(['r1'])
  expect(reviewerFestlegen(fest, ['x1', 'r1', 'y'])).toBe(fest)
  expect(andereAgenten(['r1'], fest)).toBe(false)
  expect(andereAgenten(['r1', 'x1'], fest)).toBe(true)
  // the reviewer finished before its notification was read, another agent runs: that one holds
  expect(andereAgenten(['y'], fest)).toBe(true)
  expect(andereAgenten(['a'], null)).toBe(true)
  expect(andereAgenten([], null)).toBe(false)
  // over: its table, its reviewer gone, or none started
  expect(hintergrundVorbei('| Finding | Result |\n|---|---|', ['r1'], fest)).toBe(true)
  expect(hintergrundVorbei('Stage 5 goes on.', ['y'], fest)).toBe(true)
  expect(hintergrundVorbei('Stage 5 goes on.', ['r1', 'y'], fest)).toBe(false)
  expect(hintergrundVorbei('One line.', ['x1'], reviewerFestlegen(start, ['x1']))).toBe(true)
  expect(hintergrundVorbei('One line.', [], start)).toBe(true)
  // with the reviewer excepted a Next hint and the compaction go on, as without any agent
  expect(autoSchritte(lage(WEITER, { agentenLaufen: andereAgenten(['r1'], fest) })).schritte.map(s => s.art)).toEqual(['modell'])
  expect(autoSchritte(lage(COMPACT, { agentenLaufen: andereAgenten(['r1'], fest), vorher: VORHER })).schritte.map(s => s.art)).toEqual(['compact'])
  expect(autoSchritte(lage(COMPACT, { agentenLaufen: andereAgenten(['r1', 'y'], fest) })).wartet).toBe('agenten')
  // M2: another agent at work when the recommendation comes: the review starts, the compaction waits
  expect(autoSchritte(lage(`${PARALLEL}\n${COMPACT}`, { agentenLaufen: true }))).toEqual({
    schritte: [{ art: 'review', stand: nachAntwort(null, `${PARALLEL}\n${COMPACT}`), befehl: ORDER_PARALLEL_EN }],
    wartet: 'agenten',
  })
})

test('parallel review: the field counts inside the block only', () => {
  expect(reviewInfo(`Parallel: Yes, stage 5 could run beside it.\n\n${REVIEW.replace('- Commits:', '- Parallel: No\n- Commits:')}`)?.parallel).toBe(false)
  expect(reviewInfo(`${REVIEW}\n\n- Parallel: Yes`)?.parallel).toBe(false)
})

test('the pause switch: kind and account read from the store; a value of an older panel is a pause for the internet', () => {
  expect(pauseWert({ an: true, seit: 1 })).toEqual({ an: true, art: 'netz', konto: null, datei: null })
  expect(pauseWert({ an: true, seit: 1, art: 'konto', konto: ' c\n', datei: 'C:/u/.claude-accounts/current' })).toEqual({ an: true, art: 'konto', konto: 'c', datei: 'C:/u/.claude-accounts/current' })
  expect(pauseWert({ an: true, art: 'konto', konto: '  ' })).toEqual({ an: true, art: 'konto', konto: null, datei: null })
  expect(pauseWert({ an: 'yes', art: 'other' })).toEqual({ an: false, art: 'netz', konto: null, datei: null })
  expect(pauseWert(undefined)).toEqual({ an: false, art: 'netz', konto: null, datei: null })
})
