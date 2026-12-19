// Check one DNS owner and TXT purpose at a time. Never store arbitrary TXT values.
const versions = {
	SPF: /^v=spf1(?:\s|$)/i,
	DMARC: /^v\s*=\s*DMARC1\s*(?:;|$)/,
	DKIM: /^v\s*=\s*DKIM1\s*(?:;|$)/i,
	BIMI: /^v=BIMI1\s*(?:;|$)/,
	'MTA-STS': /^v=STSv1\s*(?:;|$)/,
	'TLS-RPT': /^v=TLSRPTv1\s*(?:;|$)/
};

// At a selector owner the version tag may be omitted (RFC 6376 §3.6.1).
// Never accept a different version merely because its value begins with DKIM1.
export function isDkimRecord(value) {
	const txt = value.trim();
	return versions.DKIM.test(txt) || (!/(?:^|;)\s*v\s*=/i.test(txt) && /(?:^|;)\s*p\s*=/i.test(txt));
}

export function txtIssue(protocol, owner, records) {
	const matches = protocol === 'DKIM' ? isDkimRecord : v => versions[protocol].test(v);
	const values = [...new Set(records.map(r => r.data.trim()).filter(matches))];
	if (!values.length) return null;
	const issue = (state, field = '') => ({ protocol, owner, state, field });
	if (values.length > 1) return issue('multiple');
	if (protocol === 'SPF') {
		const tokens = values[0].toLowerCase().split(/\s+/);
		for (const field of ['redirect', 'exp']) {
			if (tokens.filter(token => token.startsWith(field + '=')).length > 1) return issue('conflict', field);
		}
		if (tokens.filter(token => /^[+?~-]?all$/.test(token)).length > 1) return issue('conflict', 'all');
		return null;
	}
	const fields = new Map();
	for (const part of values[0].split(';')) {
		const pair = /^\s*([a-z][\w-]*)\s*=\s*(.*?)\s*$/i.exec(part);
		if (!pair) continue;
		const key = pair[1].toLowerCase();
		if (protocol === 'MTA-STS' && !['v', 'id'].includes(pair[1])) continue;
		if (fields.has(key) && ['v', 'p', 'sp', 'np', 'id', 'k', 'l', 'a', 'adkim', 'aspf', 'rua', 'ruf', 'pct', 't', 's', 'fo', 'psd'].includes(key)) return issue('conflict', key);
		fields.set(key, pair[2]);
	}
	if (protocol === 'MTA-STS' && !/^[a-z0-9]{1,32}$/i.test(fields.get('id') || '')) return issue('invalid', 'id');
	if (protocol === 'TLS-RPT' && !fields.get('rua')?.split(',').some(v => /^(?:mailto:[^\s@]+@[^\s@]+|https:\/\/[^/\s]+)\S*$/i.test(v.trim()))) return issue('invalid', 'rua');
	if (protocol === 'DKIM' && !fields.has('p')) return issue('invalid', 'p'); // Empty p= can deliberately revoke a key.
	if (protocol === 'DMARC') {
		if (!fields.has('p')) return issue('invalid', 'p');
		for (const key of ['adkim', 'aspf']) {
			if (fields.has(key) && !/^[rs]$/i.test(fields.get(key))) return issue('invalid', key);
		}
		for (const key of ['p', 'sp', 'np']) {
			if (fields.has(key) && !/^(none|quarantine|reject)$/i.test(fields.get(key))) return issue('invalid', key);
		}
	}
	return null;
}

export function dnsScore(results, nullMx) {
	const rows = [];
	const add = (protocol, state, deduction, info = '') => rows.push({ protocol, state, deduction, info });
	if (!nullMx) {
		if (results.mx?.state === 'missing') add('MX', 'missing', 3);
		if (results.mx?.state === 'invalid') add('MX', 'invalid', 4);
		const rpt = results.mta_sts?.reporting;
		if (rpt) add('TLS-RPT', rpt, rpt === 'missing' ? 2 : 0);
	}
	const ns = new Set((results.dnsHosting?.ns || []).map(n => n.toLowerCase().replace(/\.$/, '')));
	if (results.dnsHosting?.complete && ns.size === 1) add('NS', 'single', 2);
	// A missing DS at a subdomain is normal. Require a zone cut and an authenticated denial.
	if (ns.size && results.dnsHosting.complete && results.dnssec?.noDelegation) add('DNSSEC', 'missing', 3);
	const charged = new Set();
	for (const item of results.txtIssues || []) {
		if (nullMx && ['MTA-STS', 'TLS-RPT'].includes(item.protocol)) continue;
		const accounted = (item.protocol === 'SPF' && results.spf?.records?.length > 1)
			|| (item.protocol === 'DMARC' && (!results.dmarc?.record || !results.effectivePolicy))
			|| (item.protocol === 'DKIM' && !results.dkim?.confirmedSelectors?.length)
			|| (item.protocol === 'MTA-STS' && results.mta_sts?.state === 'invalid');
		const deduction = (charged.has(item.protocol) || accounted) ? 0 : 3;
		charged.add(item.protocol);
		add('TXT · ' + item.protocol, item.state, deduction, [item.owner, item.field].filter(Boolean).join(' · '));
	}
	return rows;
}
