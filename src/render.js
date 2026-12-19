/*
 * Copyright 2026 ToppyMicroServices OÜ
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { assessEnforcementReadiness, buildPortableReport } from './portable-report.js?v=23';
import { isExplicitNoMailProfile } from './diagnostics.js?v=23';

import { scoreLabels } from './score-labels.js?v=23';
import { scoreSnapshot, readEarlierScore } from './score-history.js?v=23';

export function createRenderer(deps) {
	const {
		esc,
		getLang = () => 'und',
		getDmarcRuaExampleHtml,
		isJa,
		report,
		sanitizeUrl,
		setSafeInnerHTML,
		statusText,
		t,
		tr,
		trf
	} = deps;

	function mkDetail(state, reason, advice, options = {}) {
		return {
			state,
			reason,
			advice,
			stateHtml: options.stateHtml,
			reasonHtml: options.reasonHtml,
			adviceHtml: options.adviceHtml
		};
	}

	function detailJaOr(jaDetail, fallbackDetail) {
		return isJa() ? jaDetail : fallbackDetail;
	}

	function buildFindingDetail(detail, options = {}) {
		const allowHtml = !!options.allowHtml;
		const whyLabel = esc(t('label.why'));
		const stateLabel = esc(t('label.state'));
		const adviceLabel = esc(t('label.advice'));
		if (!detail || typeof detail === 'string') {
			const content = allowHtml ? String(detail || '') : esc(detail || '');
			return `<div class="muted"><strong>${whyLabel}:</strong> ${content}</div>`;
		}
		const lines = [];
		const pushLine = (label, value, isHtml) => {
			if (!value) return;
			lines.push(`<div><strong>${label}:</strong> ${isHtml ? value : esc(value)}</div>`);
		};
		if (detail.stateHtml) pushLine(stateLabel, detail.stateHtml, true);
		else pushLine(stateLabel, detail.state, false);
		if (detail.reasonHtml) pushLine(whyLabel, detail.reasonHtml, true);
		else pushLine(whyLabel, detail.reason, false);
		if (detail.adviceHtml) pushLine(adviceLabel, detail.adviceHtml, true);
		else pushLine(adviceLabel, detail.advice, false);
		if (!lines.length) return `<div class="muted"><strong>${whyLabel}:</strong> </div>`;
		return `<div class="muted">${lines.join('')}</div>`;
	}

	function mkFinding(level, title, detail, evidence) {
		const cls = level === 'high' ? 'finding high' : level === 'med' ? 'finding med' : 'finding low';
		const ev = evidence ? `<div class="mini-title">${esc(t('label.evidence'))}</div><div class="mono">${esc(evidence)}</div>` : '';
		const confidence = evidence ? 'high' : 'low';
		const confLabel = esc(t('label.confidence'));
		const confText = esc(t(`confidence.${confidence}`));
		const detailHtml = buildFindingDetail(detail, { allowHtml: false });
		return `
			<div class="${cls}">
				<div><strong>${esc(title)}</strong></div>
				${detailHtml}
				<div class="tiny muted"><strong>${confLabel}:</strong> ${confText}</div>
				${ev}
			</div>
		`;
	}

	function mkFindingRich(level, title, detail, evidence, showConfidence = true) {
		const cls = level === 'high' ? 'finding high' : level === 'med' ? 'finding med' : 'finding low';
		const ev = evidence ? `<div class="mini-title">${esc(t('label.evidence'))}</div><div class="mono">${esc(evidence)}</div>` : '';
		const confidence = evidence ? 'high' : 'low';
		const confLabel = esc(t('label.confidence'));
		const confText = esc(t(`confidence.${confidence}`));
		const detailHtml = buildFindingDetail(detail, { allowHtml: true });
		return `
			<div class="${cls}">
				<div><strong>${esc(title)}</strong></div>
				${detailHtml}
				${showConfidence ? `<div class="tiny muted"><strong>${confLabel}:</strong> ${confText}</div>` : ''}
				${ev}
			</div>
		`;
	}

	function hasIssueFinding(html) {
		return /finding\s+(high|med)/.test(String(html || ''));
	}

	function prependOkFinding(bodyHtml, ok) {
		if (!ok || String(bodyHtml || '').trim()) return bodyHtml;
		const okTitle = tr('設定OK', 'Configured');
		const okDetail = mkDetail(
			tr('必要な設定を確認済み', 'Required setup confirmed'),
			tr('この項目で必要な設定が確認できているため、追加の修正は不要です。', 'The required setup for this area is already in place, so no corrective action is needed right now.'),
			tr('現在は適切に設定されています。', 'It is currently configured appropriately.')
		);
		return mkFinding('low', okTitle, okDetail, '') + bodyHtml;
	}

	function describeCheck(check) {
		return [t('transport.' + check.state), check.manual && t('transport.manual'), check.info, check.deduction ? '−' + check.deduction : ''].filter(Boolean).join(' · ');
	}

	function localizeScoreChip(chip) {
		const value = String(chip || '');
		if (/^(SPF|DKIM|DMARC): unknown$/.test(value)) return value.split(':')[0] + ' · ' + t('transport.unknown');
		if (/^SPF:\d+$/.test(value)) return 'SPF ' + value.slice(4) + '/100';
		if (value === 'SPF: missing') return `SPF: ${statusText('missing')}`;
		if (value === 'SPF: multiple') return 'SPF ×2+';
		if (value === 'no all') return `all: ${statusText('missing')}`;
		if (value === 'ip-only') return 'SPF: ip4/ip6';
		if (value === 'Inbound mail: Null MX conflict') return t('mx.nullConflict.title');
		if (value === 'Inbound mail: Null MX') return t('mx.null.title');
		if (value === 'DMARC: missing') return `DMARC: ${statusText('missing')}`;
		if (value === 'DMARC: rua missing') return `DMARC: rua ${statusText('missing')}`;
		if (value === 'DMARC: sp missing') return `DMARC: sp ${statusText('missing')}`;
		if (value === 'MTA-STS/TLS-RPT: missing') return `MTA-STS/TLS-RPT: ${statusText('missing')}`;
		if (value === 'MTA-STS: ok') return `MTA-STS: ${statusText('ok')}`;
		if (value === 'TLS-RPT: ok') return `TLS-RPT: ${statusText('ok')}`;
		if (value === 'DKIM: not applicable') return `DKIM: ${t('mx.notApplicable')}`;
		if (value === 'DKIM: missing') return `DKIM: ${statusText('missing')}`;
		if (value === 'DKIM: ok') return `DKIM: ${statusText('ok')}`;
		return value;
	}

	function chipWithDeduction(chip, score) {
		const points = score?.deductions?.[chip];
		return localizeScoreChip(chip) + (points ? ' · −' + points : '');
	}

	function formatTtl(ttl) {
		if (Number.isFinite(ttl) && ttl >= 0) return `${ttl}s`;
		return t('report.repro.ttlUnknown');
	}

	function exportFileBase(domain) {
		const safeDomain = String(domain || 'report').replace(/[^a-z0-9._-]+/gi, '_');
		const stamp = new Date().toISOString().replace(/[:.]/g, '-');
		return `${safeDomain}_${stamp}`;
	}

	function downloadText(filename, text, mime) {
		const blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
		const url = URL.createObjectURL(blob);
		const anchor = document.createElement('a');
		anchor.href = url;
		anchor.download = filename;
		document.body.appendChild(anchor);
		anchor.click();
		requestAnimationFrame(() => {
			URL.revokeObjectURL(url);
			anchor.remove();
		});
	}

	function buildJsonExport(results) {
		return JSON.stringify(buildPortableReport(results, { locale: getLang() }), null, 2);
	}

	function buildMarkdownReport(results) {
		const meta = results && results.meta ? results.meta : {};
		const timestamp = meta.timestamp || new Date().toISOString();
		const resolver = meta.resolver || t('report.repro.resolverUnknown');
		const overall = results.score?.overall ?? '—';
		const notice = scoreNotice(scoreSnapshot(results));

		const top = (results.priority && Array.isArray(results.priority)) ? results.priority : [];
		const topSorted = top
			.slice(0)
			.sort((a, b) => {
				const weight = { high: 3, med: 2, low: 1 };
				return (weight[b.level] || 0) - (weight[a.level] || 0);
			})
			.slice(0, 3);
		const topLines = topSorted.length
			? topSorted.map((item) => `- ${item.title}: ${item.action}`)
			: [`- ${t('label.noneParen')}`];

		const noInboundMail = results && results.mailProvider && results.mailProvider.id === 'noInboundMail';
		const explicitlyNoMailProfile = isExplicitNoMailProfile(results);
		const sections = [
			{ name: 'DMARC', status: results.dmarc?.unavailable || results.source?.classification === 'unavailable' ? statusText('unverified') : (results.dmarc && results.dmarc.record) ? statusText('configured') : statusText('missing') },
			{ name: 'SPF', status: results.spf?.unavailable ? statusText('unverified') : (results.spf && results.spf.records && results.spf.records.length) ? `TXT ${results.spf.records.length}` : statusText('missing') },
			{ name: 'DKIM', status: explicitlyNoMailProfile ? t('mx.notApplicable') : (results.dkim && results.dkim.selectors && results.dkim.selectors.length) ? t('status.candidates').replace('{n}', String(results.dkim.selectors.length)) : statusText('unverified') },
			{ name: 'BIMI', status: explicitlyNoMailProfile ? t('mx.notApplicable') : (results.bimi && results.bimi.record) ? statusText('configured') : statusText('optionalMissing') },
			{ name: 'MX', status: (results.mx && results.mx.records && results.mx.records.length) ? `MX ${results.mx.records.length}` : statusText('none') },
			...(noInboundMail ? [{ name: 'MTA-STS / DANE', status: t('mx.notApplicable') }] : []),
			...(results.score?.checks || []).map(check => ({ name: check.protocol, status: describeCheck(check) }))
		];
		const sectionLines = sections.map((section) => `- ${section.name}: ${section.status}`);

		for (const chip of results.score?.chips || []) {
			if (results.score.deductions?.[chip]) sectionLines.push('- ' + chipWithDeduction(chip, results.score));
		}

		const records = (meta.records && Array.isArray(meta.records)) ? meta.records : [];
		const recordLines = records.length
			? records.map((record) => {
				const ttl = formatTtl(record.ttl);
				const header = `- ${record.name} ${record.type} (${t('report.repro.ttl')}: ${ttl})`;
				const value = record.value ? `\n  \`\`\`\n  ${record.value}\n  \`\`\`` : '';
				return `${header}${value}`;
			})
			: [`- ${t('report.repro.none')}`];

		return [
			`# ${t('report.export.md.title')}`,
			'',
			`- ${t('form.domain')}: ${results.domain}`,
			`- ${t('report.repro.time')}: ${timestamp}`,
			`- ${t('report.repro.resolver')}: ${resolver}`,
			`- ${t('report.overallPostureTitle')}: ${overall}`,
			...(notice ? ['- ' + notice] : []),
			'',
			`## ${t('report.top3Title')}`,
			...topLines,
			'',
			`## ${t('report.export.sectionStatus')}`,
			...sectionLines,
			'',
			`## ${t('report.repro.records')}`,
			...recordLines
		].join('\n');
	}

	function scoreNotice(snapshot) {
		const labels = scoreLabels(getLang());
		return snapshot.unresolved.length
			? labels.provisional + ' · ' + labels.unresolved + ' — ' + snapshot.unresolved.join(', ')
			: '';
	}

	function wireScoreHistory(snapshot) {
		const save = report.querySelector('.save-score');
		const compare = report.querySelector('.compare-score');
		const output = report.querySelector('.score-delta');
		if (!save || !compare || !output) return;
		const labels = scoreLabels(getLang());
		const signed = n => n > 0 ? '+' + n : String(n);
		save.addEventListener('click', () => downloadText(exportFileBase(snapshot.domain) + '.score.json',
			JSON.stringify(snapshot, null, 2), 'application/json'));
		const input = document.createElement('input');
		input.type = 'file';
		input.accept = '.json,application/json';
		compare.addEventListener('click', () => input.click());
		input.addEventListener('change', async () => {
			const file = input.files[0];
			if (!file) return;
			input.value = '';
			compare.disabled = true;
			try {
				const { delta, changes, observedAt } = await readEarlierScore(file, snapshot);
				const detail = changes.map(c => c.key + ' ' + signed(c.points)).join(' · ');
				output.textContent = delta === null ? labels.incomparable
					: observedAt + ' → ' + snapshot.observedAt + '\n' + labels.change + ' ' + signed(delta)
						+ ' · ' + (detail || labels.unchanged);
			} catch {
				output.textContent = labels.invalid;
			} finally {
				compare.disabled = false;
			}
		});
	}

	function wireExportButtons(results) {
		if (!report) return;
		const jsonBtn = report.querySelector('.export-json');
		const mdBtn = report.querySelector('.export-md');
		const base = exportFileBase(results.domain);
		if (jsonBtn) {
			jsonBtn.addEventListener('click', () => {
				downloadText(`${base}.json`, buildJsonExport(results), 'application/json;charset=utf-8');
			});
		}
		if (mdBtn) {
			mdBtn.addEventListener('click', () => {
				downloadText(`${base}.md`, buildMarkdownReport(results), 'text/markdown;charset=utf-8');
			});
		}
	}

	function wireCopyButtons() {
		if (!report) return;
		report.querySelectorAll('.copy-btn').forEach((button) => {
			button.addEventListener('click', async () => {
				const text = button.value || button.getAttribute('value') || '';
				if (!text) return;
				const original = button.textContent || tr('コピー', 'Copy');
				try {
					if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
						await navigator.clipboard.writeText(text);
					} else {
						const input = document.createElement('textarea');
						input.value = text;
						input.setAttribute('readonly', '');
						input.style.position = 'absolute';
						input.style.left = '-9999px';
						document.body.appendChild(input);
						input.select();
						document.execCommand('copy');
						input.remove();
					}
					button.textContent = tr('コピー済み', 'Copied');
					setTimeout(() => {
						button.textContent = original;
					}, 1400);
				} catch {
					button.textContent = tr('失敗', 'Failed');
					setTimeout(() => {
						button.textContent = original;
					}, 1400);
				}
			});
		});
	}

	function mkSection(title, sectionStatus, bodyHtml) {
		return `
			<section class="card p-16 report-section">
				<div class="flex-space-between report-section-head">
					<div class="mini-title m-0">${esc(title)}</div>
					<span class="status">${esc(sectionStatus)}</span>
				</div>
				<div class="report mt-10">${bodyHtml}</div>
			</section>
		`;
	}

	function classifyScore(score) {
		if (score >= 85) return 'good';
		if (score >= 60) return 'warn';
		return 'bad';
	}

	function ensureDnsblContainer(reportEl) {
		const id = 'toppy-dnsbl-section';
		let el = document.getElementById(id);
		if (!el && reportEl) {
			el = document.createElement('div');
			el.id = id;
			el.className = 'card';
			reportEl.appendChild(el);
		}
		return el;
	}

	function renderDnsbl(el, dnsbl) {
		if (!el) return;
		const dnsblTitle = t('dnsbl.title');
		if (!dnsbl || !dnsbl.ips || dnsbl.ips.length === 0) {
			setSafeInnerHTML(el, `
				<div class="mini-title">${esc(dnsblTitle)}</div>
				<div class="muted">${esc(t('dnsbl.noCandidateIps'))}</div>
			`);
			return;
		}

		const rows = dnsbl.results.map((result) => {
			const listed = result.perZone.filter((zone) => zone.listed === true);
			const unknown = result.perZone.filter((zone) => zone.listed === null);
			let cls = 'low';
			let summary = tr('未掲載の可能性が高い', 'Likely not listed');
			if (listed.length > 0) {
				cls = 'high';
				summary = isJa()
					? `掲載の可能性あり（${listed.map((item) => esc(item.zone)).join(', ')}）`
					: `Possibly listed (${listed.map((item) => esc(item.zone)).join(', ')})`;
			} else if (unknown.length > 0) {
				cls = 'med';
				summary = isJa()
					? `一部照会不可（${unknown.map((item) => esc(item.zone)).join(', ')}）`
					: `Some lookups failed (${unknown.map((item) => esc(item.zone)).join(', ')})`;
			}

			const detail = result.perZone.map((zone) => {
				if (zone.listed === true) return `<li><strong>${esc(zone.zone)}</strong>: LISTED (${esc(zone.detail || 'A')})</li>`;
				if (zone.listed === false) return `<li><strong>${esc(zone.zone)}</strong>: not listed</li>`;
				return `<li><strong>${esc(zone.zone)}</strong>: unknown (${esc(String(zone.detail || ''))})</li>`;
			}).join('');

			const ptrLine = (result.ptrs && result.ptrs.length)
				? `<div class="tiny muted">PTR: ${esc(result.ptrs.join(', '))}</div>`
				: '';

			return `
				<div class="finding ${cls}">
					<div class="mini-title">IP: <span class="mono mono-inline">${esc(result.ip)}</span></div>
					<div class="muted">${summary}</div>
					${ptrLine}
					<ul class="list mt-8">${detail}</ul>
				</div>
			`;
		}).join('');

		setSafeInnerHTML(el, `
			<div class="mini-title">${esc(dnsblTitle)}</div>
			<div class="muted">${esc(t('dnsbl.about'))}</div>
			${rows}
		`);
	}

	function renderFixups(results) {
		const fixups = Array.isArray(results && results.fixups) ? results.fixups : [];
		if (!fixups.length) return '';

		const levelLabel = (level) => {
			if (level === 'high') return tr('優先', 'Priority');
			if (level === 'med') return tr('次に対応', 'Next up');
			return tr('改善候補', 'Improvement');
		};

		const cardHtml = fixups.slice(0, 6).map((fixup) => {
			const records = Array.isArray(fixup.records) ? fixup.records : [];
			const recordHtml = records.map((record) => {
				const currentValue = record.currentValue || tr('未設定', 'Not set');
				const suggestedValue = record.suggestedValue || record.value || '';
				const zoneLine = record.copyText || `${record.host} ${record.type} ${suggestedValue}`;
				return `
					<div class="action-record">
						<div class="action-record-head">
							<div>
								<div class="action-record-label">${esc(record.label || tr('推奨レコード', 'Suggested record'))}</div>
								<div class="action-record-host">${esc(record.host || '')}</div>
							</div>
							<span class="status">${esc(record.type || 'TXT')}</span>
						</div>
						<div class="diff-grid">
							<div class="diff-block">
								<div class="action-detail-label">${esc(tr('現在の値', 'Current'))}</div>
								<div class="mono">${esc(currentValue)}</div>
							</div>
							<div class="diff-block">
								<div class="action-detail-label">${esc(tr('推奨値', 'Suggested'))}</div>
								<div class="mono">${esc(suggestedValue)}</div>
							</div>
						</div>
						<div class="action-button-row">
							<button type="button" class="btn-ghost copy-btn" value="${esc(zoneLine)}">${esc(tr('DNS行をコピー', 'Copy DNS line'))}</button>
							<button type="button" class="btn-ghost copy-btn" value="${esc(suggestedValue)}">${esc(tr('値をコピー', 'Copy value'))}</button>
						</div>
					</div>
				`;
			}).join('');

			const verifyBlock = fixup.verify
				? `
					<div class="action-detail">
						<div class="action-detail-label">${esc(tr('検証', 'Verify'))}</div>
						<div class="mono">${esc(fixup.verify)}</div>
						<div class="action-button-row">
							<button type="button" class="btn-ghost copy-btn" value="${esc(fixup.verify)}">${esc(tr('検証コマンドをコピー', 'Copy verify command'))}</button>
						</div>
					</div>
				`
				: '';

			const rollbackBlock = fixup.rollback
				? `
					<div class="action-detail">
						<div class="action-detail-label">${esc(tr('戻し方', 'Rollback'))}</div>
						<div class="muted">${esc(fixup.rollback)}</div>
					</div>
				`
				: '';

			return `
				<section class="card p-16 action-card ${esc(fixup.level || 'low')}">
					<div class="action-card-head">
						<div>
							<div class="action-kicker">${esc(levelLabel(fixup.level))}</div>
							<div class="mini-title m-0">${esc(fixup.title || '')}</div>
						</div>
						<span class="status">${esc(levelLabel(fixup.level))}</span>
					</div>
					<p class="action-summary">${esc(fixup.summary || '')}</p>
					${recordHtml}
					${verifyBlock}
					${rollbackBlock}
				</section>
			`;
		}).join('');

		return `
			<section class="action-center">
				<div class="mini-title m-0">${esc(tr('修正ガイド', 'Action center'))}</div>
				<div class="score-sub">${esc(tr('診断結果から、そのまま設定作業へ持っていける候補をまとめました。まずは上から順に確認してください。', 'These are ready-to-use next steps derived from the diagnosis. Start from the top and confirm each one before applying changes.'))}</div>
				<div class="action-grid mt-12">${cardHtml}</div>
			</section>
		`;
	}

	function renderTrustPanel(results) {
		const evidenceCount = (results && results.meta && Array.isArray(results.meta.records)) ? results.meta.records.length : 0;
		const enterpriseMode = !!(results && results.meta && results.meta.enterpriseMode);
		return `
			<section class="trust-panel">
				<div class="mini-title m-0">${esc(tr('判定の前提', 'How to read this result'))}</div>
				<div class="trust-grid mt-12">
					<div class="card p-16 trust-card">
						<div class="action-kicker">${esc(tr('診断範囲', 'Scope'))}</div>
						<div class="trust-copy">${esc(t(enterpriseMode ? 'form.enterpriseNote' : 'form.note'))}</div>
					</div>
					<div class="card p-16 trust-card">
						<div class="action-kicker">${esc(tr('第三者通信', 'Third-party requests'))}</div>
						<div class="trust-copy">${esc(t(enterpriseMode ? 'form.enterprisePrivacy' : 'form.privacy'))}</div>
					</div>
					<div class="card p-16 trust-card">
						<div class="action-kicker">${esc(tr('判定根拠', 'Evidence'))}</div>
						<div class="trust-copy">${esc(trf('{n} 件の生 DNS レコードと、各セクションの evidence を根拠に表示しています。', 'This report is grounded in {n} raw DNS records plus the evidence shown in each section.', { n: evidenceCount }))}</div>
					</div>
				</div>
			</section>
		`;
	}

	function renderProviderPlaybook(results) {
		const provider = results && results.mailProvider ? results.mailProvider : null;
		if (!provider) return '';
		if (provider.id === 'invalidMx') return '';
		let steps = [];
		if (provider.id === 'm365') {
			steps = [
				tr('Exchange Online の DKIM で selector1 / selector2 を確認', 'Confirm selector1 / selector2 in Exchange Online DKIM settings'),
				tr('SPF に include:spf.protection.outlook.com が入っているか確認', 'Confirm SPF includes include:spf.protection.outlook.com'),
				tr('DMARC は _dmarc.<domain> の TXT を 1 本に保つ', 'Keep DMARC as a single TXT record at _dmarc.<domain>')
			];
		} else if (provider.id === 'googleWorkspace') {
			steps = [
				tr('Google Admin で DKIM selector を確認し、google._domainkey などの TXT を公開', 'Confirm the DKIM selector in Google Admin and publish the TXT such as google._domainkey'),
				tr('SPF に include:_spf.google.com が入っているか確認', 'Confirm SPF includes include:_spf.google.com'),
				tr('MX が Google Workspace 向けになっているかも併せて確認', 'Also confirm MX records point to Google Workspace')
			];
		} else if (provider.id === 'noInboundMail') {
			steps = [t('mx.null.step1'), t('mx.null.step2'), t('mx.null.step3')];
		} else {
			steps = [
				tr('使っている送信サービスごとに SPF include と DKIM selector を棚卸し', 'Inventory SPF includes and DKIM selectors for each sender you actually use'),
				tr('不要な旧サービスの SPF / DKIM を残さない', 'Remove SPF / DKIM entries for old services you no longer use'),
				tr('DMARC は最後に強化し、レポートで誤判定を確認する', 'Tighten DMARC last, after checking reports for false positives')
			];
		}
		const signals = Array.isArray(provider.signals) && provider.signals.length
			? `<ul class="list mt-10">${provider.signals.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>`
			: '';
		const providerName = provider.id === 'noInboundMail' ? t('mx.null.title') : provider.name;
		const providerReason = provider.id === 'noInboundMail' ? t('mx.null.detail') : provider.reason;
		const providerConfidence = t(`confidence.${String(provider.confidence || 'Low').toLowerCase()}`);
		return `
			<section class="card p-16 provider-card">
				<div class="action-card-head">
					<div>
						<div class="action-kicker">${esc(tr('推定メール基盤', 'Estimated mail platform'))}</div>
						<div class="mini-title m-0">${esc(providerName)} <span class="status">${esc(providerConfidence)}</span></div>
					</div>
				</div>
				<p class="action-summary">${esc(providerReason || '')}</p>
				<div class="action-detail">
					<div class="action-detail-label">${esc(tr('まず見る場所', 'Where to start'))}</div>
					<ul class="list mt-10">${steps.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>
				</div>
				${signals}
			</section>
		`;
	}

	function localizeEnforcementReadiness(results) {
		const assessment = assessEnforcementReadiness(results);
		const labels = {
			READY: tr('reject へ進める候補', 'Ready for reject'),
			CONDITIONALLY_READY: tr('quarantine へ進める候補', 'Ready for quarantine'),
			NOT_READY: tr('監視・準備段階', 'Monitoring only'),
			INSUFFICIENT_EVIDENCE: tr('監視・準備段階', 'Monitoring only')
		};
		const nextActions = {
			READY: tr('RUA で誤判定が少ないことを確認して reject へ段階移行', 'Use RUA reports to confirm low false positives, then move toward reject'),
			CONDITIONALLY_READY: tr('RUA と実メールヘッダを確認し、影響範囲を把握してから quarantine へ進む', 'Review RUA reports and real message headers, then move to quarantine with impact understood'),
			NOT_READY: tr('RUA を見ながら SPF / DKIM / DMARC の土台を整える', 'Use RUA reports while strengthening SPF, DKIM, and DMARC basics'),
			INSUFFICIENT_EVIDENCE: tr('RUA を見ながら SPF / DKIM / DMARC の土台を整える', 'Use RUA reports while strengthening SPF, DKIM, and DMARC basics')
		};
		const reasonText = {
			DMARC_RECORD_MISSING: tr('DMARC レコードが未設定', 'DMARC record is missing'),
			DMARC_POLICY_INVALID: tr('DMARC policy（p=）を none / quarantine / reject のいずれかにしてください', 'DMARC policy (p=) should be none, quarantine, or reject'),
			AUTHENTICATION_PATH_UNCONFIRMED: tr('DKIM 署名を実メールまたは selector で確認してください', 'DKIM signing should be confirmed by selector or real message headers'),
			RUA_VOLUME_INSUFFICIENT: tr('RUA を見ながら SPF / DKIM / DMARC の土台を整える', 'Use RUA reports while strengthening SPF, DKIM, and DMARC basics'),
			RUA_WINDOW_INSUFFICIENT: tr('RUA を見ながら SPF / DKIM / DMARC の土台を整える', 'Use RUA reports while strengthening SPF, DKIM, and DMARC basics')
		};
		const actionReasons = assessment.reasons.filter((reason) => reason.category !== 'warning').slice(0, 4);
		return {
			level: assessment.decision === 'READY' ? 'good' : assessment.decision === 'NOT_READY' ? 'bad' : 'warn',
			label: labels[assessment.decision],
			decision: assessment.decision,
			next: nextActions[assessment.decision],
			blockers: actionReasons.map((reason) => `${reason.code}: ${reasonText[reason.code] || reason.detail}`)
		};
	}

	function renderEnforcementReadiness(results) {
		if (isExplicitNoMailProfile(results)) return '';
		const readiness = localizeEnforcementReadiness(results);
		const blockerHtml = readiness.blockers.length
			? `<ul class="list mt-10">${readiness.blockers.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>`
			: `<div class="trust-copy mt-10">${esc(tr('主要な前提は満たしています。変更は小さく段階的に行ってください。', 'The main prerequisites are in place. Make enforcement changes gradually.'))}</div>`;
		return `
			<section class="card p-16 readiness-card ${esc(readiness.level)}">
				<div class="action-card-head">
					<div>
						<div class="action-kicker">${esc(tr('適用準備度', 'Enforcement readiness'))}</div>
						<div class="mini-title m-0">${esc(readiness.label)}</div>
					</div>
					<span class="status">${esc(readiness.decision)}</span>
				</div>
				<p class="action-summary">${esc(readiness.next)}</p>
				${blockerHtml}
				<div class="tiny muted mt-10">${esc(tr('判定は公開 DNS のみを根拠にした目安です。最終判断では実メールヘッダと RUA 集計を確認してください。', 'This is an indicative public-DNS-only assessment. Confirm with real message headers and RUA aggregate reports before final enforcement.'))}</div>
			</section>
		`;
	}

	function renderGuides(results) {
		if (isExplicitNoMailProfile(results)) return '';
		const dmarcRecord = results && results.dmarc ? results.dmarc.record : '';
		const dmarcP = dmarcRecord ? ((/;\s*p=([^;]+)/i.exec(`; ${dmarcRecord}`) || [])[1] || '').toLowerCase() : '';
		const dmarcStage = !dmarcRecord ? 0 : dmarcP === 'none' ? 1 : dmarcP === 'quarantine' ? 2 : 3;
		const spfRecords = results && results.spf ? results.spf.records : [];
		const spfState = !spfRecords || !spfRecords.length
			? 0
			: spfRecords.length > 1
				? 1
				: /\+all\b/i.test(spfRecords[0])
					? 2
					: /~all\b/i.test(spfRecords[0])
						? 3
						: 4;
		const dmarcSteps = [
			tr('未設定', 'Missing'),
			'p=none',
			'p=quarantine',
			'p=reject'
		];
		const spfSteps = [
			tr('送信元棚卸し', 'Inventory senders'),
			tr('1レコードへ整理', 'Single SPF record'),
			tr('危険な +all を除去', 'Remove risky +all'),
			tr('~all で監視', 'Monitor with ~all'),
			tr('-all で厳格化', 'Tighten to -all')
		];
		const renderFlow = (steps, activeIndex) => `
			<div class="flow-steps">
				${steps.map((step, index) => `<div class="flow-step ${index <= activeIndex ? 'active' : ''} ${index === activeIndex ? 'current' : ''}">${esc(step)}</div>`).join('<div class="flow-arrow">→</div>')}
			</div>
		`;
		return `
			<section class="guide-grid">
				<section class="card p-16 guide-card">
					<div class="mini-title m-0">${esc(tr('DMARC 段階導入', 'DMARC rollout map'))}</div>
					<div class="score-sub">${esc(tr('現在地を見ながら、none → quarantine → reject の順で強化します。', 'Strengthen step by step from none to quarantine to reject, based on the current stage.'))}</div>
					<div class="mt-12">${renderFlow(dmarcSteps, dmarcStage)}</div>
				</section>
				<section class="card p-16 guide-card">
					<div class="mini-title m-0">${esc(tr('SPF 修正の流れ', 'SPF fix path'))}</div>
					<div class="score-sub">${esc(tr('まず送信元を整理し、その後にポリシーを厳格化するのが安全です。', 'A safe rollout is to inventory senders first, then tighten the policy.'))}</div>
					<div class="mt-12">${renderFlow(spfSteps, spfState)}</div>
				</section>
			</section>
		`;
	}

	function renderResults(results) {
		const explicitlyNoMailProfile = isExplicitNoMailProfile(results);
		const err = (results.errors && results.errors.length)
			? `<div class="finding med">
					 <div><strong>${esc(t('label.note'))}</strong></div>
					 <div class="muted">${esc(t('report.someLookupsFailedNote'))}</div>
				 </div>`
			: '';

		const dnsHostLinks = (results.dnsHosting && Array.isArray(results.dnsHosting.links) && results.dnsHosting.links.length)
			? (() => {
				const items = results.dnsHosting.links.map((item) => {
					const safe = sanitizeUrl(item && item.url);
					const label = esc(item && item.label);
					if (!safe) return `<li>${label}</li>`;
					return `<li><a href="${esc(safe)}" target="_blank" rel="noopener noreferrer">${label}</a></li>`;
				}).join('');
				return `<div class="mini-title">${esc(t('report.officialDocs'))}</div><ul class="list">${items}</ul>`;
			})()
			: '';

		const dnsHostBodyRaw = ((results.dnsHosting && results.dnsHosting.findings) ? results.dnsHosting.findings.join('') : '') + dnsHostLinks;
		const registrarBodyRaw = ((results.registrar && results.registrar.findings) ? results.registrar.findings.join('') : '');
		const dmarcBodyRaw = ((results.dmarc && results.dmarc.findings) ? results.dmarc.findings.join('') : '') + (explicitlyNoMailProfile ? '' : getDmarcRuaExampleHtml());
		const spfBodyRaw = ((results.spf && results.spf.findings) ? results.spf.findings.join('') : '');
		const dkimCnameNote = (!explicitlyNoMailProfile && results.dkim && results.dkim.usesCname)
			? `<div class="tiny muted">${esc(t('dkim.cnameDelegationOtherToolsNote'))}</div>`
			: '';
		const dkimBodyRaw = (((results.dkim && results.dkim.findings) ? results.dkim.findings.join('') : '') + dkimCnameNote);
		const bimiBodyRaw = ((results.bimi && results.bimi.findings) ? results.bimi.findings.join('') : '');
		const mxBodyRaw = ((results.mx && results.mx.findings) ? results.mx.findings.join('') : '');
		const mtaBodyRaw = ((results.mta_sts && results.mta_sts.findings) ? results.mta_sts.findings.join('') : '');
		const caaBodyRaw = ((results.caa && results.caa.findings) ? results.caa.findings.join('') : '');
		const dnssecBodyRaw = ((results.dnssec && results.dnssec.findings) ? results.dnssec.findings.join('') : '');
		const webBodyRaw = ((results.web && results.web.findings) ? results.web.findings.join('') : '');
		const subBodyRaw = ((results.subdomains && results.subdomains.findings) ? results.subdomains.findings.join('') : '');

		const dmarcOk = !!(results.dmarc && results.dmarc.record) && !hasIssueFinding(dmarcBodyRaw);
		const spfOk = !!(results.spf && results.spf.records && results.spf.records.length === 1) && !hasIssueFinding(spfBodyRaw);
		const dkimOk = !!(results.dkim && Array.isArray(results.dkim.confirmedSelectors) && results.dkim.confirmedSelectors.length) && !hasIssueFinding(dkimBodyRaw);
		const bimiOk = !!(results.bimi && results.bimi.record) && !hasIssueFinding(bimiBodyRaw);
		const mxOk = !!(results.mx && results.mx.records && results.mx.records.length) && !hasIssueFinding(mxBodyRaw);
		const mtaOk = !results.mta_sts?.manual && results.mta_sts?.state === 'enforce' && results.dane?.state === 'validated'
			&& results.mta_sts?.reporting === 'present' && !hasIssueFinding(mtaBodyRaw);
		const dnsHostOk = !!(results.dnsHosting && results.dnsHosting.provider) && !hasIssueFinding(dnsHostBodyRaw);
		const registrarOk = !!(results.registrar && (results.registrar.registrar || (results.registrar.nameservers && results.registrar.nameservers.length))) && !hasIssueFinding(registrarBodyRaw);
		const caaOk = !!(results.caa && results.caa.records && results.caa.records.length) && !hasIssueFinding(caaBodyRaw);
		const dnssecOk = !!(results.dnssec && results.dnssec.ds && results.dnssec.ds.length) && !hasIssueFinding(dnssecBodyRaw);
		const webOk = !!(results.web && Array.isArray(results.web.checks) && results.web.checks.length && results.web.checks.every((item) => item && item.ok)) && !hasIssueFinding(webBodyRaw);
		const subOk = !!(results.subdomains && results.subdomains.enabled) && !hasIssueFinding(subBodyRaw);

		const dnsHostBody = prependOkFinding(dnsHostBodyRaw, dnsHostOk);
		const registrarBody = prependOkFinding(registrarBodyRaw, registrarOk);
		const dmarcBody = prependOkFinding(dmarcBodyRaw, dmarcOk);
		const spfBody = prependOkFinding(spfBodyRaw, spfOk);
		const dkimBody = prependOkFinding(dkimBodyRaw, dkimOk);
		const bimiBody = prependOkFinding(bimiBodyRaw, bimiOk);
		const mxBody = prependOkFinding(mxBodyRaw, mxOk);
		const mtaBody = prependOkFinding(mtaBodyRaw, mtaOk);
		const caaBody = prependOkFinding(caaBodyRaw, caaOk);
		const dnssecBody = prependOkFinding(dnssecBodyRaw, dnssecOk);
		const webBody = prependOkFinding(webBodyRaw, webOk);
		const subBody = prependOkFinding(subBodyRaw, subOk);

		const dnsHostStatus = (results.dnsHosting && results.dnsHosting.provider)
			? `${t('status.estimated')}: ${results.dnsHosting.provider}`
			: t('status.unknown');
		const externalProbesEnabled = !!(results.meta && results.meta.externalProbes);
		const registrarStatus = !externalProbesEnabled
			? statusText('disabled')
			: (results.registrar && (results.registrar.registrar || (results.registrar.nameservers && results.registrar.nameservers.length)))
			? t('status.ok')
			: t('status.unavailableUnknown');
		const mtaStatus = results.mx?.isNullMx ? t('mx.notApplicable') : mtaOk ? statusText('configured') : statusText('unverified');
		const checks = results.score?.checks || [];
		const dnsHtml = checks.map(check => {
			const state = check.deduction ? 'deduct' : !check.manual && ['enforce', 'validated', 'present'].includes(check.state) ? 'verified' : 'review';
			const attributes = ' data-dns-check="' + esc(check.protocol) + '" data-dns-state="' + esc(check.state)
				+ '" data-deduction="' + esc(String(check.deduction)) + '" data-manual="' + Boolean(check.manual) + '"';
			return '<li class="' + state + '"' + attributes + '><strong>' + esc(check.protocol) + '</strong> <span>' + esc(describeCheck(check)) + '</span></li>';
		}).join('');
		const overall = results.score?.overall ?? '—';
		const snapshot = scoreSnapshot(results);
		const labels = scoreLabels(getLang());
		const notice = scoreNotice(snapshot);
		const scoreCls = overall === '—' || (notice && overall >= 85) ? 'warn' : classifyScore(overall);
		const chips = (results.score && Array.isArray(results.score.chips)) ? results.score.chips : [];
		const chipHtml = chips.map(chip => '<span class="score-chip">' + esc(chipWithDeduction(chip, results.score)) + '</span>').join('');

		const top = (results.priority && Array.isArray(results.priority)) ? results.priority : [];
		const topSorted = top
			.slice(0)
			.sort((a, b) => {
				const weight = { high: 3, med: 2, low: 1 };
				return (weight[b.level] || 0) - (weight[a.level] || 0);
			})
			.slice(0, 3);
		const topHtml = topSorted.length
			? `<section class="card p-16 summary-card">
				<div class="mini-title m-0">${esc(t('report.top3Title'))}</div>
				<ul class="list mt-10">
					${topSorted.map((item) => `<li><strong>${esc(item.title)}</strong><div class="muted">${esc(item.action)}</div></li>`).join('')}
				</ul>
			</section>`
			: '';
		const fixupHtml = renderFixups(results);
		const trustHtml = renderTrustPanel(results);
		const providerHtml = renderProviderPlaybook(results);
		const readinessHtml = renderEnforcementReadiness(results);
		const guideHtml = renderGuides(results);

		const meta = results.meta || {};
		const metaTimestamp = meta.timestamp || '';
		const metaResolver = meta.resolver || t('report.repro.resolverUnknown');
		const metaRecords = Array.isArray(meta.records) ? meta.records : [];
		const recordLines = metaRecords.map((record) => {
			const ttl = formatTtl(record.ttl);
			const value = record.value ? `\n${record.value}` : '';
			return `${record.name} ${record.type} ttl=${ttl}${value}`;
		});
		const recordHtml = recordLines.length
			? `<div class="mono tiny">${esc(recordLines.join('\n\n'))}</div>`
			: `<div class="muted">${esc(t('report.repro.none'))}</div>`;
		const reproHtml = `
			<details class="card p-16 summary-card repro-details">
				<summary class="mini-title m-0">${esc(t('report.repro.title'))}</summary>
				<div class="mt-12">
				<div class="muted">${esc(t('report.repro.time'))}: <span class="mono mono-inline">${esc(metaTimestamp || t('label.noneParen'))}</span></div>
				<div class="muted">${esc(t('report.repro.resolver'))}: <span class="mono mono-inline">${esc(metaResolver || t('label.noneParen'))}</span></div>
				<div class="mini-title mt-10">${esc(t('report.repro.records'))}</div>
				${recordHtml}
				<div class="export-actions">
					<button type="button" class="btn-ghost export-json">${esc(t('report.export.json'))}</button>
					<button type="button" class="btn-ghost export-md">${esc(t('report.export.md'))}</button>
				</div>
				<div class="tiny muted">${esc(t('report.export.note'))}</div>
				</div>
			</details>
		`;

		setSafeInnerHTML(report, `
			<div class="results-header">
				<div class="mini-title m-0-0-8">${esc(t('report.resultsTitle'))} <span class="status">${esc(results.domain)}</span></div>
			</div>
			<div class="score-banner">
				<div class="score-left">
					<div class="score-title">${esc(t('report.overallPostureTitle'))}</div>
					<div class="score-sub">${esc(t('report.scoreSub'))}</div>
					${notice ? '<strong class="score-notice">' + esc(notice) + '</strong>' : ''}
				</div>
				<div class="score-number ${esc(scoreCls)}">${esc(overall)}</div>
			</div>
			<div class="score-breakdown">${chipHtml}</div>
			${dnsHtml ? '<ul class="dns-scores">' + dnsHtml + '</ul>' : ''}
			<div class="score-history">
				<div class="export-actions">
					<button type="button" class="btn-ghost save-score">${esc(labels.save)}</button>
					<button type="button" class="btn-ghost compare-score">${esc(labels.compare)}</button>
				</div>
				<div class="muted tiny">v${esc(snapshot.version)} · ${esc(labels.historyHint)}</div>
				<div class="score-delta" aria-live="polite"></div>
			</div>
			${trustHtml}
			${readinessHtml}
			${providerHtml}
			${fixupHtml}
			${guideHtml}
			<div class="summary-stack">
				${topHtml}
				${err}
			</div>
			<div class="grid two mt-12 report-grid">
				${mkSection('DMARC', results.dmarc?.unavailable || results.source?.classification === 'unavailable' ? statusText('unverified') : results.dmarc && results.dmarc.record ? statusText('configured') : statusText('missing'), dmarcBody)}
				${mkSection('SPF', results.spf?.unavailable ? statusText('unverified') : (results.spf && results.spf.records && results.spf.records.length) ? `TXT ${results.spf.records.length}` : statusText('missing'), spfBody)}
				${mkSection(
					'DKIM',
					explicitlyNoMailProfile
						? t('mx.notApplicable')
						: (results.dkim && Array.isArray(results.dkim.selectors) && results.dkim.selectors.length)
						? t('status.candidates').replace('{n}', String(results.dkim.selectors.length))
						: statusText('unverified'),
					dkimBody
				)}
				${mkSection('BIMI', explicitlyNoMailProfile ? t('mx.notApplicable') : (results.bimi && results.bimi.record) ? statusText('configured') : statusText('optionalMissing'), bimiBody)}
				${mkSection('MX', (results.mx && results.mx.records && results.mx.records.length) ? `MX ${results.mx.records.length}` : statusText('none'), mxBody)}
				${mkSection('MTA-STS / DANE / TLS-RPT', mtaStatus, mtaBody)}
				${mkSection(t('section.dnsHosting'), dnsHostStatus, dnsHostBody)}
				${mkSection(t('section.registrar'), registrarStatus, registrarBody)}
				${mkSection('CAA', (results.caa && results.caa.records && results.caa.records.length) ? statusText('configured') : statusText('optionalNone'), caaBody)}
				${mkSection('DNSSEC', (results.dnssec && results.dnssec.ds && results.dnssec.ds.length) ? statusText('likelyEnabled') : statusText('optionalMissing'), dnssecBody)}
				${mkSection(t('section.httpsReference'), externalProbesEnabled ? statusText('lightcheck') : statusText('disabled'), webBody)}
				${mkSection(t('section.subdomainOptional'), (results.subdomains && results.subdomains.enabled) ? statusText('enabled') : statusText('disabled'), subBody)}
			</div>
			${reproHtml}
			<p class="footnote">${esc(t('report.publicDnsOnlyFootnote'))}</p>
		`);

		wireExportButtons(results);
		wireScoreHistory(snapshot);
		wireCopyButtons();
	}

	return {
		detailJaOr,
		ensureDnsblContainer,
		mkDetail,
		mkFinding,
		mkFindingRich,
		renderDnsbl,
		renderResults
	};
}
