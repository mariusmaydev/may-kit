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

const ORDER = 'Start review: commits 3f2a1b9, subagent Opus/high. Fix findings in your files, test, commit.'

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
    ['hinweis', { value: { shape: 'hinweis-2', value: { phase: 'review', reviewBefehl: ORDER, compactBefehl: null, reviewErledigt: false } }, version: 1 }],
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
    ['hinweis', { value: { shape: 'hinweis-2', value: { phase: 'review', reviewBefehl: ORDER, compactBefehl: null, reviewErledigt: false } }, version: 1 }],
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
    ['hinweis', { value: { shape: 'hinweis-2', value: { phase: 'review', reviewBefehl: ORDER, compactBefehl: null, reviewErledigt: false } }, version: 1 }],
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
    ['hinweis', { value: { shape: 'hinweis-2', value: { phase: 'review', reviewBefehl: ORDER, compactBefehl: null, reviewErledigt: false } }, version: 1 }],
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
  const wahl = { modell: 'sonnet', effort: 'high', compactBefehl: null, compactOffen: false, plan: null }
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
    'may-kit: running Opus high. A turn that changes files starts with the model choice (CLAUDE.md §3): pick by the criteria as if nothing ran, then compare — same model → **Model:** line and carry on; Opus running and a Sonnet criterion met → **Next:**. At a cut point end with **Compact now:** (§3a); a review recommendation or an open question does not block it.',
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

// 2026-11-17, auto mode: the wiring from the button through the store to the turn's end. The store is
// held in memory beneath the plugin, so the test never switches the machine's real auto mode. The chain
// starts by the clock a moment after the turn's end (a command is refused inside the hook the turn waits
// on), so the tests move a clock of their own.
const AUTO_ANTWORT = ['Stage done.', '```', 'REVIEW RECOMMENDATION', '- Opus review recommended: Yes', '- Model / Effort: Opus / high', '- Commits: 3f2a1b9', '```'].join('\n')

function autoBuehne($: Parameters<TestBody>[0], on: Parameters<TestBody>[1], an: boolean) {
  const vomPlugin: string[] = []
  const toasts: string[] = []
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', (_, e) => {
    if (e.origin?.kind === 'plugin') vomPlugin.push(e.text)
    return { text: e.text }
  })
  on('ui.toast', (_, e) => {
    toasts.push(JSON.stringify(e))
    return { value: undefined } as never
  })
  on('agent.list', () => ({ value: [] }) as never)
  const speicher = new Map<string, unknown>(an ? [['auto', { an: true }]] : [])
  on('store.get', (_, e) => ({ value: speicher.get(e.key) }) as never)
  on('store.set', (_, e) => (speicher.set(e.key, e.value), { value: undefined }) as never)
  on('session.messages', () => ({ value: [{ role: 'user', text: 'go' }, { role: 'assistant', text: AUTO_ANTWORT }] }) as never)
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  const uhr = mock.clock(on)
  const person = (text: string) => $.prompt.submit({ text, wait: false, origin: { kind: 'composer' } })
  const beginn = (turnId: string) => $.turn.start({ text: 'go', turnId })
  const ende = (turnId: string, mehr: Record<string, unknown> = {}) =>
    $.turn.complete({ answer: AUTO_ANTWORT, reason: 'answer', durationMs: 1, isAborted: false, turnId, ...mehr } as never)
  // past the start delay, and whatever the chain left running
  const warten = async () => {
    await uhr.advance(300)
    await uhr.settle()
  }
  return { vomPlugin, toasts, speicher, person, beginn, ende, warten }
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
  expect(b.speicher.get('auto')).toEqual({ an: true })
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

  // Auto switched off (in this chat or another) before the chain started
  await b.beginn('t3')
  await b.ende('t3')
  b.speicher.set('auto', { an: false })
  await b.warten()
  expect(b.vomPlugin).toEqual([])
  expect(b.toasts.join()).toContain('Auto stopped: switched off')

  // nobody intervenes: the order goes out
  b.speicher.set('auto', { an: true })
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
