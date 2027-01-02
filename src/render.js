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

import { assessEnforcementReadiness, buildPortableReport } from './portable-report.js?v=24';
import { isExplicitNoMailProfile, spfHasAllQualifier } from './diagnostics.js?v=23';

import { scoreLabels } from './score-labels.js?v=25';
import { scoreSnapshot, readEarlierScore, ScoreFileError } from './score-history.js?v=24';

import { deductionRows, keyOutcome } from './result-rows.js?v=26';
import { resultCopy } from './result-copy.js?v=26';

export function createRenderer(deps) {
	const {
		esc,
		getLang = () => 'und',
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

	function finding(level, title, detail, evidence, rich = false) {
		const html = typeof detail === 'object' && detail
			? (detail.stateHtml || esc(detail.state || ''))
			: rich ? detail : esc(detail || '');
		return `<div class="finding ${esc(level)}">
			<strong>${esc(title)}</strong>
			${html ? `<div class="muted">${html}</div>` : ''}
			${evidence ? `<div class="mono">${esc(evidence)}</div>` : ''}
		</div>`;
	}

	function mkFinding(level, title, detail, evidence) {
		return finding(level, title, detail, evidence);
	}

	function mkFindingRich(level, title, detail, evidence) {
		return finding(level, title, detail, evidence, true);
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
		const snapshot = scoreSnapshot(results);
		const copy = resultCopy(getLang());
		const notice = scoreNotice(snapshot, copy);
		const rows = deductionRows(results, getLang(), t);
		const provisional = overall !== '—' && snapshot.unresolved.length > 0;
		const summary = rows.length
			? rows.map(row => `- −${row.points} · ${row.protocol} · ${row.reason} — ${row.action}`
				+ (row.detail ? ' (' + row.detail.replaceAll('<', '&lt;').replaceAll('>', '&gt;') + ')' : ''))
			: [noDeductionsCopy(overall, provisional, copy)];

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
			`- ${copy.scoreTitle}: ${overall === '—' ? copy.unavailable : overall + '/100'}${provisional ? ' (' + scoreLabels(getLang()).provisional + ')' : ''}`,
			...(notice ? ['- ' + notice] : []),
			'',
			`## ${copy.heading}`,
			...summary,
			'',
			`## ${t('report.export.sectionStatus')}`,
			...sectionLines,
			'',
			`## ${t('report.repro.records')}`,
			...recordLines
		].join('\n');
	}

	function noDeductionsCopy(overall, provisional, copy) {
		if (overall === '—') return copy.retry;
		return provisional ? copy.provisionalClean : copy.clean;
	}

	function scoreNotice(snapshot, copy) {
		if (snapshot.overall === null) return '';
		const names = [...new Set(snapshot.unresolved)]
			.filter(name => !(snapshot.manual && name === 'MTA-STS'))
			.map(name => name === 'TXT · DKIM' ? copy.dkimPartial : name.replace(/^TXT · (.+)$/, '$1 TXT'));
		return [
			names.length && scoreLabels(getLang()).unresolved + ' · ' + names.join(isJa() ? '、' : ', '),
			snapshot.manual && copy.manualPolicy
		].filter(Boolean).join(' ');
	}

	function comparisonNotice(earlier, current, labels) {
		const copy = resultCopy(getLang());
		const issue = s => s.overall === null ? copy.unavailable : scoreNotice(s, copy);
		const before = issue(earlier);
		const after = issue(current);
		return [
			earlier.profile !== current.profile && labels.wrongProfile,
			before && labels.incompleteFile + ' ' + before,
			after && labels.incompleteCurrent + ' ' + after
		].filter(Boolean).join('\n');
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
			output.textContent = '';
			try {
				const { delta, changes, observedAt, earlier } = await readEarlierScore(file, snapshot);
				if (delta === null) {
					output.textContent = comparisonNotice(earlier, snapshot, labels);
					return;
				}
				const detail = changes.map(c => c.key + ' ' + signed(c.points)).join(' · ');
				output.textContent = observedAt + ' → ' + snapshot.observedAt + '\n' + labels.change + ' ' + signed(delta)
					+ ' · ' + (detail || labels.unchanged);
			} catch (error) {
				output.textContent = error instanceof ScoreFileError ? labels[error.reason] : labels.invalid;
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

	function mkSection(title, sectionStatus, bodyHtml = '') {
		const header = `<strong>${esc(title)}</strong>${sectionStatus ? `<span>${esc(sectionStatus)}</span>` : ''}`;
		return bodyHtml ? `<details class="check-row"><summary>${header}</summary>${bodyHtml}</details>`
			: `<div class="check-row">${header}</div>`;
	}

	function renderSelectors(dkim, copy) {
		const items = (dkim.observations || []).filter(item => item.target || item.state !== 'missing');
		const rows = items.map(({ selector, target, state }) => {
			const summary = `<code>${esc(selector)}</code> <span>${esc(keyOutcome(state, copy, t, target))}</span>`;
			if (!target) return `<div class="selector-row">${summary}</div>`;
			return `<details class="selector-row">
				<summary>${summary}</summary>
				<div class="mono">${isJa() ? 'CNAME の委任先　' : 'CNAME → '}${esc(target)}</div>
			</details>`;
		}).join('');
		const explain = dkim.confirmedSelectors?.length && items.some(item => item.target && item.state === 'missing');
		return rows + (explain ? `<p class="selector-note muted">${esc(copy.delegatedNote)}</p>` : '');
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
		const fixups = (results.fixups || []).filter(fix => fix.records?.length);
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
								<div class="action-record-label">${esc(record.label || tr('DNS レコード', 'Suggested record'))}</div>
								<div class="action-record-host">${esc(record.host || '')}</div>
							</div>
							<span class="status">${esc(record.type || 'TXT')}</span>
						</div>
						<div class="diff-grid">
							<div class="diff-block">
								<div class="action-detail-label">${esc(tr('確認した値', 'Current'))}</div>
								<div class="mono">${esc(currentValue)}</div>
							</div>
							<div class="diff-block">
								<div class="action-detail-label">${esc(tr('変更後の例', 'Suggested'))}</div>
								<div class="mono">${esc(suggestedValue)}</div>
							</div>
						</div>
						<div class="action-button-row">
							<button type="button" class="btn-ghost copy-btn" value="${esc(zoneLine)}">${esc(tr('レコード全体をコピー', 'Copy DNS line'))}</button>
							<button type="button" class="btn-ghost copy-btn" value="${esc(suggestedValue)}">${esc(tr('値をコピー', 'Copy value'))}</button>
						</div>
					</div>
				`;
			}).join('');

			const verifyBlock = fixup.verify
				? `
					<div class="action-detail">
						<div class="action-detail-label">${esc(tr('変更後の確認方法', 'Verify'))}</div>
						<div class="mono">${esc(fixup.verify)}</div>
						<div class="action-button-row">
							<button type="button" class="btn-ghost copy-btn" value="${esc(fixup.verify)}">${esc(tr('確認用のテキストをコピー', 'Copy verify command'))}</button>
						</div>
					</div>
				`
				: '';

			const rollbackBlock = fixup.rollback
				? `
					<div class="action-detail">
						<div class="action-detail-label">${esc(tr('元の設定に戻す方法', 'Rollback'))}</div>
						<div class="muted">${esc(fixup.rollback)}</div>
					</div>
				`
				: '';

			return `
				<section class="card p-16 action-card ${esc(fixup.level || 'low')}">
					<div class="action-card-head">
						<div>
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
				<div class="mini-title m-0">${esc(tr('DNS レコードの変更例', 'Action center'))}</div>
				<div class="action-grid mt-12">${cardHtml}</div>
			</section>
		`;
	}

	function renderProviderPlaybook(results) {
		const provider = results && results.mailProvider ? results.mailProvider : null;
		if (!provider) return '';
		if (!['m365', 'googleWorkspace'].includes(provider.id)) return '';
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
		}
		const signals = Array.isArray(provider.signals) && provider.signals.length
			? `<ul class="list mt-10">${provider.signals.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>`
			: '';
		const providerName = provider.name;
		const providerReason = provider.reason;
		const providerConfidence = t(`confidence.${String(provider.confidence || 'Low').toLowerCase()}`);
		return `
			<section class="card p-16 provider-card">
				<div class="action-card-head">
					<div>
						<div class="action-kicker">${esc(tr('DNS から推定したメール事業者', 'Estimated mail platform'))}</div>
						<div class="mini-title m-0">${esc(providerName)} <span class="status">${esc(providerConfidence)}</span></div>
					</div>
				</div>
				<p class="action-summary">${esc(providerReason || '')}</p>
				<div class="action-detail">
					<div class="action-detail-label">${esc(tr('利用している場合の確認先', 'Where to start'))}</div>
					<ul class="list mt-10">${steps.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>
				</div>
				${signals}
			</section>
		`;
	}

	function localizeEnforcementReadiness(results) {
		const assessment = assessEnforcementReadiness(results);
		const labels = {
			READY: tr('拒否（reject）に切り替える前の確認', 'Ready for reject'),
			CONDITIONALLY_READY: tr('隔離（quarantine）に切り替える前の確認', 'Ready for quarantine'),
			NOT_READY: tr('送信側の設定を確認してください', 'Monitoring only'),
			INSUFFICIENT_EVIDENCE: tr('切り替えの判断に必要な情報が不足しています', 'Monitoring only')
		};
		const nextActions = {
			READY: tr('集計レポートで正規のメールが誤って拒否されないか確認してください。', 'Use RUA reports to confirm low false positives, then move toward reject'),
			CONDITIONALLY_READY: tr('集計レポートと実際に届いたメールで、正規の送信元の認証結果を確認してください。', 'Review RUA reports and real message headers, then move to quarantine with impact understood'),
			NOT_READY: tr('集計レポートを確認し、認証に失敗している正規の送信元から対処してください。', 'Use RUA reports while strengthening SPF, DKIM, and DMARC basics'),
			INSUFFICIENT_EVIDENCE: tr('集計レポートを確認し、認証に失敗している正規の送信元から対処してください。', 'Use RUA reports while strengthening SPF, DKIM, and DMARC basics')
		};
		const reasonText = {
			DMARC_RECORD_MISSING: tr('DMARC レコードが未設定', 'DMARC record is missing'),
			DMARC_POLICY_INVALID: tr('DMARC の p= に none・quarantine・reject のいずれかを指定してください。', 'DMARC policy (p=) should be none, quarantine, or reject'),
			AUTHENTICATION_PATH_UNCONFIRMED: tr('受信したメールの認証結果で、使用中の DKIM 署名が通っているか確認してください。', 'DKIM signing should be confirmed by selector or real message headers'),
			RUA_VOLUME_INSUFFICIENT: tr('集計レポートを集めて、普段使っている送信元の認証結果を確認してください。', 'Use RUA reports while strengthening SPF, DKIM, and DMARC basics'),
			RUA_WINDOW_INSUFFICIENT: tr('日常の送信パターンが分かる期間の集計レポートを確認してください。', 'Use RUA reports while strengthening SPF, DKIM, and DMARC basics')
		};
		const actionReasons = assessment.reasons.filter((reason) => reason.category !== 'warning').slice(0, 4);
		return {
			level: assessment.decision === 'READY' ? 'good' : assessment.decision === 'NOT_READY' ? 'bad' : 'warn',
			label: labels[assessment.decision],
			decision: assessment.decision,
			next: nextActions[assessment.decision],
			blockers: [...new Set(actionReasons.map(reason => {
				const detail = reasonText[reason.code] || reason.detail;
				return isJa() ? detail : `${reason.code}: ${detail}`;
			}))]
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
						<div class="action-kicker">${esc(tr('DMARC の方針を強める前に', 'Enforcement readiness'))}</div>
						<div class="mini-title m-0">${esc(readiness.label)}</div>
					</div>
					${isJa() ? '' : `<span class="status">${esc(readiness.decision)}</span>`}
				</div>
				<p class="action-summary">${esc(readiness.next)}</p>
				${blockerHtml}
				<div class="tiny muted mt-10">${esc(tr('公開設定からの判断です。方針を変更する前に、実際のメールの認証結果も確認してください。', 'This is an indicative public-DNS-only assessment. Confirm with real message headers and RUA aggregate reports before final enforcement.'))}</div>
			</section>
		`;
	}

	function renderGuides(results, dmarc, spf) {
		if (isExplicitNoMailProfile(results)) return '';
		const dmarcModes = ['', 'none', 'quarantine', 'reject'];
		const dmarcStage = dmarcModes.indexOf(results.effectivePolicy || (results.dmarc?.record ? null : ''));
		const spfRecords = results.spf?.records || [];
		let spfState = 0;
		if (spfRecords.length > 1) spfState = 1;
		if (spfRecords.length === 1) {
			const record = spfRecords[0];
			spfState = ['+', '~', '-'].findIndex(sign => spfHasAllQualifier(record, sign));
			spfState = spfState < 0 ? -1 : spfState + 2;
		}
		const dmarcSteps = [
			tr('未設定', 'Missing'),
			'p=none',
			'p=quarantine',
			'p=reject'
		];
		const spfSteps = [
			tr('送信元を確認', 'Inventory senders'),
			tr('1 件にまとめる', 'Single SPF record'),
			tr('+all を除く', 'Remove risky +all'),
			tr('~all で認証結果を確認', 'Monitor with ~all'),
			tr('-all に切り替える', 'Tighten to -all')
		];
		const renderFlow = (steps, activeIndex) => `
			<div class="flow-steps">
				${steps.map((step, index) => `<div class="flow-step ${index <= activeIndex ? 'active' : ''} ${index === activeIndex ? 'current' : ''}">${esc(step)}</div>`).join('<div class="flow-arrow">→</div>')}
			</div>
		`;
		return `
			<section class="guide-grid">
				${dmarc ? `<section class="card p-16 guide-card">
					<div class="mini-title m-0">${esc(tr('DMARC の設定を見直す順序', 'DMARC rollout map'))}</div>
					<div class="score-sub">${esc(tr('正規のメールの認証を確認しながら、監視・隔離・拒否の順に方針を強めます。', 'Strengthen step by step from none to quarantine to reject, based on the current stage.'))}</div>
					<div class="mt-12">${renderFlow(dmarcSteps, dmarcStage)}</div>
				</section>` : ''}
				${spf ? `<section class="card p-16 guide-card">
					<div class="mini-title m-0">${esc(tr('SPF の設定を見直す順序', 'SPF fix path'))}</div>
					<div class="score-sub">${esc(tr('利用中のサービスやサーバーをすべて確認してから、記載外の送信元の扱いを変更してください。', 'A safe rollout is to inventory senders first, then tighten the policy.'))}</div>
					<div class="mt-12">${renderFlow(spfSteps, spfState)}</div>
				</section>` : ''}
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

		const copy = resultCopy(getLang());
		const japanese = isJa();
		const rows = deductionRows(results, getLang(), t);
		const findings = part => part?.findings?.join('') || '';
		const values = part => part?.records?.length
			? `<div class="mono">${esc(part.records.join('\n'))}</div>` : '';
		const unknown = t('transport.unknown');
		const { dkim, mx, caa, dnsHosting, dnssec, mta_sts: sts } = results;
		const keys = dkim.confirmedSelectors || [];
		const keyStatus = explicitlyNoMailProfile ? t('mx.notApplicable')
			: keys.length ? copy.keyFound
			: dkim.unavailable ? copy.lookupFailed : copy.sample;
		const count = (n, prefix = '') => japanese ? `${prefix}${n} 件` : prefix + String(n);
		const mxStatus = !mx.state ? unknown : mx.isNullMx ? (japanese ? '受信しない設定（Null MX）' : 'Null MX')
			: mx.nullMxConflict ? t('mx.nullConflict.title')
			: mx.state === 'present' ? count(mx.records.length) : t('transport.' + mx.state);
		const caaStatus = caa.unavailable ? unknown : caa.records.length ? count(caa.records.length) : (japanese ? 'レコードなし（任意）' : statusText('optionalNone'));
		const dmarcStatus = results.dmarc?.unavailable || results.source?.classification === 'unavailable'
			? unknown : (results.effectivePolicy && (japanese ? `適用される方針は ${results.effectivePolicy}` : results.effectivePolicy)) || (results.dmarc?.record ? t('transport.invalid') : statusText('missing'));
		const spfStatus = results.spf?.unavailable ? unknown : results.spf.records.length ? count(results.spf.records.length, japanese ? 'TXT レコード ' : 'TXT × ') : statusText('missing');
		const dsStatus = dnssec.unavailable ? unknown : count(dnssec.ds.length, japanese ? 'DS レコード ' : 'DS × ');
		const scope = results.meta?.externalProbes;
		const checks = results.score?.checks || [];
		const dnsHtml = checks.map(check => {
			const state = check.deduction ? 'deduct' : !check.manual && ['enforce', 'validated', 'present'].includes(check.state) ? 'verified' : 'review';
			const attributes = ' data-dns-check="' + esc(check.protocol) + '" data-dns-state="' + esc(check.state)
				+ '" data-deduction="' + esc(String(check.deduction)) + '" data-manual="' + Boolean(check.manual) + '"';
			return '<li class="' + state + '"' + attributes + '><strong>' + esc(check.protocol) + '</strong> <span>' + esc(describeCheck(check)) + '</span></li>';
		}).join('');
		const dmarcGuide = !explicitlyNoMailProfile && rows.some(row => row.protocol === 'DMARC')
			&& results.effectivePolicy !== 'reject' && results.source?.method !== 'rfc9989-dns-tree-walk';
		const spfGuide = rows.some(row => row.protocol === 'SPF');
		const setup = rows.length && [
			renderFixups(results),
			dmarcGuide && renderEnforcementReadiness(results),
			(dmarcGuide || spfGuide) && renderProviderPlaybook(results),
			(dmarcGuide || spfGuide) && renderGuides(results, dmarcGuide, spfGuide)
		].filter(Boolean).join('');
		const overall = results.score?.overall ?? '—';
		const snapshot = scoreSnapshot(results);
		const labels = scoreLabels(getLang());
		const notice = scoreNotice(snapshot, copy);
		const provisional = overall !== '—' && snapshot.unresolved.length > 0;
		const scoreCls = overall === '—' || provisional ? 'warn' : classifyScore(overall);
		const summary = rows.length ? `
			<h3 class="deduction-title">${esc(copy.heading)}</h3>
			<ul class="score-breakdown">
				${rows.map(row => `<li>
					<strong class="points">−${row.points}</strong>
					<div class="deduction-reason"><strong>${esc(row.protocol)}</strong> ${esc(row.reason)}</div>
					<div class="deduction-action">${esc(row.action)}${row.detail ? `<code>${esc(row.detail)}</code>` : ''}</div>
				</li>`).join('')}
			</ul>` : `<p class="score-empty">${esc(noDeductionsCopy(overall, provisional, copy))}</p>`;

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
		setSafeInnerHTML(report, `
			<section class="result-summary">
				<div class="score-banner">
					<h2>${esc(results.domain)}</h2>
					<div class="score-total">
						<span class="score-label">${esc(copy.scoreTitle)}</span>
						<strong class="score-number ${esc(scoreCls)}">${esc(overall)}</strong>${overall === '—' ? '' : ' / 100'}
						${provisional ? `<span class="score-status">${esc(labels.provisional)}</span>` : ''}
						${overall === '—' ? `<span class="score-status">${esc(copy.unavailable)}</span>` : ''}
					</div>
				</div>
				${overall !== '—' ? `<p class="score-scope">${esc(copy.scope)}</p>` : ''}
				${notice ? `<p class="score-notice">${esc(notice)}</p>` : ''}
				${summary}
			</section>
			<details class="result-panel check-details">
				<summary>${esc(copy.details)}</summary>
				${err}
				<div class="report-grid">
					${mkSection('DMARC', dmarcStatus, results.dmarc.record ? values({ records: [results.source?.recordName, results.dmarc.record].filter(Boolean) }) : '')}
					${mkSection('SPF', spfStatus, findings(results.spf))}
					${mkSection('DKIM', keyStatus, explicitlyNoMailProfile ? '' : renderSelectors(dkim, copy))}
					${mkSection('MX', mxStatus, values(mx))}
					${mkSection('CAA', caaStatus, values(caa))}
					${mkSection('DNSSEC', dsStatus, values({ records: dnssec.ds }))}
					${mkSection('NS', dnsHosting.ns?.join(', ') || unknown, dnsHostLinks)}
					${mkSection('BIMI', explicitlyNoMailProfile ? t('mx.notApplicable') : results.bimi.unavailable ? unknown : results.bimi.record ? statusText('configured') : statusText('optionalMissing'), findings(results.bimi))}
					${scope ? mkSection(t('section.registrar'), results.registrar.registrar || unknown, findings(results.registrar)) : ''}
					${scope ? mkSection(t('section.httpsReference'), statusText('lightcheck'), findings(results.web)) : ''}
					${results.subdomains.enabled ? mkSection(t('section.subdomainOptional'), count(results.subdomains.found?.length || 0), findings(results.subdomains)) : ''}
				</div>
				${dnsHtml ? '<ul class="dns-scores">' + dnsHtml + '</ul>' : ''}
				${mx.isNullMx ? '' : mkSection(japanese ? '受信時の暗号化と TLS レポート' : 'MTA-STS / DANE / TLS-RPT', japanese ? '' : t('label.evidence'), findings(sts))}
				<details class="repro-details">
					<summary>${esc(t('report.repro.records'))}</summary>
					<div class="muted">${esc(metaTimestamp)} · ${esc(metaResolver)}</div>
					${recordHtml}
				</details>
				${japanese ? '' : `<p class="footnote">${esc(t('report.publicDnsOnlyFootnote'))}</p>`}
			</details>
			${setup ? `<details class="result-panel setup-details">
				<summary>${esc(copy.guide)}</summary>
				${setup}
			</details>` : ''}
			<details class="result-panel score-history">
				<summary>${esc(copy.files)}</summary>
				<div class="export-actions">
					<button type="button" class="btn-ghost save-score">${esc(labels.save)}</button>
					<button type="button" class="btn-ghost compare-score">${esc(labels.compare)}</button>
					<button type="button" class="btn-ghost export-json">${esc(t('report.export.json'))}</button>
					<button type="button" class="btn-ghost export-md">${esc(t('report.export.md'))}</button>
				</div>
				<div class="muted tiny">v${esc(snapshot.version)} · ${esc(labels.historyHint)}</div>
				<div class="score-delta" aria-live="polite"></div>
			</details>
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
