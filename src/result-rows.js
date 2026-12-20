// Read the scoring ledger once. The UI never recalculates weights or parses rendered findings.
import { resultCopy } from './result-copy.js?v=24';

function spfRow(factors, copy, state) {
	const reasons = [];
	const actions = new Set();
	for (const factor of factors) {
		if (factor === 'SPF: missing') return [state('missing'), copy.spf];
		if (factor === 'SPF: multiple') return [state('multiple'), copy.merge];
		if (['+all', '?all', '~all'].includes(factor)) {
			reasons.push(factor);
			actions.add(copy.qualifier);
		} else if (factor === 'no all') {
			reasons.push('all ' + state('missing'));
			actions.add(copy.redirect);
		} else if (factor.startsWith('lookup>=')) {
			reasons.push('DNS ≥ ' + factor.slice(8));
			actions.add(copy.lookups);
		} else if (factor === 'ip-only' || (factor.startsWith('ip4=') && Number(factor.slice(4)) > 30)) {
			reasons.push(factor === 'ip-only' ? copy.ipOnly : factor);
			actions.add(copy.ips);
		}
	}
	return [reasons.join(' · '), [...actions].join(' ')];
}

export function keyOutcome(state, copy, t) {
	switch (state) {
		case 'present': return copy.keyFound;
		case 'missing': return copy.keyAbsent;
		case 'unknown': return copy.lookupFailed;
		case 'revoked': return copy.revoked;
		default: return copy.key + ' · ' + t('transport.' + state);
	}
}

export function deductionRows(results, lang, t) {
	const { score, txtIssues = [] } = results;
	if (score.overall === null) return [];
	const copy = resultCopy(lang);
	const state = key => t('transport.' + key);
	const rows = [];
	function add(points, protocol, reason, action, detail = '') {
		rows.push({ points, protocol, reason, action, detail });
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
		'DMARC: missing': ['DMARC', state('missing'), copy.dmarc, dmarcOwner],
		'DMARC: p=none': ['DMARC', policyTag + 'none', copy.none, inherited ? dmarcOwner : ''],
		'DMARC: quarantine': ['DMARC', policyTag + 'quarantine', copy.quarantine, inherited ? dmarcOwner : ''],
		'DMARC: p?': ['DMARC', state('invalid'), copy.policy, dmarcOwner],
		'DMARC: rua missing': ['DMARC', 'rua ' + state('missing'), copy.rua],
		'DMARC: sp missing': ['DMARC', 'sp ' + state('missing'), copy.sp],
		'DKIM: missing': keyIssue
			? ['DKIM', keyIssue.selector + ' · ' + keyOutcome(keyIssue.state, copy, t),
				copy.activeKey, keyName]
			: ['DKIM', copy.sample, copy.dkim, '<s>._domainkey.<d>'],
		'Inbound mail: Null MX conflict': ['MX', 'Null MX · ' + state('conflict'), copy.nullMx]
	};
	for (const [chip, points] of Object.entries(score.deductions || {})) {
		if (!points) continue;
		if (/^SPF:\d+$/.test(chip)) {
			add(points, 'SPF', ...spfRow(score.spfChips, copy, state));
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
		let reason = state(code);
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
					reason = state(issue.state);
					action = issue.state === 'multiple' ? copy.merge : issue.state === 'conflict' ? copy.unique : copy.field;
					detail = [issue.owner, issue.field].filter(Boolean).join(' · ');
				}
				if (code === 'unavailable') {
					if (status) reason = 'HTTP ' + status;
					detail = 'https://mta-sts.' + results.domain + '/.well-known/mta-sts.txt';
				}
				if (manual) detail = state('manual');
				break;
			}
			case 'DANE':
				reason = code === 'partial' ? reason : 'TLSA ' + reason;
				action = copy.dane;
				detail = (results.dane?.hosts || []).filter(h => ['missing', 'invalid'].includes(h.state))
					.map(h => h.host).join(', ');
				break;
			case 'TLS-RPT': action = copy.tlsRpt; break;
			case 'NS': action = copy.ns; break;
			case 'DNSSEC': reason = 'DS ' + reason; action = copy.ds; break;
			default: action = code === 'multiple' ? copy.merge : code === 'conflict' ? copy.unique : copy.field;
		}
		add(deduction, protocol, reason, action, detail);
	}
	return rows.sort((a, b) => b.points - a.points);
}
