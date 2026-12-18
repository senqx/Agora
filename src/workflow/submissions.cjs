'use strict'
// Reading what an agent handed in: the document inside a reply, whether it is code or
// a plan, the change set shown to reviewers and the version a repair starts from.
// Only follow the last submission's recorded choice. A repair can retain its parent.
function repairSource(events) {
  const latest = events.findLast(e => e.type === 'Submitted')
  if (!latest) return
  const choice = events.findLast(
    e => e.type === 'Repair comparison' && e.session === latest.session && e.version === latest.version
  )
  if (!choice) return latest
  const base = events.find(
    e =>
      e.type === 'Submitted' &&
      e.session === (choice.baseSession ?? latest.session) &&
      e.version === choice.baseVersion &&
      e.digest === choice.baseDigest
  )
  if (!base || base.id > latest.id) throw Error('Invalid repair base')
  return base
}

function changeSet(summary, context, files = []) {
  if (!summary?.trim() || !context?.trim()) throw Error('A proposal needs a description and review context')
  return {
    summary,
    context,
    files: files.map(({ path, base, before, after }) => {
      if (!path || typeof after !== 'string' || (base && typeof before !== 'string'))
        throw Error('Missing revision content')
      const old = base ? before.split('\n') : [],
        next = after.split('\n')
      let start = 0,
        end = 0
      while (start < old.length && start < next.length && old[start] === next[start]) start++
      while (end < old.length - start && end < next.length - start && old.at(-end - 1) === next.at(-end - 1)) end++
      const pre = Math.min(3, start),
        post = Math.min(3, end)
      const lines = [
        ...old.slice(start - pre, start).map(x => ' ' + x),
        ...old.slice(start, old.length - end).map(x => '-' + x),
        ...next.slice(start, next.length - end).map(x => '+' + x),
        ...next.slice(next.length - end, next.length - end + post).map(x => ' ' + x)
      ]
      return {
        path,
        base,
        status: base ? (before === after ? 'Unchanged' : 'Modified') : 'Added',
        added: next.length - start - end,
        removed: old.length - start - end,
        diff:
          '--- ' +
          (base || '/dev/null') +
          '\n+++ ' +
          path +
          '\n@@ -' +
          (old.length ? start - pre + 1 : 0) +
          ',' +
          (old.length - start - end + pre + post) +
          ' +' +
          (start - pre + 1) +
          ',' +
          (next.length - start - end + pre + post) +
          ' @@\n' +
          lines.join('\n')
      }
    })
  }
}
function isPlan(text) {
  try {
    const value = JSON.parse(
      text
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/, '')
    )
    return typeof value?.plan === 'string' && Array.isArray(value.tasks)
  } catch {
    return false
  }
}
function codeSubmission(text) {
  const src = text
    .trim()
    .replace(/^\x60{3}(?:javascript|js|css|html)?\s*/i, '')
    .replace(/\s*\x60{3}$/, '')
  return /(?:function\b|=>|\b(?:let|const|var|class)\s+\w+\s*[={]|<\w+[\s>]|[.#][\w-]+\s*\{)/.test(src)
}

// A model can wrap one document in prose and Markdown. Do not stitch
// together fragments, auto-close tags or select between competing drafts.
function submittedDocument(answer) {
  const text = answer.trim()
  const docs = [...text.matchAll(/<html\b/gi)]
  const ends = [...text.matchAll(/<\/html\s*>/gi)]
  if (docs.length !== 1 || ends.length !== 1 || docs[0].index > ends[0].index) return text
  const start = text.slice(0, docs[0].index).match(/<!doctype\s+html\s*>\s*$/i)?.index ?? docs[0].index
  return text.slice(start, ends[0].index + ends[0][0].length)
}
module.exports = { repairSource, changeSet, isPlan, codeSubmission, submittedDocument }
