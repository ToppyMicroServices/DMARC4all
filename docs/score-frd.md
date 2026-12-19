# DNS and email configuration score

Version 1.0.0 · 2026-12-19 · Functional requirements for [Quick Check](service-spec.md), sections 2, 3 and 5.

An operator needs to distinguish a confirmed configuration change from a resolver outage. For example, a published STS signal with an observed HTTP 526 costs five points. A browser blocked by CORS cannot determine the HTTP result. Displaying either case as successful would hide a monitoring gap.

## Scope and contract

**SC-01 · Inputs and trust.** Use one diagnosis of one domain. Reuse its DNS observations. On the Cloudflare site read the policy automatically through the Worker after a valid signal, unless the user turns this off. Other network checks stay opt-in. Never add SMTP connections, automatic DNS changes, history uploads or background polling. Enterprise mode retains its DNS-only boundary. A pasted policy is a local simulation. A readable live result takes precedence. Report manual evidence explicitly. No certificate matching or signature verification is implied.

**SC-02 · Deterministic arithmetic.** Start at 100, subtract the following nonnegative deductions and floor the result at 0. These weights are product heuristics. Neither the number of unrelated TXT records nor the age of an ownership token earns a deduction. The score measures the published configuration within the selected checks. It cannot establish organizational maturity, delivery success, change ownership or incident response speed.

| Component | Deduction in points |
| --- | --- |
| DMARC | Absent 35. Otherwise effective none 15, quarantine 6, reject 0, indeterminate policy on a record 10. On a published record add 5 for absent rua and 2 for absent explicit sp. The latter is a clarity preference. Inheritance is valid. |
| SPF | Round (100 − SPF subscore) / 4 to nearest integer, halves up. Use the subscore below. |
| DKIM | 18 when the completed candidate search confirms no nonempty public key. Selectors are a sample and key publication does not establish signing. |
| MX | Missing 3, malformed 4, conflicting Null MX 25. Apply one of these. |
| MTA-STS | 5 for missing, invalid, none, observed HTTP failure or MX mismatch. Testing with matching hosts 3. Enforce with matching hosts 0. |
| SMTP DANE | 5 for all missing or invalid, 3 for mixed confirmed usable and missing/invalid hosts. Check backup MX too. Resolver validation of MX and TLSA gives DNS evidence only. |
| TLS-RPT | Missing 2. A malformed reporting record uses the TXT rule. |
| DNSSEC and NS | Authenticated absence of DS at a zone with NS 3. A single distinct authoritative NS 2. No assumption that every subdomain is a zone. |
| TXT consistency | 3 once per affected purpose (SPF, DKIM, DMARC, BIMI, MTA-STS, TLS-RPT). Show repeated findings. Do not charge again for multiple SPF records, DMARC with no usable policy, DKIM without confirmed keys or an already invalid STS signal. |

SPF subscore starts at 100 for a single record. Missing gives 40 and multiple records give 30 directly. Evaluate the first standalone all mechanism. Bare all and +all cost 60, ?all 20, ~all 5, -all 0 and absent all 15. Direct DNS terms at 7–9 cost 10, at 10 or more cost 25. IPv4 mechanism counts above 30, 60 and 100 cost 10, 15 and 20 respectively (highest band only). IP-only lists cost another 8. Floor at 0. This is a maintenance heuristic, not a recursive SPF evaluation.

For [MTA-STS](https://www.rfc-editor.org/rfc/rfc8461.html#section-3.2), use the first occurrence of each singleton field and collect every mx. Repeated TXT fields can still incur a hygiene deduction. Check MX coverage in testing as well as enforce. For [SPF](https://www.rfc-editor.org/rfc/rfc7208.html#section-4.6.2), an omitted qualifier means pass. For [DKIM](https://www.rfc-editor.org/rfc/rfc6376.html#section-3.6.1), v is optional. Conflicting key records for one selector must not yield a different score when reordered.

**SC-03 · Applicability.** A sole MX of 0 . suppresses STS, DANE and TLS-RPT, including their TXT issues. Conflicting Null MX never qualifies. A sole Null MX plus exactly v=spf1 -all, effective reject and no confirmed selectors also exempts the DKIM key and DMARC rua/sp checks. Missing CAA or BIMI is neutral.

**SC-04 · Missing evidence.** Timeouts, truncation and unobservable policy fetches cost zero for the affected checks. If DMARC, SPF and DKIM lookups all fail return null, rendered as a dash. Display an explicit provisional label and list unresolved core controls when only some evidence is available, even at 100. Manual policy results remain provisional. Missing and failed TLSA lookups together cannot establish partial coverage without positive evidence. Repeating a diagnosis must replace prior deductions. A later successful run clears the corresponding uncertainty.

**SC-05 · Audit and comparison.** Show deductions with their causes and the provisional status in the browser and Markdown. Keep 1.3.0 and the CLI contract unchanged. Use 1.4.0 for Worker lookups so that the report distinguishes MTA-STS from RDAP. Provide separate, versioned score snapshots for voluntary local download and comparison. Include domain, UTC observation time, profile, unresolved checks, per-category deductions and total. No raw TXT, policy text or report addresses. Reject incompatible versions, wrong domains, malformed totals, non-earlier observations and files over 64 KiB. Suppress numeric deltas for different profiles, manual evidence, incomplete checks or unavailable totals. For comparable observations show the signed total change and changed categories, including offsetting changes. Two timestamps bound observations only. Never infer a DNS edit time or reconstruct unobserved history.

**SC-06 · Verification and release.** Run the Quint model and replay model evidence against the JS scorer. Test full, zero, missing, unknown, repeat and recovery cases, plus a negative control. Exercise parsing, browser rendering, local import and packaging separately. Keep model verification apart from the normal implementation tests. Verify the tested main revision on the public Worker. Rollback uses a revert of the scoring change followed by the same tested deployment path. No mail configuration changes.

## Acceptance matrix

| Requirements | Independent observations |
| --- | --- |
| SC-01, SC-03 | Synthetic DNS and fetch fixtures in remediation and transport tests. Null MX alone, deliberate no-mail, mixed MX, live versus pasted policy and network failure. |
| SC-02 | Fixed examples, score ledger reconciliation, Quint traces and finite JS enumeration. Score 100 on the fully conforming fixture, 97 on testing alone, 95 on observed 526. |
| SC-04 | Failed + missing TLSA, repeat, outage and recovery. A partial 100 must be visibly provisional. A resolver outage cannot earn a numeric grade. |
| SC-05 | Same-domain snapshots one year apart, equal or reversed timestamps, wrong domain/version, changed coverage, malicious or oversized input and cancelling deltas. Browser round trip with synthetic data. |
| SC-06 | Verify model, implementation tests, Chromium and built files. Compare production content against the reviewed commit. |

The Quint boundary starts at normalized observations. It checks the scoring decisions exercised by its traces. Network behavior, raw protocol parsing, browser state and snapshot comparisons require separate tests. No cryptographic protocol is changed.
