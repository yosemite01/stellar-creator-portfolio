# Design docs

Specs for planned work. Each doc covers motivation, the target design, the test plan and acceptance criteria.

See also the [docs index](../README.md) and the [archived issue write-ups](../issues/README.md).

| Issue | Doc | Area |
|---|---|---|
| #1790 | [Mobile AI features off-device with cost controls](1790-mobile-ai-offdevice.md) | mobile, backend |
| #1791 | [Mobile telemetry with privacy controls](1791-mobile-telemetry-privacy.md) | mobile |
| #1792 | [Helm chart production hardening](1792-helm-production-hardening.md) | Kubernetes |
| #1793 | [AWS IaC parity, drift detection, least-privilege IAM](1793-aws-iac-iam.md) | AWS |
| #2008 | No separate doc. Only `helm/charts/next-app` ships a PDB and HPA so far; `api`, `auth`, `indexer` and `notifications` do not | Kubernetes |
| #2010, #2011 | No separate doc. The resulting deploy workflow hardening (reproducible builds, WASM hash verification, release gating, `mainnet` environment approval) is described in [`backend/docs/contracts/deploy-and-upgrade.md`](../../backend/docs/contracts/deploy-and-upgrade.md) | CI/CD |
