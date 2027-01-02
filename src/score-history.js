// Version the scoring rules independently of the portable diagnosis schema.
import { classifyMailProfile, classifyMxRecords } from './diagnostics.js?v=23';

const format = 'dmarc4all-score';
const version = '1.0.0';
const limits = {
	DMARC: 35, SPF: 25, DKIM: 18, MX: 25, NS: 2, DNSSEC: 3,
	'MTA-STS': 5, DANE: 5, 'TLS-RPT': 2,
	'TXT · SPF': 3, 'TXT · DKIM': 3, 'TXT · DMARC': 3,
	'TXT · BIMI': 3, 'TXT · MTA-STS': 3, 'TXT · TLS-RPT': 3
};
const keys = Object.keys(limits);
const profiles = ['mail_capable', 'no_mail', 'null_mx', 'null_mx_conflict', 'unknown'];
const uncertain = new Set(['unknown', 'unchecked', 'unverified']);
const total = losses => Math.max(0, 100 - keys.reduce((sum, key) => sum + losses[key], 0));

export function scoreSnapshot(results) {
	const { score, mx, dnsHosting, dnssec } = results;
	const nullMx = classifyMxRecords(mx?.records).isNullMx;
	const profile = classifyMailProfile(results);
	const unresolved = new Set();
	const losses = Object.fromEntries(keys.map(key => [key, score.losses?.[key] ?? 0]));
	if (results.dmarc?.unavailable || results.source?.classification === 'unavailable') unresolved.add('DMARC');
	if (results.spf?.unavailable) unresolved.add('SPF');
	if (results.dkim?.unavailable && profile !== 'no_mail') {
		unresolved.add(results.dkim.confirmedSelectors?.length ? 'TXT · DKIM' : 'DKIM');
	}
	for (const check of score.checks || []) {
		if (check.manual || uncertain.has(check.state)) unresolved.add(check.protocol);
	}
	if (!mx?.state) unresolved.add('MX');
	if (!dnsHosting?.complete) unresolved.add('NS');
	if (dnsHosting?.ns?.length && !dnssec?.authenticated) unresolved.add('DNSSEC');
	if (results.bimi?.unavailable) unresolved.add('TXT · BIMI');
	if (!nullMx) {
		if (!results.mta_sts?.reporting) unresolved.add('TLS-RPT');
		if (results.dane?.hosts?.some(row => uncertain.has(row.state))) unresolved.add('DANE');
	}
	return {
		format, version, domain: results.domain, observedAt: results.meta?.timestamp,
		profile: nullMx && profile !== 'no_mail' ? 'null_mx' : profile,
		manual: !nullMx && Boolean(results.mta_sts?.manual),
		unresolved: [...unresolved].sort(), losses, overall: score.overall
	};
}

export class ScoreFileError extends TypeError {
	constructor(reason) {
		super(`Incompatible score file (${reason})`);
		this.reason = reason;
	}
}

function validate(s) {
	const integer = (key, n) => Number.isInteger(n) && n >= 0 && n <= limits[key];
	if (s?.format !== format || typeof s.version !== 'string') throw new TypeError('Invalid score snapshot');
	if (s.version !== version) throw new ScoreFileError('wrongVersion');
	if (!profiles.includes(s.profile)
		|| typeof s.domain !== 'string' || !s.domain || typeof s.observedAt !== 'string'
		|| !Number.isFinite(Date.parse(s.observedAt)) || new Date(s.observedAt).toISOString() !== s.observedAt
		|| typeof s.manual !== 'boolean' || !Array.isArray(s.unresolved)
		|| !s.unresolved.every(k => typeof k === 'string' && Object.hasOwn(limits, k))
		|| !s.losses || Object.keys(s.losses).length !== keys.length
		|| !keys.every(k => integer(k, s.losses[k]))
		|| (s.overall === null ? !['DMARC', 'SPF', 'DKIM'].every(k => s.unresolved.includes(k))
			: s.overall !== total(s.losses))) throw new TypeError('Invalid score snapshot');
}

// Local snapshots are observations supplied by the operator, not signed records.
export function compareScores(before, after) {
	validate(before);
	validate(after);
	if (before.domain !== after.domain) throw new ScoreFileError('wrongDomain');
	if (Date.parse(before.observedAt) >= Date.parse(after.observedAt)) throw new ScoreFileError('notEarlier');
	if (before.profile !== after.profile || [before, after].some(s => s.manual || s.unresolved.length || s.overall === null)) {
		return { delta: null, changes: [] };
	}
	const changes = keys.filter(k => before.losses[k] !== after.losses[k])
		.map(key => ({ key, points: before.losses[key] - after.losses[key] }));
	return { delta: after.overall - before.overall, changes };
}

export async function readEarlierScore(file, current) {
	if (file.size > 65536) throw new RangeError('Score file exceeds 64 KiB');
	const before = JSON.parse(await file.text());
	const comparison = compareScores(before, current);
	if (comparison.delta === null) {
		const { profile, manual, unresolved, overall } = before;
		comparison.earlier = { profile, manual, unresolved, overall };
	}
	return { ...comparison, observedAt: before.observedAt };
}
