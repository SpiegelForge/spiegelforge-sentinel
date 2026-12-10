# Security

Sentinel is an early local-first engineering workbench. Do not use it to process classified, operationally sensitive, confidential, or personal data. Architecture controls are user-declared model metadata, not proof of deployed controls. Findings are model-based design observations, not confirmed vulnerabilities or compliance results.

The browser application does not need a backend for editing, local simulation, security rules, or local persistence. Optional AI analysis uses the separate .NET gateway and local Ollama only. The gateway is disabled until a model is configured, binds to IPv4 loopback, rejects non-loopback hosts and unknown browser origins, limits request size, and validates both request data and model-generated output. Before chat, it verifies that the configured model appears in Ollama's local `/api/tags` response and returns an unavailable-model response otherwise. The browser sends project context only after explicit user consent for each analysis request. No cloud AI provider is implemented.

## Reporting a vulnerability

Do not include secrets, real system diagrams, or sensitive personal information in a report. Until an approved public repository and private disclosure channel exist, contact the project owner through the private channel used to provide this workspace. Do not publish exploit details before coordinated remediation.

## Current safeguards and limitations

- Imported JSON is treated as untrusted and subject to schema and size limits.
- Simulation runs in a dedicated worker with cancellation and resource ceilings.
- User projects stay in browser-local IndexedDB in the static build.
- AI analysis sends architecture configuration, component descriptions, connections, trust boundaries, deterministic findings, and a completed simulation summary to the local gateway only after explicit consent.
- The gateway connects only to an unauthenticated HTTP loopback Ollama address and rejects configured non-loopback addresses.
- The validation workstation sets `OLLAMA_NO_CLOUD=1` for the Ollama server and restarts it. Operators must apply the setting to their own Ollama server process; Sentinel cannot enforce that host-level setting.
- The gateway bounds request size and collection/string lengths, validates project references, and returns validated evidence-linked proposals without applying them.
- Model output is untrusted. Invalid JSON, unsupported replica changes, stale values, and unknown evidence references are rejected; valid proposals still require human review.
- CORS and explicit Origin checks allow only the development origins and approved Sentinel hostname. Host validation and loopback binding reduce DNS-rebinding and remote-access exposure.
- This unauthenticated gateway is intended only for the local user's device. It is not safe to expose on a LAN, public interface, reverse proxy, or shared machine.
- Browser storage is not encrypted and is subject to eviction and device access.
- The static build has no authentication or multi-user boundary.
- A production Content Security Policy and host security headers require deployment-specific verification.

This file is not a security certification or guarantee that all security risks have been eliminated.

## Initial STRIDE-informed threat model

This code-based model covers the static browser workbench, local project storage, simulation Worker, optional loopback AI gateway, and local Ollama provider. It assumes a supported, uncompromised user device and synthetic project data. It does not cover compromised browsers or operating systems, shared-device isolation, public hosting configuration, or production integrations. Review and update it when data flows or capabilities change.

| Category | Threat considered | Current mitigation | Residual risk |
|---|---|---|---|
| Spoofing | A remote host or untrusted browser origin attempts to use the local AI gateway. | The gateway binds to IPv4 loopback, checks the request host and browser origin, and permits only configured origins. | The gateway has no user authentication. A local process can omit `Origin` and call it; do not expose it on a shared device, LAN, or reverse proxy. |
| Tampering | Imported project data, user-authored architecture text, or model output changes the architecture or misleads analysis. | Imports and API payloads are bounded and validated. Model responses must cite known evidence and can propose only a replica change; the application checks the proposal and requires human acceptance. | Prompt injection and hallucinated analysis remain possible. Evidence references prove identifier membership, not that a claim is true. |
| Repudiation | A user cannot establish a tamper-resistant record of AI requests or decisions. | The app does not log submitted project content; human-reviewed proposals and architecture decisions can be recorded in the local project. | Local records are editable and are not an audit log. No centralized or tamper-resistant history exists. |
| Information disclosure | Project content or sensitive data reaches an unintended service or device reader. | Project data stays in browser storage unless the user consents to a bounded projection sent to loopback Ollama. Health checks send no project data, and no cloud AI provider is implemented. | Browser storage is unencrypted. The consented projection includes architecture descriptions, findings, and completed simulation metrics; local device access remains in scope. Hosted-browser access to loopback is not verified. |
| Denial of service | Large models, simulation workloads, or repeated local requests consume device resources. | The simulation Worker has event, request, and queue ceilings plus cancellation. The gateway bounds request size and input collections. | The gateway has no authentication or explicit application-level rate limit. Model execution cost and worst-case latency have not been measured. |
| Elevation of privilege | AI analysis or imported content triggers deployment, arbitrary execution, or external traffic. | The model receives no execution tools; proposals cannot apply themselves. Simulation runs in-memory in the Worker and does not send requests to modeled components or external systems. | Recommendations can still be incorrect or persuasive. No autonomous deployment or external scanning is in scope. |

This initial model records known design controls and residual risks; it does not replace an independent threat review, penetration test, manual accessibility review, or deployment-specific security verification.
