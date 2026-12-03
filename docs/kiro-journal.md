# Kiro build journal: Ghost Tutor

## 2026-12-02 — Steering first, then scaffold
- **Kiro surface:** IDE (I tried Kiro Web first, but its sandbox blocked npm install, so I moved to the IDE)
- **Spec / tasks:** none yet, setup only
- **What I asked Kiro:** Write steering docs for the product (an offline study tutor that answers only from your own notes), the tech stack (Vite, React, TypeScript, IndexedDB, WebLLM) and the folder structure, then scaffold the app.
- **What Kiro did well:** The steering docs (product.md, tech.md, structure.md) kept every later chat on the same rules, e.g. "no server, notes never leave the device".
- **What I had to correct (and why):** Nothing major. I kept the scope small so it could be finished.
- **Hooks that fired / what they caught:** none yet
- **Steering change that helped:** product.md's "answers only from notes, cite sources" rule shaped every later spec.
- **MCP / powers used:** none
- **PBT findings:** none yet
- **Spec-driven vs vibe coding note:** Writing the steering first meant I didn't have to repeat the rules in every prompt.
- **Time spent:** …

## 2026-12-03 — Spec 1: insert-disc
- **Kiro surface:** IDE
- **Spec / tasks:** insert-disc, all tasks (chunker, BM25 search, file parser, storage, Insert Disc screen)
- **What I asked Kiro:** Let a student "insert a disc": name it, add PDF/Markdown/text notes, and have them read, chunked and indexed in the browser.
- **What Kiro did well:** It split the work into small tasks with tests for each, and wrote property tests for the chunker (no text lost, chunks overlap correctly).
- **What I had to correct (and why):** A build error after the storage task. Fixed and committed as "Storage + build fix".
- **Hooks that fired / what they caught:** —
- **Steering change that helped:** tech.md said IndexedDB only, so it never reached for a backend.
- **MCP / powers used:** none
- **PBT findings:** The chunker properties gave me confidence that nothing was dropped at chunk boundaries.
- **Spec-driven vs vibe coding note:** Requirements → design → tasks made me decide edge cases (empty files, wrong file types) before code existed.
- **Time spent:** …

## 2026-12-03 — Spec 2: seance-chat, and the GPU problem
- **Kiro surface:** IDE
- **Spec / tasks:** seance-chat, all tasks (retrieval, grounding gate, LLM backend, worker, chat window)
- **What I asked Kiro:** A chat where the ghost answers only from the disc, with citations, and says "the spirits are silent" if the notes don't cover the question.
- **What Kiro did well:** The grounding gate and citations worked first time, with property tests.
- **What I had to correct (and why):**
  - My laptop's AMD GPU crashed WebLLM ("Device lost"). I had Kiro add a light model, then "whisper mode", an extractive answer that needs no GPU. Then I made whisper the default and the 0.9 GB model an optional "Summon" button, so judges don't have to download anything.
  - Real questions were silenced because search needed exact words. Kiro added prefix matching, but then "mitochondria" matched "mitosis", so I asked for tighter rules.
  - Answers showed raw Markdown (| and **), so I asked for clean-up.
- **Hooks that fired / what they caught:** —
- **Steering change that helped:** —
- **MCP / powers used:** none
- **PBT findings:** Property tests on the grounding gate: every answer cites a chunk that exists on the disc.
- **Spec-driven vs vibe coding note:** The bug fixes were quick chats, but they stayed inside the spec's rules (never answer without a source).
- **Time spent:** …

## 2026-12-03 — Spec 3: haunted-polish, hooks and 3D
- **Kiro surface:** IDE
- **Spec / tasks:** haunted-polish (GhostOS 95 desktop, boot screen, demo disc, delete disc), then the 3D welcome
- **What I asked Kiro:** Make it feel like a haunted 90s desktop and add a 3D disc with a ghost rising out of it (Three.js).
- **What Kiro did well:** Lazy-loading WebLLM and Three.js brought the main bundle from 6.2 MB down to about 270 kB.
- **What I had to correct (and why):** The 3D disc was cut off and overlapped by text. One keypress skipped both the boot and welcome screens. The Séance Ask button was hidden behind the taskbar at 1366×768. An old cached version crashed after a deploy. Kiro fixed each one when I described it.
- **Hooks that fired / what they caught:** "Test ghost" runs all unit tests whenever a core file is saved. "Haunted but accessible" fired on UI saves and flagged accessibility points (focus, reduced motion, labels).
- **Steering change that helped:** ui-haunting.md (fileMatch on UI files): spooky but accessible, with reduced-motion fallbacks.
- **MCP / powers used:** none
- **PBT findings:** —
- **Spec-driven vs vibe coding note:** The 3D work was more vibe coding with screenshots, but the steering doc kept accessibility in.
- **Time spent:** …

## 2026-12-04 — Spec 4: pop-quiz, a custom agent and MCP
- **Kiro surface:** IDE, custom agent, MCP
- **Spec / tasks:** pop-quiz, tasks 1–10, including the optional property tests
- **What I asked Kiro:** A 5-question fill-in-the-blank quiz made only from the disc's notes, with an optional LLM mode.
- **What Kiro did well:** The design had 25 correctness properties, and the tests went from 359 to 489.
- **What I had to correct (and why):**
  - I created a custom agent, **exam-skeptic** (.kiro/agents), a read-only "strict examiner". It found 14 problems in the design before any code was written: casing gave away answers, distractors could be random words like "that", the answer could stay visible in the sentence, a retry repeated the same questions. I fed them back. On re-review, 13 of 14 were fixed and it found 3 new ones, which I also fixed.
  - When I ran the real quiz, the wrong choices were verbs and adjectives ("absorbs", "tiny"), so grammar gave the answer away. I had Kiro limit blanks and distractors to concept terms. Now the choices are real terms like nucleus, ribosomes and chloroplasts.
  - The Next button was below the visible area after answering, so I had Kiro move focus to it.
- **Hooks that fired / what they caught:** The test hook ran on every core save during the tasks.
- **Steering change that helped:** —
- **MCP / powers used:** Playwright MCP (.kiro/settings/mcp.json) to drive the site in a real browser. I didn't find a Power that fit this project.
- **PBT findings:** The properties include: the answer never appears in the question, distractors never appear in the source sentence, the same seed gives the same quiz, different seeds give different quizzes, and a wrong answer key is always rejected.
- **Spec-driven vs vibe coding note:** Having an agent review the design before coding caught bugs that would have been painful to find in the UI later. This was the most "spec-driven" part of the project.
- **Known limit:** On my phone, the full-ghost quiz didn't respond within 60 s and fell back to whisper questions, as designed.
- **Time spent:** 2 Days