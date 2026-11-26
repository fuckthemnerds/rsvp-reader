---
phase: 24
slug: performance-settings-persistence-security-hardening
status: passed
nyquist_compliant: true
wave_0_complete: true
created: 2026-11-22
updated: 2026-11-26
---

# Phase 24 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|---|---|
| **Framework** | vitest 5.0.5 + tsc + cargo test |
| **Config file** | vitest.config.ts |
| **Quick run command** | `npm run typecheck` |
| **Full suite command** | `npm test` |
| **Estimated runtime** | ~3 seconds |

---

## Sampling Rate

- **After every task commit:** Run `npm run typecheck`
- **After every plan wave:** Run `npm test`
- **Before `/gsd-verify-work`:** Full suite must be green
- **Max feedback latency:** 30 seconds

---

## Per-task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---|---|---|---|---|---|---|---|---|---|
| 24-01-01 | 01 | 1 | PERF-01 | — | direct import | unit | `npm run typecheck` | ✅ | ✅ passed |
| 24-01-02 | 01 | 1 | PERF-01 | — | worker transfer | unit | `npm test -- tests/ingest/worker-client.test.ts` | ✅ | ✅ passed |
| 24-01-03 | 01 | 1 | PERF-01 | — | lazy tesseract | unit | `npm test -- tests/ingest/ocr.test.ts` | ✅ | ✅ passed |
| 24-02-01 | 02 | 1 | PERF-05 | T-24-01 | DOMPurify sanitize | unit | `npm test -- tests/epub-sanitization.test.ts` | ✅ | ✅ passed |
| 24-03-01 | 03 | 1 | PERF-05 | T-24-02 | path scoping | unit | `cd src-tauri && cargo test` | ✅ | ✅ passed |
| 24-04-01 | 04 | 2 | PERF-02 | — | ResizeObserver & O(1) pause-view | unit | `npm test -- tests/viewport.test.ts tests/ui/pause-view.test.ts` | ✅ | ✅ passed |
| 24-05-01 | 05 | 2 | PERF-02 | — | counts migration & dashboard | unit | `npm test -- tests/db.test.ts tests/dashboard.test.ts` | ✅ | ✅ passed |
| 24-06-01 | 06 | 3 | PERF-03 | — | settings persist & sync-folder dedup | unit | `npm test -- tests/settings-persistence.test.ts` | ✅ | ✅ passed |
| 24-07-01 | 07 | 4 | PERF-04 | T-24-03 | native export & tx importBackup | unit | `npm test -- tests/db.test.ts tests/export-native.test.ts` | ✅ | ✅ passed |
| 24-08-01 | 08 | 5 | PERF-04 | — | exit flush | unit | `npm test -- tests/export-native.test.ts` | ✅ | ✅ passed |

*Status: ⬜ pending · ✅ passed · ❌ red · ⚠️ flaky*

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|---|---|---|---|
| Wayland NVIDIA guard + CSP | PERF-05 | requires native env | build release (`tauri build`) and inspect Wayland/NVIDIA session + CSP |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all missing references (`tests/settings-persistence.test.ts`, `tests/export-native.test.ts`)
- [x] No watch-mode flags
- [x] Feedback latency < 30s
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** passed (`npm run typecheck`, `npm run build`, `npm run lint`, `npm test` 47/47 files & 692/692 tests, `cargo test` 14/14 tests)
