// Read the scoring ledger once. The UI never recalculates weights or parses rendered findings.
import { japaneseResult, resultCopy } from './result-copy.js?v=25';

function spfRow(factors, copy, state, reason, japanese) {
	const reasons = [];
	const actions = new Set();
	for (const factor of factors) {
		if (factor === 'SPF: missing') return [reason(factor, state('missing')), copy.spf];
		if (factor === 'SPF: multiple') return [reason(factor, state('multiple')), copy.merge];
		if (['+all', '?all', '~all'].includes(factor)) {
			reasons.push(reason(factor, factor));
			actions.add(copy.qualifier);
		} else if (factor === 'no all') {
			reasons.push(reason(factor, 'all ' + state('missing')));
			actions.add(copy.redirect);
		} else if (factor.startsWith('lookup>=')) {
			const count = factor.slice('lookup>='.length);
			reasons.push(japanese ? `DNS 参照を伴う項目が ${count} 個以上` : 'DNS ≥ ' + count);
			actions.add(copy.lookups);
		} else if (factor === 'ip-only' || (factor.startsWith('ip4=') && Number(factor.slice(4)) > 30)) {
			reasons.push(factor === 'ip-only' ? copy.ipOnly : factor);
			actions.add(copy.ips);
		}
	}
	return [reasons.join(' · '), [...actions].join(' ')];
}

export function keyOutcome(state, copy, t, japanese, target) {
	switch (state) {
		case 'present': return copy.keyFound;
		case 'missing': return japanese && target ? japanese.delegatedNoKey : copy.keyAbsent;
		case 'unknown': return copy.lookupFailed;
		case 'revoked': return copy.revoked;
		default: return copy.key + ' · ' + t('transport.' + state);
	}
}

export function deductionRows(results, lang, t) {
	const { score, txtIssues = [] } = results;
	if (score.overall === null) return [];
	const copy = resultCopy(lang);
	const japanese = lang === 'ja' ? japaneseResult : null;
	const reason = (key, fallback) => japanese?.reasons[key] || fallback;
	const state = key => t('transport.' + key);
	const rows = [];
	function add(points, protocol, why, action, detail = '') {
		rows.push({ points, protocol, reason: why, action, detail });
	}
	const dmarcIssue = txtIssues.find(issue => issue.protocol === 'DMARC');
	const inherited = results.source?.method === 'rfc9989-dns-tree-walk';
	const dmarcOwner = results.source?.recordName || '_dmarc.' + results.domain;
	const selectors = results.dkim?.observations || [];
	const keyIssue = selectors.find(item => ['conflict', 'revoked', 'invalid'].includes(item.state))
		|| selectors.find(item => item.target && item.state === 'missing');
	const keyName = keyIssue && (keyIssue.target || keyIssue.selector + '._domainkey.' + results.domain);
	const policyTag = inherited ? '' : 'p=';
	const causes = {
		'DMARC: missing': ['DMARC', reason('DMARC: missing', state('missing')), copy.dmarc, dmarcOwner],
		'DMARC: p=none': ['DMARC', japanese ? reason('DMARC: p=none') + '（' + policyTag + 'none' + '）' : policyTag + 'none', copy.none, inherited ? dmarcOwner : ''],
		'DMARC: quarantine': ['DMARC', japanese ? reason('DMARC: quarantine') + '（' + policyTag + 'quarantine' + '）' : policyTag + 'quarantine', copy.quarantine, inherited ? dmarcOwner : ''],
		'DMARC: p?': ['DMARC', reason('DMARC: p?', state('invalid')), copy.policy, dmarcOwner],
		'DMARC: rua missing': ['DMARC', reason('DMARC: rua missing', 'rua ' + state('missing')), copy.rua],
		'DMARC: sp missing': ['DMARC', reason('DMARC: sp missing', 'sp ' + state('missing')), copy.sp],
		'DKIM: missing': keyIssue
			? ['DKIM', keyIssue.selector + ' · ' + keyOutcome(keyIssue.state, copy, t, japanese, keyIssue.target),
				copy.activeKey, keyName]
			: ['DKIM', copy.sample, copy.dkim, '<s>._domainkey.<d>'],
		'Inbound mail: Null MX conflict': ['MX', reason('Inbound mail: Null MX conflict', 'Null MX · ' + state('conflict')), copy.nullMx]
	};
	for (const [chip, points] of Object.entries(score.deductions || {})) {
		if (!points) continue;
		if (/^SPF:\d+$/.test(chip)) {
			add(points, 'SPF', ...spfRow(score.spfChips, copy, state, reason, japanese));
		} else if (dmarcIssue && ['DMARC: missing', 'DMARC: p?'].includes(chip)) {
			add(points, 'DMARC', state(dmarcIssue.state), dmarcIssue.state === 'multiple' ? copy.merge : copy.policy,
				[dmarcIssue.owner, dmarcIssue.field].filter(Boolean).join(' · '));
		} else {
			add(points, ...(causes[chip] || [chip, state('invalid'), copy.field]));
		}
	}
	for (const check of score.checks || []) {
		const { protocol, state: code, deduction, manual } = check;
		if (!deduction) continue;
		let why = reason(protocol + ':' + code, state(code));
		let detail = check.info || '';
		let action;
		switch (protocol) {
			case 'MX':
				action = code === 'missing' ? copy.mx : copy.mxFormat;
				break;
			case 'MTA-STS': {
				const status = results.mta_sts?.httpStatus;
				const actions = { testing: copy.testing, none: copy.start, missing: copy.sts,
					invalid: copy.syntax, unavailable: copy.http, mismatch: copy.coverage };
				action = actions[code];
				const issue = txtIssues.find(i => i.protocol === 'MTA-STS');
				if (code === 'invalid' && issue) {
					why = state(issue.state);
					action = issue.state === 'multiple' ? copy.merge : issue.state === 'conflict' ? copy.unique : copy.field;
					detail = [issue.owner, issue.field].filter(Boolean).join(' · ');
				}
				if (code === 'unavailable') {
					if (status) why = japanese ? `ポリシーファイルを取得できません（HTTP ${status}）` : 'HTTP ' + status;
					if (japanese && status === 526) action = japanese.http526Action;
					detail = 'https://mta-sts.' + results.domain + '/.well-known/mta-sts.txt';
				}
				if (manual) detail = state('manual');
				break;
			}
			case 'DANE':
				if (!japanese && code !== 'partial') why = 'TLSA ' + why;
				action = copy.dane;
				detail = (results.dane?.hosts || []).filter(h => ['missing', 'invalid'].includes(h.state))
					.map(h => h.host).join(', ');
				break;
			case 'TLS-RPT': action = copy.tlsRpt; break;
			case 'NS': action = copy.ns; break;
			case 'DNSSEC':
				if (!japanese) why = 'DS ' + why;
				action = copy.ds;
				break;
			default: action = code === 'multiple' ? copy.merge : code === 'conflict' ? copy.unique : copy.field;
		}
		add(deduction, protocol, why, action, detail);
	}
	return rows.sort((a, b) => b.points - a.points);
}
