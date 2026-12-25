# CMS clients multi-sites Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extend the existing MGS control center and connector into a CMS for current and future client sites, with modules selected by site model, access/limits granted by the tenant's plan, and the requested agency prices published from the central catalogue.

**Architecture:** MGS VPS remains the source of truth. A server-side capability resolver intersects each site's model with its tenant plan; editorial content and commerce records are scoped to a stable site ID, while existing site-specific APIs remain behind adapters. The platform supplies the management UI and new-site flow; source-code changes continue through GitHub PRs.

**Tech Stack:** Node.js >=22.18, TypeScript, Fastify, PostgreSQL, Drizzle ORM, Next.js/React, Vitest, Node.js test runner.

**Spec:** `docs/superpowers/specs/2026-12-21-cms-clients-multi-sites-design.md`

## Global Constraints

- One subscription/plan is shared by a tenant; editorial content, catalogues, and orders are isolated per site.
- Available CMS modules are the intersection of modules supported by the site's model and modules granted by the tenant's plan.
- Enforce entitlements and site/tenant isolation on the server for every read and write.
- Never delete site data on a downgrade or because a plan/model is missing or unknown.
- Never send `MGS_SITE_KEY` or `MGS_SITE_SECRET` to a public browser.
- Keep `agency_site_content` reserved for the agency's own vitrine; do not turn it into shared client storage.
- Preserve the code/design workflow through a branch and PR; do not merge or deploy automatically.
- Keep MGS VPS as the source of truth; run integration tests only against an isolated test database, never production.
- Do not invent plan quotas. Expose configured plan entitlements and limits in the platform.
- Keep cybersecurity at 75,000 FCFA and applications at 450,000 FCFA as one-time setup prices; leave recurring `price_cents` unchanged.
- Preserve pre-existing dirty changes in all repositories; stage only task-owned paths.

## Review Focus

- **A site ID belongs to another tenant or is unknown:** requests must fail closed; test cross-tenant read/write denial in Task 3 and Task 4.
- **A plan is missing, inactive, or has malformed CMS entitlements:** no gated write is allowed and no data is removed; test in Task 2 and Task 3.
- **A legacy site's model cannot be inferred:** flag it for admin classification without defaulting it to a more privileged model; test the migration/report in Task 7.
- **Two sites share a tenant:** products, orders, settings, and content must remain isolated while both use the same tenant plan; test in Task 4 and Task 7.
- **Publish or cache invalidation fails:** report failure, keep the draft, and never serve the draft publicly; test in Task 3 and Task 6.
- **A one-time price is mistaken for a subscription price:** update only `setup_price_cents`; test that the monthly `price_cents` stays zero in Task 1.

---

## File Structure

- `mgs-vps/src/domain/site-cms-capabilities.ts`: pure model/plan capability resolution.
- `mgs-vps/src/db/schema/billing.ts` and a site-content schema: persisted entitlements and per-site draft/published history.
- `mgs-vps/src/api/routes/v1/`: authenticated CMS operations and published-content reads; existing Royal Shop/FasoMode routes gain site scoping.
- `plateforme-mindgraphixsolution/components/admin/`: site-level CMS editor and provisioning integration; billing-formula editor controls plan entitlements.
- `mgs-agency-connector/templates/next-generic/`: shared server-side connector contract for new sites.
- Existing site repositories: adapters consume the contract while retaining each site's presentation and business data.

## Task 1: Align the central agency price catalogue

**Files:**
- Create: `mgs-vps/migrations/0050_prix_application_cybersecurite.sql`
- Create: `mgs-vps/tests/prix-offres-migration.test.ts`
- Modify: `mgs-vps/tests/catalogue-forfaits-prestations.test.ts`
- Modify: `site-vitrine-mindgraphixsolution/lib/agency-data.ts`
- Modify: `site-vitrine-mindgraphixsolution/tests/prix-catalogue.test.mjs`
- Modify: `site-vitrine-mindgraphixsolution/tests/services-publics.test.mjs`
- Modify: `site-vitrine-mindgraphixsolution/tests/coherence-sources.test.mjs`

**Interfaces:**
- Consumes the existing public billing catalogue and `prixDepuisCatalogue`.
- Produces `setup_price_cents = 7_500_000` for `cybersecurite` and `setup_price_cents = 45_000_000` for `application-mobile`.
- Leaves `price_cents` unchanged; both amounts remain one-time initial prices.
- Public cards and service pages continue to use the central catalogue, with the agency data values only as explicit fallback.

- [ ] **Step 1: Add failing price-catalogue assertions**

  Start from the current plan values (25,000 and 300,000 FCFA), run migration 0050 in a test transaction, and assert setup values of 75,000 and 450,000 FCFA while `price_cents` stays zero. Run it twice to prove idempotence. Update the vitrine price fixtures and fallback assertions to those same one-time values.

- [ ] **Step 2: Run focused tests red**

  Run in `mgs-vps`: `MGS_TEST_DB=1 npm test -- --exclude '**/.worktrees/**' tests/prix-offres-migration.test.ts tests/catalogue-forfaits-prestations.test.ts`
  Run in `site-vitrine-mindgraphixsolution`: `node --test tests/prix-catalogue.test.mjs tests/services-publics.test.mjs tests/coherence-sources.test.mjs`
  Expected: FAIL on the current catalogue/fallback values.

- [ ] **Step 3: Update the source-of-truth catalogue and public fallback**

  Add an idempotent `0050` migration that updates only `setup_price_cents` for the existing canonical plan codes `cybersecurite` and `application-mobile`. Keep monthly fields unchanged. Update the application fallback in `lib/agency-data.ts`; keep the already-correct cybersecurity fallback.

- [ ] **Step 4: Run focused tests green**

  Repeat both commands from Step 2 against the isolated MGS test database and the local vitrine test suite.
  Expected: PASS; cards and service pages resolve the same values from the catalogue, and recurring prices remain unchanged.

## Task 2: Define plan entitlements and capability resolver

**Files:**
- Create: `mgs-vps/src/domain/site-cms-capabilities.ts`
- Create: `mgs-vps/tests/site-cms-capabilities.test.ts`
- Modify: `mgs-vps/src/db/schema/billing.ts`
- Modify: `mgs-vps/src/api/routes/v1/admin-agency-formules.ts`
- Modify: `mgs-vps/src/api/routes/v1/admin-dashboard.ts`
- Modify: `mgs-vps/vitest.config.ts`
- Modify: `plateforme-mindgraphixsolution/lib/agency-shared-contract.ts`
- Modify: `plateforme-mindgraphixsolution/app/api/admin/agency/formules/route.ts`
- Modify: `plateforme-mindgraphixsolution/components/admin-billing-formules.tsx`
- Modify: `plateforme-mindgraphixsolution/tests/admin-billing-formules.test.mjs`

**Interfaces:**
- Reuses the existing site-type values: `"boutique" | "vitrine" | "custom" | "application"`.
- Produces `ModuleCms = "pages" | "seo" | "medias" | "catalogue" | "commandes" | "reglages_boutique" | "reglages_application"`.
- Produces `EntitlementsCms = { modules: ModuleCms[]; limits: Partial<Record<"pages" | "produits" | "medias_mo", number>> }`.
- Produces `PlanCmsAccess = { isActive: boolean; compatibleSiteTypes: string[]; entitlements: EntitlementsCms }`.
- Model compatibility is fixed as follows: `vitrine` -> `pages/seo/medias`; `boutique` -> those modules plus `catalogue/commandes/reglages_boutique`; `application` -> `pages/seo/medias/reglages_application`; `custom` -> no business module unless its adapter explicitly declares one.
- Produces `ResultatCapacitesCms = { modules: ModuleCms[]; limits: EntitlementsCms["limits"]; reviewRequired: boolean; reason?: "UNKNOWN_SITE_TYPE" | "PLAN_REQUIRED" | "PLAN_INACTIVE" | "INVALID_ENTITLEMENTS" }`.
- Produces `resoudreCapacitesCms(siteType: string, plan: PlanCmsAccess | null): ResultatCapacitesCms`, which validates the model at runtime and returns only the intersection of model-compatible modules, plan-compatible site types, and plan modules; an unknown model or absent/inactive/invalid plan grants no gated writes and returns a review reason.
- `billing_plans.features` remains marketing copy; CMS entitlements use a separately validated field.

- [ ] **Step 1: Write failing resolver and validation tests**

  Test each site model against an entitled plan, incompatible modules, absent/inactive plans, unknown module keys, and numeric limits. Assert `custom` has no implicit business modules and malformed entitlements do not grant writes.

- [ ] **Step 2: Run the focused tests red**

  Run: `npm test -- --exclude '**/.worktrees/**' tests/site-cms-capabilities.test.ts`
  Expected: FAIL because the resolver and validated entitlement field do not exist.

- [ ] **Step 3: Implement typed entitlements and resolver**

  Add a dedicated Drizzle `cms_entitlements` JSONB field to `billing_plans` with Zod validation in the formula route. Reuse the repository's additive migration convention. Add the pure resolver; do not reuse the existing marketing `features` array as access control. Extend the billing formula editor to configure module access and numeric limits without hard-coded plan names.

- [ ] **Step 4: Exclude nested worktrees and run focused checks**

  In `vitest.config.ts`, preserve Vitest's default exclusions and add `**/.worktrees/**` so local worktrees are not discovered as production tests.

  Run: `npm test -- tests/site-cms-capabilities.test.ts && npm run typecheck`
  Expected: PASS; unknown/invalid plans remain denied and nested worktrees are not test inputs.

  Run in `plateforme-mindgraphixsolution`: `npm run test:admin`
  Expected: PASS; formula entitlements are validated and unrelated console flows remain intact.

## Task 3: Add per-site editorial storage and CMS API

**Files:**
- Create: `mgs-vps/src/db/schema/site-content.ts`
- Create: `mgs-vps/src/api/routes/v1/admin-site-cms.ts`
- Create: `mgs-vps/src/api/routes/v1/site-content-client.ts`
- Create: `mgs-vps/tests/admin-site-cms.test.ts`
- Create: `mgs-vps/tests/site-content-client.test.ts`
- Modify: `mgs-vps/src/db/schema/index.ts`
- Modify: `mgs-vps/src/api/server.ts`

**Interfaces:**
- Consumes Task 2's `resoudreCapacitesCms`.
- Produces authenticated admin operations:
  - `GET /v1/admin/sites/:siteId/cms` -> site metadata, capabilities, draft, published revision, history.
  - `PATCH /v1/admin/sites/:siteId/cms/draft` with `{ content, schema_version }`.
  - `POST /v1/admin/sites/:siteId/cms/publish` -> published revision or explicit error.
  - `GET /v1/admin/sites/:siteId/cms/versions` and `POST /v1/admin/sites/:siteId/cms/restore` -> version history and restore.
- Produces server-authenticated `GET /v1/site-content-client` using the site's connector credentials; returns published content only.
- Content is keyed by `sites.id`; the existing agency singleton and public agency route retain their current behavior.

- [ ] **Step 1: Write failing storage/API tests**

  Cover draft creation, publish/history/restore, site and tenant authorization, a public read that returns only published content, secret-free response bodies, and failed cache invalidation preserving the draft without reporting success.

- [ ] **Step 2: Run the focused tests red**

  Run: `MGS_TEST_DB=1 npm test -- tests/admin-site-cms.test.ts tests/site-content-client.test.ts`
  Expected: FAIL until the tables and routes exist. Use only a disposable local PostgreSQL test database.

- [ ] **Step 3: Add site-keyed content and version tables**

  Store draft and published content with `site_id`, schema version, actor, timestamps, and a monotonic revision. Store immutable published snapshots in the history table. Keep `agency_site_content` unchanged.

- [ ] **Step 4: Add guarded CMS operations and public read**

  Resolve the site's tenant, model, and tenant plan before every admin mutation. Require the platform admin session and existing step-up rules. Public reads authenticate server-to-server with the site's connector credentials, resolve to the stable internal site ID, and return only the published snapshot. Invoke the existing cache revalidation flow after publish/restore; surface errors explicitly.

- [ ] **Step 5: Run focused integration and type checks**

  Run: `MGS_TEST_DB=1 npm test -- tests/admin-site-cms.test.ts tests/site-content-client.test.ts && npm run typecheck`
  Expected: PASS against the isolated test database; tests restore all fixtures and do not reach production.

## Task 4: Scope existing commerce data and operations by site

**Files:**
- Modify: `mgs-vps/src/db/schema/boutique.ts`
- Modify: `mgs-vps/src/db/schema/faso.ts`
- Modify: `mgs-vps/src/api/routes/v1/royal-shop-admin.ts`
- Modify: `mgs-vps/src/api/routes/v1/royal-shop-admin-referentiels.ts`
- Modify: `mgs-vps/src/api/routes/v1/royal-shop-public.ts`
- Modify: `mgs-vps/src/api/routes/v1/faso-admin.ts`
- Modify: `mgs-vps/src/api/routes/v1/faso-public.ts`
- Modify: `mgs-vps/src/api/routes/v1/faso-orders.ts`
- Modify: `mgs-vps/src/api/routes/v1/faso-cart.ts`
- Create: `mgs-vps/tests/site-commerce-isolation.test.ts`

**Interfaces:**
- Consumes the registered `siteId` and tenant plan/capability result from Tasks 2-3.
- Produces site-scoped catalogue, settings, stock, and order operations; every query is constrained by both the authenticated tenant and site ID.
- Existing single-site clients continue to resolve to their existing site without changing their public URLs.

- [ ] **Step 1: Write failing cross-site isolation tests**

  Create two sites under one tenant and two tenants with equivalent catalogues. Assert that an admin of one site cannot read or mutate the other site's products, settings, stock, carts, or orders; assert both sites still share the tenant plan.

- [ ] **Step 2: Run the focused integration test red**

  Run: `MGS_TEST_DB=1 npm test -- tests/site-commerce-isolation.test.ts`
  Expected: FAIL on missing site scoping.

- [ ] **Step 3: Add site identity to commerce persistence and route filters**

  Add nullable `site_id` during the compatibility phase, enforce it for new writes, and constrain Royal Shop/FasoMode reads and writes by `site_id`. Keep tenant checks as an additional guard. Return explicit errors when a site association is ambiguous; never select the first site silently.

- [ ] **Step 4: Run commerce isolation and existing suites**

  Run: `MGS_TEST_DB=1 npm test -- tests/site-commerce-isolation.test.ts tests/faso-admin.test.ts tests/faso-orders.integration.test.ts`
  Expected: PASS for cross-site and cross-tenant denial.

## Task 5: Add the CMS to the control-center site editor and provisioning flow

**Files:**
- Create: `plateforme-mindgraphixsolution/components/admin-site-cms.tsx`
- Create: `plateforme-mindgraphixsolution/app/api/admin/sites/[siteId]/cms/route.ts`
- Create: `plateforme-mindgraphixsolution/app/api/admin/sites/[siteId]/cms/publish/route.ts`
- Create: `plateforme-mindgraphixsolution/app/api/admin/sites/[siteId]/cms/versions/route.ts`
- Modify: `plateforme-mindgraphixsolution/components/admin/fiche-site.tsx`
- Modify: `plateforme-mindgraphixsolution/components/admin/provisionner-site.tsx`
- Modify: `plateforme-mindgraphixsolution/app/api/admin/sites/provision/route.ts`
- Modify: `plateforme-mindgraphixsolution/tests/admin-site-cms.test.mjs`
- Modify: `plateforme-mindgraphixsolution/tests/admin-site-development.test.mjs`

**Interfaces:**
- Consumes the Task 2 capability payload and Task 3 CMS endpoints through authenticated platform proxies.
- Produces an `admin-site-cms` panel receiving `{ siteId, siteType, capabilities }`, with draft editing, preview, publish, version history, and restore.
- Provisioning continues to submit `site_type` and the selected tenant plan; the response includes the registered `site_id` and resolved CMS capabilities.

- [ ] **Step 1: Write failing platform route/UI contract tests**

  Assert role and reauthentication guards on every CMS proxy; assert the site detail renders only compatible, entitled modules; assert a new provisioned site uses its returned ID/model/plan and shows the matching modules.

- [ ] **Step 2: Run the focused platform tests red**

  Run: `node --test tests/admin-site-cms.test.mjs tests/admin-site-development.test.mjs`
  Expected: FAIL until the proxies and panel are connected.

- [ ] **Step 3: Implement authenticated proxies and site-level panel**

  Preserve the agency's existing vitrine editor as a separate singleton. In the client-site detail, render the CMS panel from server-returned capabilities; keep code editing in its existing PR flow. Show review-required state for unknown legacy models/plans instead of a misleading empty editor.

- [ ] **Step 4: Connect the provisioned site to its capabilities**

  Keep the existing compatible-site-type filter, and ensure the provisioning route persists the selected site type and tenant plan before returning the registered site ID and resolved capabilities.

- [ ] **Step 5: Run platform admin tests and type/build checks**

  Run: `npm run test:admin && npm run typecheck`
  Expected: all admin tests pass; existing admin roles and step-up behavior remain unchanged.

## Task 6: Implement the shared connector and current-site adapters

**Files:**
- Create: `mgs-agency-connector/templates/next-generic/lib/mgs-api/site-content.ts`
- Create: `mgs-agency-connector/templates/next-generic/app/api/site-content/route.ts`
- Create: `mgs-agency-connector/templates/next-generic/app/api/admin/site-content/route.ts`
- Modify: `mgs-agency-connector/templates/next-generic/lib/site-starters.ts`
- Modify: `mgs-agency-connector/tests/site-starters.test.mjs`
- Modify: `friperie-app/lib/mgs-api/catalogue.ts`
- Modify: `friperie-app/lib/mgs-api/admin-client.ts`
- Create: `friperie-app/tests/site-cms-adapter.test.mjs`
- Modify: `FasoMode/src/lib/api/catalog.ts`
- Modify: `FasoMode/src/lib/api/settings.ts`
- Modify: `FasoMode/src/context/catalog-context.tsx`
- Modify: `FasoMode/src/context/settings-context.tsx`
- Create: `FasoMode/src/lib/api/site-cms.test.ts`
- Modify: `philiusdev-portfolio/src/data/content.ts`
- Modify: `philiusdev-portfolio/scripts/check-centre.mjs`
- Create: `philiusdev-portfolio/src/data/content.test.ts`
- Create: `philiusdev-portfolio/api/site-content.ts`
- Create: `philiusdev-portfolio/api/site-content.test.ts`
- Create: `philiusdev-portfolio/api/revalidate.ts`
- Create: `philiusdev-portfolio/api/revalidate.test.ts`
- Create: `philiusdev-portfolio/src/data/site-content.ts`
- Create: `philiusdev-portfolio/src/data/site-content.test.ts`
- Create: `philiusdev-portfolio/src/context/site-content-context.tsx`
- Modify: `philiusdev-portfolio/src/App.tsx`
- Modify: `philiusdev-portfolio/src/i18n/LocaleContext.tsx`
- Modify: `philiusdev-portfolio/src/pages/HomePage.tsx`
- Modify: `philiusdev-portfolio/src/pages/WorkPage.tsx`
- Modify: `philiusdev-portfolio/src/pages/ContactPage.tsx`
- Modify: `philiusdev-portfolio/src/components/MenuOverlay.tsx`

**Interfaces:**
- Consumes the Task 3 published-content response and Task 4 site-scoped commerce APIs.
- Produces a server-only connector that attaches `MGS_SITE_KEY`/`MGS_SITE_SECRET` upstream; browser-facing routes never return credentials.
- New generic sites declare their model and supported modules from `site-starters.ts`; existing projects add explicit adapters and retain their current offline/cache behavior.

- [ ] **Step 1: Write failing connector and adapter tests**

  Test published-only public reads, authenticated admin draft/publish requests, missing/invalid site credentials, no secret in browser payloads, and site-model module declarations. Add focused adapter tests for Royal Shop, FasoMode, and portfolio fallback behavior.

  For the static Vite portfolio, test its serverless published-content proxy with missing credentials, upstream failure, and a response containing only published fields; test that `POST /api/revalidate` accepts only the root path and truthfully reports that the static site has no server-rendered cache to purge.

  Test the portfolio content validator/merger with valid published `site`/`projects`/`copy` data, malformed or partial payloads, and offline proxy failure. Existing pages must consume the validated remote content while preserving the bundled content as fallback.

- [ ] **Step 2: Run focused tests red**

  Run in `mgs-agency-connector`: `node --test tests/site-starters.test.mjs`
  Run in `friperie-app`: `npm test -- tests/site-cms-adapter.test.mjs`
  Run in `FasoMode`: `npm test -- src/lib/api/site-cms.test.ts`
  Run in `philiusdev-portfolio`: `node --experimental-strip-types --test src/data/content.test.ts`
  Expected: FAIL on the new connector contract and site-specific adapters.

- [ ] **Step 3: Implement generic server-side connector**

  Add typed server helpers and route handlers to the `next-generic` template. Preserve public site operation when the MGS API is unavailable; report CMS unavailability in the admin route rather than returning success-shaped empty data.

  Add a Vercel serverless proxy for the static portfolio using its existing server-only connector environment. The proxy must call the authenticated MGS published-content endpoint from the server and return only `{ content, schema_version, revision, published_at }` with `private, no-store`; it must never accept or forward browser-supplied connector credentials. The portfolio's revalidation route must report that its static deployment has no server-rendered cache to purge, and its content proxy must remain uncached.

  Add a typed site-content context/loader that validates the portfolio's `site`, `projects`, and bilingual `copy` shape and exposes the validated published content to pages. Keep the existing bundled values as the explicit offline fallback and surface a sanitized, non-sensitive diagnostic when fallback is used. Do not fetch connector secrets from browser code.

- [ ] **Step 4: Adapt current projects without duplicating data**

  Route Royal Shop and FasoMode admin operations through their existing MGS catalogue/settings APIs using the explicit site ID. Make the portfolio read the site's published content with its current bundled content as a deliberate offline fallback.

- [ ] **Step 5: Run per-project checks**

  Run in `mgs-agency-connector`: `node --test tests/site-starters.test.mjs`
  Run in `friperie-app`: `npm test`
  Run in `FasoMode`: `npm test`
  Run in `philiusdev-portfolio`: `npm run build && node scripts/check-centre.mjs`
  Run in `philiusdev-portfolio`: `node --experimental-strip-types --test api/site-content.test.ts api/revalidate.test.ts src/data/content.test.ts`
  Run in `philiusdev-portfolio`: `node --experimental-strip-types --test src/data/site-content.test.ts`
  Expected: all pass; no site key or secret appears in client bundles.

## Task 7: Classify legacy sites, backfill, and verify end-to-end

**Files:**
- Create: `mgs-vps/src/db/backfill-site-cms.ts`
- Create: `mgs-vps/tests/backfill-site-cms.test.ts`
- Modify: `mgs-agency-connector/INSTALLATION-CONNECTEUR.md`
- Modify: `mgs-agency-connector/README.md`
- Modify: `plateforme-mindgraphixsolution/tests/admin-site-cms.test.mjs`
- Modify: `mgs-vps/tests/admin-site-cms.test.ts`

**Interfaces:**
- Consumes the provisioned site model, tenant plan entitlements, site-content tables, and site-scoped commerce records from Tasks 2-6.
- Produces an idempotent, report-only-first migration that maps a tenant's legacy records to a site only when the association is unambiguous. Ambiguous records are listed for admin classification and are never reassigned automatically.

- [ ] **Step 1: Write failing backfill and legacy behavior tests**

  Cover a single-site tenant, a multi-site tenant with explicit mappings, an ambiguous multi-site tenant, missing model/plan, repeated execution, and preservation of existing published content/catalogue/order counts.

- [ ] **Step 2: Run the focused backfill tests red**

  Run: `MGS_TEST_DB=1 npm test -- tests/backfill-site-cms.test.ts`
  Expected: FAIL until the report-only and idempotent mapping exist.

- [ ] **Step 3: Implement dry-run report and explicit apply mode**

  Default to report-only. Apply only mappings proven unique from existing records or explicitly selected in the console; expose unresolved sites in the admin interface. The operation must be idempotent and must not run against production during development.

- [ ] **Step 4: Document new-site connector onboarding**

  Update the connector guide with the required model, tenant plan, site ID, server-only credentials, CMS modules, and local verification steps. Clarify that adding a site requires the standard connector or a declared adapter.

- [ ] **Step 5: Run the complete local verification matrix**

  Run: `npm run test:admin` in `plateforme-mindgraphixsolution`.
  Run: `npm run typecheck` and the focused CMS/commerce integration tests with `MGS_TEST_DB=1` in `mgs-vps`.
  Run: connector, Royal Shop, FasoMode, and portfolio checks from Task 6.
  Expected: all checks pass against local/test resources; no production URL or credential is used.

## Execution Notes

- Work task-by-task with a fresh implementer and reviewer as requested. Do not start dependent tasks until the preceding interface tests pass.
- The current platform and vitrine repositories contain unrelated uncommitted changes. Preserve them; do not stage or revert them as part of CMS work.
- Use a separate implementation worktree/branch at execution time and inspect the resulting diff before integrating.
- Every implementation commit must stage only that task's paths and include the repository's required co-author trailer.
