import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SUPPORTED_LANGS } from '../src/language.js';
import { computeOverallScore } from '../src/diagnostics.js';
import { deductionRows } from '../src/result-rows.js';
import { resultCopy } from '../src/result-copy.js';

function rowsFor(overrides = {}) {
	const results = {
		domain: 'example.org', dmarc: { record: 'v=DMARC1; p=reject; sp=reject; rua=mailto:d@example.org' },
		effectivePolicy: 'reject', dkim: { confirmedSelectors: ['s1'] },
		spf: { records: ['v=spf1 -all'] }, mx: { records: ['10 mx.example.org.'] },
		mta_sts: { state: 'enforce', reporting: 'present' }, dane: { state: 'validated' },
		...overrides
	};
	const ledger = computeOverallScore(results);
	results.score = { ...ledger, overall: ledger.score };
	const rows = deductionRows(results, 'ja', key => key.slice('transport.'.length));
	if (ledger.score !== null) {
		assert.equal(Math.max(0, 100 - rows.reduce((n, row) => n + row.points, 0)), ledger.score);
	}
	for (const [i, row] of rows.entries()) {
		assert.ok(row.points > 0 && row.protocol && row.reason && row.action);
		if (i) assert.ok(rows[i - 1].points >= row.points);
	}
	return rows;
}

test('all supported languages have their own complete result copy', () => {
	const keys = Object.keys(resultCopy('en'));
	for (const lang of SUPPORTED_LANGS) {
		const copy = resultCopy(lang);
		assert.deepEqual(Object.keys(copy), keys);
		if (lang !== 'en') assert.notEqual(copy, resultCopy('en'));
		for (const key of keys) assert.ok(copy[key].trim(), lang + '.' + key);
	}
});

test('one list reconciles DMARC, rounded SPF, partial DANE and one charge for repeated TXT', () => {
	const issue = { protocol: 'BIMI', owner: 'default._bimi.example.org', state: 'conflict', field: 'l' };
	const rows = rowsFor({
		dmarc: { record: 'v=DMARC1; p=none' }, effectivePolicy: 'none',
		spf: { records: ['v=spf1 ip4:192.0.2.1 ~all'] },
		txtIssues: [issue, { ...issue }],
		dane: { state: 'partial', hosts: [{ host: 'm1', state: 'validated' }, { host: 'm2', state: 'missing' }] }
	});
	assert.deepEqual(rows.map(row => row.points), [15, 5, 3, 3, 3, 2]);
	assert.deepEqual(rows.filter(row => row.protocol === 'DMARC').map(row => row.reason), ['監視のみ（p=none）', '集計レポートの宛先なし（rua）', 'サブドメインの個別方針なし（sp）']);
	assert.match(rows.at(-1).action, /変更不要/);
	assert.match(rows.find(row => row.protocol === 'SPF').reason, /ソフトフェイル.*~all.*IP/);
	assert.equal(rows.find(row => row.protocol === 'DANE').detail, 'm2');
	assert.equal(rows.find(row => row.protocol === 'TXT · BIMI').detail, 'default._bimi.example.org · l');
});

test('DNS failure, a full score and an explicit no-mail domain need no fixes', () => {
	assert.deepEqual(rowsFor(), []);
	assert.deepEqual(rowsFor({ dmarc: { unavailable: true }, spf: { unavailable: true },
		dkim: { unavailable: true }, mx: { state: 'missing' } }), []);
	assert.deepEqual(rowsFor({ dmarc: { record: 'v=DMARC1; p=reject' }, dkim: {},
		mx: { records: ['0 .'] }, mta_sts: { state: 'missing', reporting: 'missing' } }), []);
});

test('DKIM guidance names the actual delegation or shows the selector search pattern', () => {
	const [missing] = rowsFor({ dkim: {} });
	assert.equal(missing.detail, '<s>._domainkey.<d>');
	const [delegated] = rowsFor({ dkim: { observations: [{ selector: 's1', target: 'provider.example.org', state: 'missing' }] } });
	assert.equal(delegated.points, 18);
	assert.equal(delegated.detail, 'provider.example.org');
	assert.match(delegated.reason, /s1/);
	assert.match(delegated.action, /使っている場合/);
	assert.deepEqual(rowsFor({ dkim: { confirmedSelectors: ['active'], observations: [{ selector: 'old', state: 'missing' }] } }), []);
});

test('report HTTP and confirmed policy modes without promoting unknown checks to failures', () => {
	for (const state of ['testing', 'none', 'missing', 'invalid', 'unavailable', 'mismatch', 'unknown', 'unchecked', 'enforce']) {
		const rows = rowsFor({ mta_sts: { state, httpStatus: state === 'unavailable' ? 526 : 200 } });
		if (state === 'unavailable') {
			assert.match(rows[0].reason, /HTTP 526/);
			assert.match(rows[0].action, /配信元サーバーの TLS 証明書/);
			assert.equal(rows[0].detail, 'https://mta-sts.example.org/.well-known/mta-sts.txt');
		}
		if (['unknown', 'unchecked', 'enforce'].includes(state)) assert.deepEqual(rows, []);
	}
});

test('SPF factors, MX errors and DNS records remain traceable including a floored score', () => {
	for (const records of [[], ['v=spf1 -all', 'v=spf1 ~all'], ['v=spf1 redirect=example.org'],
		['v=spf1 +all'], ['v=spf1 ?all'], ['v=spf1 ' + 'include:a.example.org '.repeat(10) + '-all']]) {
		const [spf] = rowsFor({ spf: { records } });
		assert.equal(spf.protocol, 'SPF');
		if (records[0]?.includes('include:')) assert.match(spf.reason, /DNS 参照を伴う項目が 10 個以上/);
	}
	for (const state of ['missing', 'invalid']) assert.equal(rowsFor({ mx: { records: [], state } })[0].protocol, 'MX');
	const rows = rowsFor({ mx: { records: ['0 .', '10 mx.example.org.'] }, dmarc: {}, spf: {}, dkim: {},
		mta_sts: { state: 'missing', reporting: 'missing' }, dane: { state: 'missing' },
		dnsHosting: { complete: true, ns: ['ns.example.org.'] }, dnssec: { noDelegation: true } });
	assert.ok(rows.reduce((n, row) => n + row.points, 0) > 100);
});

test('every language gives certificate guidance only for an observed HTTP 526', () => {
	for (const lang of SUPPORTED_LANGS) {
		const results = {
			domain: 'example.org',
			score: { overall: 95, checks: [{ protocol: 'MTA-STS', state: 'unavailable', deduction: 5 }] },
			mta_sts: { httpStatus: 526 }
		};
		const t = key => key.slice('transport.'.length);
		const [certificate] = deductionRows(results, lang, t);
		assert.match(certificate.reason, /HTTP 526/);
		assert.equal(certificate.action, resultCopy(lang).http526Action);
		assert.equal(certificate.detail, 'https://mta-sts.example.org/.well-known/mta-sts.txt');
		results.mta_sts.httpStatus = 404;
		const [otherHttpError] = deductionRows(results, lang, t);
		assert.match(otherHttpError.reason, /HTTP 404/);
		assert.equal(otherHttpError.action, resultCopy(lang).http);
		results.score = { overall: 100, checks: [{ protocol: 'MTA-STS', state: 'unknown', deduction: 0 }] };
		assert.deepEqual(deductionRows(results, lang, t), []);
	}
});
