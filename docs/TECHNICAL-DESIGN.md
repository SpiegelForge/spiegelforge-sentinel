# Technical design

## Deployment boundary

Sentinel is an independently deployable Vue 3 + TypeScript + Vite static application. The browser owns architecture editing, deterministic simulation, defensive rules, reports, and IndexedDB persistence. A simulation Worker keeps event processing off the UI thread. The domain packages must not import Vue, Pinia, Vue Flow, or browser APIs.

The workbench must work without .NET, a cloud AI provider, or local Ollama. The optional .NET 10 gateway binds to IPv4 loopback and uses OllamaSharp through `Microsoft.Extensions.AI` to call Ollama at a loopback address. The browser checks gateway status without project data, then sends a bounded architecture projection, deterministic findings, and (when complete) simulation metrics only after explicit per-request consent. No cloud AI provider is implemented.

## Initial domain contracts

- **Architecture:** versioned project, revisions, typed components, typed control declarations, directed data flows, and trust-boundary membership.
- **Simulation:** seeded discrete-event scheduler, request lifecycle ledger, per-node service capacity and queue, workload, scenario faults, metrics, and explicit completion state.
- **Security:** deterministic rules over declared model facts; each finding includes stable rule identity, affected elements, evidence, assumptions, confidence, recommendation, and review status.
- **Workspace:** IndexedDB project records, validated bounded import/export, revisions, decision records, and local-only saved state.
- **Analysis:** deterministic simulation and security findings remain the evidence source. AI observations and proposals cite validated evidence identifiers; model output is untrusted, and proposals require human review before any architecture change.

## Simulation contract

All time values use milliseconds. Workload arrivals follow a seeded exponential inter-arrival process; service times use seeded variation around a configured mean latency. Events order by `(time, insertion sequence)`. Each request follows one sampled outgoing edge at each component. Queue service is FIFO, with concurrency multiplied by replica count. The first release rejects invalid cyclic graphs.

The random stream algorithm and engine version are serialized with results. Equivalent engine version, architecture, workload, scenario, and seed must reproduce identical terminal states and metrics in the same supported JavaScript runtime. Percentiles use nearest-rank (`ceil(p*n)-1`). Runs that hit a limit or are cancelled are partial and must never be shown as complete.

Complete-run throughput, utilization, and modeled availability use the configured duration. Partial-run values use the simulated time reached before cancellation or a resource limit; utilization includes active service only through that measurement window. A zero-length measurement window reports these rates as unavailable rather than zero.

This model excludes network protocol details, correlated failures, real database behavior, autoscaling, detailed retries, operating-system scheduling, and empirically calibrated latency distributions. Results illustrate relative behavior under declared assumptions only.

## Data and trust boundaries

Projects remain in same-origin IndexedDB. Export files are untrusted JSON: bound bytes, nodes, edges, string lengths, and nested collections; validate before use; never execute imported text. Browser storage is not encrypted and can be evicted.

Security controls use `declared`, `absent`, `unknown`, and `assumed` states. A model declaration never proves implementation. Rules evaluate only the model and report design concerns, not production vulnerabilities.

The AI gateway limits request bodies to 256 KiB and validates the component, connection, finding, evidence, and completed-simulation references. It binds to `127.0.0.1`, requires an allowed browser origin when one is present, and accepts only loopback Ollama addresses. The provider requests structured JSON matching the analysis response shape, constrains evidence references to the submitted identifiers, and disables reasoning-token output to preserve the response budget. Model responses still undergo server validation for size, evidence, component targets, and replica-count bounds; the gateway does not apply proposals. These measures do not make user-entered content or model responses trustworthy.

## Hosting

Build output is static under `dist/`. Do not assume that Simply.com can serve the build or required headers until account-specific hosting documentation or an authorized staging deployment verifies it. The approved working hostname is `sentinel.spiegelforge.dk`; DNS and hosting compatibility remain unverified.
