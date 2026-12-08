# BizFlow safety baseline — 2026-12-07

## Purpose
Record the repository and database state observed before the approved expansion work. This document is a reference for regression checks; it is NOT a database backup and cannot restore records.

## Repository
- Repository: Silgueiro/bizflow-dashboard
- Production/default branch: `main`
- Main commit at baseline: `f8a635c53536726a871d51addc3e9c527c70a367`
- Existing price-search work: PR #6, draft, based on main, head `feature/consulta-precos-mvp`, head commit `bded36017a3b214559b10b0269b1ded17800fc87`
- Expansion working branch: `feat/bizflow-expansao-segura` (created from the price-search branch)
- Repository safety reference branch: `backup/pre-bizflow-expansion-2026-12-07` (points to main at baseline)
- No merge to main and no production deployment authorized.

## Supabase production project
- Project ref: `srczqnudyjziwfibhvli`
- Project status observed: `ACTIVE_HEALTHY`
- Existing tables had RLS enabled.
- Applied migrations observed:
  - `20260803202246_create_app_tables`
  - `20260803205804_add_cnpj_ie_ncm_columns`
  - `20260811195241_add_address_columns_and_auth_rls`
  - `20261205180000_create_commercial_contacts`
  - `20261208014542_add_product_ca_and_url`

## Exact row counts observed by SQL before expansion
| Table | Rows |
|---|---:|
| clients | 17 |
| products | 458 |
| quotes | 43 |
| quote_items | 585 |
| commercial_contacts | 149 |
| company_settings | 3 |

The SQL counts above are the baseline for later comparison. Do not delete, truncate, replace, or bulk-overwrite these tables as part of the feature work.

## Safety protocol
1. Work only on feature branches and preview deployments.
2. Never merge or promote to production without explicit user validation.
3. Make additive, backward-compatible schema changes only after inspecting policies, foreign keys, and existing application reads/writes.
4. Back up/export production data using an approved Supabase backup/export process before any production schema/data migration. The Git branch is not a database backup.
5. Test with development/preview data first. Do not use production records as test fixtures that are modified.
6. Re-run row-count and integrity checks after each approved migration; compare against the baseline and explain expected additions/changes.
7. Keep provider API keys server-side; do not put secrets in browser code or repository files.
