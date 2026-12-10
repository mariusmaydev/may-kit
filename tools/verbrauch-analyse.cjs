#!/usr/bin/env node
// Where does the token budget of a project go, and does a change of the rules show up in it?
//
//   node tools/verbrauch-analyse.cjs <folder under ~/.claude/projects> [days=14]
//
//   The folder is the project's transcript folder, e.g. c--Users-me-Documents-GitHub-planner-pro-abm.
//   A path to a folder is taken as it is.
//
// Output:
//   1. cost per model, and for Opus per reason of the last "**Model:**" / "**Next:**" line before the call
//   2. context size per call in steps, and the base (context of each session's first call)
//   3. cache rebuilds over 40k tokens, by cause
//   4. tool results per tool: characters, share, count over 20k
//   5. answers: length of the closing text (median, p75, p90), share of pure prose, texts per turn
//
// Reads only the main loop (isSidechain false), each message.id once. Writes nothing.
// Costs are API list prices and only a proxy for the quota of a subscription.

const fs = require('fs')
const os = require('os')
const path = require('path')
const readline = require('readline')

// API list prices in $ per 1M tokens, state of 2026-11-03 (claude-api skill). Cache write (1 h) = 2 x input.
const PRICES = {
  'claude-opus-5-5': { in: 4, out: 20, read: 0.2 },
  'claude-sonnet-5-5': { in: 2, out: 10, read: 0.1 },
  'claude-fable-5-2': { in: 8, out: 40, read: 0.2 },
}
const SCHRITTE = [
  ['<100k', 100e3],
  ['100-200k', 200e3],
  ['200-400k', 400e3],
  ['400-600k', 600e3],
  ['>600k', Infinity],
]

const [ordner, tageText = '14'] = process.argv.slice(2)
const tage = Number(tageText)
if (!ordner || !Number.isFinite(tage) || tage <= 0) {
  console.error('Usage: node tools/verbrauch-analyse.cjs <folder under ~/.claude/projects> [days=14]')
  process.exit(2)
}
const dir = fs.existsSync(ordner) ? ordner : path.join(os.homedir(), '.claude', 'projects', ordner)
if (!fs.existsSync(dir)) {
  console.error(`No such folder: ${dir}`)
  process.exit(2)
}

const grund = zeile => {
  if (!zeile) return 'no line'
  if (/\*\*Next:\*\*/.test(zeile)) return 'Next hint open'
  if (/planning|Planung|\bplanen\b/i.test(zeile)) return 'planning'
  if (/Befund|Review|finding/i.test(zeile)) return 'review findings'
  if (/Stufe.?3|Migration|Trigger|RLS|Function|RPC|Sicherheit|security|Compliance|Hash|Auth|Rechte|Lösch/i.test(zeile)) return 'level 3 / DB / security'
  if (/Ursache|unklar|cause|Verhalten/i.test(zeile)) return 'cause unclear'
  return 'other reason'
}

const quantil = (liste, p) => {
  if (liste.length === 0) return 0
  const s = [...liste].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor(s.length * p))]
}
const prozent = (teil, summe) => (summe ? ((teil / summe) * 100).toFixed(1) : '0.0') + ' %'

async function main() {
  const seit = Date.now() - tage * 86400000
  const dateien = fs
    .readdirSync(dir)
    .filter(f => f.endsWith('.jsonl'))
    .map(f => path.join(dir, f))
    .filter(f => fs.statSync(f).mtimeMs >= seit)

  const gesehen = new Set()
  const kosten = {} // "model | reason" -> {calls, cost}
  const kontext = Object.fromEntries(SCHRITTE.map(([name]) => [name, { calls: 0, cost: 0 }]))
  const erste = [] // context of each session's first call
  const neuaufbau = {} // cause -> {n, tok}
  const werkzeuge = {} // tool -> {n, ch, gross}
  const antworten = [] // per turn: the texts
  const ohnePreis = {} // model -> calls without a price in PRICES
  let gesamt = 0
  let aufrufe = 0

  for (const datei of dateien) {
    const rl = readline.createInterface({ input: fs.createReadStream(datei), crlfDelay: Infinity })
    let letzte = null // last Model/Next line
    let vorher = null // {model, ts}
    let komprimiert = false
    let ersterGesehen = false
    let texte = []
    const namen = new Map()
    const abschliessen = () => {
      if (texte.length) antworten.push(texte)
      texte = []
    }
    for await (const zeile of rl) {
      let j
      try {
        j = JSON.parse(zeile)
      } catch {
        continue
      }
      if (j.isSidechain) continue
      if ((j.type === 'system' && /compact/i.test(j.subtype || '')) || j.isCompactSummary) komprimiert = true
      const inhalt = Array.isArray(j.message?.content) ? j.message.content : []
      // the file's date says only that it was touched in the window: each entry counts by its own time
      const zeitpunkt = Date.parse(j.timestamp)
      const imFenster = !Number.isFinite(zeitpunkt) || zeitpunkt >= seit
      if (j.type === 'user' && !j.isMeta) {
        const textEingabe = typeof j.message?.content === 'string'
        const nurText = inhalt.some(b => b.type === 'text') && !inhalt.some(b => b.type === 'tool_result')
        if (textEingabe || nurText) abschliessen()
        for (const b of inhalt) {
          if (b.type !== 'tool_result' || !imFenster) continue
          const name = namen.get(b.tool_use_id) || '?'
          const text = typeof b.content === 'string' ? b.content : JSON.stringify(b.content)
          const w = (werkzeuge[name] ??= { n: 0, ch: 0, gross: 0 })
          w.n++
          w.ch += text.length
          if (text.length > 20000) w.gross++
        }
      }
      if (j.type !== 'assistant' || !j.message) continue
      for (const b of inhalt) {
        if (b.type === 'tool_use') {
          let name = b.name
          if (name === 'Bash' || name === 'PowerShell') {
            const cmd = String(b.input?.command || '')
            name +=
              /vitest|test/.test(cmd) ? ':test'
              : /git /.test(cmd) ? ':git'
              : /tsc|typecheck|lint|eslint/.test(cmd) ? ':check'
              : /supabase|db:/.test(cmd) ? ':supabase'
              : /grep|rg |cat |sed -n|head|tail|Get-Content/.test(cmd) ? ':read'
              : ''
          }
          namen.set(b.id, name)
        }
        if (b.type === 'text' && b.text?.trim()) {
          if (imFenster) texte.push(b.text)
          for (const l of b.text.split('\n')) {
            const s = l.trim()
            if (s.startsWith('**Model:**') || s.startsWith('**Next:**')) letzte = s
          }
        }
      }
      const u = j.message.usage
      const id = j.message.id
      const modell = j.message.model
      if (!u || !id || gesehen.has(id) || modell === '<synthetic>') continue
      gesehen.add(id)
      const lesen = u.cache_read_input_tokens || 0
      const schreiben = u.cache_creation_input_tokens || 0
      const roh = u.input_tokens || 0
      const gross = lesen + schreiben + roh
      const ts = Date.parse(j.timestamp)

      if (!ersterGesehen) {
        ersterGesehen = true
        if (imFenster) erste.push(gross)
      }
      if (imFenster && schreiben > 40000) {
        let ursache
        if (!vorher) ursache = 'session start'
        else if (vorher.model !== modell) ursache = 'model switch'
        else if (komprimiert) ursache = 'after compaction'
        else if (ts - vorher.ts > 3600e3) ursache = 'pause > 1 h'
        else if (ts - vorher.ts > 300e3) ursache = 'pause 5-60 min'
        else ursache = 'other (effort or context changed?)'
        const r = (neuaufbau[ursache] ??= { n: 0, tok: 0 })
        r.n++
        r.tok += schreiben
      }
      komprimiert = false
      vorher = { model: modell, ts }
      if (!imFenster) continue

      const stufe = SCHRITTE.find(([, grenze]) => gross <= grenze)[0]
      kontext[stufe].calls++
      const p = PRICES[modell]
      if (!p) {
        ohnePreis[modell] = (ohnePreis[modell] || 0) + 1
        continue
      }
      const preis = (lesen / 1e6) * p.read + (schreiben / 1e6) * p.in * 2 + (roh / 1e6) * p.in + ((u.output_tokens || 0) / 1e6) * p.out
      const schluessel = `${modell.replace('claude-', '')} | ${modell.includes('opus') ? grund(letzte) : '-'}`
      const k = (kosten[schluessel] ??= { calls: 0, cost: 0 })
      k.calls++
      k.cost += preis
      gesamt += preis
      aufrufe++
      kontext[stufe].cost += preis
    }
    abschliessen()
  }

  console.log(`Folder ${dir}`)
  console.log(`${dateien.length} transcripts of the last ${tage} days, ${aufrufe} priced calls, total $${gesamt.toFixed(0)} (API list prices, only a proxy for the quota)`)
  if (Object.keys(ohnePreis).length) console.log('without a price (counted in context sizes only): ' + Object.entries(ohnePreis).map(([m, n]) => `${m} ${n}`).join(', '))

  console.log('\n1. Cost per model and reason (Opus: reason of the last Model/Next line)')
  const proModell = {}
  for (const [k, v] of Object.entries(kosten)) {
    const m = k.split(' | ')[0]
    proModell[m] = (proModell[m] || 0) + v.cost
  }
  for (const [k, v] of Object.entries(kosten).sort((a, b) => b[1].cost - a[1].cost))
    console.log(`  ${k.padEnd(44)} ${String(v.calls).padStart(6)} calls  $${v.cost.toFixed(0).padStart(5)}  ${prozent(v.cost, gesamt)}`)
  console.log('  per model: ' + Object.entries(proModell).map(([m, c]) => `${m} ${prozent(c, gesamt)}`).join(', '))

  console.log('\n2. Context size per call')
  for (const [name] of SCHRITTE) {
    const s = kontext[name]
    if (s.calls) console.log(`  ${name.padEnd(10)} ${String(s.calls).padStart(6)} calls  ${prozent(s.cost, gesamt)} of the cost`)
  }
  if (erste.length) console.log(`  base (first call of a session): min ${Math.min(...erste)}, median ${quantil(erste, 0.5)} tokens, ${erste.length} sessions`)

  console.log('\n3. Cache rebuilds over 40k tokens')
  for (const [g, r] of Object.entries(neuaufbau).sort((a, b) => b[1].tok - a[1].tok))
    console.log(`  ${g.padEnd(36)} ${String(r.n).padStart(5)}x  ${(r.tok / 1e6).toFixed(1)}M tokens`)

  console.log('\n4. Tool results per tool')
  const zeichen = Object.values(werkzeuge).reduce((s, w) => s + w.ch, 0)
  for (const [k, w] of Object.entries(werkzeuge).sort((a, b) => b[1].ch - a[1].ch).slice(0, 15))
    console.log(`  ${k.padEnd(34)} ${String(w.n).padStart(6)}x  ${(w.ch / 1e6).toFixed(1).padStart(5)}M chars  ${prozent(w.ch, zeichen).padStart(7)}  avg ${Math.round(w.ch / w.n)}  >20k: ${w.gross}`)
  console.log(`  total ${(zeichen / 1e6).toFixed(0)}M characters`)

  console.log('\n5. Answers (closing text of a turn)')
  const schluss = antworten.map(t => t[t.length - 1])
  const laengen = schluss.map(t => t.length)
  const prosa = schluss.filter(t => !/^\s*([-*] |\||#|\*\*|>|```)/m.test(t)).length
  const proTurn = antworten.map(t => t.length)
  console.log(`  turns ${antworten.length}; closing text characters: median ${quantil(laengen, 0.5)}, p75 ${quantil(laengen, 0.75)}, p90 ${quantil(laengen, 0.9)}`)
  console.log(`  pure prose (no list, table, bold, quote or code): ${prozent(prosa, schluss.length)}`)
  console.log(`  texts per turn: median ${quantil(proTurn, 0.5)}, p90 ${quantil(proTurn, 0.9)}`)
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
