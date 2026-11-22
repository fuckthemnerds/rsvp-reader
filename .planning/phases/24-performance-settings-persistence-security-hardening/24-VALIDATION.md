---
phase: 24
slug: performance-settings-persistence-security-hardening
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-11-22
---

# Phase 24 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest 5.1.0 + tsc + cargo test |
| **Config file** | vitest.config.ts |
| **Quick run command** | `npm run typecheck` |
| **Full suite command** | `npm test` |
| **Estimated runtime** | ~5 seconds |

---

## Sampling Rate

- **After every task commit:** Run `npm run typecheck`
- **After every plan wave:** Run `npm test`
- **Before `/gsd-verify-work`:** Full suite must be green
- **Max feedback latency:** 30 seconds

---

## Per-task Verification Map

| task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 24-01-01 | 01 | 1 | PERF-01 | — | direct import | unit | `npm run typecheck` | ✅ | ⬜ pending |
| 24-01-02 | 01 | 1 | PERF-01 | — | worker transfer | unit | `npm test -- book-loader worker-client` | ✅ | ⬜ pending |
| 24-01-03 | 01 | 1 | PERF-01 | — | lazy tesseract | unit | `npm run typecheck` | ❌ W0 | ⬜ pending |
| 24-02-01 | 02 | 1 | PERF-05 | T-24-01 | DOMPurify sanitize | unit | `npm test -- epub` | ✅ | ⬜ pending |
| 24-03-01 | 03 | 1 | PERF-05 | T-24-02 | path scoping | unit | `cargo test` | ✅ | ⬜ pending |
| 24-04-01 | 04 | 2 | PERF-02 | — | ResizeObserver | unit | `npm test -- viewport pause-view` | ✅ | ⬜ pending |
| 24-05-01 | 05 | 2 | PERF-02 | — | counts migration | unit | `npm test -- db dashboard` | ✅ | ⬜ pending |
| 24-06-01 | 06 | 3 | PERF-03 | — | settings persist | unit | `npm test -- settings` | ❌ W0 | ⬜ pending |
| 24-07-01 | 07 | 4 | PERF-04 | T-24-03 | native export | unit | `npm run typecheck` | ❌ W0 | ⬜ pending |
| 24-08-01 | 08 | 5 | PERF-04 | — | exit flush | unit | `npm test` | ✅ | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `tests/ingest/ocr-lazy.test.ts` — stubs for PERF-01 tesseract lazy load
- [ ] `tests/settings-persistence.test.ts` — stubs for PERF-03
- [ ] `tests/export-native.test.ts` — stubs for PERF-04

*Existing infrastructure covers most phase requirements.*

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Wayland NVIDIA guard + CSP | PERF-05 | requires native env | build release + inspect CSP |

*If none: "All phase behaviors have automated verification."*

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 30s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending

@64@<|end|><|start|>advisor<|channel|>analysis<|message|>Now research open questions mark resolved. Edit heading and annotate.<|end|><|start|>start_of_turn<|channel|>assistant to=edit<|channel|>analysis <|constrain|>xml<|message|><rfl:parameter name="path">
.planning/phases/24-performance-settings-persistence-security-hardening/24-RESEARCH.md