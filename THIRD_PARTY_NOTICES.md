# Third-Party Notices & License Audit — rsvp-reader

Date of audit: 2026-12-13. This is an engineering audit record, not legal
advice. Re-run the checks when dependencies change.

## Project license

Application code is licensed under the **GNU General Public License v2.0 or
later (GPL-2.0-or-later)** — see [`LICENSE`](LICENSE)
(`Copyright (c) 2026 fuckthemnerds`). Every first-party source file
(`src/`, `tests/`, `scripts/`, `src-tauri/src/`, the tracked Android Kotlin
plugin, root configs, Nix files, `index.html`) carries:

```
// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
```

## Method

- **JavaScript:** licenses read from `package-lock.json` (the `dev` flag
  separates dev-only packages from the runtime set that Vite bundles into
  the shipped app).
- **Rust:** `cargo metadata` (inside `nix-shell shell.nix`) resolve graph;
  normal-dependency closure across **all targets** — 522 crates, including
  platform-specific crates (Windows/Android) not linked into a given
  binary. This is the conservative superset. No crate lacked a
  license/license-file field.
- **Bundled assets:** tracked files under `public/` and `src-tauri/icons/`.

## Findings

**No GPL-, LGPL-, or AGPL-licensed dependency code** was found in either
the JS or Rust runtime trees (LGPL appears only as one alternative in the
triple-licensed `r-efi`, where MIT is elected instead).

### License groups and the GPL-2.0-or-later route

| Group | Examples in this tree | GPLv2-compatible? | Distribution consequence |
|---|---|---|---|
| Permissive: MIT, MIT-0, BSD-2/3-Clause, ISC, Zlib, 0BSD, Unlicense, CC0-1.0, Unicode-3.0, CDLA-Permissive-2.0, BSL-1.0 | Most JS deps; Rust: `webpki-roots` (CDLA), Unicode crates | Yes | None beyond retaining notices. |
| Dual/multiple-choice (… OR MIT …) | `@tauri-apps/*` (MIT OR Apache-2.0); most Rust crates (MIT OR Apache-2.0) | Yes, by electing the MIT/permissive branch | Audit elects MIT where available. |
| Apache-2.0 only | JS runtime: `@mozilla/readability`, `pdfjs-dist`, `tesseract.js` (+`tesseract.js-core`, `idb-keyval`, `wasm-feature-detect`); Rust: `tao`, `sync_wrapper`, `borsh-derive` | **No** for GPLv2; **yes** for GPLv3 | A binary combining these **must not be conveyed under GPLv2-only terms**. The “or later” grant allows conveying the combined work under GPLv3 terms for those parts. |
| MPL-2.0 | Rust: `selectors`, `cssparser`, `cssparser-macros`, `dtoa-short`, `option-ext`. JS dev-only: `lightningcss` (build tool, not conveyed) | No for GPLv2; MPL-2.0 secondary-license route to GPLv3 | MPL-covered files stay MPL-2.0; their source and notices must remain available (satisfied via upstream crates + this repo). |
| MPL-2.0 OR Apache-2.0 | `dompurify` | No for GPLv2; either branch reaches GPLv3 | Conveyed under the GPLv3 route above; notices retained. |
| Dev-only odd licenses | `lru-cache` (BlueOak-1.0.0), `mdn-data` (CC0-1.0), `argparse` (Python-2.0), `lightningcss` (MPL-2.0) | n/a | Build/test tools only; their code is not in the shipped binary. Re-audit if any becomes a runtime dep. |

**Bottom line:** GPL-2.0-or-later is workable for this tree **only because**
of the “or later” clause. Distributing a binary that embeds the Apache-2.0
or MPL-2.0 components under GPLv2-only terms would be non-compliant; the
GPLv3 route (or removing those components) is required for such binaries.
Source for every release is the public repository at the matching release
tag (`https://github.com/fuckthemnerds/rsvp-reader`).

### Direct JS runtime dependencies

| Package | License (package-lock.json) |
|---|---|
| `@mozilla/readability` | Apache-2.0 |
| `@tauri-apps/api` | MIT OR Apache-2.0 (MIT elected) |
| `@tauri-apps/plugin-dialog` | MIT OR Apache-2.0 (MIT elected) |
| `@tauri-apps/plugin-sql` | MIT OR Apache-2.0 (MIT elected) |
| `dompurify` | MPL-2.0 OR Apache-2.0 |
| `fflate` | MIT |
| `foliate-js` | MIT |
| `pdfjs-dist` | Apache-2.0 |
| `sql.js` | MIT |
| `tesseract.js` | Apache-2.0 |

Transitive JS runtime packages (36 named) are otherwise MIT/BSD-2-Clause
plus the Apache-2.0 items listed above. Regenerate:

```bash
node -e 'const l=require("./package-lock.json");for(const[p,m]of Object.entries(l.packages))if(p.startsWith("node_modules/")&&m&&!m.dev)console.log(m.license,p)'
nix-shell shell.nix --run 'cd src-tauri && cargo metadata --format-version 1' # .packages[].license
```

### Rust runtime closure (522 crates, all targets)

Largest license-expression groups: `MIT OR Apache-2.0` (262),
`MIT` (104), `Apache-2.0 OR MIT` (42), `Unicode-3.0` (18),
`Zlib OR Apache-2.0 OR MIT` (17), `MIT/Apache-2.0` (16, legacy OR
spelling), `MPL-2.0` (5, listed above), `Apache-2.0` only (3, listed
above), `MIT OR Apache-2.0 OR LGPL-2.1-or-later` (2, `r-efi` — MIT
elected), plus singletons (`CDLA-Permissive-2.0`, BSD variants, ISC,
0BSD, CC0 OR MIT-0 OR Apache-2.0, BSL-1.0 variants, …). No crate was
missing license metadata.

## Speeedy attribution (MIT)

The reading engine is based on a fork of
[`sami-29/speeedy`](https://github.com/sami-29/speeedy) (MIT). Per the MIT
terms, its notice is reproduced here:

> MIT License
>
> Copyright (c) 2026 Speeedy
>
> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.

## Bundled fonts (SIL OFL 1.1 — not GPL)

The **iA Writer Quattro** fonts in `public/fonts/` are licensed under the
SIL Open Font License 1.1 (`Copyright (c) 2017 IBM Corp. and iA Inc.`);
full text in [`public/fonts/OFL.txt`](public/fonts/OFL.txt). The OFL
permits bundling the fonts with other software, provided the fonts remain
under the OFL and copies include the OFL text — the release tarball now
ships it under `share/doc/rsvp-reader/`. The fonts are **not** relicensed
under the GPL.

## Distribution checklist (implemented / residual)

- ✅ `LICENSE` (GPLv2 text) at repo root; SPDX identifier everywhere.
- ✅ This notices file; linked from `README.md`.
- ✅ Linux release tarball includes `share/doc/rsvp-reader/{LICENSE,
  THIRD_PARTY_NOTICES.md, OFL.txt}` (`scripts/build-release.mjs`).
- ✅ Nix packages declare `lib.licenses.gpl2Plus`; source builds include
  `LICENSE` + this file from the source tree.
- ⚠️ Android APKs do not yet embed these files as app assets — they are
  conveyed via the GitHub release + this repository at the release tag.
  Embedding them as Android assets is a recommended follow-up.
- ⚠️ Before any commercial binary distribution, get a legal review of the
  GPLv3-route analysis for the Apache-2.0/MPL-2.0 components above.
