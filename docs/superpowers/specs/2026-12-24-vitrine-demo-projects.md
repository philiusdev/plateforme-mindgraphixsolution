# Three Vitrine Demo Projects

## Goal
Create three polished, fictional project examples in the Mind Graphix Solution control center so the team can demonstrate the portfolio experience to prospects. They are illustrative demos, not completed client engagements.

## Scope
- Create three project records through the existing control-center vitrine editor.
- Cover distinct sample sectors: hospitality, retail/creative commerce, and education/training.
- Complete the existing project and case-study fields where useful: `slug`, `title`, `category`, `description`, `tags`, `cover`, `coverAlt`, `introduction`, `facts`, and `sections`.
- Save each record as an unpublished server-side draft, then verify the draft state in the control center.

## Content Rules
- Use original fictional brand names and plausible concept briefs.
- Make it clear in the case-study content that each is an example project for demonstration and uses a fictional brand.
- Do not invent real customers, testimonials, results, metrics, order counts, certifications, public URLs, or other evidence of completed work.
- Leave unsupported external links empty. Reuse only suitable images already available in the CMS; do not upload, generate, or source new images in this scope.

## Workflow and Safety
- Use the existing control-center UI as requested; do not write directly to the database or call write APIs manually.
- Confirm draft support is available before editing. The editor warns that when migration `202611160008` is unavailable, saving drafts is refused and publishing overwrites the public vitrine. If draft availability is not explicit or saving reports that condition, stop without publishing.
- Do not use the “Créer un site client” provisioner. It sends real provisioning requests and has no demo/dry-run mode.
- Do not publish, deploy to Vercel, commit, or push. Public visibility requires a later explicit approval.

## Acceptance Criteria
1. Exactly three new demo project records are present as server-side drafts in the control-center editor.
2. Each record has a distinct fictional concept and enough description/sections to demonstrate the project page.
3. Each case study identifies itself as a demonstration example; none claims a real client or fabricated outcome.
4. No public vitrine content changes, infrastructure is provisioned, deployment occurs, or pre-existing repository work is altered.
