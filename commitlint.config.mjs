/**
 * Commit message linting for Conventional Commits 1.0.0.
 * https://www.conventionalcommits.org/en/v1.0.0/
 *
 * Enforced locally by the tracked `.githooks/commit-msg` hook, which
 * `npm run prepare` activates via `core.hooksPath`.
 */
export default {
  extends: ['@commitlint/config-conventional'],
};