# SpiegelForge Sentinel

Sentinel is a local-first architecture workbench for exploring system structure, deterministic resilience scenarios, and model-based security findings. It is an engineering aid, not a production observability tool, vulnerability scanner, compliance certification, or digital twin.

**Current release:** `0.1.0` · **Product ID:** `SF-SENTINEL-001` · **Status:** implementation in progress

## Audience and release model

Sentinel targets professional software architects, platform engineers, SRE and DevSecOps practitioners, and engineering teams exploring declared system designs and synthetic resilience scenarios. The initial release is free and open source under AGPL-3.0-only; no paid tier or vendor-hosted multi-tenant service is part of the current release plan.

The optional AI advisor provides design suggestions that require human review. Sentinel is not intended to make or execute operational, employment, credit, education, or other regulated decisions, and it is not a production security scanner or compliance product.

## Run locally

Requirements: Node.js 22.22 or later (or Node.js 24+), and npm 10.

```powershell
npm ci
npm run dev
```

The browser app stores projects in IndexedDB. By default it does not send architecture data anywhere. Optional local AI analysis sends a bounded project projection only after explicit consent, as described below. No AI provider is configured in the public-demo build. Curated advisor examples remain labelled as samples, not live inference.

## Optional local AI analysis

The static workbench continues to operate without .NET or Ollama. To enable the optional analysis path, install the .NET 10 SDK and Ollama, download a local model, then run the gateway from PowerShell:

```powershell
ollama pull qwen3:4b
$env:SentinelAi__Model = 'qwen3:4b'
dotnet run --project src\ai-gateway\SpiegelForge.Sentinel.AiGateway.csproj
```

Configure `OLLAMA_NO_CLOUD=1` in the Ollama server process environment and restart Ollama. Setting it only in the gateway shell does not change an already-running Ollama process. The gateway binds to `127.0.0.1:5182` and connects only to Ollama at `127.0.0.1:11434`. Before sending any prompt, it verifies that the configured model appears in Ollama's local `/api/tags` response; a model that is not installed locally is rejected with HTTP 503. This model check does not replace disabling cloud features in the Ollama server.

The Advisor checks gateway status without sending project data. It sends a bounded architecture, deterministic findings, and completed simulation summary only after the user checks the explicit consent box and requests analysis. Model output must cite submitted evidence and pass server-side validation; proposals never change the architecture without human acceptance. Do not send sensitive, personal, classified, or operationally sensitive information. The model's accuracy and response quality have not been independently evaluated.

The model download is separate from Sentinel's NuGet dependencies. Do not expose the gateway or configure Ollama to use a remote endpoint.

## Engineering commands

```powershell
npm run typecheck
npm test
npm run benchmark:simulation
npm run build
npm run test:e2e
npm run audit
npm run license-notices
dotnet build SpiegelForge.Sentinel.slnx
dotnet test tests\ai-gateway-tests\SpiegelForge.Sentinel.AiGateway.Tests.csproj
```

`npm run build` emits a static site in `dist/`. The approved working address is `sentinel.spiegelforge.dk`; the source is publicly available at [SpiegelForge/spiegelforge-sentinel](https://github.com/SpiegelForge/spiegelforge-sentinel), initially published at commit `ef6ed51a73bd0f6d82672d02c0c6cc38bb1e1d50`. DNS and hosting compatibility remain unverified, and public deployment requires separate approval.

## Product documentation

- [Execution state](docs/EXECUTION-STATE.md)
- [Technical design and model limits](docs/TECHNICAL-DESIGN.md)
- [Research and verified sources](docs/RESEARCH.md)
- [Verification evidence](docs/VERIFICATION-EVIDENCE.md)
- [Security policy and limitations](SECURITY.md)
- [Third-party notices](THIRD-PARTY-NOTICES.md)

## Data and safety

Use synthetic architecture data only. Local browser storage is not encrypted and can be evicted by the browser or lost when site data is cleared. Imports are untrusted input and must pass the versioned schema and size limits. Simulation outputs are estimates from an explicitly simplified model, not predictions of live production systems.

## License

Sentinel is licensed under the GNU Affero General Public License, version 3 only. Copyright (C) 2026 SpiegelForge. See [LICENSE](LICENSE) and [COPYRIGHT](COPYRIGHT).

AGPL source-sharing obligations apply to distribution and modified network-hosted versions. Settings displays the license notice and links to the full AGPL text, both third-party license inventories, and the configured [GitHub source repository](https://github.com/SpiegelForge/spiegelforge-sentinel). Before deployment, verify that the repository is publicly accessible and contains the exact corresponding source.
