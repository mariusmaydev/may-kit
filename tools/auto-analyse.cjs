#!/usr/bin/env node
// Why did the may-kit-panel's auto mode act, or not, at a turn's end? Two sources:
//
//   node tools/auto-analyse.cjs transkripte [<projects-dir>] [<since, ISO date>]
//     Reads the transcripts (~/.claude/projects/*/*.jsonl by default) and lists every turn's end of the
//     main loop whose answer carried a hint auto mode acts on (review recommendation, compact hint,
//     "**Next:**" switch, escalation), and what came next: the panel's order, a compaction, the
//     person's own prompt. "fragt" marks an answer that asks the person something (auto mode then
//     holds the model switch; since 0.6.0 it compacts without the order to go on).
//
//   node tools/auto-analyse.cjs protokoll
//     Prints the panel's own protocol (since 0.6.0): each turn's end with a hint while auto mode was on,
//     with the reason it acted or not, the session and the panel version. It lives in the panel's store,
//     ~/.claude/plugins/store/may-kit-panel_*.json, on each machine its own.
//
// Reads only; writes nothing.

const fs = require('fs')
const os = require('os')
const path = require('path')

const [modus = 'transkripte', ...rest] = process.argv.slice(2)

if (modus === 'protokoll') protokoll()
else if (modus === 'transkripte') transkripte(rest[0] || path.join(os.homedir(), '.claude', 'projects'), rest[1] || '2026-11-19')
else {
  console.error('Usage: node tools/auto-analyse.cjs transkripte [<projects-dir>] [<since>] | protokoll')
  process.exit(2)
}

function protokoll() {
  const dir = path.join(os.homedir(), '.claude', 'plugins', 'store')
  const dateien = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => /^may-kit-panel_.*\.json$/.test(f)) : []
  if (dateien.length === 0) return console.log(`No panel store in ${dir}`)
  for (const f of dateien) {
    let liste = []
    try {
      // the store file holds each key with its value
      const wert = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).autoProtokoll
      liste = Array.isArray(wert) ? wert : []
    } catch (err) {
      console.log(`${f}: unreadable (${err.message})`)
      continue
    }
    console.log(`${f}: ${liste.length} entries`)
    const zaehlung = {}
    for (const e of liste) {
      zaehlung[e.grund] = (zaehlung[e.grund] || 0) + 1
      console.log(`  ${new Date(e.at).toISOString().slice(0, 16)}  ${e.sitzung}  v${e.version}  ${e.art.padEnd(10)} ${e.grund}`)
    }
    console.log('  by reason:', zaehlung)
  }
}

function transkripte(root, seitText) {
  const seit = new Date(seitText).getTime()
  if (!Number.isFinite(seit)) {
    console.error(`Not a date: ${seitText}`)
    process.exit(2)
  }
  const dateien = []
  for (const d of fs.readdirSync(root)) {
    const p = path.join(root, d)
    if (!fs.statSync(p).isDirectory()) continue
    for (const f of fs.readdirSync(p)) {
      const datei = path.join(p, f)
      if (f.endsWith('.jsonl') && fs.statSync(datei).isFile() && fs.statSync(datei).mtimeMs >= seit) dateien.push(datei)
    }
  }

  const text = m => {
    const c = m?.message?.content
    if (typeof c === 'string') return c
    if (Array.isArray(c)) return c.filter(x => x.type === 'text').map(x => x.text).join('\n')
    return ''
  }
  const hatTool = m => Array.isArray(m?.message?.content) && m.message.content.some(x => x.type === 'tool_use')
  const istToolResult = m => Array.isArray(m?.message?.content) && m.message.content.some(x => x.type === 'tool_result')
  const sekunden = (a, b) => Math.round((new Date(a) - new Date(b)) / 1000)

  // the panel's own reading (hooks/register.tsx: eskaliert, modellAus, reviewAus, compactAus)
  const art = t =>
    /OPUS ESCALATION RECOMMENDED|OPUS-ESKALATION EMPFOHLEN/.test(t)
      ? 'eskalation'
      : /\*\*(Next|Weiter):\*\*/.test(t) && /\/model`?\s*(→|->)/.test(t)
        ? 'next'
        : /REVIEW RECOMMENDATION|REVIEW-EMPFEHLUNG/.test(t) && /(Opus review recommended|Opus-Review empfohlen):\s*(Yes|Ja)/i.test(t)
          ? 'review'
          : /Compact now|Jetzt komprimieren/.test(t)
            ? 'compact'
            : null
  // the panel's offeneFrage: a question mark that ends a sentence, outside code and hint lines
  const fragt = t =>
    /\?(?=[\s"'“”’«»‹›)\]*_|<]|$)/m.test(
      t
        .replace(/```[\s\S]*?```/g, '')
        .split('\n')
        .filter(z => !/^\*\*(?:Compact now|Jetzt komprimieren|Next|Weiter|Model|Modell):\*\*|^Plan:/.test(z.trim()))
        .map(z => z.replace(/`[^`]*`/g, ''))
        .join('\n'),
    )

  const stats = {}
  const faelle = []
  for (const datei of dateien) {
    const L = fs
      .readFileSync(datei, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map(l => {
        try {
          return JSON.parse(l)
        } catch {
          return null
        }
      })
      .filter(o => o && !o.isSidechain && ['user', 'assistant', 'system'].includes(o.type))
    for (let i = 0; i < L.length; i++) {
      const o = L[i]
      if (o.type !== 'assistant' || hatTool(o) || !text(o).trim()) continue
      if (new Date(o.timestamp).getTime() < seit) continue
      // a turn's end: what follows is no tool result and no further assistant message
      let j = i + 1
      while (j < L.length && L[j].type === 'assistant' && !text(L[j]).trim() && !hatTool(L[j])) j++
      const nx = L[j]
      if (nx && nx.type === 'assistant') continue
      if (nx && nx.type === 'user' && istToolResult(nx)) continue
      const a = art(text(o))
      if (!a) continue
      // what came next: the first prompt, a local command, or a compaction
      let folgt = 'nothing (transcript ends)'
      for (let k = j; k < L.length; k++) {
        const r = L[k]
        if (r.type === 'system' && r.subtype === 'compact_boundary') {
          const start = new Date(r.timestamp) - (r.compactMetadata?.durationMs ?? 0)
          folgt = `compact(${r.compactMetadata?.trigger}, start +${Math.round((start - new Date(o.timestamp)) / 1000)}s)`
          break
        }
        if (r.type !== 'user' || istToolResult(r) || r.isMeta || r.isCompactSummary) continue
        const t = text(r)
        if (!t.trim() || /^<(local-command|command-name|system-reminder)/.test(t.trim())) {
          const befehl = t.match(/<command-name>\/?(compact|model|effort)/)
          if (befehl) {
            folgt = `cmd:${befehl[1]}${r.origin?.kind === 'plugin' ? '(panel)' : '(person?)'} +${sekunden(r.timestamp, o.timestamp)}s`
            break
          }
          continue
        }
        const von = r.origin?.kind === 'plugin' ? `panel:${r.origin.name}` : r.origin?.kind ?? 'person?'
        folgt = `${von} +${sekunden(r.timestamp, o.timestamp)}s: ${t.slice(0, 50).replace(/\n/g, ' ')}`
        break
      }
      const f = fragt(text(o))
      const panel = /^(panel|cmd:.*\(panel\)|compact)/.test(folgt)
      const k = `${a} | ${panel ? 'auto/panel' : 'person'}${f ? ' | fragt' : ''}`
      stats[k] = (stats[k] || 0) + 1
      faelle.push({ datei: `${path.basename(path.dirname(datei)).slice(-25)}/${path.basename(datei).slice(0, 8)}`, zeit: o.timestamp, a, f, folgt, entry: o.entrypoint })
    }
  }
  console.log(stats)
  for (const b of faelle) console.log(`${b.zeit.slice(5, 16)} ${b.entry ?? ''} ${b.datei} [${b.a}${b.f ? ',fragt' : ''}] -> ${b.folgt}`)
}
