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


## Findings from the initial application audit
- The existing quote editor already supports importing a request, matching catalog items, discount and tax percentages, and generating a printable/PDF view. The new single-screen workflow should extend this existing path rather than replace it.
- Quote persistence currently updates the quote header, deletes its existing `quote_items`, and inserts replacement rows as separate client-side requests. If the replacement insert fails after deletion, item rows can be lost. This needs an atomic database operation before we add more quote fields.
- Historical quote item prices need special care: the current mapping treats a stored `unit_price` of zero as if no historical price existed, which can make old quote totals fall back to today's catalog price. We must preserve the actual stored unit price, including zero, and verify totals before/after the fix.
- Supabase reports the CA/product URL migration as applied under version `20261208014542`, while the repository branch contains the equivalent two-column migration under filename/version `20261207230000_add_product_ca_and_url.sql`. The live columns exist, but the migration ledger/filename must be reconciled before any new migration is applied.
- The Supabase table-list summary returned approximate row estimates that did not match SQL counts. The exact SQL counts in the baseline table above are the authoritative comparison values for this audit.
- No production rows or schema were changed during this audit. The Vercel preview for the working branch is READY; it is not a production deployment and this check only confirms deployment readiness, not full functional QA.

## Release gate
Before the first database migration, obtain and verify a recoverable production backup/export (including all six tables and relevant storage objects), confirm how Vercel Preview is connected to Supabase, and create an isolated test database/environment. A Git branch or Vercel preview is not a substitute for a database backup.

- Vercel environment-variable metadata shows `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` configured for both Preview and Production. Their values were not decrypted or inspected. Until a separate Preview database is configured and verified, a preview app may connect to the live Supabase project; therefore, do not perform create/update/delete tests against Preview.
