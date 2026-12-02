---
inclusion: always
---

# Product: Ghost Tutor

Ghost Tutor resurrects the 1990s CD-ROM learning disc as an offline, private AI tutor that
runs entirely in the browser. Students put their notes on subject "discs", ask grounded
questions, take spaced-repetition quizzes, and share discs as `.ghost` files.

## Users
Students with unreliable internet, shared or low-end laptops, and no budget for paid AI.
Assume a 1366×768 laptop with integrated graphics, or a mid-range Android phone.

## Non-negotiable principles
1. **Offline & private first.** User notes, embeddings, chats and quiz data never leave the
   device. No analytics, no remote logging, no external API calls in `src/core`.
2. **Grounded, never guessing.** Answers must come from retrieved chunks and show citations.
   If retrieval confidence is low, say "The spirits are silent" instead of answering.
3. **Spooky but usable.** Halloween effects must never hurt readability or accessibility.
   Every animation respects `prefers-reduced-motion`; text meets WCAG AA contrast.
4. **Judges must succeed in 30 seconds.** The demo disc and a clear first-run flow always work.

## Voice & copy
Playful haunted-retro tone ("Insert disc", "The ghost is thinking…", "Burn disc"), but
error messages always say plainly what went wrong and what to do next.

## Out of scope
User accounts, cloud sync, servers, payments, any feature needing an API key.
