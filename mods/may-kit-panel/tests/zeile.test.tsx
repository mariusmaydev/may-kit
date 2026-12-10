import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

// Draws the button row on every surface. Guards against a render hook that
// throws (2026-11-03: a local variable `h` shadowed the JSX factory).
const BAND = {
  plugin: 'may-kit-panel',
  component: 'AbovePrompt',
  requestId: 'above-prompt',
  props: { hasSurvey: false, isWorking: false, maxRows: 3, bodyColumns: 80, scroll: { offset: 0, bodyRows: 3 } },
} as const

const ORDER = 'Start review: commits 3f2a1b9, subagent Opus/high. Findings per CLAUDE.md §5: fix Low/Medium in your files, test, commit; write Critical/High into the plan and escalate, on Opus decide yourself.'

// Without a `language` setting the panel speaks English.
test('the row shows Model + Effort, Review and Compact, on every surface', async ($, on) => {
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect((await ui.find({ key: 'modell' }))?.props.label).toBe('Model + Effort')
    expect((await ui.find({ key: 'review' }))?.props.label).toBe('Review')
    expect((await ui.find({ key: 'compact' }))?.props.label).toBe('Compact')
    await ui.unmount()
  }
})

// Review finding 2026-11-03: a press while a turn ran queued the order and two presses sent it twice.
test('a press while Claude works sends nothing; once idle, one press sends the order and shows the spinner', async ($, on) => {
  const gesendet: string[] = []
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', (_, e) => {
    gesendet.push(e.text)
    return { text: e.text }
  })
  const toasts: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push(JSON.stringify(e))
    return { value: undefined } as never
  })
  // The plugin's state, held beneath it in memory, seeded with a recommended review.
  const mem = new Map<string, { value: unknown; version: number }>([
    // stored under the atom's shape tag, as the mod writes it
    ['hinweis', { value: { shape: 'hinweis-3', value: { phase: 'review', reviewBefehl: ORDER, compactBefehl: null, reviewErledigt: false } }, version: 1 }],
    ['komprimiert', { value: false, version: 1 }],
  ])
  // A seeded key answers until the mod first writes it; from then on the test host's memory does.
  on('state.get', (_, e, next) => (mem.has(e.key) ? ({ value: mem.get(e.key) } as never) : next(e)))
  on('state.set', (_, e, next) => {
    mem.delete(e.key)
    return next(e)
  })
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })

  const busy = await $.ui.mount({ ...BAND, surface: 'vscode', props: { ...BAND.props, isWorking: true } })
  expect((await busy.find({ key: 'review' }))?.props.variant).toBe('primary')
  await busy.press({ key: 'review' })
  expect(gesendet).toEqual([])
  expect(toasts.join()).toContain('Claude is still working')
  await busy.unmount()

  const idle = await $.ui.mount({ ...BAND, surface: 'vscode' })
  await idle.press({ key: 'review' })
  expect(gesendet).toEqual([ORDER])
  await idle.unmount()

  // Drawn afresh (the seeded read did not subscribe): the spinner stands in for the button.
  const danach = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect((await danach.find({ key: 'review' }))?.props.label).toBe('Review running')
  // 2026-11-03 the indicator hung after a reload; a press on it ticks the review off by hand.
  await danach.press({ key: 'review' })
  await danach.unmount()
  const abgehakt = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect((await abgehakt.find({ key: 'review' }))?.props.label).toBe('✓ Review')
  expect((await abgehakt.find({ key: 'compact' }))?.props.variant).toBe('primary')
  await abgehakt.unmount()
})

// Review 2026-11-03 (M1/M2): two quick presses, before the row redraws, start one action only.
test('two quick presses on Review send the order once', async ($, on) => {
  const gesendet: string[] = []
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', (_, e) => {
    gesendet.push(e.text)
    return { text: e.text }
  })
  on('ui.toast', () => ({ value: undefined }) as never)
  const mem = new Map<string, { value: unknown; version: number }>([
    ['hinweis', { value: { shape: 'hinweis-3', value: { phase: 'review', reviewBefehl: ORDER, compactBefehl: null, reviewErledigt: false } }, version: 1 }],
  ])
  on('state.get', (_, e, next) => (mem.has(e.key) ? ({ value: mem.get(e.key) } as never) : next(e)))
  on('state.set', (_, e, next) => {
    mem.delete(e.key)
    return next(e)
  })
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })

  const ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  await Promise.all([ui.press({ key: 'review' }), ui.press({ key: 'review' })])
  expect(gesendet).toEqual([ORDER])
  await ui.unmount()
})

// Review 2026-11-03 (M1): two quick presses on Compact compact once.
test('two quick presses on Compact compact once', async ($, on) => {
  let verdichtet = 0
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.compact', (_, e, next) => {
    verdichtet++
    return next(e)
  })
  const toasts: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push(JSON.stringify(e))
    return { value: undefined } as never
  })
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })

  const ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  await Promise.all([ui.press({ key: 'compact' }), ui.press({ key: 'compact' })])
  expect(verdichtet).toBe(1)
  // the lock turned the second press away, not a redraw onto the spinner
  expect(toasts.join()).toContain('Already compacting')
  await ui.unmount()
})

// 2026-11-03: a review that is only due must not block Compact; the person may skip it.
test('Compact compacts even while a review is due', async ($, on) => {
  let verdichtet = 0
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.compact', (_, e, next) => {
    verdichtet++
    return next(e)
  })
  on('ui.toast', () => ({ value: undefined }) as never)
  const mem = new Map<string, { value: unknown; version: number }>([
    ['hinweis', { value: { shape: 'hinweis-3', value: { phase: 'review', reviewBefehl: ORDER, compactBefehl: null, reviewErledigt: false } }, version: 1 }],
  ])
  on('state.get', (_, e, next) => (mem.has(e.key) ? ({ value: mem.get(e.key) } as never) : next(e)))
  on('state.set', (_, e, next) => {
    mem.delete(e.key)
    return next(e)
  })
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })

  const ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect((await ui.find({ key: 'review' }))?.props.variant).toBe('primary')
  await ui.press({ key: 'compact' })
  expect(verdichtet).toBe(1)
  await ui.unmount()
})

// Review 2026-11-03 (80f9314, M3): a double click's second press that lands on the spinner after
// the redraw does not tick the review off while the order is still being handed over.
test('a second press on the spinner right after the start keeps the review running', async ($, on) => {
  let freigeben = () => {}
  const tor = new Promise<void>(r => (freigeben = r))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', async (_, e) => {
    await tor
    return { text: e.text }
  })
  on('ui.toast', () => ({ value: undefined }) as never)
  const mem = new Map<string, { value: unknown; version: number }>([
    ['hinweis', { value: { shape: 'hinweis-3', value: { phase: 'review', reviewBefehl: ORDER, compactBefehl: null, reviewErledigt: false } }, version: 1 }],
  ])
  on('state.get', (_, e, next) => (mem.has(e.key) ? ({ value: mem.get(e.key) } as never) : next(e)))
  on('state.set', (_, e, next) => {
    mem.delete(e.key)
    return next(e)
  })
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })

  const vorher = await $.ui.mount({ ...BAND, surface: 'vscode' })
  const erster = vorher.press({ key: 'review' }) // held at the gate: the order is still handing over
  await new Promise(r => setTimeout(r, 20))
  // drawn afresh as a second instance, as a redraw would (the first one is still pressed)
  const spinner = await $.ui.mount({ ...BAND, requestId: 'above-prompt-2', surface: 'vscode' })
  expect((await spinner.find({ key: 'review' }))?.props.label).toBe('Review running')
  await spinner.press({ key: 'review' })
  await spinner.unmount()
  const danach = await $.ui.mount({ ...BAND, requestId: 'above-prompt-3', surface: 'vscode' })
  expect((await danach.find({ key: 'review' }))?.props.label).toBe('Review running')
  await danach.unmount()
  freigeben()
  await erster
  await vorher.unmount()
})

// 2026-11-03: Live sends the release order, the lightning switches the repo's mode.
test('Live sends the release order; the lightning shows the mode and switches it', async ($, on) => {
  const gesendet: string[] = []
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', (_, e) => {
    gesendet.push(e.text)
    return { text: e.text }
  })
  on('ui.toast', () => ({ value: undefined }) as never)
  // The repo as the mod reads it: careful mode, release script present. The engine hands the
  // hooks the path resolved against the working directory.
  const pfad = (p: string) => p.split(String.fromCharCode(92)).join('/')
  on('fs.read', (_, e, next) => (pfad(e.path).endsWith('/.claude/working-mode') ? ({ value: 'careful' } as never) : next(e)))
  on('fs.exists', (_, e, next) => (pfad(e.path).endsWith('/scripts/merge.ps1') ? ({ value: true } as never) : next(e)))
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })

  await new Promise(r => setTimeout(r, 20)) // session.start reads the repo without holding the start
  const ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  // only the emoji; careful mode draws it dim, not highlighted
  const blitz = await ui.find({ key: 'blitz' })
  expect(blitz?.props.label).toBe('⚡')
  expect(blitz?.props.variant).toBe('secondary')
  await ui.press({ key: 'blitz' })
  await ui.press({ key: 'live' })
  expect(gesendet).toEqual(['Mode fast', 'Release to production'])
  await ui.unmount()
})

// `language: german` switches the labels and the orders: those stay character-identical to the
// ones the projects' CLAUDE.md files name, and the former `.claude/arbeitsmodus` is still read.
test('with language german the row and the orders are German', async ($, on) => {
  const gesendet: string[] = []
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', (_, e) => {
    gesendet.push(e.text)
    return { text: e.text }
  })
  on('ui.toast', () => ({ value: undefined }) as never)
  // a read of one key is the read of the merged object, projected; nothing sits beneath the
  // test's hooks, so the hook answers the settings object itself
  on('settings.read', () => ({ value: { language: 'german' } }) as never)
  const pfad = (p: string) => p.split(String.fromCharCode(92)).join('/')
  on('fs.read', (_, e, next) => (pfad(e.path).endsWith('/.claude/arbeitsmodus') ? ({ value: 'sorgfaeltig' } as never) : next(e)))
  on('fs.exists', (_, e, next) => (pfad(e.path).endsWith('/scripts/merge.ps1') ? ({ value: true } as never) : next(e)))
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })

  await new Promise(r => setTimeout(r, 20))
  const ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect((await ui.find({ key: 'modell' }))?.props.label).toBe('Modell + Effort')
  expect((await ui.find({ key: 'compact' }))?.props.label).toBe('Komprimieren')
  await ui.press({ key: 'blitz' })
  await ui.press({ key: 'live' })
  expect(gesendet).toEqual(['Modus schnell', 'Release nach production'])
  await ui.unmount()
})

// 2026-11-03: the switch saves the model from before it; "↺" restores that one, the first switch's.
test('a switch saves the model before it, and the reset button restores it', async ($, on) => {
  const befehle: string[] = []
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('ui.toast', () => ({ value: undefined }) as never)
  on('command.list', () => ({ value: [{ name: 'model' }, { name: 'effort' }] }) as never)
  on('command.run', (_, e) => (befehle.push(`/${e.command} ${e.args}`), { text: '' }))
  // what the session runs on: Opus first, Sonnet after the first switch (the test host has no
  // settings and no requests, so the effort stays unknown here)
  let modell = 'claude-opus-5-5'
  on('session.model', () => ({ value: modell }) as never)
  const wahl = { modell: 'sonnet', effort: 'high', compactBefehl: null, compactOffen: false, plan: null, planung: false }
  const mem = new Map<string, { value: unknown; version: number }>([['modellwahl', { value: wahl, version: 1 }]])
  on('state.get', (_, e, next) => (mem.has(e.key) ? ({ value: mem.get(e.key) } as never) : next(e)))
  on('state.set', (_, e, next) => {
    mem.delete(e.key)
    return next(e)
  })
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })

  const vorWechsel = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect((await vorWechsel.find({ key: 'modell' }))?.props.label).toBe('→ Sonnet high')
  expect(await vorWechsel.find({ key: 'zurueck' })).toBe(undefined)
  await vorWechsel.press({ key: 'modell' })
  await vorWechsel.unmount()
  await new Promise(r => setTimeout(r, 20))
  expect(befehle).toEqual(['/model sonnet', '/effort high'])

  // a second switch keeps the first one's "vorher"
  modell = 'claude-sonnet-5-5'
  mem.set('modellwahl', { value: { ...wahl, effort: 'medium' }, version: 2 })
  const zweiter = await $.ui.mount({ ...BAND, surface: 'vscode' })
  await zweiter.press({ key: 'modell' })
  await zweiter.unmount()
  await new Promise(r => setTimeout(r, 20))

  const mit = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect((await mit.find({ key: 'zurueck' }))?.props.label).toBe('↺ Opus')
  await mit.press({ key: 'zurueck' })
  await mit.unmount()
  await new Promise(r => setTimeout(r, 20))
  // no effort known: only the model goes back
  expect(befehle.slice(-1)).toEqual(['/model claude-opus-5-5'])

  const danach = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect(await danach.find({ key: 'zurueck' })).toBe(undefined)
  await danach.unmount()
})

test('the reset button restores model and effort as saved', async ($, on) => {
  const befehle: string[] = []
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.toast', () => ({ value: undefined }) as never)
  on('command.list', () => ({ value: [{ name: 'model' }, { name: 'effort' }] }) as never)
  on('command.run', (_, e) => (befehle.push(`/${e.command} ${e.args}`), { text: '' }))
  const mem = new Map<string, { value: unknown; version: number }>([['vorher', { value: { modell: 'claude-opus-5-5', effort: 'xhigh' }, version: 1 }]])
  on('state.get', (_, e, next) => (mem.has(e.key) ? ({ value: mem.get(e.key) } as never) : next(e)))
  on('state.set', (_, e, next) => {
    mem.delete(e.key)
    return next(e)
  })
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })

  const ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect((await ui.find({ key: 'zurueck' }))?.props.label).toBe('↺ Opus xhigh')
  await ui.press({ key: 'zurueck' })
  await ui.unmount()
  await new Promise(r => setTimeout(r, 20))
  expect(befehle).toEqual(['/model claude-opus-5-5', '/effort xhigh'])
})

// 2026-11-03: VS Code draws no hover, so "?" opens the explanations beneath the row.
test('"?" opens the explanations beneath the row and closes them again', async ($, on) => {
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })

  const zu = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect(await zu.find({ key: 'hilfe-review' })).toBe(undefined)
  await zu.press({ key: 'hilfe' })
  await zu.unmount()
  const offen = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect(await offen.find({ key: 'hilfe-review' })).not.toBe(undefined)
  expect(await offen.find({ key: 'hilfe-compact' })).not.toBe(undefined)
  await offen.press({ key: 'hilfe' })
  await offen.unmount()
  const wieder = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect(await wieder.find({ key: 'hilfe-review' })).toBe(undefined)
  await wieder.unmount()
})


// 2026-11-05: the heavy-load button exists only where the repo has the session-lock hook, and its
// press writes the machine's `.claude/sperren.local` itself (no prompt goes through the session).
test('the heavy-load button needs the lock hook and rewrites the override file', async ($, on) => {
  const geschrieben: Array<{ pfad: string; text: string }> = []
  const gesendet: string[] = []
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', (_, e) => {
    gesendet.push(e.text)
    return { text: e.text }
  })
  on('ui.toast', () => ({ value: undefined }) as never)
  const pfad = (p: string) => p.split(String.fromCharCode(92)).join('/')
  let hatHook = false
  on('fs.exists', (_, e, next) => (pfad(e.path).endsWith('/.claude/hooks/sperren.mjs') ? ({ value: hatHook } as never) : next(e)))
  on('fs.write', (_, e) => {
    geschrieben.push({ pfad: pfad(e.path), text: e.text })
    return { value: undefined } as never
  })
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  await new Promise(r => setTimeout(r, 20))

  // without the hook: no button
  let ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect(await ui.find({ key: 'schwer' })).toBeFalsy()
  await ui.unmount()

  // with it: the press writes the file and sends no order
  hatHook = true
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  await new Promise(r => setTimeout(r, 20))
  ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect((await ui.find({ key: 'schwer' }))?.props.label).toBe('🏋')
  await ui.press({ key: 'schwer' })
  expect(geschrieben.map(g => g.text)).toEqual(['ohne: schwerlast\n'])
  expect(geschrieben[0]?.pfad.endsWith('/.claude/sperren.local')).toBe(true)
  expect(gesendet).toEqual([])
  await ui.unmount()
})

// 2026-11-08: the prompt carries model and effort for Claude, unseen by the person, the text unchanged.
test('a prompt goes out with the line naming model and effort beside it', async ($, on) => {
  const gesehen: Array<{ text: string; context?: readonly string[] }> = []
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', (_, e) => (gesehen.push({ text: e.text, context: e.context }), { text: e.text, context: e.context }))
  on('session.model', () => ({ value: 'claude-opus-5-5' }) as never)
  // the hook answers the merged settings object; the read by key is projected from it
  on('settings.read', () => ({ value: { effortLevel: 'high' } }) as never)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  await $.prompt.submit({ text: 'Fix the bug', wait: false, origin: { kind: 'composer' } })
  expect(gesehen.at(-1)?.text).toBe('Fix the bug')
  expect(gesehen.at(-1)?.context?.at(-1)).toBe(
    'may-kit: running Opus high. A new task that needs planning (CLAUDE.md §1) and every turn that changes files start with the model choice (§3, for planning §2): pick by the criteria as if nothing ran, then compare — same model → **Model:** line and carry on; other model, either way → **Next:** (before planning with the line Phase: planning). The panel\'s order "… (now <model> <effort>)." has settled the choice for its phase. At a cut point end with **Compact now:** (§3a); a review recommendation or an open question does not block it.',
  )
})

// Review 2026-11-08 (findings 3, 9, 10): the line follows the live model, /effort, skills; no line for notifications and local commands.
test('the prompt line follows /effort and the live model, skips notifications and local commands, keeps skills', async ($, on) => {
  const gesehen: Array<{ text: string; context?: readonly string[] }> = []
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', (_, e) => (gesehen.push({ text: e.text, context: e.context }), { text: e.text, context: e.context }))
  let modell = 'claude-opus-5-5'
  on('session.model', () => ({ value: modell }) as never)
  on('settings.read', () => ({ value: { effortLevel: 'high' } }) as never)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  const senden = (text: string, extra: Record<string, unknown> = {}) =>
    $.prompt.submit({ text, wait: false, origin: { kind: 'composer' }, ...extra })
  const zeile = () => gesehen.at(-1)?.context?.find(c => c.startsWith('may-kit:'))

  await senden('', { command: { name: 'effort', args: 'xhigh' } })
  expect(zeile()).toBe(undefined)
  await senden('Go on')
  expect(zeile()?.startsWith('may-kit: running Opus xhigh.')).toBe(true)
  // the VS Code dropdown changes the model without /model: the line names the live one, effort from the setting
  modell = 'claude-sonnet-5-5'
  await senden('Next step')
  expect(zeile()?.startsWith('may-kit: running Sonnet high.')).toBe(true)
  await senden('Background task finished', { isMeta: true })
  expect(zeile()).toBe(undefined)
  await senden('', { command: { name: 'compact', args: '' } })
  expect(zeile()).toBe(undefined)
  await senden('the diff', { command: { name: 'code-review', args: 'the diff' } })
  expect(zeile()?.startsWith('may-kit: running Sonnet high.')).toBe(true)
})

// 2026-11-17, auto mode: the wiring from the button to the turn's end. Since 2026-12-05 the switch is
// this chat's state (kept with the conversation), held in memory beneath the plugin; the store, also in
// memory, holds the pause and the protocol, so the test never touches the machine's real ones. The chain
// starts by the clock a moment after the turn's end (a command is refused inside the hook the turn waits
// on), so the tests move a clock of their own.
const AUTO_ANTWORT = ['Stage done.', '```', 'REVIEW RECOMMENDATION', '- Opus review recommended: Yes', '- Model / Effort: Opus / high', '- Commits: 3f2a1b9', '```'].join('\n')
const PAUSE_AUFTRAG =
  'Pause: I have to break off, the internet may be gone shortly. Start no new step. Only bring the change under way into a clean state, commit your own finished changes (`git commit --only`) or note the state in the plan, and end the turn with one line of state.'
const FORTSETZEN = 'Pause over. Carry on where you left off. If a review was cut off, start it again for the commits not yet reviewed.'

function autoBuehne($: Parameters<TestBody>[0], on: Parameters<TestBody>[1], an: boolean) {
  const vomPlugin: string[] = []
  const eingang: Array<{ text: string; turnId?: string; context?: readonly string[]; vomPlugin: boolean }> = []
  const toasts: string[] = []
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', (_, e) => {
    if (e.origin?.kind === 'plugin') vomPlugin.push(e.text)
    eingang.push({ text: e.text, turnId: e.turnId, context: e.context, vomPlugin: e.origin?.kind === 'plugin' })
    return { text: e.text, context: e.context }
  })
  on('ui.toast', (_, e) => {
    toasts.push(JSON.stringify(e))
    return { value: undefined } as never
  })
  let agenten: unknown[] = []
  on('agent.list', () => ({ value: agenten }) as never)
  // this chat's state: the auto switch as seeded, then as the plugin writes it (with how long it lasts)
  const zustand = new Map<string, unknown>([['auto', an]])
  const geschrieben: Array<{ key: string; value: unknown; lasts?: string }> = []
  on('state.get', (_, e, next) => (zustand.has(e.key) ? ({ value: { value: zustand.get(e.key), version: 1 } } as never) : next(e)))
  on('state.set', (_, e, next) => {
    if (e.key === 'auto' || e.key === 'pause') {
      zustand.set(e.key, e.value)
      geschrieben.push({ key: e.key, value: e.value, lasts: (e as { lasts?: string }).lasts })
    }
    return next(e)
  })
  const speicher = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: speicher.get(e.key) }) as never)
  on('store.set', (_, e) => (speicher.set(e.key, e.value), { value: undefined }) as never)
  let antwort = AUTO_ANTWORT
  on('session.messages', () => ({ value: [{ role: 'user', text: 'go' }, { role: 'assistant', text: antwort }] }) as never)
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  const uhr = mock.clock(on)
  const person = (text: string, turnId?: string) => $.prompt.submit({ text, wait: false, origin: { kind: 'composer' }, ...(turnId ? { turnId } : {}) } as never)
  const beginn = (turnId: string, text = 'go') => $.turn.start({ text, turnId })
  const ende = (turnId: string, mehr: Record<string, unknown> = {}) =>
    $.turn.complete({ answer: antwort, reason: 'answer', durationMs: 1, isAborted: false, turnId, ...mehr } as never)
  // past the start delay, and whatever the chain left running
  const warten = async () => {
    await uhr.advance(300)
    await uhr.settle()
  }
  // one poll of the pause switch (every 2 s) and the order it sends a moment later
  const pollen = async () => {
    await uhr.advance(2100)
    await uhr.settle()
  }
  const pauseSetzen = (wert: boolean) => speicher.set('pause', { an: wert, seit: 1 })
  return {
    vomPlugin,
    eingang,
    toasts,
    speicher,
    zustand,
    geschrieben,
    person,
    beginn,
    ende,
    warten,
    pollen,
    pauseSetzen,
    antwortSetzen: (text: string) => void (antwort = text),
    agentenSetzen: (liste: unknown[]) => void (agenten = liste),
  }
}

test('auto mode: off, an answer only highlights; switched on by its button, the review starts by itself', async ($, on) => {
  const b = autoBuehne($, on, false)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })

  await b.person('go')
  await b.beginn('t1')
  await b.ende('t1')
  await b.warten()
  expect(b.vomPlugin).toEqual([])

  const aus = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect((await aus.find({ key: 'auto' }))?.props.variant).toBe('secondary')
  expect((await aus.find({ key: 'review' }))?.props.variant).toBe('primary')
  await aus.press({ key: 'auto' })
  await aus.unmount()
  // this chat's own value, kept with the conversation (the kit raises a kept value again as it goes);
  // nothing for the other chats in the store
  expect(b.geschrieben[0]).toEqual({ key: 'auto', value: true, lasts: 'transcript' })
  expect(b.geschrieben.every(w => w.key === 'auto' && w.value === true)).toBe(true)
  expect(b.speicher.has('auto')).toBe(false)
  const an = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect((await an.find({ key: 'auto' }))?.props.variant).toBe('primary')
  await an.unmount()
  // the press itself carries nothing out
  await b.warten()
  expect(b.vomPlugin).toEqual([])

  // an interrupted turn is no answer
  await b.beginn('t2')
  await b.ende('t2', { reason: 'aborted', isAborted: true })
  await b.warten()
  expect(b.vomPlugin).toEqual([])

  await b.beginn('t3')
  await b.ende('t3')
  // not from within the turn's own hook: the chain starts a moment later
  expect(b.vomPlugin).toEqual([])
  await b.warten()
  expect(b.vomPlugin).toEqual([ORDER])
})

// Review 2026-11-17 (P1, P9): "Stop" typed into the turn was followed by the order all the same, and
// "Auto off" was not read once a chain was under way.
test('auto mode: a prompt of the person\'s into the turn or right after it, or Auto switched off, stops it', async ($, on) => {
  const b = autoBuehne($, on, true)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })

  // typed into the running turn: that turn's end is not auto mode's
  await b.person('go')
  await b.beginn('t1')
  await b.person('Stop, do not start the review yet')
  await b.ende('t1')
  await b.warten()
  expect(b.vomPlugin).toEqual([])

  // typed right after the turn ended, before the chain started
  await b.beginn('t2')
  await b.ende('t2')
  await b.person('wait')
  await b.warten()
  expect(b.vomPlugin).toEqual([])
  expect(b.toasts.join()).toContain('Auto stopped: you wrote yourself')

  // Auto switched off in this chat before the chain started
  await b.beginn('t3')
  await b.ende('t3')
  b.zustand.set('auto', false)
  await b.warten()
  expect(b.vomPlugin).toEqual([])
  expect(b.toasts.join()).toContain('Auto stopped: switched off')

  // nobody intervenes: the order goes out
  b.zustand.set('auto', true)
  await b.beginn('t4')
  await b.ende('t4')
  await b.warten()
  expect(b.vomPlugin).toEqual([ORDER])
})

// Review 2026-11-17 (P5): a press while the chain ran started a second action beside it.
test('auto mode: no button starts an action beside a running chain', async ($, on) => {
  const b = autoBuehne($, on, true)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  await b.person('go')
  await b.beginn('t1')
  await b.ende('t1')
  const zeile = await $.ui.mount({ ...BAND, surface: 'vscode' })
  for (const key of ['review', 'compact', 'modell'] as const) await zeile.press({ key })
  await zeile.unmount()
  expect(b.vomPlugin).toEqual([])
  expect(b.toasts.filter(t => t.includes('A step is still running'))).toHaveLength(3)
  await b.warten()
  expect(b.vomPlugin).toEqual([ORDER])
})

// Review 2026-11-19: a notification dequeued between the turn's end and the chain started a turn whose
// answer nobody read, and the chain went on with the stale hint; a /cost typed meanwhile stopped it.
test('auto mode: another message before the chain stops it; a local command that only looks does not', async ($, on) => {
  const b = autoBuehne($, on, true)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })

  await b.person('go')
  await b.beginn('t1')
  await b.ende('t1')
  await $.prompt.submit({ text: 'Background task finished', wait: false, isMeta: true, origin: { kind: 'task-notification' } } as never)
  await b.warten()
  expect(b.vomPlugin).toEqual([])
  expect(b.toasts.join()).toContain('Auto stopped: a message came in between')

  // /model typed by the person is a step in
  await b.beginn('t2')
  await b.ende('t2')
  await $.prompt.submit({ text: '', wait: false, origin: { kind: 'composer' }, command: { name: 'model', args: 'opus' } } as never)
  await b.warten()
  expect(b.vomPlugin).toEqual([])

  // /cost during the turn and before the chain: the order goes out all the same
  await b.beginn('t3')
  await $.prompt.submit({ text: '', wait: false, origin: { kind: 'composer' }, command: { name: 'cost', args: '' } } as never)
  await b.ende('t3')
  await $.prompt.submit({ text: '', wait: false, origin: { kind: 'composer' }, command: { name: 'cost', args: '' } } as never)
  await b.warten()
  expect(b.vomPlugin).toEqual([ORDER])
})

// 2026-12-05: auto mode per chat. /clear starts the conversation without the values kept with it; the
// switch comes back with the next prompt.
test('auto mode per chat: /clear keeps it on, written back with the next prompt', async ($, on) => {
  const b = autoBuehne($, on, true)
  on('session.end', (_, e) => ({ sessionId: e.sessionId }) as never)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  await $.session.end({ reason: 'clear', sessionId: 's1', resume: {} } as never)
  // the new conversation starts without it
  b.zustand.set('auto', false)
  await b.person('next task')
  expect(b.geschrieben[0]).toEqual({ key: 'auto', value: true, lasts: 'transcript' })
  expect(b.zustand.get('auto')).toBe(true)
})

// 2026-12-05, pause: one order into the running turn, once; after the pause the chat carries on.
test('pause: a running turn gets one order to stop, and one to carry on once the pause is lifted', async ($, on) => {
  const b = autoBuehne($, on, false)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  await b.person('go')
  await b.beginn('t1')
  b.pauseSetzen(true)
  await b.pollen()
  expect(b.vomPlugin).toEqual([PAUSE_AUFTRAG])
  // without the prompt line about the model choice (that it enters the running turn, wait: false, the
  // kit does not show: it sets no turnId on a plugin's prompt)
  expect(b.eingang.at(-1)?.context ?? []).toEqual([])
  await b.pollen()
  await b.pollen()
  expect(b.vomPlugin).toEqual([PAUSE_AUFTRAG])
  const zeile = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect((await zeile.find({ key: 'pause' }))?.props.label).toBe('▶ Resume')
  expect((await zeile.find({ key: 'pause' }))?.props.variant).toBe('primary')
  await zeile.unmount()
  await b.ende('t1')
  b.pauseSetzen(false)
  await b.pollen()
  expect(b.vomPlugin).toEqual([PAUSE_AUFTRAG, FORTSETZEN])
  expect(b.toasts.join()).toContain('Pause over: this chat carries on')
  await b.pollen()
  expect(b.vomPlugin).toEqual([PAUSE_AUFTRAG, FORTSETZEN])
})

test('pause: a chat the person wrote to meanwhile, or one that rested, does not carry on by itself', async ($, on) => {
  const b = autoBuehne($, on, false)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  // resting: nothing at all
  b.pauseSetzen(true)
  await b.pollen()
  b.pauseSetzen(false)
  await b.pollen()
  expect(b.vomPlugin).toEqual([])

  await b.person('go')
  await b.beginn('t1')
  b.pauseSetzen(true)
  await b.pollen()
  expect(b.vomPlugin).toEqual([PAUSE_AUFTRAG])
  await b.ende('t1')
  // the person takes over during the pause: their turn gets no order, and nothing follows the pause
  await b.person('one more thing')
  await b.beginn('t2')
  await b.pollen()
  await b.ende('t2')
  b.pauseSetzen(false)
  await b.pollen()
  expect(b.vomPlugin).toEqual([PAUSE_AUFTRAG])
})

// Review of the own diff: the person's prompt read the lifted pause first and the order to go on went
// out beside it.
test('pause: lifted at the moment the person writes, no order to go on goes out beside their prompt', async ($, on) => {
  const b = autoBuehne($, on, false)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  await b.person('go')
  await b.beginn('t1')
  b.pauseSetzen(true)
  await b.pollen()
  await b.ende('t1')
  b.pauseSetzen(false)
  await b.person('back again')
  await b.pollen()
  expect(b.vomPlugin).toEqual([PAUSE_AUFTRAG])
})

test("pause: a notification is told of it, a subagent's tool call is refused, the main loop's and the engine's forks' are not", async ($, on) => {
  const b = autoBuehne($, on, false)
  on('tool.call', () => ({ result: 'ran' }) as never)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  await b.person('go')
  await b.beginn('t1')
  b.agentenSetzen([{ id: 'a1', description: 'tests', type: 'general-purpose', status: 'running' }])
  // before the pause a subagent works freely
  expect(JSON.stringify(await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'a1' } as never))).toContain('ran')
  b.pauseSetzen(true)
  await b.pollen()
  expect(JSON.stringify(await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'a1' } as never))).toContain('may-kit: PAUSE')
  expect(JSON.stringify(await $.tool.call({ tool: 'Bash', command: 'git status' } as never))).toContain('ran')
  // a compaction or memory fork carries an id no agent list names
  expect(JSON.stringify(await $.tool.call({ tool: 'Write', file_path: 'm.md', content: 'x', agentId: 'fork-1' } as never))).toContain('ran')
  // delivered into the running turn: told of the pause
  await $.prompt.submit({ text: 'Background task finished', wait: false, isMeta: true, turnId: 't1', origin: { kind: 'task-notification' } } as never)
  expect(b.eingang.at(-1)?.context).toEqual(['may-kit: PAUSE is on. Start nothing new; at most secure the state and end the turn with one line of state.'])
  b.agentenSetzen([])
  await b.ende('t1')
  // an engine message that starts a turn takes no rewrite: that turn gets the order at its start, once
  await $.prompt.submit({ text: 'Background task finished', wait: false, isMeta: true, origin: { kind: 'task-notification' } } as never)
  expect(b.eingang.at(-1)?.context ?? []).toEqual([])
  await b.beginn('t2', 'Background task finished')
  await b.pollen()
  await b.pollen()
  expect(b.vomPlugin).toEqual([PAUSE_AUFTRAG, PAUSE_AUFTRAG])
})

// Review 2026-12-05 (H1): "Carry on" went out over an answer that asked the person something.
test('pause: after it, a chat whose last answer asks the person waits; lifted during the turn, its answer decides', async ($, on) => {
  const b = autoBuehne($, on, false)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  await b.person('go')
  await b.beginn('t1')
  b.pauseSetzen(true)
  await b.pollen()
  b.antwortSetzen('State: stage 3 committed. Shall I implement plan X next?')
  await b.ende('t1')
  b.pauseSetzen(false)
  await b.pollen()
  expect(b.vomPlugin).toEqual([PAUSE_AUFTRAG])
  expect(b.toasts.join()).toContain('Pause over: this chat waits for your answer')

  // lifted while the stopped turn still runs: decided at its end, on its answer
  await b.person('go on')
  await b.beginn('t2')
  b.pauseSetzen(true)
  await b.pollen()
  b.pauseSetzen(false)
  await b.pollen()
  expect(b.vomPlugin).toEqual([PAUSE_AUFTRAG, PAUSE_AUFTRAG])
  b.antwortSetzen('State: stage 4 half done, notes in the plan.')
  await b.ende('t2')
  await b.pollen()
  expect(b.vomPlugin).toEqual([PAUSE_AUFTRAG, PAUSE_AUFTRAG, FORTSETZEN])
})

// Review 2026-12-05 (M1): the order that came too late for its turn started one of its own and got a second.
test('pause: the order that starts a turn of its own gets no second one', async ($, on) => {
  const b = autoBuehne($, on, false)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  await b.person('go')
  await b.beginn('t1')
  b.pauseSetzen(true)
  await b.pollen()
  await b.ende('t1')
  await b.beginn('t2', PAUSE_AUFTRAG)
  await b.pollen()
  await b.pollen()
  expect(b.vomPlugin).toEqual([PAUSE_AUFTRAG])
})

// Review 2026-12-05 (M2, L4): a notification during the pause stopped the turn the person had started.
test('pause: a chat the person took over stays theirs: no line, free subagents, no held chain afterwards', async ($, on) => {
  const b = autoBuehne($, on, true)
  on('tool.call', () => ({ result: 'ran' }) as never)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  b.pauseSetzen(true)
  await b.pollen()
  await b.person('I am still here, review this')
  await b.beginn('t1')
  await b.pollen()
  b.agentenSetzen([{ id: 'a1', description: 'review', type: 'general-purpose', status: 'running' }])
  await $.prompt.submit({ text: 'Background task finished', wait: false, isMeta: true, turnId: 't1', origin: { kind: 'task-notification' } } as never)
  expect(b.eingang.at(-1)?.context ?? []).toEqual([])
  expect(JSON.stringify(await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'a1' } as never))).toContain('ran')
  b.agentenSetzen([])
  await b.ende('t1')
  await b.warten()
  b.pauseSetzen(false)
  await b.pollen()
  await b.warten()
  expect(b.vomPlugin).toEqual([])
})

test('pause: no chain of auto mode starts; the one held starts once the pause is lifted', async ($, on) => {
  const b = autoBuehne($, on, true)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  await b.person('go')
  await b.beginn('t1')
  // the pause begins while the turn ends with its review recommendation
  b.pauseSetzen(true)
  await b.ende('t1')
  await b.warten()
  await b.pollen()
  expect(b.vomPlugin).toEqual([])
  b.pauseSetzen(false)
  await b.pollen()
  await b.warten()
  expect(b.vomPlugin).toEqual([ORDER])
})

test('the pause button: shown dim, a press switches the pause for every chat, also while Claude works', async ($, on) => {
  const b = autoBuehne($, on, false)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  const aus = await $.ui.mount({ ...BAND, surface: 'vscode', props: { ...BAND.props, isWorking: true } })
  expect((await aus.find({ key: 'pause' }))?.props.label).toBe('⏸')
  expect((await aus.find({ key: 'pause' }))?.props.variant).toBe('secondary')
  await aus.press({ key: 'pause' })
  await aus.unmount()
  expect(b.speicher.get('pause')).toMatchObject({ an: true })
  expect(b.toasts.join()).toContain('Pause for every chat')
  await b.warten()
  const an = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect((await an.find({ key: 'pause' }))?.props.label).toBe('▶ Resume')
  await an.press({ key: 'pause' })
  await an.unmount()
  expect(b.speicher.get('pause')).toMatchObject({ an: false })
})

// 2026-12-05: "auto does not always take hold" (on the laptop, cause not evidenced). Each turn's end with a
// hint says why auto mode did not act, and the store keeps it per machine.
test('auto mode: a reason that passed in silence is said and logged; a started chain is logged as ok', async ($, on) => {
  const b = autoBuehne($, on, true)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  await b.person('go')
  await b.beginn('t1')
  await b.person('Stop, not yet')
  await b.ende('t1')
  await b.warten()
  expect(b.toasts.join()).toContain('Auto does not act: you wrote into the turn')
  await b.beginn('t2')
  await b.ende('t2')
  await b.warten()
  expect(b.vomPlugin).toEqual([ORDER])
  const protokoll = b.speicher.get('autoProtokoll') as Array<{ art: string; grund: string; version: string }>
  expect(protokoll.map(p => [p.art, p.grund])).toEqual([
    ['review', 'person'],
    ['review', 'ok'],
  ])
  expect(typeof protokoll[0]?.version).toBe('string')
  // a turn without a hint is not logged
  b.antwortSetzen('Just an answer.')
  await b.beginn('t3')
  await b.ende('t3')
  await b.warten()
  expect((b.speicher.get('autoProtokoll') as unknown[]).length).toBe(2)
})

// 2026-12-09: a review with "Parallel: Yes" runs in the background; compaction and the next stage go on.
const PARALLEL_ANTWORT = [
  'Stage 4 committed.',
  '```',
  'REVIEW RECOMMENDATION',
  '- Opus review recommended: Yes',
  '- Model / Effort: Opus / high',
  '- Parallel: Yes',
  '- Commits: 3f2a1b9',
  '```',
  '',
  '**Compact now:** stage 4 done, state in the plan.',
  '',
  '```',
  '/compact Stage 5; basis docs/plans/x.md',
  '```',
].join('\n')
const ORDER_PARALLEL =
  'Start review (parallel): commits 3f2a1b9, subagent Opus/high, in the background. Do not wait for it, end the turn with one line. When the result comes: findings per CLAUDE.md §5: fix Low/Medium in your files and commit them separately; write Critical/High into the plan and escalate, on Opus decide yourself.'
const WEITER_AUFTRAG = 'Compacted. Continue with the next section.'

test('auto mode, review in the background: the review, the compaction once its turn ended, the order to go on; its result compacts nothing', async ($, on) => {
  const b = autoBuehne($, on, true)
  // answered here: beside the stage's transcript stand-in the kit cannot compact
  let verdichtet = 0
  on('session.compact', () => (verdichtet++, { messages: [{ role: 'user', text: 'Summary of the stage.', toolUses: [] }] }) as never)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  b.antwortSetzen(PARALLEL_ANTWORT)
  await b.person('go')
  await b.beginn('t1')
  await b.ende('t1')
  await b.warten()
  expect(b.vomPlugin).toEqual([ORDER_PARALLEL])
  // not while the review's own turn runs
  expect(verdichtet).toBe(0)
  const waehrend = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect((await waehrend.find({ key: 'review' }))?.props.label).toBe('Review in background')
  expect((await waehrend.find({ key: 'compact' }))?.props.variant).toBe('primary')
  await waehrend.unmount()

  // the review's turn starts the reviewer and ends with one line; the reviewer runs on
  b.agentenSetzen([{ id: 'r1', description: 'review', type: 'general-purpose', status: 'running' }])
  b.antwortSetzen('The review runs in the background.')
  await b.beginn('t2', ORDER_PARALLEL)
  await b.ende('t2')
  await b.warten()
  await b.warten()
  expect(verdichtet).toBe(1)
  expect(b.vomPlugin).toEqual([ORDER_PARALLEL, WEITER_AUFTRAG])
  const danach = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect((await danach.find({ key: 'review' }))?.props.label).toBe('Review in background')
  await danach.unmount()

  // a stage's compact hint while the reviewer still works: compacted all the same (only the reviewer runs)
  b.antwortSetzen('Stage 5 half done.\n\n**Compact now:** stage 5a done.\n\n```\n/compact Stage 5b\n```')
  await b.beginn('t3', WEITER_AUFTRAG)
  await b.ende('t3')
  await b.warten()
  expect(verdichtet).toBe(2)

  // the result: the table, no subagent left; no compaction of its own, the spinner goes
  b.agentenSetzen([])
  b.antwortSetzen('| Finding | Result |\n|---|---|\n| M1 lock not renewed | fixed |')
  const vorher = b.vomPlugin.length
  await b.beginn('t4', 'Background task finished')
  await b.ende('t4')
  await b.warten()
  expect(verdichtet).toBe(2)
  expect(b.vomPlugin.length).toBe(vorher)
  const ende = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect((await ende.find({ key: 'review' }))?.props.label).toBe('Review')
  await ende.unmount()
})

test('review in the background, by hand: the press starts it, Compact stays free, a click on the spinner ticks it off', async ($, on) => {
  const b = autoBuehne($, on, false)
  // answered here: beside the stage's transcript stand-in the kit cannot compact
  let verdichtet = 0
  on('session.compact', () => (verdichtet++, { messages: [{ role: 'user', text: 'Summary of the stage.', toolUses: [] }] }) as never)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  b.antwortSetzen(PARALLEL_ANTWORT)
  await b.person('go')
  await b.beginn('t1')
  await b.ende('t1')
  const zeile = await $.ui.mount({ ...BAND, surface: 'vscode' })
  await zeile.press({ key: 'review' })
  await zeile.unmount()
  expect(b.vomPlugin).toEqual([ORDER_PARALLEL])
  b.agentenSetzen([{ id: 'r1', description: 'review', type: 'general-purpose', status: 'running' }])
  const laeuft = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect((await laeuft.find({ key: 'review' }))?.props.label).toBe('Review in background')
  await laeuft.press({ key: 'compact' })
  await laeuft.unmount()
  expect(b.toasts.join()).not.toContain('The review is still running')
  await b.warten()
  expect(verdichtet).toBe(1)
  const nochmal = await $.ui.mount({ ...BAND, surface: 'vscode' })
  await nochmal.press({ key: 'review' })
  await nochmal.unmount()
  const ab = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect((await ab.find({ key: 'review' }))?.props.label).toBe('Review')
  await ab.unmount()
})

// 2026-12-09, account-switch pause: claude-switch writes the active account to ~/.claude-accounts/current.
const KONTO_AUFTRAG =
  'Pause for an account switch: the Claude account changes shortly. Your thinking from this session is gone afterwards; only the chat and the files stay. Start no new step. Bring the change under way into a clean state and commit your own finished changes (`git commit --only`). Then write under the heading "State before account switch" into the plan file, or without a plan file as your answer: what is done, what you were at, your hypotheses with their reasons, discarded paths with the reason, open decisions, the next concrete step. End the turn with one line of state and where the note is.'
const KONTO_FORTSETZEN =
  'Account switched, pause over. Your earlier thinking is gone: first read your note "State before account switch" (plan file or your last answer), then carry on from there. If a review was cut off, start it again for the commits not yet reviewed.'

function kontoDatei(on: Parameters<TestBody>[1], start: string | null) {
  let konto = start
  const pfad = (p: string) => p.split(String.fromCharCode(92)).join('/')
  on('env.get', (_, e) => ({ value: e.name === 'USERPROFILE' && konto !== null ? 'C:\\Users\\x' : undefined }) as never)
  on('fs.read', (_, e, next) => (pfad(e.path) === 'C:/Users/x/.claude-accounts/current' ? ({ value: `${konto}\n` } as never) : next(e)))
  return { setzen: (k: string) => void (konto = k) }
}

test('account-switch pause: ⇄ stops the running turn with the note order; claude-switch lifts it, the chat reads its note first', async ($, on) => {
  const b = autoBuehne($, on, false)
  const datei = kontoDatei(on, 'a')
  on('tool.call', () => ({ result: 'ran' }) as never)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  await b.person('go')
  await b.beginn('t1')
  const aus = await $.ui.mount({ ...BAND, surface: 'vscode', props: { ...BAND.props, isWorking: true } })
  expect((await aus.find({ key: 'konto' }))?.props.label).toBe('⇄')
  expect((await aus.find({ key: 'konto' }))?.props.variant).toBe('secondary')
  await aus.press({ key: 'konto' })
  await aus.unmount()
  expect(b.speicher.get('pause')).toMatchObject({ an: true, art: 'konto', konto: 'a' })
  expect(b.toasts.join()).toContain('Account-switch pause: sessions secure their thinking')
  await b.pollen()
  expect(b.vomPlugin).toEqual([KONTO_AUFTRAG])
  // its subagents get the account-switch words; a notification gets its line
  b.agentenSetzen([{ id: 'a1', description: 'tests', type: 'general-purpose', status: 'running' }])
  expect(JSON.stringify(await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'a1' } as never))).toContain('may-kit: PAUSE (account switch)')
  await $.prompt.submit({ text: 'Background task finished', wait: false, isMeta: true, turnId: 't1', origin: { kind: 'task-notification' } } as never)
  expect(b.eingang.at(-1)?.context?.[0]).toContain('may-kit: PAUSE (account switch) is on.')
  b.agentenSetzen([])
  const an = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect((await an.find({ key: 'konto' }))?.props.variant).toBe('primary')
  expect((await an.find({ key: 'pause' }))?.props.label).toBe('▶ Resume')
  await an.unmount()
  b.antwortSetzen('State: stage 3 half done, note "State before account switch" in docs/plans/x.md.')
  await b.ende('t1')
  // the same account: the pause holds
  await b.pollen()
  await b.pollen()
  expect(b.speicher.get('pause')).toMatchObject({ an: true })
  expect(b.vomPlugin).toEqual([KONTO_AUFTRAG])
  // claude-switch has run
  datei.setzen('b')
  await b.pollen()
  await b.pollen()
  expect(b.speicher.get('pause')).toMatchObject({ an: false })
  expect(b.toasts.join()).toContain('Account switched (→ b): pause lifted')
  expect(b.vomPlugin).toEqual([KONTO_AUFTRAG, KONTO_FORTSETZEN])
})

test('account-switch pause: ⇄ during a pause for the internet turns it into one, without a second order', async ($, on) => {
  const b = autoBuehne($, on, false)
  const datei = kontoDatei(on, 'a')
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  await b.person('go')
  await b.beginn('t1')
  b.pauseSetzen(true)
  await b.pollen()
  expect(b.vomPlugin).toEqual([PAUSE_AUFTRAG])
  const zeile = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect((await zeile.find({ key: 'konto' }))?.props.variant).toBe('secondary')
  await zeile.press({ key: 'konto' })
  await zeile.unmount()
  expect(b.speicher.get('pause')).toMatchObject({ an: true, art: 'konto', konto: 'a' })
  await b.pollen()
  expect(b.vomPlugin).toEqual([PAUSE_AUFTRAG])
  b.antwortSetzen('State: committed.')
  await b.ende('t1')
  datei.setzen('b')
  await b.pollen()
  await b.pollen()
  expect(b.vomPlugin).toEqual([PAUSE_AUFTRAG, KONTO_FORTSETZEN])
})

test('account-switch pause: an unreadable account file still pauses, and only a press lifts it', async ($, on) => {
  const b = autoBuehne($, on, false)
  kontoDatei(on, null)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  const aus = await $.ui.mount({ ...BAND, surface: 'vscode' })
  await aus.press({ key: 'konto' })
  await aus.unmount()
  expect(b.speicher.get('pause')).toEqual({ an: true, seit: expect.any(Number), art: 'konto' })
  expect(b.toasts.join()).toContain('the account file is not readable')
  await b.pollen()
  await b.pollen()
  expect(b.speicher.get('pause')).toMatchObject({ an: true })
  const an = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect((await an.find({ key: 'konto' }))?.props.variant).toBe('primary')
  await an.press({ key: 'konto' })
  await an.unmount()
  expect(b.speicher.get('pause')).toMatchObject({ an: false, art: 'konto' })
})

// Review 2026-12-09 of e803c5c: the findings, each as a test of the fixed behaviour.
const ZUSAMMENFASSUNG = { messages: [{ role: 'user', text: 'Summary of the stage.', toolUses: [] }] }

test('review in the background (M1): an interrupted review turn ends the chain: nothing compacted, no order', async ($, on) => {
  const b = autoBuehne($, on, true)
  let verdichtet = 0
  on('session.compact', () => (verdichtet++, ZUSAMMENFASSUNG) as never)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  b.antwortSetzen(PARALLEL_ANTWORT)
  await b.person('go')
  await b.beginn('t1')
  await b.ende('t1')
  await b.warten()
  await b.beginn('t2', ORDER_PARALLEL)
  await b.ende('t2', { reason: 'interrupt', isAborted: true })
  await b.warten()
  await b.warten()
  expect(verdichtet).toBe(0)
  expect(b.vomPlugin).toEqual([ORDER_PARALLEL])
  expect(b.toasts.join()).toContain('the turn did not end with an answer')
})

test('review in the background (M2): another subagent at work holds the compaction, before and after the review turn', async ($, on) => {
  const b = autoBuehne($, on, true)
  let verdichtet = 0
  on('session.compact', () => (verdichtet++, ZUSAMMENFASSUNG) as never)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  const lang = { id: 'x', description: 'long tests', type: 'general-purpose', status: 'running' }
  const reviewer = { id: 'r1', description: 'review', type: 'general-purpose', status: 'running' }
  // already at the recommendation: the review starts, the compaction is held back and said so
  b.agentenSetzen([lang])
  b.antwortSetzen(PARALLEL_ANTWORT)
  await b.person('go')
  await b.beginn('t1')
  await b.ende('t1')
  await b.warten()
  expect(b.vomPlugin).toEqual([ORDER_PARALLEL])
  expect(b.toasts.join()).toContain('Auto skips this step: a subagent is still at work')
  b.agentenSetzen([lang, reviewer])
  b.antwortSetzen('The review runs in the background.')
  await b.beginn('t2', ORDER_PARALLEL)
  await b.ende('t2')
  await b.warten()
  await b.warten()
  expect(verdichtet).toBe(0)
  // once the long run is done the row's Compact button is there to press; nothing ran by itself meanwhile
  b.agentenSetzen([reviewer])
  await b.warten()
  expect(verdichtet).toBe(0)
})

test('review in the background (M3): a new recommendation beside it shows the Review button, not the spinner', async ($, on) => {
  const b = autoBuehne($, on, false)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  b.antwortSetzen(PARALLEL_ANTWORT)
  await b.person('go')
  await b.beginn('t1')
  await b.ende('t1')
  const z = await $.ui.mount({ ...BAND, surface: 'vscode' })
  await z.press({ key: 'review' })
  await z.unmount()
  b.agentenSetzen([{ id: 'r1', description: 'review', type: 'general-purpose', status: 'running' }])
  b.antwortSetzen('The review runs in the background.')
  await b.beginn('t2', ORDER_PARALLEL)
  await b.ende('t2')
  b.antwortSetzen('Stage 5 done.\n```\nREVIEW RECOMMENDATION\n- Opus review recommended: Yes\n- Model / Effort: Opus / high\n- Commits: abcdef1\n```')
  await b.person('stage 5')
  await b.beginn('t5')
  await b.ende('t5')
  const z2 = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect((await z2.find({ key: 'review' }))?.props.label).toBe('Review')
  expect((await z2.find({ key: 'review' }))?.props.variant).toBe('primary')
  await z2.unmount()
})

test('review in the background (L1): the second press of the double click that started it does not tick it off', async ($, on) => {
  let freigeben = () => {}
  const tor = new Promise<void>(r => (freigeben = r))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', async (_, e) => {
    await tor
    return { text: e.text }
  })
  on('ui.toast', () => ({ value: undefined }) as never)
  const mem = new Map<string, { value: unknown; version: number }>([
    ['hinweis', { value: { shape: 'hinweis-3', value: { phase: 'review', reviewBefehl: ORDER_PARALLEL, compactBefehl: '/compact x', reviewErledigt: false, parallel: true } }, version: 1 }],
  ])
  on('state.get', (_, e, next) => (mem.has(e.key) ? ({ value: mem.get(e.key) } as never) : next(e)))
  on('state.set', (_, e, next) => {
    mem.delete(e.key)
    return next(e)
  })
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  const vorher = await $.ui.mount({ ...BAND, surface: 'vscode' })
  const erster = vorher.press({ key: 'review' })
  await new Promise(r => setTimeout(r, 20))
  const spinner = await $.ui.mount({ ...BAND, requestId: 'above-prompt-2', surface: 'vscode' })
  expect((await spinner.find({ key: 'review' }))?.props.label).toBe('Review in background')
  await spinner.press({ key: 'review' })
  await spinner.unmount()
  const danach = await $.ui.mount({ ...BAND, requestId: 'above-prompt-3', surface: 'vscode' })
  expect((await danach.find({ key: 'review' }))?.props.label).toBe('Review in background')
  await danach.unmount()
  freigeben()
  await erster
  await vorher.unmount()
})

test('review in the background (L5): Compact by hand after it sends the order to go on', async ($, on) => {
  const b = autoBuehne($, on, false)
  let verdichtet = 0
  on('session.compact', () => (verdichtet++, ZUSAMMENFASSUNG) as never)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  b.antwortSetzen(PARALLEL_ANTWORT)
  await b.person('go')
  await b.beginn('t1')
  await b.ende('t1')
  const z = await $.ui.mount({ ...BAND, surface: 'vscode' })
  await z.press({ key: 'review' })
  await z.unmount()
  b.agentenSetzen([{ id: 'r1', description: 'review', type: 'general-purpose', status: 'running' }])
  b.antwortSetzen('The review runs in the background.')
  await b.beginn('t2', ORDER_PARALLEL)
  await b.ende('t2')
  const z2 = await $.ui.mount({ ...BAND, surface: 'vscode' })
  await z2.press({ key: 'compact' })
  await z2.unmount()
  await b.warten()
  expect(verdichtet).toBe(1)
  expect(b.vomPlugin).toEqual([ORDER_PARALLEL, WEITER_AUFTRAG])
})

test('review in the background (L4): a pause begun and lifted while the chain waits stops it; the pause order goes on alone', async ($, on) => {
  const b = autoBuehne($, on, true)
  let verdichtet = 0
  on('session.compact', () => (verdichtet++, ZUSAMMENFASSUNG) as never)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  b.antwortSetzen(PARALLEL_ANTWORT)
  await b.person('go')
  await b.beginn('t1')
  await b.ende('t1')
  await b.warten()
  await b.beginn('t2', ORDER_PARALLEL)
  b.pauseSetzen(true)
  await b.pollen()
  b.pauseSetzen(false)
  await b.pollen()
  b.agentenSetzen([{ id: 'r1', description: 'review', type: 'general-purpose', status: 'running' }])
  b.antwortSetzen('The review runs in the background.')
  await b.ende('t2')
  await b.warten()
  await b.pollen()
  expect(verdichtet).toBe(0)
  expect(b.vomPlugin).toEqual([ORDER_PARALLEL, PAUSE_AUFTRAG, FORTSETZEN])
})

test('account-switch pause: an empty account file is no switch; the file the pause began on is read by every chat', async ($, on) => {
  const b = autoBuehne($, on, false)
  const datei = kontoDatei(on, 'a')
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  const z = await $.ui.mount({ ...BAND, surface: 'vscode' })
  await z.press({ key: 'konto' })
  await z.unmount()
  expect(b.speicher.get('pause')).toMatchObject({ an: true, art: 'konto', konto: 'a', datei: 'C:\\Users\\x/.claude-accounts/current' })
  datei.setzen('')
  await b.pollen()
  await b.pollen()
  expect(b.speicher.get('pause')).toMatchObject({ an: true })
  // an older panel on this machine lifts it with { an: false } alone: the pause ends here too
  b.speicher.set('pause', { an: false, seit: 2 })
  await b.pollen()
  const an = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect((await an.find({ key: 'konto' }))?.props.variant).toBe('secondary')
  await an.unmount()
})
