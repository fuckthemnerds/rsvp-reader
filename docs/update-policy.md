# Dependency Update Policy

There is no continuous CI workflow and no Dependabot version-update PRs
(there is intentionally no `.github/dependabot.yml`). Verification runs
locally during development; `.github/workflows/release.yml` runs only on
`v*` tags and does not run tests. Update dependencies in deliberate,
locally verified batches instead of rolling auto-updates.

## Cadence

| Trigger | What to update |
|---|---|
| Monthly batch | npm and Cargo minor/patch updates, GitHub Actions versions, and `flake.lock` - in one sitting, verified locally, committed as one grouped change |
| Immediately, on alert | A security alert for an installed dependency - bump only the affected package |
| Deliberately, a few times a year | Major versions of the pinned toolchain (see below) - planned work with changelog review, never part of the monthly batch |
| Before a release tag | Nothing new - a release ships on the most recent tested monthly batch |

## Monthly batch

1. Update the lockfiles:

   ```bash
   npm update                 # package-lock.json (respects ranges in package.json)
   (cd src-tauri && cargo update)
   nix flake update           # flake.lock; Dependabot cannot do this
   ```

2. Review the action versions pinned in `.github/workflows/release.yml`
   (`actions/checkout`, `actions/setup-node`, `actions/*-artifact`, ...) and
   bump them in the same batch. `dtolnay/rust-toolchain@stable` is a branch
   pin - review it manually rather than pinning a version.

3. Verify locally (see `AGENTS.md` for shell constraints: TS commands via
   `nix-shell shell.nix --run "..."`, Rust tests via `npm run test:rust` from
   a plain shell - never nest `nix-shell`):

   ```bash
   nix-shell shell.nix --run "npm run check && npm test && npm run build"
   npm run test:rust
   nix build .#rsvp-reader-src   # source build; plain `nix build` uses the prebuilt release binary
   nix develop -c sh -c 'test -d "$ANDROID_HOME" && test -d "$ANDROID_NDK_HOME"'
   ```

   Run `npm run test:jitter` / `npm run test:mobile` as well when frontend
   or UI dependencies changed.

4. Commit the lockfiles (and any action bumps) as one short Conventional
   Commit, e.g. `chore(deps): monthly dependency updates` - subject only, no
   long body. Do not mix the batch into a feature or release commit. Never
   run `bun install`; npm owns the lockfile.

## Security updates

Enable Dependabot **alerts** in the repository settings (Code security) so
vulnerabilities in the npm/Cargo trees are reported between monthly batches;
version-update PRs stay off. On an alert:

- Bump only the affected package (and its lockfile entries) immediately.
- Re-run the verification steps proportional to the change.
- Commit with a short subject, e.g. `fix(deps): bump <package> for <advisory>`.

## Major versions and the pinned toolchain

These are pinned on purpose (exact versions in `AGENTS.md`) and are **not**
bumped in the monthly batch:

- TypeScript, Vite, Vitest, Biome, and the Tauri CLI/API/crates (Tauri crates
  are interlocked - bump them together, not one by one)
- npm (`packageManager` in `package.json`) and the Node version used in
  `release.yml`
- Rust (`rust-version` in `src-tauri/Cargo.toml`, toolchain in `release.yml`)
- Android SDK/NDK/JDK from `flake.nix` - the NDK version is also hardcoded as
  a path in `flake.nix`; update both together, then re-check `nix develop`
  still exports working `ANDROID_HOME`/`ANDROID_NDK_HOME`

Take majors as separate commits after reading the changelog, with the full
verification list above.

## Release rule

Do not land a dependency batch and cut a `v*` tag in the same change, unless
the batch is a security fix. The release workflow builds and publishes
whatever the tag points at without running the test suites, so the tested
monthly batch is the safety gate.
