# infrastructure/k8s

Raw-Kubernetes charts that are not deployed from the umbrella chart in
`helm/`. Helm is the single deployment source for the stellar-api service:
its chart and values live in [`helm/charts/api`](../../helm/charts/api) and are
deployed via `helm/`. Do not re-add a copy here.

| Chart | Purpose |
|-------|---------|
| `helm/collab` | Yjs WebSocket collaboration server |
| `helm/postgres` | PostgreSQL StatefulSet and backup CronJob (see `docs/operations/DATABASE_BACKUP_STRATEGY.md`) |
| `helm/redis` | Redis StatefulSet |

Lint with `helm lint infrastructure/k8s/helm/<chart>` (run by `.github/workflows/helm.yml`).
