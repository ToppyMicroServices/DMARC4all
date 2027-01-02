import test from 'node:test';
import assert from 'node:assert/strict';
import { computeOverallScore } from '../src/diagnostics.js';
import { compareScores, readEarlierScore, scoreSnapshot, ScoreFileError } from '../src/score-history.js';
import { scoreLabels } from '../src/score-labels.js';
import { SUPPORTED_LANGS } from '../src/language.js';

const earlier = '2025-12-19T01:00:00.000Z';
const later = '2026-12-19T01:00:00.000Z';
const base = {
	domain: 'example.org',
	dmarc: { record: 'v=DMARC1; p=reject; sp=reject; rua=mailto:private@example.org' },
	effectivePolicy: 'reject',
	spf: { records: ['v=spf1 -all'] }, dkim: { confirmedSelectors: ['s'] },
	mx: { state: 'present', records: ['10 mx.example.org.'] },
	dnsHosting: { complete: true, ns: ['ns1.example.org', 'ns2.example.org'] },
	dnssec: { authenticated: true }, dane: { state: 'validated' },
	mta_sts: { state: 'enforce', reporting: 'present' }
};
function observe(timestamp, fields = {}) {
	const data = { ...base, ...fields, meta: { timestamp } };
	const score = computeOverallScore(data);
	return scoreSnapshot({ ...data, score: { ...score, overall: score.score } });
}

test('SC-05 compare a year of observations and preserve cancelling changes', async () => {
	const then = observe(earlier, { mta_sts: { state: 'unavailable', reporting: 'present' } });
	const now = observe(later);
	assert.equal(then.overall, 95);
	assert.equal(now.overall, 100);
	assert.deepEqual(now.unresolved, []);
	assert.doesNotMatch(JSON.stringify(now), /private|spf1|mx\.example/);
	const file = new Blob([JSON.stringify(then)]);
	assert.deepEqual(await readEarlierScore(file, now), {
		observedAt: earlier, delta: 5, changes: [{ key: 'MTA-STS', points: 5 }]
	});
	assert.deepEqual(compareScores(then, observe(later, { dane: { state: 'missing' } })), {
		delta: 0, changes: [{ key: 'MTA-STS', points: 5 }, { key: 'DANE', points: -5 }]
	});
});

test('SC-04/05 never infer an improvement from an unresolved or manual run', () => {
	const before = observe(earlier);
	const partial = observe(later, { dane: { state: 'unknown' } });
	assert.equal(partial.overall, 100);
	assert.deepEqual(partial.unresolved, ['DANE']);
	const outage = observe(later, { dmarc: { unavailable: true }, spf: { unavailable: true }, dkim: { unavailable: true } });
	assert.equal(outage.overall, null);
	for (const after of [partial, outage, observe(later, { mta_sts: { ...base.mta_sts, manual: true } }),
		observe(later, { mx: { records: ['0 .'], state: 'present' } }), observe(later, { dnssec: { authenticated: false } })]) {
		assert.deepEqual(compareScores(before, after), { delta: null, changes: [] });
	}
	assert.deepEqual(compareScores(before, observe(later)), { delta: 0, changes: [] });
});

test('SC-05 reject incompatible observations and invalid totals before displaying a delta', async () => {
	const now = observe(later);
	const before = observe(earlier);
	for (const patch of [{ version: '0.9' }, { format: 'dmarc4all-diagnosis' }, { domain: 'other.example' },
		{ observedAt: later }, { observedAt: '2027-01-01T00:00:00.000Z' }, { observedAt: 'garbage' },
		{ losses: {} }, { losses: { ...before.losses, SPF: -1 } }, { overall: null }, { overall: 95 },
		{ unresolved: ['<script>'] }, { profile: 'unknown profile' }]) {
		assert.throws(() => compareScores({ ...before, ...patch }, now));
	}
	await assert.rejects(readEarlierScore({ size: 65537, text: () => assert.fail('oversized file read') }, now), RangeError);
	await assert.rejects(readEarlierScore(new Blob(['{']), now), SyntaxError);
});

test('SC-05 identify incompatible files and incomplete evidence without returning a numeric change', async () => {
	const before = observe(earlier);
	const now = observe(later);
	const read = fields => readEarlierScore(new Blob([JSON.stringify({ ...before, ...fields })]), now);
	for (const [fields, reason] of [
		[{ version: '2.0.0' }, 'wrongVersion'],
		[{ domain: 'elsewhere.example' }, 'wrongDomain'],
		[{ observedAt: later }, 'notEarlier']
	]) {
		await assert.rejects(read(fields), error => error instanceof ScoreFileError && error.reason === reason);
	}
	const result = await read({ manual: true, unresolved: ['MTA-STS', 'DKIM'] });
	assert.equal(result.delta, null);
	assert.deepEqual(result.changes, []);
	assert.deepEqual(result.earlier, {
		manual: true, unresolved: ['MTA-STS', 'DKIM'], profile: before.profile, overall: before.overall
	});
});

test('SC-02/04 repeated evidence and recovery do not accumulate deductions', () => {
	const policy = { ...base.mta_sts, state: 'testing' };
	const issue = { protocol: 'BIMI', state: 'conflict', owner: 'default._bimi.example.org' };
	for (let i = 0; i < 1000; ++i) {
		const sample = observe(earlier, { mta_sts: policy, txtIssues: [issue, issue] });
		assert.equal(sample.overall, 94);
		assert.equal(sample.losses['TXT · BIMI'], 3);
		assert.equal(compareScores(sample, observe(later)).delta, 6);
	}
});

test('score controls have complete labels for all supported locales', () => {
	for (const lang of SUPPORTED_LANGS) {
		const labels = scoreLabels(lang);
		assert.deepEqual(Object.keys(labels), Object.keys(scoreLabels('en')));
		for (const value of Object.values(labels)) assert.ok(value.trim());
		if (lang !== 'en') assert.notEqual(labels.save, scoreLabels('en').save);
	}
});
