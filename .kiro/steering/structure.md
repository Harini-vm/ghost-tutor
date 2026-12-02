---
inclusion: always
---

# Project structure

```
.kiro/                 # specs, steering, hooks — committed, never gitignored
docs/kiro-journal.md   # build journal: how Kiro was used each session
public/demo-disc.ghost # preloaded public-domain demo disc
src/
  core/                # pure logic, no React
    ingest/            # parsers (pdf, md, txt), chunker
    embed/             # embedding worker + client
    retrieve/          # vector search
    llm/               # LlmBackend interface, webllm.ts, ollama.ts, prompts.ts
    quiz/              # question generation, validation, leitner.ts
    disc/              # disc model, .ghost export/import, schema
    db/                # IndexedDB access
  ui/
    theme/             # tokens.css, CRT effects, fonts
    desktop/           # GhostOS 95 shell: windows, tray, disc drive
    features/          # insert-disc, seance, quiz, burn-disc screens
  workers/             # web worker entry points
tests/                 # *.test.ts unit, *.prop.test.ts property-based
e2e/                   # Playwright flows
```

## Naming
- Files: kebab-case. Components: PascalCase. Hooks: `useThing`.
- Property tests end in `.prop.test.ts` and sit next to the unit tests for the same module.
