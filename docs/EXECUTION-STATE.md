# Sentinel execution state

Last updated: 2026-12-10

## Status

**Delivery classification: PARTIALLY IMPLEMENTED; NOT RELEASE READY.** The product foundation and its local-first architecture workbench are implemented. Automated unit, build, browser workflow, responsive, and axe checks pass. Several mandatory product capabilities and all external publication gates remain open.

## Implemented

- Vue 3, strict TypeScript, Vite, Pinia, and maintained Vue Flow 2 application foundation.
- Versioned architecture model, synthetic example projects, architecture validation, editable canvas, accessible component/flow lists, and keyboard alternatives for moving nodes and creating flows.
- Seeded discrete-event simulation in a dedicated Worker, workload/failure scenarios, progress/cancellation/limits, lifecycle accounting, partial-run measurement windows, an eight-seed M/M/1 reference test, and repeatable local workload benchmarks. Targeted tests cover each initial workload, outage, failure, and recovery scenario.
- Deterministic defensive rules with evidence-linked findings and explicit declaration states.
- Revision management, equivalent-seed comparison, curated sample proposals with human review, assessment reports, and architecture decision records.
- Optional .NET 10 loopback AI gateway using OllamaSharp and Microsoft.Extensions.AI, with explicit browser consent, bounded request validation, evidence-checked model output, and human-reviewed proposals.
- The gateway verifies that the configured model is present in Ollama's local model tags before sending chat input; unavailable or cloud-only model names fail closed.
- IndexedDB persistence and bounded, validated project import/export.
- Responsive workbench, focus management, page titles, skip link, reduced-motion preference, and WCAG 2.2 A/AA automated checks.
- Favicon uses the SFS product initials inside the navbar mark's clipped-border shape and forge-ember color.
- Removed root minimum-width constraints that caused 320px horizontal overflow; all eight views were checked at eight viewport widths.
- CI workflow now includes Chromium browser testing.

## Remaining release work

- A consented synthetic inference through the updated gateway returned HTTP 200 in 9.06 seconds, with two observations and no invalid evidence references. A prior live cancellation was observed after 232 ms, and the gateway remained responsive. These checks confirm compatibility and cancellation propagation only, not recommendation quality or broad latency characteristics.
- Verify that the static production hostname can reach a user's local loopback gateway under current browser private-network rules. A real development-origin browser status check passed; hosted-browser behavior remains untested.
- Independently review the initial STRIDE-informed model and AI gateway, and verify hosted-browser-to-loopback compatibility. The local `qwen3:4b` model reports 3.2 GB loaded with 100% GPU placement on this workstation; broader resource/performance validation remains open.
- Review generated npm and gateway notices against the final release artifacts. Make the corresponding source publicly accessible and link it before any public deployment.
- Complete pre-publication security clearance: the owner confirms there is no commit history and no changes have been committed, and reports finding no hardcoded secrets. A read-only pattern scan found no confirmed credentials in active text, and `.gitignore` now excludes environment files, local config variants, dependencies/build output, and OS metadata. The pattern scan is not exhaustive. Third-party notices contain maintainer contact metadata reproduced verbatim and need owner/legal review before publication.
- Extend simulation benchmarks to target browsers and Workers, and measure memory and resource-limit behavior. Current Node benchmarks measure engine execution only and do not establish browser responsiveness, production performance, or predictive accuracy.
- Continue product research: conduct hands-on competitor evaluations, exact EUIPO/TMview and Danish trademark queries, legal-applicability review, and account/plan-specific Simply.com deployment checks. Public competitor claims and unresolved search evidence are documented in [research](RESEARCH.md).
- Complete human keyboard and screen-reader review. Narrator spot checks now cover the Overview skip-link/first field and the Settings legal notice/full license text; a task-based review of all workspaces and controls remains outstanding. Actual 200% browser zoom produced a 512px CSS viewport from a 1024px viewport; all eight views reflowed without horizontal overflow. This was an automated browser check, not a full visual or assistive-technology evaluation.
- Confirm the cause of the dev-server-only `ResizeObserver loop completed with undelivered notifications` message. The tested production preview interaction emitted no browser console or page errors, but the root cause is not established.
- The owner selected AGPL-3.0-only and authorized creating and initially publishing `SpiegelForge/spiegelforge-sentinel`. The app source URL is configured, but GitHub CLI authentication is required before repository creation and push. Paid services, DNS/hosting provisioning, and public deployment still require separate approval.

## Decisions and boundaries

- Target professional software architects, platform engineers, SRE/DevSecOps practitioners, and engineering teams. The initial release is free and source-available under AGPL-3.0-only, with no paid tier or vendor-hosted multi-tenant service in the current plan.
- The owner chose to proceed with “SpiegelForge Sentinel” as the product name after reviewing a preliminary ChatGPT screening. This is a product-name decision only; official trademark searches and legal clearance remain incomplete.
- Keep AI as optional, local-first design support. Proposals require human review and cannot deploy or change the architecture automatically; Sentinel is not intended for regulated operational decisions.
- Keep editing, simulation, security rules, and persistence local-first. The static application needs no backend for those capabilities.
- Keep simulation in a dedicated Worker and pass plain validated snapshots across the Worker boundary.
- Treat all simulation output as model evidence, not production observation, calibrated prediction, or a digital twin.
- Do not transmit project data to the local AI gateway without per-request explicit user consent. The gateway connects only to loopback Ollama and verifies the configured model is locally available; cloud AI providers are not implemented.
- License Sentinel under AGPL-3.0-only. Public builds require corresponding source access; the configured source endpoint is `https://github.com/SpiegelForge/spiegelforge-sentinel`. Verify that it is public and matches the running version before deployment.
- Use synthetic demonstration data only. Browser persistence is not encrypted.

## Environment and repository

- The project folder was empty and had no `.git` metadata at discovery. The owner confirms there is no commit history and no changes have been committed; the local `main` branch has no remote. The workspace root is not a Git repository.
- Ollama 0.40.21 is installed at `G:\AI Workspaces\Ollama\app`, with `qwen3:4b` stored under `G:\AI Workspaces\Ollama\models`. User-level `OLLAMA_MODELS`, `OLLAMA_NO_CLOUD=1`, and loopback-only `OLLAMA_HOST` settings persist. The running server reports cloud disabled, lists the local Qwen model, and listens only on `127.0.0.1:11434`. Restart VS Code or open a fresh terminal to load the installer-updated user PATH and environment. No remote repository, hosting account, or staging environment exists; the owner accepts the unresolved trademark risk for the product name.
- Approved working hostname: `sentinel.spiegelforge.dk`; DNS and hosting compatibility remain unverified.

## Verification

Current local results are recorded in [verification evidence](VERIFICATION-EVIDENCE.md). Remote CI and production-host deployment have not run.
