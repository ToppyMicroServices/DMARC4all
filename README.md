# DMARC4all

[Check a domain](https://dmarc4all.toppymicros.com/) · [Read a TLS report](https://dmarc4all.toppymicros.com/tlsrpt_analyzer) · [Read a DMARC report](https://dmarc4all.toppymicros.com/rua_analyzer) · [日本語で診断](https://dmarc4all.toppymicros.com/ja/)

DMARC4all checks public DNS for email authentication and transport settings. Enter a domain to see the records, the reasons behind the score and suggested next steps. You can also open mail headers and aggregate reports locally in the browser. The report readers work without running a DNS check.

The public site checks DNS and automatically retrieves MTA-STS via a same-origin Cloudflare Worker when a valid TXT signal is present. Turn off **Check MTA-STS automatically** for DNS alone. Other website, BIMI and registration checks remain off by default. The enterprise entry point uses DNS only.

The interface uses the first supported browser language, falling back to English. Choose a language from the globe menu to save a preference, or choose **Auto** to clear it. A link such as [the Japanese TLS reader](https://dmarc4all.toppymicros.com/ja/tlsrpt_analyzer) overrides that preference for the visit. Fourteen languages are available.

## Releases and deployment

- Pushes to main deploy to Cloudflare after the required tests pass. See [Cloudflare production](#cloudflare-production-site).
- GitHub Pages deploys from `main` via `.github/workflows/pages.yml`.
- Releases are cut from `main` using annotated tags (for example: `v0.1.0`); pushing a version tag starts the Release workflow.
- Keep non-public or experimental work in a separate private remote/repo instead of a public `develop` branch.

## Features

- DMARC / SPF / DKIM quick checks (with evidence snippets)
- RFC 9989 DMARC policy discovery with bounded DNS Tree Walk, requested/effective policy, and policy-source provenance
- Browser-local Header / `.eml` Analyzer for reported SPF, DKIM, DMARC, ARC, and message-path evidence
- Browser-local RFC 9990 RUA Analyzer for XML, gzip, ZIP, and multiple aggregate reports
- Evidence-backed reject-policy readiness decisions that keep insufficient evidence separate from known risk
- CLI and composite GitHub Action for checks, local evidence analysis, snapshots, and regression detection
- SPF/DKIM authentication supply-chain graph with declared, observed, and unresolved evidence separated
- Optional: DNSBL sender-IP quick check (best-effort)
- Optional: BIMI lookup (`_bimi.<domain>`), parses `l=` (logo URL) and `a=`; retrieving those HTTPS resources requires public-build opt-in
- MTA-STS / TLS-RPT, MX, CAA, DNSSEC indicators, plus opt-in lightweight HTTPS reference probes in the public build
- Installable PWA shell for repeat use on desktop/mobile

## How the browser score works

The score starts at 100 and stops at zero. The weights are product choices. Review each result before changing DNS, especially when a check is marked unverified. If all three primary authentication lookups fail, the overall score is unavailable.

| Check | Points deducted |
| --- | --- |
| DMARC | 35 for no policy, 15 for none, 6 for quarantine or 10 for an undetermined policy on a published record. A missing reporting address costs 5 and a missing subdomain policy costs 2. |
| SPF | One quarter of the gap between the SPF score and 100, rounded to the nearest point. |
| DKIM | 18 if no usable key is confirmed among the checked selectors. Other selectors may exist. |
| MTA-STS | 5 for missing or invalid configuration, mode none, an observed HTTP failure or a policy that misses an MX host. Testing with matching hosts costs 3. |
| DANE for SMTP | 5 if no checked MX has a usable TLSA record and each lookup confirms a missing or invalid record. Partial coverage costs 3. |
| TXT consistency | 3 per affected purpose, once per check. Examples include a second policy at the same DNS name, conflicting fields and a missing MTA-STS ID. A failure already charged as a missing or invalid control is listed once without another penalty. |
| MX | 3 for no MX, 4 for malformed MX syntax or 25 for a conflicting Null MX. |
| TLS-RPT | 2 for a missing reporting record. |
| DNSSEC and NS | 3 for an authenticated absence of DS at a zone with its own NS records. A single distinct NS costs 2. |

A valid Null MX exempts inbound transport and reporting checks. A deliberate no-mail profile also exempts DKIM and the DMARC reporting and subdomain deductions. Optional CAA and BIMI records can be absent without affecting the score. TXT chunks within one record are joined. Site verification tokens, unrelated TXT records, multiple reporting addresses and different DKIM selectors can coexist.

- [MTA-STS](https://www.rfc-editor.org/rfc/rfc8461.html) publishes the mode in an HTTPS policy. The Worker reads the fixed policy path with a six-second timeout, a 64 KiB limit and no redirects. The browser checks all MX hosts against the parsed policy. Worker outages and incomplete reads leave the score provisional. A confirmed policy HTTP error such as 526 costs five points. Disable the automatic check to simulate a pasted policy locally.
- [SMTP DANE](https://www.rfc-editor.org/rfc/rfc7672.html) has no testing or enforce switch. The browser checks MX and TLSA records for up to 12 distinct MX hosts, including backups. It uses the resolver’s DNSSEC validation signal for both. It does not contact SMTP servers or match live certificates.
- Timeouts, missing validation evidence and browser restrictions such as CORS leave the affected check unverified without a deduction. A high score can include unverified items. The score and the DMARC enforcement readiness assessment serve separate purposes.

See the [Quick Check results FRD](docs/results-frd.md) for how each deduction is paired with a suggested fix.

### Comparing two observations

A **Provisional** score lists checks with incomplete evidence. A manual policy can help diagnose a problem but does not establish that the file is served. Open **Save, compare or export** and use **Save score** to download a small local JSON file. On a later run use **Compare earlier score** to see the net change and which deductions changed. Comparison requires the same domain, scoring version and mail profile, complete observations and no manual policy. The browser does not upload your file. A saved score is unsigned and cannot reconstruct missing years of DNS history.

See the [score requirements and acceptance matrix](docs/score-frd.md) for exact rules. This number describes the checks performed on a domain. It cannot measure a company's internal controls.

### Checking the scoring rules

Run from the repository root with Node 22.

```sh
npm ci --ignore-scripts --prefix formal
npm run verify:score
```

[Quint](formal/score.qnt) models normalized evidence, retry and recovery. The [runner](scripts/check-score-model.mjs) uses Quint 0.35.0 with its TypeScript backend, seed 42, three witness tests and 128 simulations of 32 steps. A one-step negative control must violate the invariant. Replay checks the JavaScript implementation against each trace. A separate enumeration covers 77,760 combinations of the specified evidence classes. These checks are bounded. Parser, network error and UI cases run in the regular test suites.

## TLS-RPT reader

Open a JSON or gzip report directly in the [reader](https://dmarc4all.toppymicros.com/tlsrpt_analyzer). The size limit is 5 MiB on input and 10 MiB after decompression. Counts describe connections across a reporting period. They cannot confirm delivery or encryption for a specific email.

[日本語の TLS-RPT 解析画面](https://dmarc4all.toppymicros.com/ja/tlsrpt_analyzer)で、元のメールに添付された .json.gz または .json を選びます。ファイルはブラウザ内で処理します（入力 5 MiB、展開後 10 MiB）。集計は接続単位です。個別のメールの配送結果は分かりません。

返信や転送で gzip が文字化けした場合は「文字化けした本文から復元」に件名と引用部分だけを貼ります。集計日は Report-ID の UTC 日付です。次回からは元のファイルをそのまま添付してください。

If a forwarded message contains garbled text, use the original attachment whenever possible. The quote reader also accepts JSON and Base64 gzip. Damaged-text recovery is deliberately limited to Google's compact single-domain, single-day no-policy-found summary with zero failures and 0–99,999 successes. It checks the complete visible byte sequence of the recompressed candidate and all four CRC bytes, rejects ambiguity and reopens the gzip. A mismatch cannot establish any result. CRC32 does not authenticate a sender. Original attachments also support MTA-STS and TLSA reports, including failures.

## Privacy / Safety

- This tool does **not** send email and does **not** access mailboxes.
- Header and `.eml` inputs are parsed locally with a 1 MiB input limit; no message content is uploaded or stored by this static site.
- Header Analyzer results distinguish reported receiver evidence from independent verification. It does not cryptographically revalidate DKIM signatures.
- RUA reports are parsed locally with 10 MiB compressed, 50 MiB expanded, 20-file, and 100,000-record limits. DTDs, entities, and unsafe archives are rejected.
- Duplicate RUA report identities are counted once, conflicting duplicates are rejected, and readiness correlation requires the report policy domain to match the diagnosis policy source.
- The hosted diagnosis uses **public DNS and automatic MTA-STS**. For a valid signal, the request body contains only the domain. The Worker retrieves https://mta-sts.example.org/.well-known/mta-sts.txt for example.org. Public requests can be logged by network providers.
- In the public build, a separate unchecked option can enable public RDAP and HTTPS reference checks for that diagnosis.
- The policy endpoint accepts only same-origin requests to /api/mta-sts. The Worker returns the observed status and parsed policy fields. Email, headers, reports, pasted policy text and score history stay in the browser.
- Network requests go to:
  - The DoH endpoint selected in the UI (default: Cloudflare)
  - With explicit public-build opt-in: `rdap.org` and the registry RDAP service to which it redirects, the checked domain and its `www` / `mta-sts` hosts, and HTTPS BIMI `l=` / `a=` URLs
- Checked-domain and BIMI probes do not follow redirects. The `rdap.org` bootstrap request follows its registry-RDAP redirect so that the lookup can complete.
- The enterprise/offline entry point disables the optional RDAP and HTTPS requests; its diagnosis traffic is limited to the selected DoH endpoint.

## Standards & operational guidance

- Standards and privacy position: https://dmarc4all.toppymicros.com/standards_privacy.html
- DNS provider setup notes: https://dmarc4all.toppymicros.com/dns_provider_guides.html
- IETF DMARC watch: track DMARCbis, DMARC Aggregate Reporting, and DMARC Failure Reporting; separate standards guidance from provider-specific behavior when they differ.
- Treat the result as an implementation aid. It cannot certify how any sender or receiver handles a particular message.

## Language-specific links

The [public homepage](https://dmarc4all.toppymicros.com/) follows the browser language or a saved choice. Share a link such as [日本語](https://dmarc4all.toppymicros.com/ja/) or [Español](https://dmarc4all.toppymicros.com/es/tlsrpt_analyzer) to open that language directly. Select Auto to return to the browser preference. Older `?lang=` links still work.

`npm run build` writes nine public pages per language, a [sitemap index](https://dmarc4all.toppymicros.com/sitemap.xml) and localized reading guides. Each page includes its headings, instructions and links in the initial HTML. Running a check or opening a local file requires JavaScript. Keep the [language list](src/language.js), interface catalogs and [page summaries](scripts/discovery-copy.mjs) in sync. After a route change, run `npm run build` and copy `dist/sitemap*.xml` to the repository root. Remove any obsolete child sitemaps when retiring a language.

### Measuring search by page language

Submit [sitemap.xml](https://dmarc4all.toppymicros.com/sitemap.xml) once per engine. Each `sitemap-<language>.xml` covers one language directory. The separate `sitemap-default.xml` covers the automatic entry points. Each URL appears once. Keep the public verification tags on the root homepage.

- In Google Search Console, filter [Page indexing](https://support.google.com/webmasters/answer/7440203) by child sitemap. For [Search results](https://support.google.com/webmasters/answer/7576553), select Web and filter pages by a URL prefix, for example `https://dmarc4all.toppymicros.com/ja/`.
- In Bing Webmaster Tools, open the language folder in [Site Explorer](https://www.bing.com/webmasters/help/site-explorer-c680da37). Check individual URLs if sitemap coverage is unavailable. In [Search Performance](https://www.bing.com/webmasters/help/search-performance-c680da36), use the Pages view and the same URL prefix for Web results.
- Compare equal date ranges within each engine. Track indexed URLs, impressions, clicks and average position separately. A discovered URL may still be unindexed. Treat missing rows or impressions as unknown for ranking, and keep automatic pages separate from all explicit languages. Country and interface language cannot identify the language of the destination page.

## AI and machine access

- [English tool guide](https://dmarc4all.toppymicros.com/en/llms.txt) · [日本語のツール一覧](https://dmarc4all.toppymicros.com/ja/llms.txt)
- [Worker diagnosis schema 1.4.0](https://dmarc4all.toppymicros.com/schemas/diagnosis-result-1.4.0.schema.json)

- Curated LLM index: https://dmarc4all.toppymicros.com/llms.txt
- Detailed machine context: https://dmarc4all.toppymicros.com/llms-full.txt
- AI usage and safety guidance: https://dmarc4all.toppymicros.com/ai_usage.html
- Portable diagnosis schema 1.3.0: https://dmarc4all.toppymicros.com/schemas/diagnosis-result-1.3.0.schema.json
- Compatibility schema index: https://dmarc4all.toppymicros.com/schemas/diagnosis-result.schema.json
- Example diagnosis report: https://dmarc4all.toppymicros.com/examples/diagnosis-result.example.json
- Example RFC 9990 RUA report: `examples/rua-report.example.xml`

The browser's JSON export uses the versioned `dmarc4all-diagnosis` format and omits presentation HTML. It separates observations, readiness, remediation, evidence, limitations, and errors so automated consumers do not need to scrape the results page.

DMARC4all does not currently expose a public diagnosis API or MCP endpoint. Suggested records are review drafts and must not be applied automatically.

## Usage

### Local

Option A (simplest): open `index.html` directly.

Option B (recommended): run a local static server.

```bash
cd DMARC4all
python3 -m http.server 8000
```

Then open:

- http://localhost:8000/

### Cloudflare production site

The Worker combines static assets and a bounded policy lookup. The global_fetch_strictly_public compatibility flag makes the lookup follow the public route even when the policy is served by another Worker on the same zone. The STS_LIMIT binding limits requests per client and location. The browser labels unresolved checks and does not call this endpoint on an ordinary static mirror.

Exports for Worker-assisted runs use [schema 1.4.0](schemas/diagnosis-result-1.4.0.schema.json). The mtaStsCheck object records the state, mode, HTTP status and deduction. Other runs keep the immutable 1.3.0 contract.

The Worker `toppymicros-dmarc4all` serves https://dmarc4all.toppymicros.com/.
The Test workflow deploys pushes to main after the Node, Python, browser and
composite Action checks pass. It verifies the branch tip again before publishing.
Pull requests, forks and manual test runs cannot run the deployment job.
Use the cloudflare-production GitHub environment with a main-only deployment
rule. Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN as environment secrets.
Scope the account token to the toppymicros-dmarc4all Worker with the Editor role.
Keep it separate from the RUA DNS environment and from the Cloudflare Builds integration.

To reproduce the production build locally, run the following
from a clean checkout with Node.js 22.19 or newer, npm, and Python 3.

```sh
npm ci --ignore-scripts
npm test
npm run build
npx --yes wrangler@4.176.0 deploy --dry-run
```

The build replaces `dist/` with the public files selected by `scripts/build-site.mjs`.
Update the file selection when adding a new top-level script or asset directory.
The packaging test checks the offline shell and the exclusion of development files.
The production deploy command is `npx --yes wrangler@4.176.0 deploy`.
Keep the HTTPS route in Cloudflare. The deployer only needs to update this existing Worker.
The RUA ingestion Worker and DNS records are managed separately.

### GitHub Pages

1. Push this repository to GitHub.
2. Keep `main` as the default branch and production branch.
3. In GitHub: **Settings → Pages**
4. Set:
  - **Source**: “GitHub Actions”
5. Push to `main` (or run **Actions → Deploy static content to Pages** via `workflow_dispatch`).
6. After the workflow finishes, open the Pages URL shown in the deploy job (or in **Settings → Pages**).

The Pages workflow publishes independently. Its success alone does not verify the Cloudflare deployment.

### PWA / install

- The public site can be installed as a PWA from supported browsers.
- The service worker caches the local app shell and translation assets for faster repeat visits.
- If the shell is opened without connectivity, it falls back to `offline.html` and explains that live DNS and explicitly enabled RDAP/HTTPS checks still need network access.
- When a new shell is available, the app shows an in-page reload prompt instead of silently staying on an old cache.
- DNS lookups and any explicitly enabled RDAP/HTTPS checks still require network access and are not served from cache.

### Release

Create releases from `main` only. Replace `<tag>` with the next reviewed version. Pushing the annotated tag starts `.github/workflows/release.yml`, which verifies the tag and creates the GitHub Release with generated notes. The manual workflow dispatch is only for creating a release from an existing tag.

```bash
git checkout main
git pull --ff-only origin main
git tag -a <tag> -m "<tag>"
git push origin main
git push origin <tag>
```

Wait for the Release workflow to finish, then verify the published release. If curated notes are required, update the workflow-created release with `gh release edit <tag> --notes-file <notes-file>`; do not run a second `gh release create`.

### Test

Run the lightweight regression suite with:

```bash
npm test
```

This runs:

- Node built-in tests for the extracted JS modules
- Python `unittest` coverage for the Cloudflare TXT management script

### CLI

The CLI requires Node.js 20.18.0 or newer. Install the locked dependencies with `npm ci --ignore-scripts` before use.

Run the repository-local CLI with Node.js:

```bash
npm run dmarc4all -- check example.com --json
npm run dmarc4all -- header message.eml --json
npm run dmarc4all -- rua report.xml.gz --json
npm run dmarc4all -- readiness --diagnosis diagnosis.json report.xml.gz --json
npm run dmarc4all -- snapshot example.com --selector selector1 --output before.json
npm run dmarc4all -- diff before.json after.json --fail-on high --json
```

Exit codes are `0` for a completed command without a configured failure, `1` for invalid input or an operational error, and `2` when `--fail-on` matches a finding. `--fail-on` accepts only `low`, `med`, or `high`. CLI JSON identifies the immutable `schemas/cli-output-1.0.0.schema.json` contract; `schemas/cli-output.schema.json` is the compatibility index. Outputs are validated with a Draft 2020-12 validator before they are written.

`check` and `snapshot` query the configured public DNS-over-HTTPS resolver. Header and RUA contents are read locally. `snapshot` also checks the MTA-STS HTTPS policy unless `--no-http` is supplied. No command changes DNS or provider settings.

### GitHub Action

The composite action at `.github/actions/dmarc4all/action.yml` accepts `domain`, `fail-on`, optional comma-separated `selectors`, and an optional DNS-over-HTTPS `resolver`. Public workflows should pin a reviewed release tag rather than `main`:

```yaml
- uses: ToppyMicroServices/DMARC4all/.github/actions/dmarc4all@v0.4.2
  with:
    domain: example.com
    fail-on: high
    selectors: selector1,selector2
```

The action emits annotations for DMARC, SPF lookup-limit, and requested DKIM-selector findings. It returns the generated JSON path as the `report` output even when a configured finding threshold exits with code 2. The default resolver is Cloudflare's public DNS-over-HTTPS JSON endpoint; no secrets are required.

The SPF lookup-limit annotation is an early warning based on DNS-querying terms in the published record itself. It does not recursively expand `include` or `redirect`, count void lookups, or evaluate macro, `a`, `mx`, and `ptr` expansion costs. Use a full SPF evaluator before changing a production record.

### Readiness decisions

The readiness model returns `READY`, `CONDITIONALLY_READY`, `NOT_READY`, or `INSUFFICIENT_EVIDENCE`, with evidence references for each reason. The default product thresholds are 100 messages, seven covered UTC calendar days, 98% confirmed alignment across all messages, at most 5% unknown traffic and at most 20% SPF-only aligned traffic. Covered days include the start and end dates of each report. Overlaps count once and gaps are excluded.

Known misalignment above 2% blocks readiness. If unknown results leave confirmed alignment below 98% without exceeding that blocker, the assessment adds `RUA_ALIGNMENT_BELOW_TARGET`. For example, 96 aligned and four unknown messages out of 100 cannot qualify for `READY`.

For `READY`, first review the complete inventory of sending subdomains for the policy domain, including confirmation if there are none. A DNS scan or RUA sample alone cannot establish coverage.

- In the RUA Analyzer, load the reports and a matching diagnosis JSON, run the analysis, then confirm the inventory in the readiness section. Changing the inputs clears the previous result. Each new analysis starts unconfirmed. Switching languages keeps the current files and assessment in memory.
- In the CLI, add `--inventory-confirmed` to the `readiness` command for that run only. Omit it if coverage is uncertain. The flag does not override any other gate.

These thresholds guide human review. Confirm the evidence and organizational risk before changing a DMARC policy.

### Authentication graph

Open `authentication_graph.html` to visualize SPF dependencies, DKIM selectors, header evidence, and RUA observations. Load portable diagnosis JSON directly, or download graph JSON from the Header and RUA analyzers and select the exports together. The graph and its accessible table merge identical domains while retaining declared, observed, or unresolved evidence states; it does not infer a sending provider from an IP address or authentication domain. Structural node, edge, SPF-depth, term, report, and record limits bound rendering work.

## Security

See `SECURITY.md` for the supported-version policy, private reporting route, trust boundaries, and review invariants.

## DMARC RUA service

- Service page: `rua_service.html`
- Config (single source of truth): `rua_config.js` (customer-facing destination is injected at runtime)
- Translations: `i18n/rua_page.js`

### RUA service flow (Mermaid)

```mermaid
flowchart LR
  A[Recipient mail servers] -- Aggregate reports (XML, zipped) --> B[RUA mailbox]
  B --> C[Intake + quarantine]
  C --> D[XML validation + parse]
  D --> E[Aggregate metrics]
  E --> F[Dashboards/alerts]
  D --> G[(KV/D1/R2 storage)]
  C --> H[Reject oversized/zip-bomb payloads]
```

### Cloudflare DNS authorization TXT

Workflow: `.github/workflows/manage-rua-auth-txt.yml` (`workflow_dispatch`)
Implementation script: `.github/scripts/manage_rua_auth_txt.py`

- Name: `<customer_domain>._report._dmarc.dmarc4all.toppymicros.com`
- Type: `TXT`
- Value: `v=DMARC1`

Required secrets:

- `CF_API_TOKEN`
- `CF_ZONE_ID`

The job is intended to be protected via the GitHub Environment `cloudflare-dns`.

### Recommended operations (safe, practical)

- Public repo: keep only Worker code, `public/index.html`, README, and templates (HTML/webloc).
- Secrets: GitHub Actions Secrets (CI) + Cloudflare Worker Secrets (production).
- Operational logs: keep in KV/D1/R2 (not in the repo).

### Mail receiving / storage

Mail receiving and R2 storage are handled on Cloudflare side.

## Notes / Limitations

- Results are best-effort. DNS responses can vary by resolver and network restrictions.
- DKIM “CNAME present” does not guarantee DKIM is actively signing/validating; confirm via real message headers.
- DNSBL checks are heuristic and may be blocked by your network.

## License

Apache License 2.0 (Apache-2.0). See `LICENSE`.

## Privacy notes (DoH)

The selected DNS resolver and, when automatic MTA-STS is active, Cloudflare Workers process the checked domain. Use the enterprise entry point and an approved resolver for DNS-only checks.

### Enterprise/offline build

- Entry points: `index_enterprise.html`, `rua_service_enterprise.html`
- External requests are limited to the selected DoH endpoint (no CDN/Google Fonts).
- RDAP, checked-domain HTTPS probes, and external BIMI `l=` / `a=` fetches are disabled.

## Code Layout

- `src/core.js`: UI wiring, resolver selection, and submit flow
- `src/authentication-core.js`: UI-independent DMARC discovery, normalized authentication evidence, and enforcement-readiness decisions
- `src/message-analysis.js`: bounded browser-local header/EML parsing and reported-evidence normalization
- `src/rua-analysis.js`: bounded RFC 9990 and legacy aggregate-report parsing and aggregation
- `src/automation.js`: versioned snapshots and security-relevant diffs
- `src/authentication-graph.js`: evidence-separated SPF/DKIM graph model
- `bin/dmarc4all.js`: CLI entry point
- `src/diagnose.js`: main diagnosis runner/orchestration
- `src/diagnostics.js`: DNS/network/protocol helper functions
- `src/render.js`: findings, report sections, exports, and DNSBL rendering
- `src/portable-report.js`: stable machine-readable diagnosis export
- `src/i18n.js`: translation state and helpers

## Docs

- Service/approach spec: `docs/service-spec.md`
- Phased implementation roadmap: `docs/roadmap.md`
