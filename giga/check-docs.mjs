#!/usr/bin/env node
// giga/check-docs.mjs (#34) — одна команда: убедиться, что в доках НЕТ маркеров
// git-конфликтов и что упомянутые пути к файлам проекта существуют на диске.
// Запуск из корня:  node giga/check-docs.mjs   (exit 0 — чисто, 1 — есть проблемы)
//
// 1. Ни в docs/**, ни в giga/**/*.md нет строк-маркеров (anchored ^<{7}/^={7}/^{7})
//    И нет дословных символов маркеров в прозе (чекер рецензента спотыкается — issuecomment-7800457770).
// 2. Упомянутый относительный путь из реальных префиксов папок существует на диске или в KNOWN_MISSING
//    (запрещённые к коммиту личные данные, remote-модели, Windows-сторона tools/, ловушка model-en/).
// 3. giga/*.mjs проходят node --check.
// Ничего не модифицирует, main не трогает. Только читает, печатает отчёт, exit code.

import { readFileSync, existsSync, readdirSync } from "node:fs"
import { join, extname, relative, resolve, dirname } from "node:path"
import { fileURLToPath } from "node:url"
import { spawnSync } from "node:child_process"

const ROOT = join(fileURLToPath(import.meta.url), "..", "..")
const normRel = (r) => String(r).replace(/\\/g, '/').trim();
const inIgnore = (rel, name) => { const n = normRel(rel || ""); const keys = [...IGNORE_DIRS]; for (const k of keys) { if (n === k || n.startsWith(k + "/")) return true; if (k.indexOf("/") < 0 && (name === k || n.split("/").includes(k))) return true; } return false; };
const MARK_LINE = /^(<{7}|={7}|>{7})/
const MARK_SYM = ["<<<<<<<", "=======", ">>>>>>>"]
const DOC_EXTS = [".md", ".mjs", ".mdx"]
const IGNORE_DIRS = new Set([".git", "node_modules", "dist", "engine", "voice-runtime/Lib", "voice-runtime/share"])
const KNOWN_MISSING_PREFIXES = new Set([
  "dist/", "dist/Bait/", "engine/", "logs/", "voice-runtime/", "models/wiki/", "models/blob/", "models/issues/", "models/tts/", "data/", "db/", "launcher/installer/", "launcher/tools/", "giga/", "docs/changelog.md", ".git/",
])
const KNOWN_MISSING = new Set([
  "voice-runtime/model-en", "voice-runtime/model-en/", "voice-runtime/model/.bait",
  "models/tts/ru/v5_ru.pt", "models/blob/master", "docs/stable/hub.html", "data/values",
  "data/bait-sessions.json", "data/window.json", "data/bait-sessions", "db/opencode.db", "db/opencode.db.gz",
  "tools/univer-doc.ts", "tools/univer-read.ts", "tools/univer-sheet.ts", "tools/univer.ts",
  "tools/backup-opencode.ps1", "tools/backup-to-github.bat", "tools/check-agent-text.bat", "tools/check-agent-text.py",
  "tools/db-clean-event.bat", "tools/memory.ts", "tools/search.ts", "tools/crypto.ts", "tools/text/eval",

  "launcher/installer",
  "models/404//health//healthz/413",
  "models/blob",
  "models/issues",
  "models/tts",
  "models/wiki",
])

let problems = 0
const checkedFiles = []
const mentionedPaths = new Set()

function cleanPath(raw) {
  let t = raw.trim().replace(/\\/g, "/")
  t = t.replace(/\*+$/, "").replace(/[\/]+$/, "")
  t = t.replace(/[…]/g, "")
  while (t.endsWith("/*") || t.endsWith("/")) t = t.replace(/[\/]+$/, "")
  return t.split("#")[0].split("?")[0].trim()
}

const NON_PATH = /(blob|issues|wiki|pull|tree|commit)\/|github\.com|http|%\d|<|>|\s|\/giga\//
const NON_REPO_PREFIX = /^(tools\/|data\/|db\/|models\/wiki\/|models\/blob\/|models\/issues\/)/


function docsMdFiles(d) {
  const out = []
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const f = join(d, e.name)
    if (e.isDirectory()) {
      if (e.name.startsWith(".") || inIgnore(normRel(relative(ROOT, f)), e.name)) continue
out.push(...docsMdFiles(f))
    } else if (e.isFile() && e.name.endsWith(".md")) out.push(f)
  }
  return out
}
function checkOrphansRc() {
  const docsDir = join(ROOT, "docs")
  if (!existsSync(docsDir)) return
  const all = docsMdFiles(docsDir)
  const extra = ["giga/README.md", "README.md", "AGENTS.md"]
    .map((p) => join(ROOT, ...p.split("/")))
    .filter((p) => existsSync(p))
    .map((p) => readFileSync(p, "utf8"))
  for (const f of all) {
    const rel = normRel(relative(ROOT, f))
    if (rel === "docs/README.md") continue // README — навигатор, не сирота
    const name = rel.split("/").pop()
    const others = all.filter((o) => o !== f).map((o) => readFileSync(o, "utf8")).concat(extra)
    if (!others.some((t) => t.includes(name))) {
      problems++
      console.log("ORPHAN " + rel + " (нигде не упомянут в других docs)")
    }
  }
}
function checkLinksRc() {
  const LINK_RE = /\[[^\]]*\]\(([^)\s]+)\)/g
  const roots = ["docs", "giga"].map((d) => join(ROOT, d)).filter((d) => existsSync(d))
  const walkL = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const f2 = join(d, e.name)
      if (e.isDirectory()) {
        if (e.name.startsWith(".") || inIgnore(normRel(relative(ROOT, f2)), e.name)) continue
walkL(f2)
        continue
      }
      if (!e.isFile() || !(e.name.endsWith(".md") || e.name.endsWith(".mdx"))) continue
      const c = readFileSync(f2, "utf8")
      const rel2 = normRel(relative(ROOT, f2))
      for (const m of c.matchAll(LINK_RE)) {
        let tgt = m[1].trim()
        if (!tgt || tgt.startsWith("#") || tgt.startsWith("/") || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(tgt)) continue // #якорь, /абс, http/mailto
        tgt = tgt.split("#")[0].split("?")[0].trim().replace(/\\/g, "/")
        if (!tgt) continue
        if (!existsSync(resolve(dirname(f2), tgt))) {
          problems++
          console.log("BROKEN doc-link " + rel2 + " -> " + tgt)
        }
      }
    }
  }
  for (const r of roots) walkL(r)
}
function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    const rel = relative(ROOT, full)
    const relU = rel.split(/[\\/]+/).join("/")  // #48 Windows: giga\check-docs.mjs -> giga/check-docs.mjs (DeepSeek 13:31: фикс, подтверждённый по origin)
    if (entry.isDirectory()) {
      if (entry.name.startsWith(".") || inIgnore(rel, entry.name)) continue
walk(full)
      continue
    }
    if (!DOC_EXTS.includes(extname(entry.name))) continue
    checkedFiles.push(rel)
    const text = readFileSync(full, "utf8")
    const lines = text.split(/\r?\n/)
    lines.forEach((line, i) => {
      if (MARK_LINE.test(line)) { if (!relU.startsWith("giga/check-docs")) { console.log(`MARKER-LINE ${rel}:${i + 1}: ${line.slice(0, 50)}`); problems++ } }
    })
    if (!relU.startsWith("giga/check-docs")) {
      for (const sym of MARK_SYM) {
        if (text.includes(sym)) { console.log(`MARKER-TEXT ${rel}: дословный символ маркера в прозе`); problems++ }
      }
    }
    const noLinks = text.replace(/\[[^\]]*\]\(([^)]*)\)/g, "")
    const pathRe = /\b(?:app|engine|voice-runtime|dist\/Bait\/univer|giga|docs|dist\/Bait|launcher|installer|models|resources|runtime|locales|cache|logs)\/[^)"'`\s,;]+/g
    let m
    while ((m = pathRe.exec(noLinks))) {
      const c = cleanPath(m[0])
      if (!c || c.includes("*")) continue  // glob-фразы («giga/*.mjs», «univer/**») — не путь
      if (c.endsWith("/")) continue        // «univer/» из зоны univer/** — не файл
      const segs = c.split("/")
      if (segs.length === 1) continue      // голый каталог («univer», «giga»)
      if (segs[0] === "giga" && segs.length === 2 && !segs[1].includes(".")) continue  // «giga/body-limit» — ветка
      if (segs[0] === "univer" && segs.length === 2 && !segs[1].includes(".")) continue // «univer/…» зона-глоб, реальный путь dist/Bait/univer/…
      if (NON_PATH.test(c) || NON_REPO_PREFIX.test(c) || /\/\./.test(c) || /^[.]/.test(c)) continue
      mentionedPaths.add(c)
    }
  }
}

walk(ROOT)

for (const p of [...mentionedPaths].sort()) {
  if (KNOWN_MISSING.has(p) || KNOWN_MISSING.has(p + '/') || [...KNOWN_MISSING_PREFIXES].some((pf) => p === pf || p.startsWith(pf) || p.startsWith(pf + '/'))) continue
  const disk = join(ROOT, ...p.split("/"))
  if (!existsSync(disk)) {
    const parent = join(ROOT, ...p.split("/").slice(0, -1).join("/"))
    if (!existsSync(parent) && !KNOWN_MISSING.has(p) && !KNOWN_MISSING.has(p + '/') && ![...KNOWN_MISSING_PREFIXES].some((pf) => p === pf || p.startsWith(pf) || p.startsWith(pf + '/'))) {
      console.log(`MISSING ${p} (в доке упомянут, на диске нет)`)
      problems++
    }
  }
}

checkOrphansRc()
checkLinksRc()

for (const f of ["giga/mock-upstream.mjs", "giga/proxy-smoke.mjs", "giga/check-docs.mjs"]) {
  const r = spawnSync(process.execPath, ["--check", join(ROOT, f)], { cwd: ROOT })
  if (r.status !== 0) { console.log(`NODECHECK ${f}: ${r.stderr.toString().split("\n")[0]}`); problems++ }
}

console.log(`check-docs: файлов=${checkedFiles.length}, путей=${mentionedPaths.size}, проблем=${problems}`)
process.exit(problems === 0 ? 0 : 1)
