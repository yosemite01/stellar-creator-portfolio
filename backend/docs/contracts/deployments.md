# Contract deployments

Deployed contract addresses live in committed manifests under
[`deployments/`](../../../deployments). Read them from there. Don't dig through CI
artifacts.

| Network | Manifest | Written by |
|---|---|---|
| testnet | [`deployments/testnet.json`](../../../deployments/testnet.json) | `.github/workflows/deploy-contracts.yml` (opens a PR that updates the file) |
| mainnet | `deployments/mainnet.json` attached to each GitHub release | `.github/workflows/deploy-mainnet.yml` (release asset) |

## Schema

```json
{
  "network": "testnet",
  "contracts": {
    "escrow": { "id": "C…", "wasmHash": "<64 hex chars>" }
  },
  "gitSha": "<commit the WASM was built from>",
  "deployedAt": "2026-01-01T00:00:00.000Z"
}
```

`contracts` keys are `bounty`, `escrow`, `freelancer`, `governance`, `identity` and `oracle`. A
contract that has never been deployed to a network is absent. A brand-new
manifest has `"contracts": {}` and null `gitSha`/`deployedAt`.
`__tests__/contract-deployments.test.ts` validates every file in
`deployments/` against this schema.

## How the app reads it

`lib/contracts/deployments.ts` exposes `getContractId(name, network?)`:

1. `NEXT_PUBLIC_<NAME>_CONTRACT_ID`, if set, wins. The mainnet release
   workflow injects these at build time.
2. Otherwise the ID comes from `deployments/<network>.json`, where
   `network` defaults to `NEXT_PUBLIC_STELLAR_NETWORK`.
3. Otherwise it returns `null`. Callers must treat the contract as
   unavailable. There is no placeholder address.

`lib/soroban/contract-clients.ts` builds typed clients from these IDs (see
[`packages/contracts-ts`](../../../packages/contracts-ts/README.md)).

## Runbook

### Deploy to testnet

The workflow runs automatically on every push to `main`. To run it manually:

1. Go to **Actions → Deploy Soroban Contracts → Run workflow** and pick the
   branch. Running on a feature branch is a safe dry run: the PR targets that
   branch.
2. The workflow runs the contract tests, then builds the six contracts for
   `wasm32v1-none` with `scripts/build-reproducible.sh` so the WASM bytes are
   reproducible from the commit under test.
3. It verifies the built WASM hashes against the hashes recorded in
   `deployments/testnet.json` (and the expected hashes emitted by the build).
   **A hash mismatch fails the workflow** before anything is deployed, so an
   unexpected byte change can never reach testnet unnoticed.
4. It deploys with `scripts/deploy.cjs --manifest deployments/testnet.json`,
   which records each contract's `id`, `wasmHash`, the `gitSha` the WASM was
   built from and `deployedAt`. `contracts.json` and the manifest are uploaded
   as the `contracts-testnet-<sha>` artifact.
5. Instead of pushing to `main`, the workflow opens (or updates) a pull request
   from `github-actions[bot]` that updates `deployments/testnet.json`. Review
   and merge the PR to record the deployment; the run summary links to it.

Deployer account: set the `TESTNET_DEPLOYER_SECRET` repository secret to
deploy from a fixed account. Without it, the workflow generates a throwaway
Friendbot-funded identity.

Contract admin: bounty and escrow take their admin as a constructor argument
at deploy (issue #1708), so there is no follow-up `set_admin` transaction to
front-run. Set the `TESTNET_CONTRACT_ADMIN` / `MAINNET_CONTRACT_ADMIN`
repository variables to the governance address (a `G...` key). On testnet
the workflow falls back to the throwaway deployer's address.

The PR is opened with the workflow's `GITHUB_TOKEN`, so no branch-protection
bypass is needed for `main`. If the PR cannot be opened (for example, Actions
are disabled for the repository), the deployment itself and the uploaded
artifact are unaffected; open the PR manually from the artifact.

### Deploy to mainnet

Publishing a `vX.Y.Z` GitHub release runs `deploy-mainnet.yml`. The job is
gated on the `mainnet` GitHub environment, which requires reviewer approval:
the deploy waits until a reviewer approves it. The workflow also checks that
the release has a changelog entry (the release notes / `CHANGELOG.md` section
for that version) and fails if it is missing. After the deploy,
`deployments/mainnet.json` is attached to the release. To pin the app to those
addresses in a commit, download the asset into `deployments/` and register it
in `MANIFESTS` in `lib/contracts/deployments.ts`.

### Deploy locally

```sh
./scripts/build-reproducible.sh            # or build with cargo and set WASM_DIR
STELLAR_NETWORK=testnet \
STELLAR_RPC_URL=https://soroban-testnet.stellar.org \
STELLAR_NETWORK_PASSPHRASE="Test SDF Network ; September 2015" \
STELLAR_ADMIN_SECRET=<secret or stellar-cli identity> \
STELLAR_CONTRACT_ADMIN=<G... admin for bounty/escrow constructors> \
node scripts/deploy.cjs --manifest deployments/testnet.json
```
