// Evidence from the selected resolver and the optional public policy check.
// These are configuration checks. No SMTP connections or certificate matching.
const dnsName = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
const normalize = value => String(value).trim().toLowerCase().replace(/\.$/, '');
const known = result => result && !result.TC && (result.Status === 0 || result.Status === 3);
const validated = response => response?.AD === true && response.CD !== true;

export function validMxRecord(record) {
	const parts = /^(\d{1,5})\s+(\S+)$/.exec(record);
	return Boolean(parts && Number(parts[1]) <= 65535 && dnsName.test(normalize(parts[2])));
}

export function mxNames(records) {
	return [...new Set(records.map(record => normalize(String(record).replace(/^\d+\s+/, ''))))];
}

export function publicPolicyDomain(domain) {
	return typeof domain === 'string' && domain === domain.toLowerCase()
		&& domain.length <= 245 && dnsName.test(domain)
		&& /\.(?:[a-z]{2,63}|xn--[a-z0-9-]+)$/.test(domain)
		&& !/\.(?:localhost|internal|local|invalid|test|example|onion|arpa|lan|home|corp)$/.test(domain);
}

export function parseStsPolicy(body) {
	if (typeof body !== 'string' || body.length > 65536) return null;
	const lines = body.trim().split(/\r?\n/);
	const fields = new Map();
	for (const line of lines) {
		const match = /^([a-z0-9][\w.-]{0,31}):[ \t]*(\S(?:.*\S)?)[ \t]*$/i.exec(line);
		if (!match) return null;
		const key = match[1];
		// RFC 8461 section 3.2 permits any field order and ignores extensions.
		if (!['version', 'mode', 'mx', 'max_age'].includes(key)) continue;
		if (key !== 'mx' && fields.has(key)) continue; // RFC 8461 §3.2: first value wins.
		if (!fields.has(key)) fields.set(key, []);
		fields.get(key).push(match[2]);
	}
	const mode = fields.get('mode')?.[0];
	const age = fields.get('max_age')?.[0];
	if (fields.get('version')?.[0] !== 'STSv1'
		|| !['testing', 'enforce', 'none'].includes(mode) || !/^\d{1,10}$/.test(age) || Number(age) > 31557600) return null;
	if (mode === 'none') return { mode, maxAge: Number(age), mx: [] };
	const patterns = (fields.get('mx') || []).map(normalize);
	if (!patterns.length || patterns.some(p => !dnsName.test(p.replace(/^\*\./, '')))) return null;
	return { mode, maxAge: Number(age), mx: patterns };
}

function evaluatePolicy(policy, hosts) {
	if (!policy) return 'invalid';
	const { mode, mx: patterns } = policy;
	if (mode === 'none') return 'none';
	if (!hosts.length || hosts.some(host => !dnsName.test(host))) return 'unknown';
	const matches = (pattern, host) => pattern.startsWith('*.')
		? host.slice(host.indexOf('.') + 1) === pattern.slice(2)
		: host === pattern;
	return hosts.every(host => patterns.some(pattern => matches(pattern, host))) ? mode : 'mismatch';
}

export function policyMode(body, hosts) {
	return evaluatePolicy(parseStsPolicy(body), hosts);
}

// A failed Worker request is not evidence of an HTTP failure at the policy host.
export async function fetchWorkerPolicy(domain) {
	if (!publicPolicyDomain(domain)) return null;
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 8500);
	try {
		const response = await fetch('/api/mta-sts', {
			method: 'POST', headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ domain }), credentials: 'omit', referrerPolicy: 'strict-origin',
			mode: 'same-origin', redirect: 'error', cache: 'no-store', signal: controller.signal
		});
		if (!response.ok || !response.headers.get('content-type')?.startsWith('application/json')) return null;
		const data = await response.json();
		if (data?.domain !== domain || !Number.isInteger(data.status) || data.status < 100 || data.status > 599) return null;
		if (data.status !== 200) return { status: data.status };
		const policy = data.policy;
		if (policy === null) return { status: 200, policy: null };
		if (!['enforce', 'testing', 'none'].includes(policy?.mode) || !Number.isInteger(policy.maxAge)
			|| policy.maxAge < 0 || policy.maxAge > 31557600 || !Array.isArray(policy.mx)
			|| (policy.mode !== 'none' && !policy.mx.length)
			|| !policy.mx.every(p => typeof p === 'string' && dnsName.test(p.replace(/^\*\./, '')))) return null;
		return { status: 200, policy };
	} catch {
		return null;
	} finally {
		clearTimeout(timer);
	}
}

// TXT starts with the version. Other fields may appear in any order (RFC 8461 §3.1).
export function validStsTxt(record) {
	const [version, ...fields] = record.trim().split(/[ \t]*;[ \t]*/);
	if (version !== 'v=STSv1') return false;
	if (fields.at(-1) === '') fields.pop();
	let hasId = false;
	for (const field of fields) {
		const match = /^([a-z0-9][\w.-]{0,31})=([\x21-\x3a\x3c\x3e-\x7e]+)$/i.exec(field);
		if (!match) return false;
		if (match[1] !== 'id' || hasId) continue;
		if (!/^[a-z0-9]{1,32}$/i.test(match[2])) return false;
		hasId = true;
	}
	return hasId;
}

export async function stsState(response, records, hosts, fetchPolicy) {
	if (!known(response)) return 'unknown';
	const policies = records.filter(row => /^v=STSv1(?:[ \t]*;|$)/.test(row.data));
	if (!policies.length) return 'missing';
	if (policies.length !== 1 || !validStsTxt(policies[0].data)) return 'invalid';
	if (!fetchPolicy) return 'unchecked';
	const result = await fetchPolicy();
	if (!result?.status || result.corsBlocked) return 'unknown';
	if (result.status !== 200) return 'unavailable';
	if (Object.hasOwn(result, 'policy')) return evaluatePolicy(result.policy, hosts);
	if (result.ct && !/^text\/plain(?:\s*;|$)/i.test(result.ct)) return 'invalid';
	if (typeof result.text !== 'string') return 'unknown';
	return result.truncated ? 'unknown' : policyMode(result.text, hosts);
}

// Resolvers use either presentation format or RFC 3597 generic RDATA.
export function usableTlsa(value) {
	// Cloudflare wraps the association data in DNS grouping parentheses.
	// Accept a balanced pair around the hex only, also for multiline answers.
	let data = String(value || '').trim()
		.replace(/^([23]\s+[01]\s+[012]\s+)\(\s*([\da-f\s]+)\s*\)$/i, '$1$2');
	const raw = /^\\?#\s+(\d+)\s+([\da-f\s]+)$/i.exec(data);
	if (raw) {
		const hex = raw[2].replace(/\s/g, '');
		if (Number(raw[1]) * 2 !== hex.length || hex.length <= 6) return false;
		data = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16)).join(' ') + ' ' + hex.slice(6);
	}
	const parts = /^([23])\s+([01])\s+([012])\s+([\da-f\s]+)$/i.exec(data);
	if (!parts) return false;
	const hex = parts[4].replace(/\s/g, '');
	if (parts[3] === '0') return hex.length > 2 && hex.length % 2 === 0 && hex.startsWith('30');
	return hex.length === (parts[3] === '1' ? 64 : 128);
}

export async function daneState(mx, hosts, query) {
	if (!known(mx) || mx.Status !== 0 || !hosts.length || hosts.length > 12 || hosts.some(h => !dnsName.test(h))) {
		return { state: 'unknown', hosts: [] };
	}
	const rows = await Promise.all(hosts.map(async host => {
		const name = '_25._tcp.' + host;
		const row = { host, state: 'unknown' };
		try {
			const reply = await query(name, 'TLSA');
			if (!known(reply)) return row;
			const answers = reply.Answer || [];
			const data = answers.filter(item => item.type === 52 || item.type === 'TLSA');
			if (data.some(item => item.name && normalize(item.name) !== name)) return row;
			if (!data.length) {
				if (!answers.some(item => item.type === 5 || item.type === 'CNAME')) row.state = 'missing';
			} else if (reply.Status === 0) {
				row.records = data.map(item => ({ name, type: 'TLSA', ttl: item.TTL ?? null, value: item.data }));
				if (!data.some(item => usableTlsa(item.data))) row.state = 'invalid';
				else row.state = validated(mx) && validated(reply) ? 'validated' : 'unverified';
			}
		} catch { /* Keep failed lookups distinct from a negative DNS answer. */ }
		return row;
	}));
	const missing = rows.filter(r => r.state === 'missing' || r.state === 'invalid').length;
	let state = 'validated';
	if (missing === rows.length) state = rows.every(r => r.state === 'missing') ? 'missing' : 'invalid';
	else if (missing) state = rows.some(r => r.state === 'validated') ? 'partial' : 'unknown';
	else if (rows.some(r => r.state === 'unknown')) state = 'unknown';
	else if (rows.some(r => r.state === 'unverified')) state = 'unverified';
	return { state, hosts: rows };
}

export function transportScore(results, nullMx) {
	if (nullMx) return [];
	const sts = results.mta_sts?.state || (results.mta_sts?.record ? 'unchecked' : 'missing');
	const dane = results.dane?.state || 'unknown';
	return [
		{ protocol: 'MTA-STS', state: sts, manual: Boolean(results.mta_sts?.manual), deduction: sts === 'testing' ? 3 : ['missing', 'none', 'invalid', 'mismatch', 'unavailable'].includes(sts) ? 5 : 0 },
		{ protocol: 'DANE', state: dane, deduction: dane === 'partial' ? 3 : ['missing', 'invalid'].includes(dane) ? 5 : 0 }
	];
}
