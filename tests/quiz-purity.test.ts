import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Purity checks for src/core/quiz (pop-quiz spec, task 9.2).
 * Validates: Requirements 2.6, 11.2, 11.3
 */

const QUIZ_DIR = join(process.cwd(), 'src', 'core', 'quiz')

/** Remove comments; optionally blank string/template contents too. */
function strip(source: string, keepStrings: boolean): string {
  let out = ''
  let i = 0
  const n = source.length
  while (i < n) {
    const c = source[i]
    const next = source[i + 1]
    if (c === '/' && next === '/') {
      while (i < n && source[i] !== '\n') i++
    } else if (c === '/' && next === '*') {
      i += 2
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') out += '\n'
        i++
      }
      i += 2
    } else if (c === "'" || c === '"' || c === '`') {
      const quote = c
      let literal = quote
      i++
      while (i < n && source[i] !== quote) {
        if (source[i] === '\\') {
          literal += source[i] + (source[i + 1] ?? '')
          i += 2
          continue
        }
        if (quote !== '`' && source[i] === '\n') break
        literal += source[i]
        i++
      }
      literal += quote
      i++
      out += keepStrings ? literal : quote + quote
    } else {
      out += c
      i++
    }
  }
  return out
}

const files = readdirSync(QUIZ_DIR, { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile() && /\.(ts|tsx)$/.test(e.name))
  .map((e) => join(e.parentPath, e.name))

describe('src/core/quiz purity', () => {
  it('finds quiz source files to check', () => {
    expect(files.length).toBeGreaterThan(0)
  })

  it('strip helper ignores comments and strings', () => {
    const src = "// fetch(x)\n/* React any */ const a = 'fetch(' + `any`;\nconst b = 1"
    const code = strip(src, false)
    expect(code).not.toMatch(/fetch|React|any/)
    expect(code).toContain('const b = 1')
  })

  for (const file of files) {
    const name = file.slice(QUIZ_DIR.length + 1)
    describe(name, () => {
      const raw = readFileSync(file, 'utf8')
      const withStrings = strip(raw, true)
      const code = strip(raw, false)

      it('has no React imports', () => {
        const specifiers = [
          ...withStrings.matchAll(/\b(?:import|export)\b[^;'"]*?\bfrom\s*(['"`])([^'"`]+)\1/g),
          ...withStrings.matchAll(/\bimport\s*(['"`])([^'"`]+)\1/g),
          ...withStrings.matchAll(/\b(?:import|require)\s*\(\s*(['"`])([^'"`]+)\1/g),
        ].map((m) => m[2] ?? '')
        const react = specifiers.filter((s) => /^(react|react-dom|react\/.*|react-dom\/.*|@react-.*)$/.test(s))
        expect(react).toEqual([])
        expect(code).not.toMatch(/\bReact\b/)
      })

      it('makes no network calls', () => {
        expect(code).not.toMatch(/\bfetch\s*\(/)
        expect(code).not.toMatch(/\bXMLHttpRequest\b/)
        expect(code).not.toMatch(/\bWebSocket\b/)
        expect(code).not.toMatch(/\bnavigator\s*\.\s*sendBeacon\b/)
      })

      it('has no `any` type annotations', () => {
        const patterns = [
          /:\s*any\b/, // annotation
          /\bas\s+any\b/, // assertion
          /<\s*any\s*[,>[]/, // generic argument
          /[,<]\s*any\s*>/, // generic argument tail
          /\bany\s*\[\]/, // any[]
          /\|\s*any\b|\bany\s*\|/, // unions
          /=>\s*any\b/, // return type
        ]
        for (const p of patterns) expect(code, String(p)).not.toMatch(p)
      })
    })
  }
})
