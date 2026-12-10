# Third-party notices

## Browser application dependencies

Run `npm run license-notices` after `npm ci` to regenerate [THIRD-PARTY-LICENSES.txt](THIRD-PARTY-LICENSES.txt). The generator follows the lockfile's production dependency graph, including resolved optional and peer dependencies, requires SPDX metadata and a package license/notice file, and copies the discovered texts verbatim.

The latest run covered 54 locked package instances and 25 distinct license/notice texts, including TypeScript's `ThirdPartyNoticeText.txt`. This is a conservative npm dependency inventory, not a claim that every listed package is present in the compiled static bundle. It does not replace review of source licenses, artwork, generated assets, package-specific attribution requirements, or redistribution obligations.

### Contact metadata review

A local text scan on 2026-12-10 found five email-form strings in the browser notice file, each on a copyright line in an MIT notice for `@jridgewell/sourcemap-codec`, `hookable`, `nanoid`, `perfect-debounce`, or `postcss`. It found none in the .NET gateway notice or other scanned project text. The generator copies package notices verbatim.

The MIT notice condition requires the copyright and permission notices to be included with copies or substantial portions of the software. The email-form strings appear within those copyright lines, so removing them could alter required notices; the MIT text does not separately explain whether an email may be omitted. Keep the notices unchanged unless counsel or the relevant copyright holders confirm an edit is permissible. This factual check does not establish a GDPR lawful basis or other privacy-law clearance.

## .NET AI gateway dependencies

The resolved .NET 10 gateway graph contains 11 packages, all declaring MIT in NuGet metadata:

| Package | Version | Dependency |
|---|---:|---|
| Microsoft.AspNetCore.OpenApi | 10.0.12 | Direct |
| Microsoft.Extensions.AI | 11.0.1 | Direct |
| OllamaSharp | 5.5.2 | Direct |
| Microsoft.Extensions.AI.Abstractions | 11.0.1 | Transitive |
| Microsoft.Extensions.Caching.Abstractions | 11.0.0 | Transitive |
| Microsoft.Extensions.DependencyInjection.Abstractions | 11.0.0 | Transitive |
| Microsoft.Extensions.Logging.Abstractions | 11.0.0 | Transitive |
| Microsoft.Extensions.Primitives | 11.0.0 | Transitive |
| Microsoft.OpenApi | 2.12.0 | Transitive |
| System.Diagnostics.DiagnosticSource | 11.0.0 | Transitive |
| System.Numerics.Tensors | 11.0.0 | Transitive |

Only OllamaSharp contains a license text file in its restored package; the other ten packages expose SPDX metadata but no license/notice file in their package archives. License texts for all 11 packages, mapped to the source repository commits recorded in their NuGet metadata, are included in [THIRD-PARTY-GATEWAY-LICENSES.txt](THIRD-PARTY-GATEWAY-LICENSES.txt). The generated browser notice file does not cover these NuGet packages.

## Separately installed software and model

Ollama and the optional `qwen3:4b` model are installed separately and are not included in the Sentinel distribution. The Ollama model library lists Apache License 2.0 for Qwen3 4B. Users must review the current software and model terms before installing or using them.

## Sentinel license and source availability

The owner selected GNU Affero General Public License, version 3 only (`AGPL-3.0-only`). The license text is in [LICENSE](LICENSE), with the project copyright and SPDX notice in [COPYRIGHT](COPYRIGHT). Settings displays the AGPL notice and links to the full license and both third-party inventories. The predev and prebuild steps copy all four legal files into the static output.

The prebuild sync also copies both third-party license inventories into the static output. Settings links to the browser and .NET gateway inventories so the notices accompany the app artifact as well as the source repository.

The corresponding source must be offered with distributed builds, and modified network-hosted versions must prominently offer source access under AGPL section 13. A public, unauthenticated GitHub repository can serve as the source endpoint when the running app links to the exact corresponding release source; a SpiegelForge subdomain is optional. A subdomain that only describes the source or points to a private/unavailable repository is not enough. Keep each deployed version's source available while that version is offered. See [GNU AGPLv3 section 13](https://www.gnu.org/licenses/agpl-3.0.html#section13) and the [FSF AGPL FAQ](https://www.gnu.org/licenses/gpl-faq.html#AGPLv3InteractingRemotely).

The source endpoint is [github.com/SpiegelForge/spiegelforge-sentinel](https://github.com/SpiegelForge/spiegelforge-sentinel). The public repository contains the initial 69-file source release at commit `ef6ed51a73bd0f6d82672d02c0c6cc38bb1e1d50`. Match each distributed or deployed build to its corresponding source revision; public app deployment remains separately unauthorized.

## Release boundary

Before distribution, review both third-party notice inventories against the final release artifacts and verify that the public source URL and AGPL obligations are satisfied.
