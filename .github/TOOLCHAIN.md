# Toolchain versions

Same versions across Stellar-Global-Wallet, stellar-insights and
stellar-creator-portfolio. Change them in every place listed below, in one commit.

| Tool | Version | Pinned in |
|------|---------|-----------|
| Node.js | 22 LTS | `.nvmrc` (CI reads it via `node-version-file: .nvmrc`), `engines.node` in `package.json`, `Dockerfile.app` base images |
| pnpm | 10.33.0 | `packageManager` in `package.json` (`pnpm/action-setup` reads it) |
| stellar-cli | 30.1.0 | `.github/actions/setup-stellar-cli` (`version` input default) |

Notes:
- GitHub Actions are pinned to commit SHAs, with the tag in a trailing comment.
  Docker base images are pinned to digests.
- Dependency updates come from **Renovate only** (`renovate.json`, adopted in
  #2071). There is deliberately no `.github/dependabot.yml` for version updates,
  so updates are never raised twice. GitHub's Dependabot *security alerts* can
  stay on, because they only raise alerts. Renovate pins Actions and Docker
  digests, and Node major bumps are turned off so that Node versions move
  together.
