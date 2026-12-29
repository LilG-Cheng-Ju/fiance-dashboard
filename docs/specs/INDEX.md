# Growpilot Spec Index (`docs/specs/INDEX.md`)

Registry of Growpilot's living Spec-Driven Development (SDD) artifacts (`v2.3.1` baseline). Read `overview_spec.md` for system boundaries, then load **only** the domain spec and test spec relevant to your current task. See `decisions.md` for key architectural trade-offs.

## Foundation Docs
- **System Overview**: [overview_spec.md](./overview_spec.md) — System boundaries (Web / REST / MCP / Cron / Ops / External Upstreams), core entities, and global non-goals (`Draft (Reverse-Engineered As-Is)`).
- **Architectural Decisions**: [decisions.md](./decisions.md) — Verified trade-offs (`ADR-001`..`ADR-006`).
- **Design System Gate**: [../../DESIGN.md](../../DESIGN.md) — Precision Steel Blue tokens, Light/Dark sibling scopes, typography/tabular-nums & WCAG 2.2 AA rules.

## Domain Specifications
| Domain | Spec | Test Spec | Primary Code Scope | Status |
|---|---|---|---|---|
| `auth_and_admin` | [auth_and_admin_spec.md](./auth_and_admin/auth_and_admin_spec.md) | [auth_and_admin_test.md](./auth_and_admin/auth_and_admin_test.md) | `dependencies/auth.py`, `api/{user,friend_codes}.py`, `services/{user,friend_code}_service.py`, `pages/{login,user-management}`, `core/{guards,interceptors}`, `store/{auth,user-management,friend-code-admin,settings}`, `modals/{settings-modal,friend-code-*}`, `theme.service.ts` | `Draft (Reverse-Engineered As-Is)` (`14R` / `18T`) |
| `assets_and_ledger` | [assets_and_ledger_spec.md](./assets_and_ledger/assets_and_ledger_spec.md) | [assets_and_ledger_test.md](./assets_and_ledger/assets_and_ledger_test.md) | `api/{assets,transactions}.py`, `services/{asset,transaction}_service.py`, `services/{inventory_accounting,funding_ledger}.py`, `core/decimal_utils.py`, `pages/dashboard`, `modals/settle-modal`, `services/asset-performance.service.ts`, `utils/asset-performance.utils.ts`, `store/{asset,transaction}` | `Draft (Reverse-Engineered As-Is)` (`11R` / `15T`) |
| `market_and_fx` | [market_and_fx_spec.md](./market_and_fx/market_and_fx_spec.md) | [market_and_fx_test.md](./market_and_fx/market_and_fx_test.md) | `api/market.py`, `services/market.py`, `utils.py`, `services/{market,exchange-rate}.service.ts`, `store/{market,exchange-rate}`, `utils/currency-fx.utils.ts`, `config/currency.config.ts` | `Draft (Reverse-Engineered As-Is)` (`10R` / `13T`) |
| `snapshots_and_analytics` | [snapshots_and_analytics_spec.md](./snapshots_and_analytics/snapshots_and_analytics_spec.md) | [snapshots_and_analytics_test.md](./snapshots_and_analytics/snapshots_and_analytics_test.md) | `api/snapshots.py`, `services/snapshot_service.py`, `core/time.py`, `services/snapshot.service.ts`, `store/{snapshot,widget}`, `utils/{snapshot-chart,chart-tokens}.utils.ts`, `widgets/{allocation-pie,trend-chart}`, `cards/{trend-card,widget-collection}` | `Draft (Reverse-Engineered As-Is)` (`7R` / `13T`) |
| `mcp_and_ops` | [mcp_and_ops_spec.md](./mcp_and_ops/mcp_and_ops_spec.md) | [mcp_and_ops_test.md](./mcp_and_ops/mcp_and_ops_test.md) | `main.py`, `core/{oauth_wiring,rate_limit,logging}.py`, `api/tokens.py`, `services/token_service.py`, `mcp/{runtime,tools,discovery}.py`, `fastapi_core.{oauth,security,observability}`, `firebase.json`, `pages/oauth-consent`, `modals/{oauth-grants-panel,pat-management-modal}`, `config/ai-mcp-platforms.config.ts`, `SKILL.md` parity | `Draft (Reverse-Engineered As-Is)` (`13R` / `17T`) |
