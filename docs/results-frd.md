# FRD · Quick Check results

Version 1.0 · 2026-12-20 · DMARC4all

## User task

After checking a domain, I want to see my score, identify exactly where points were lost and decide what to change. I should be able to do this on a phone without opening a panel, comparing two lists or reading an introduction to DNS.

This view uses the existing [scoring rules](score-frd.md). It changes presentation only. It keeps the same checks, weights, network permissions, export formats and comparison rules. It never edits DNS or sends mail.

## First view

1. Show the domain and one overall score out of 100. Put any limits on the evidence next to that score.
2. Show a single list of deductions. Each row pairs the points lost and the observed reason with one specific next step. Sort by points lost, largest first, keeping source order for ties. Show all deductions. No separate top three, success badges or second list of recommendations in this view.
3. Put DNS values, full checks, configuration examples, guides, comparison and downloads below the list in closed, keyboard-accessible sections. Keep the privacy link at the bottom of the page.

For example, an operator seeing **97 / 100** and **−3 · MTA-STS · testing** should see a prompt on the same row to verify TLS on all MX hosts before switching to enforce. If the policy endpoint returned HTTP 526, show **−5**, the observed status and the policy path to repair. A timeout cannot establish an HTTP error.

## Acceptance criteria

| ID | Observable behavior |
| --- | --- |
| R1 | The diagnosis lands on the score. The score, first reason and corresponding next step are visible together on a 390 × 844 phone and a desktop. No horizontal scrolling at 320 px. |
| R2 | Use only positive entries in the score ledger. The score equals 100 minus their sum, floored at zero. Keep distinct DMARC deductions separate. Give one rounded SPF deduction with its contributing factors. Charge a repeated TXT issue only as often as the scorer does. |
| R3 | Give the affected protocol, setting or owner and a short action. Distinguish optional preferences such as explicit sp from errors. Identify sampled DKIM results as a sample. Never assume a provider, invent record values or recommend immediate enforcement without checking delivery conditions. |
| R4 | With no deductions, say so once. Keep a partial 100 visibly provisional and name unresolved checks. Identify a pasted policy. An unavailable score shows a dash and a retry instruction. Never present an outage as a clean result. |
| R5 | A healthy MX and optional CAA appear only as observations in details. Remove generic explanations of why records are needed. Preserve MX deductions, the explicit no-mail exemption and evidence of failed lookups. For DKIM, list the actual selector, observed CNAME destination when present, and whether a nonempty key was returned. Show the CNAME target on demand. An empty DNS response cannot establish that the provider is misconfigured. A failed query stays unknown. A second alias with no key does not imply that a working selector needs repair. Omit generic state, rationale and advice templates. |
| R6 | Repeat checks replace the previous results. All supported languages show localized actions. Preserve score comparison, downloads and the ability to inspect raw records. Escape dynamic text and use the existing sanitizer. |
| R7 | Test the ledger separately from the UI. Exercise real rendering with controlled DNS and HTTP replies, mobile and desktop layouts, language changes, and an outage followed by recovery. Verify the built files after deployment. |

## Interpretation

Use the effective DMARC policy, including inheritance, and respect [SPF redirects](https://www.rfc-editor.org/rfc/rfc7208.html#section-6.1). Preserve [Null MX](https://www.rfc-editor.org/rfc/rfc7505.html#section-3) intent. Check [MTA-STS](https://www.rfc-editor.org/rfc/rfc8461.html) coverage before enforcement. For [SMTP DANE](https://www.rfc-editor.org/rfc/rfc7672.html#section-2.2), direct the operator to the affected MX provider. DNS observations alone do not prove certificate matching or message delivery.
