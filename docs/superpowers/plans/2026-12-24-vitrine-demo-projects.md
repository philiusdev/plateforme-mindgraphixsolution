# Three Vitrine Demo Projects

## Goal
Create three polished, fictional project examples in the existing Mind Graphix Solution control-center vitrine editor, save them as unpublished drafts, and verify them without changing the public site or provisioning infrastructure.

## Architecture
Use the existing project editor in `components/admin-vitrine.tsx` through the authenticated control-center UI. This is content-only work; do not change app source or call CMS write APIs directly. Do not use `components/admin/provisionner-site.tsx`: it makes real provisioning POSTs and has no dry-run mode. Save each item as a server-side draft only. If draft support is unavailable, stop rather than publish.

## Tech Stack
- Existing Next.js 16 control-center application and CMS editor.
- Existing authenticated browser session and UI workflow; before any browser CLI command, load its live workflow with `agent-browser skills get core`.
- No new dependencies, code changes, API calls outside the UI, or generated/uploaded assets.

## Spec
`docs/superpowers/specs/2026-12-24-vitrine-demo-projects.md`

## Global Constraints
- Preserve all pre-existing work in the dirty `master` worktree; only add the approved spec and plan documents during this planning phase.
- Use three fictional concepts in distinct sectors: hospitality, retail/creative commerce, and education/training.
- State in each case study that it is a demonstration example for a fictional brand. Do not invent customers, testimonials, metrics, results, certifications, URLs, or proof of delivery.
- Reuse only appropriate images already available in the CMS; otherwise leave the optional cover empty and ask before sourcing or generating assets.
- Verify draft support before editing. If migration `202611160008` is unavailable, if draft state is ambiguous, or if the editor warns it would overwrite public content, stop with no changes.
- No “Créer un site client” submission, publishing, Vercel deployment, commit, or push.
- Keep source identifiers/comments unaccented and user-facing copy in French if any code becomes necessary. Before any code change, consult the repository’s versioned Next 16 docs and run the required lint, `tsc`, and migration verification; code changes are not currently in scope.

## Review Focus
- The three entries are plausible and visually useful as product demonstrations but cannot be mistaken for real client work.
- All edits remain unpublished drafts; public vitrine content is unchanged.
- The infrastructure provisioner is never submitted.
- Existing unrelated user changes remain untouched.

---

## File Structure
- `docs/superpowers/specs/2026-12-24-vitrine-demo-projects.md` — approved content and safety specification.
- `docs/superpowers/plans/2026-12-24-vitrine-demo-projects.md` — this execution plan.
- No application source files are planned to change.

## Tasks

### Task 1: Safe CMS preflight

**Files:** None; read-only UI checks only.

- [ ] Run `git status --short --branch` and compare against the pre-existing dirty baseline; do not stage or modify unrelated files.
- [ ] Load the browser workflow with `agent-browser skills get core` before any browser CLI use.
- [ ] Open the existing authenticated control-center vitrine editor and inspect the current project list without editing.
- [ ] Confirm the editor explicitly supports server-side drafts and does not fall back to publishing; stop if migration `202611160008` is unavailable or draft state cannot be established.
- [ ] Confirm the authenticated session can access the CMS; if login is needed, stop and ask the user rather than requesting or handling credentials.

**Test:** No writes. Verify the current public vitrine and existing drafts remain unchanged.

### Task 2: Author and save three demo drafts

**Files:** Existing CMS records only; no source files.

- [ ] Create one original fictional concept each for hospitality, retail/creative commerce, and education/training.
- [ ] Fill the existing fields (`slug`, `title`, `category`, `description`, `tags`, plus suitable case-study fields `introduction`, `facts`, and `sections`). Keep unsupported links empty.
- [ ] Include a clear, concise disclosure in each case study that it is a demonstration example for a fictional brand.
- [ ] Use only suitable assets already in the CMS; do not upload or generate new imagery.
- [ ] Save each through the editor’s draft action and confirm its draft state before proceeding to the next.
- [ ] If any save operation indicates it will publish or replace public content, cancel and stop.

**Test:** Confirm the editor lists exactly three new server-side drafts with distinct slugs and populated required fields. Do not click “Publier” or “Créer un site client.”

### Task 3: Verify isolation and report

**Files:** None; read-only verification.

- [ ] Re-open each draft in the control center and check its title, category, description, disclosure, and case-study sections.
- [ ] Check the public vitrine remains unchanged and that no infrastructure/provisioning action was triggered.
- [ ] Re-run `git status --short --branch`; confirm only the two approved planning documents are new and every pre-existing change remains untouched.
- [ ] Report the three draft names, verification performed, and any missing content/assets. Do not claim publication or deployment.

**Test:** Manual CMS verification only. No automated test suite is needed because no application code changes are planned.

## Execution Notes
- Requested execution method is the control-center UI, matching the user’s “as if I were doing it on the control center” instruction.
- This plan itself is not authorization to create records. After the user reviews and approves the plan, continue in-session through the CMS UI; stop on any safety condition above.
- No commit, push, deployment, or public publishing is part of this work.
