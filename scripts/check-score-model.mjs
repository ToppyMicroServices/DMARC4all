// Run in the repository root. Set QUINT_BIN to override the pinned installation.
// --model-only has no dependency on the JS implementation.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const modelOnly = process.argv[2] === '--model-only';
const bin = process.env.QUINT_BIN || fileURLToPath(new URL('../formal/node_modules/.bin/quint', import.meta.url));
const runs = 128;
const steps = 32;
const options = ['formal/score.qnt', '--backend=typescript', '--seed=42', '--verbosity=1'];
const dir = mkdtempSync(join(tmpdir(), 'dmarc4all-score-'));

function quint(args, expected = 0) {
	const result = spawnSync(bin, args, { encoding: 'utf8', timeout: 90_000 });
	if (result.error) throw result.error;
	assert.equal(result.status, expected, result.stdout + result.stderr);
	return result.stdout.trim();
}

function trace(name, status) {
	const itf = JSON.parse(readFileSync(join(dir, name), 'utf8'), (_, v) =>
		v?.['#bigint'] !== undefined ? Number(v['#bigint']) : v);
	assert.equal(itf['#meta'].status, status);
	return itf.states;
}

// Convert each complete observation to the public scorer's inputs. This does
// not contact a resolver or provide any actual domain or user data.
function fixture(e) {
	const policy = ['none', 'quarantine', 'reject'].includes(e.dmarc) ? e.dmarc : null;
	const records = e.spf === 'ok' ? ['v=spf1 include:sender.example.org -all']
		: e.spf === 'silent' ? ['v=spf1 -all'] : [];
	const mx = ['10 mx1.example.org.', '20 mx2.example.org.'];
	const issue = { protocol: 'BIMI', state: 'conflict', owner: 'default._bimi.example.org', field: 'l' };
	const txtIssues = e.conflict ? [issue, { ...issue }] : [];
	if (e.rpt === 'invalid') {
		txtIssues.push({ protocol: 'TLS-RPT', state: 'invalid', owner: '_smtp._tls.example.org', field: 'rua' });
	}
	return {
		dmarc: {
			unavailable: e.dmarc === 'unknown',
			record: policy ? `v=DMARC1; p=${policy}; sp=reject; rua=mailto:d@example.org` : ''
		},
		effectivePolicy: policy,
		dkim: { unavailable: e.dkim === 'unknown', confirmedSelectors: e.dkim === 'ok' ? ['mail'] : [] },
		spf: { unavailable: e.spf === 'unknown', records },
		mx: { records: e.mx === 'normal' ? mx : e.mx === 'null' ? ['0 .'] : ['0 .', ...mx] },
		mta_sts: { state: e.sts, reporting: e.rpt },
		dane: { state: e.dane },
		txtIssues
	};
}

// Independent finite oracle over the specified equivalence classes. This is
// an exhaustive JS comparison, distinct from the bounded Quint simulation.
function enumerate(check) {
	const tables = {
		dmarc: { unknown: 0, missing: 35, none: 15, quarantine: 6, reject: 0 },
		dkim: { unknown: 0, missing: 18, ok: 0 },
		spf: { unknown: 0, missing: 15, ok: 0, silent: 0 },
		mx: { normal: 0, null: 0, mixed: 25 },
		sts: { unchecked: 0, unknown: 0, none: 5, missing: 5, invalid: 5, unavailable: 5, mismatch: 5, testing: 3, enforce: 0 },
		dane: { unknown: 0, unverified: 0, missing: 5, invalid: 5, partial: 3, validated: 0 },
		rpt: { unknown: 0, invalid: 3, missing: 2, present: 0 }
	};
	const fields = Object.keys(tables);
	function visit(e, depth) {
		if (depth < fields.length) {
			const field = fields[depth];
			let count = 0;
			for (const value of Object.keys(tables[field])) count += visit({ ...e, [field]: value }, depth + 1);
			return count;
		}
		const noAuth = [e.dmarc, e.dkim, e.spf].every(v => v === 'unknown');
		const silent = e.mx === 'null' && e.dmarc === 'reject' && e.spf === 'silent' && e.dkim !== 'ok';
		const loss = fields.reduce((sum, key) => {
			if (e.mx === 'null' && ['sts', 'dane', 'rpt'].includes(key)) return sum;
			if (silent && key === 'dkim') return sum;
			return sum + tables[key][e[key]];
		}, 0);
		check({ ...e, conflict: false }, noAuth ? null : Math.max(0, 100 - loss));
		check({ ...e, conflict: true }, noAuth ? null : Math.max(0, 97 - loss));
		return 2;
	}
	return visit({}, 0);
}

try {
	assert.equal(quint(['--version']), '0.35.0');
	quint(['typecheck', 'formal/score.qnt']);
	quint(['test', ...options, '--out-itf', join(dir, 'test-{test}-{seq}.itf.json')]);
	quint(['run', ...options, '--invariant=consistent', '--max-samples', String(runs),
		'--max-steps', String(steps), '--n-traces', String(runs),
		'--out-itf', join(dir, 'run-{seq}.itf.json')]);
	quint(['run', ...options, '--step=faulty', '--invariant=consistent',
		'--max-samples=1', '--max-steps=1', '--out-itf', join(dir, 'negative.itf.json')], 1);
	const bad = trace('negative.itf.json', 'violation');
	assert.equal(bad.length, 2);
	assert.equal(bad[1].result, 100);
	for (const key of ['dmarc', 'dkim', 'spf']) assert.equal(bad[1].evidence[key], 'unknown');

	const files = readdirSync(dir);
	const tests = files.filter(f => f.startsWith('test-'));
	const samples = files.filter(f => f.startsWith('run-'));
	assert.equal(samples.length, runs);
	for (const name of ['retryTest', 'inboundTest', 'floorTest']) {
		assert(tests.some(f => f.startsWith('test-' + name + '-')), 'Missing reachability test ' + name);
	}
	const traces = tests.map(f => trace(f, 'passed')).concat(samples.map(f => {
		const states = trace(f, 'ok');
		assert.equal(states.length, steps + 1);
		return states;
	}));
	console.log(`Quint 0.35.0 (TypeScript, seed 42): ${tests.length} witnesses, ${runs} simulations × ${steps} steps, negative control detected.`);

	if (!modelOnly) {
		const { computeOverallScore } = await import('../src/diagnostics.js');
		function check(evidence, expected) {
			const actual = computeOverallScore(fixture(evidence));
			assert.equal(actual.score, expected, JSON.stringify({ evidence, expected, actual: actual.score }));
			for (const [protocol, state] of [['MTA-STS', evidence.sts], ['DANE', evidence.dane], ['TLS-RPT', evidence.rpt]]) {
				const row = actual.checks.find(c => c.protocol === protocol);
				assert.equal(row?.state, evidence.mx === 'null' ? undefined : state);
			}
			for (const key of ['dmarc', 'dkim', 'spf']) {
				if (evidence[key] === 'unknown') {
					const exempt = key === 'dkim' && evidence.mx === 'null' && evidence.dmarc === 'reject' && evidence.spf === 'silent';
					assert(actual.chips.includes(exempt ? 'DKIM: not applicable' : key.toUpperCase() + ': unknown'));
				}
			}
		}
		let replayed = 0;
		for (const states of traces) {
			for (const { evidence, result } of states) {
				check(evidence, result === -1 ? null : result);
				replayed++;
			}
		}
		const count = enumerate(check);
		assert.equal(count, 77760);
		console.log(`Implementation: ${replayed} ITF states replayed and ${count} finite vectors checked.`);
	}
} finally {
	rmSync(dir, { recursive: true, force: true });
}
