import test from 'node:test';
import assert from 'node:assert/strict';

import { createDiagnosisRunner } from '../src/diagnose.js';
import { buildPortableReport } from '../src/portable-report.js';
import { createRenderer } from '../src/render.js';
import { esc } from '../src/safe-html.js';

function txtAnswer(...records) {
	if (!records.length) return {};
	return {
		Answer: records.map((record) => ({
			type: 16,
			data: `"${record}"`,
			TTL: 300
		}))
	};
}

function mxAnswer(...records) {
	if (!records.length) return {};
	return {
		Answer: records.map((record) => ({
			type: 15,
			data: record
		}))
	};
}

function nsAnswer(...records) {
	if (!records.length) return {};
	return {
		Answer: records.map((record) => ({
			type: 2,
			data: record
		}))
	};
}

function createTranslator() {
	const table = {
		'label.noneParen': '(none)',
		'label.note': 'Note',
		'label.state': 'Current state',
		'label.why': 'Why needed',
		'label.advice': 'Recommended action',
		'label.evidence': 'Evidence',
		'label.confidence': 'Confidence',
		'confidence.high': 'High',
		'confidence.low': 'Low',
		'status.estimated': 'Estimated',
		'status.ok': 'OK',
		'status.unavailableUnknown': 'Unavailable / unknown',
		'status.candidates': 'Candidates: {n}',
		'report.resultsTitle': 'Diagnosis results',
		'report.overallPostureTitle': 'Overall posture',
		'report.scoreSub': 'A rough score based on public DNS and related checks.',
		'report.top3Title': 'Top priorities',
		'report.repro.title': 'Reproducibility',
		'report.repro.time': 'Checked at',
		'report.repro.resolver': 'Resolver',
		'report.repro.resolverUnknown': 'Unknown resolver',
		'report.repro.records': 'Observed DNS records',
		'report.repro.none': 'No records captured',
		'report.repro.ttl': 'TTL',
		'report.repro.ttlUnknown': 'unknown',
		'report.export.json': 'Export JSON',
		'report.export.md': 'Export Markdown',
		'report.export.note': 'Exports help reproduce the current result.',
		'report.export.md.title': 'DMARC4all report',
		'report.export.sectionStatus': 'Section status',
		'report.someLookupsFailedNote': 'Some lookups failed.',
		'report.publicDnsOnlyFootnote': 'Only public DNS was checked.',
		'section.dnsHosting': 'DNS hosting',
		'section.registrar': 'Registrar',
		'section.httpsReference': 'HTTPS reference',
		'section.subdomainOptional': 'Subdomain check',
		'dkim.cnameDelegationOtherToolsNote': 'DKIM may be delegated via CNAME.'
	};

	const t = (key) => table[key] || key;
	const tr = (_ja, en) => en;
	const trf = (_ja, en, vars) => en.replace(/\{(\w+)\}/g, (_, key) => String(vars[key] ?? ''));

	return { t, tr, trf };
}

function createRunner(overrides = {}) {
	const { t, tr, trf } = createTranslator();
	return createDiagnosisRunner({
		ENTERPRISE_MODE: overrides.enterpriseMode ?? true,
		DKIM_SELECTOR_CANDIDATES: ['selector1', 'selector2', 'google'],
		detailJaOr: (ja, fallback) => overrides.japanese ? ja : fallback,
		dohQuery: overrides.dohQuery,
		getActiveResolverLabel: () => 'Cloudflare',
		isJa: () => Boolean(overrides.japanese),
		mkDetail: (state, reason, advice, options = {}) => ({ state, reason, advice, ...options }),
		mkFinding: (level, title, detail, evidence) => JSON.stringify({ level, title, detail, evidence }),
		mkFindingRich: (level, title, detail, evidence) => JSON.stringify({ level, title, detail, evidence, rich: true }),
		sanitizeUrl: (value) => String(value || ''),
		t,
		tr,
		trf
	});
}

async function withMockFetch(fn, fetchImpl = async () => ({ ok: true })) {
	const originalFetch = globalThis.fetch;
	globalThis.fetch = fetchImpl;
	try {
		return await fn();
	} finally {
		globalThis.fetch = originalFetch;
	}
}

function createFakeReport() {
	return {
		innerHTML: '',
		querySelector() {
			return null;
		},
		querySelectorAll() {
			return [];
		}
	};
}

test('createDiagnosisRunner builds staged remediation with current and suggested values', async () => {
	const answers = new Map([
		['example.com|NS', nsAnswer('anna.ns.cloudflare.com.', 'brad.ns.cloudflare.com.')],
		['_dmarc.example.com|TXT', txtAnswer('v=DMARC1; p=none')],
		['example.com|TXT', txtAnswer('v=spf1 include:spf.protection.outlook.com +all')],
		['example.com|MX', mxAnswer('0 example-com.mail.protection.outlook.com.')],
		['_mta-sts.example.com|TXT', { Status: 3 }],
		['_smtp._tls.example.com|TXT', { Status: 3 }],
		['spf.protection.outlook.com|TXT', txtAnswer('v=spf1 ip4:192.0.2.10 -all')]
	]);
	const queries = [];
	const dohQuery = async (name, type) => {
		queries.push(`${name}|${type}`);
		return answers.get(`${name}|${type}`) || {};
	};
	const runner = createRunner({ dohQuery });

	const results = await withMockFetch(() => runner('example.com'));
	const titles = results.fixups.map((fixup) => fixup.title);

	assert.equal(results.authentication.requestedPolicy, 'none');
	assert.equal(results.authentication.effectivePolicy, 'none');
	assert.equal(results.authentication.source.recordName, '_dmarc.example.com');
	assert.equal(results.schemaVersion, '0.1.0');
	assert.equal(results.effectivePolicy, 'none');
	assert.deepEqual(results.findings, []);
	assert.equal(results.dmarcPolicy.posture.level, 'med');
	assert.equal(results.dmarcPolicy.aggregateReportingConfigured, false);
	assert.equal(results.mailProvider.id, 'm365');
	assert.equal(results.mailProvider.confidence, 'High');
	assert.ok(titles.includes('Next candidate: move DMARC toward quarantine'));
	assert.ok(titles.includes('Add rua to DMARC'));
	assert.ok(titles.includes('Remove +all from SPF'));
	assert.ok(titles.includes('Add the MTA-STS TXT'));
	assert.ok(titles.includes('Add TLS-RPT'));

	const quarantineFix = results.fixups.find((fixup) => fixup.title === 'Next candidate: move DMARC toward quarantine');
	assert.equal(quarantineFix.records[0].currentValue, 'v=DMARC1; p=none');
	assert.match(quarantineFix.records[0].suggestedValue, /p=quarantine/);
	assert.doesNotMatch(quarantineFix.records[0].suggestedValue, /pct=/);
	assert.match(quarantineFix.records[0].suggestedValue, /rua=mailto:postmaster@example\.com/);
	assert.match(quarantineFix.records[0].copyText, /^_dmarc\.example\.com\. 3600 IN TXT "/);

	const spfFix = results.fixups.find((fixup) => fixup.title === 'Remove +all from SPF');
	assert.equal(spfFix.records[0].currentValue, 'v=spf1 include:spf.protection.outlook.com +all');
	assert.equal(spfFix.records[0].suggestedValue, 'v=spf1 include:spf.protection.outlook.com ~all');
	assert.deepEqual(queries.filter((query) => query.startsWith('_dmarc.')), ['_dmarc.example.com|TXT']);
});

test('createDiagnosisRunner consolidates multiple SPF records into one draft', async () => {
	const answers = new Map([
		['example.com|NS', nsAnswer('ns1.example.net.', 'ns2.example.net.')],
		['_dmarc.example.com|TXT', txtAnswer('v=DMARC1; p=reject; rua=mailto:dmarc@example.com')],
		['example.com|TXT', txtAnswer(
			'v=spf1 include:_spf.google.com ~all',
			'v=spf1 include:sendgrid.net include:_spf.google.com -all'
		)],
		['example.com|MX', mxAnswer('1 aspmx.l.google.com.')],
		['_spf.google.com|TXT', txtAnswer('v=spf1 ip4:192.0.2.1 -all')],
		['sendgrid.net|TXT', txtAnswer('v=spf1 ip4:192.0.2.2 -all')]
	]);
	const dohQuery = async (name, type) => answers.get(`${name}|${type}`) || {};
	const runner = createRunner({ dohQuery });

	const results = await withMockFetch(() => runner('example.com'));
	const consolidateFix = results.fixups.find((fixup) => fixup.title === 'Consolidate SPF into one record');

	assert.ok(consolidateFix);
	assert.equal(results.mailProvider.id, 'googleWorkspace');
	assert.equal(consolidateFix.records[0].currentValue, [
		'v=spf1 include:_spf.google.com ~all',
		'v=spf1 include:sendgrid.net include:_spf.google.com -all'
	].join('\n'));
	assert.equal(
		consolidateFix.records[0].suggestedValue,
		'v=spf1 include:_spf.google.com include:sendgrid.net ~all'
	);
	assert.match(consolidateFix.records[0].copyText, /^example\.com\. 3600 IN TXT "/);
});

test('createDiagnosisRunner follows RFC 9989 Tree Walk policy inheritance', async () => {
	const answers = new Map([
		['mail.example.com|NS', nsAnswer('ns1.example.net.', 'ns2.example.net.')],
		['_dmarc.example.com|TXT', txtAnswer('v=DMARC1; p=reject; sp=none; rua=mailto:dmarc@example.com')],
		['mail.example.com|TXT', txtAnswer('v=spf1 -all')],
		['mail.example.com|MX', mxAnswer('10 mail.example.com.')]
	]);
	const dohQuery = async (name, type) => answers.get(`${name}|${type}`) || {};
	const runner = createRunner({ dohQuery });

	const results = await withMockFetch(() => runner('mail.example.com'));

	assert.equal(results.effectivePolicy, 'none');
	assert.equal(results.source.domain, 'example.com');
	assert.equal(results.source.method, 'rfc9989-dns-tree-walk');
	assert.equal(results.organizationalDomain.domain, 'example.com');
	assert.equal(results.organizationalDomain.method, 'highest-policy-record');
	assert.equal(results.meta.records[0].name, '_dmarc.example.com');
	assert.equal(results.meta.records[0].value, 'v=DMARC1; p=reject; sp=none; rua=mailto:dmarc@example.com');
	assert.ok(results.priority.some((item) => item.title === 'DMARC is p=none'));
	assert.equal(results.fixups.some((item) => item.title === 'Next candidate: move DMARC toward quarantine'), false);
});

test('createDiagnosisRunner applies np only for an NXDOMAIN Author Domain', async () => {
	const answers = new Map([
		['mail.example.com|NS', nsAnswer('ns1.example.net.', 'ns2.example.net.')],
		['mail.example.com|TXT', { Status: 3 }],
		['_dmarc.example.com|TXT', txtAnswer('v=DMARC1; p=reject; sp=quarantine; np=none; rua=mailto:dmarc@example.com')],
		['mail.example.com|MX', mxAnswer('10 mail.example.com.')]
	]);
	const dohQuery = async (name, type) => answers.get(`${name}|${type}`) || {};
	const runner = createRunner({ dohQuery });

	const results = await withMockFetch(() => runner('mail.example.com'));

	assert.equal(results.effectivePolicy, 'none');
	assert.equal(results.source.policyTag, 'np');
	assert.equal(results.source.domainExistence, 'nonexistent');
});

test('createDiagnosisRunner does not offer DMARC remediation after a DNS error', async () => {
	const answers = new Map([
		['example.com|NS', nsAnswer('ns1.example.net.', 'ns2.example.net.')],
		['example.com|TXT', txtAnswer('v=spf1 -all')],
		['_dmarc.example.com|TXT', { Status: 2 }],
		['example.com|MX', mxAnswer('10 mail.example.com.')]
	]);
	const dohQuery = async (name, type) => answers.get(`${name}|${type}`) || {};
	const runner = createRunner({ dohQuery });

	const results = await withMockFetch(() => runner('example.com'));

	assert.equal(results.source.classification, 'unavailable');
	assert.ok(results.errors.some((error) => error.includes('status 2')));
	assert.equal(results.fixups.some((item) => item.title === 'Safe first step: publish DMARC'), false);
});

test('createDiagnosisRunner does not confirm a revoked DKIM key', async () => {
	const answers = new Map([
		['example.com|NS', nsAnswer('ns1.example.net.', 'ns2.example.net.')],
		['_dmarc.example.com|TXT', txtAnswer('v=DMARC1; p=none; rua=mailto:dmarc@example.com')],
		['example.com|TXT', txtAnswer('v=spf1 -all')],
		['example.com|MX', mxAnswer('10 mail.example.net.')],
		['selector1._domainkey.example.com|TXT', txtAnswer('v=DKIM1; p=')]
	]);
	const dohQuery = async (name, type) => answers.get(`${name}|${type}`) || {};
	const runner = createRunner({ dohQuery });

	const results = await withMockFetch(() => runner('example.com'));

	assert.deepEqual(results.dkim.selectors, ['selector1']);
	assert.deepEqual(results.dkim.confirmedSelectors, []);
	assert.ok(results.priority.some((item) => item.title === 'DKIM unverified/missing'));
	assert.ok(results.fixups.some((item) => item.title === 'Enable DKIM in your sender'));
	assert.match(results.dkim.findings.join(''), /Unusable DKIM key record detected/);
});

test('public diagnosis makes no non-DNS requests unless external probes are enabled', async () => {
	const answers = new Map([
		['example.com|NS', nsAnswer('ns1.example.net.', 'ns2.example.net.')],
		['_dmarc.example.com|TXT', txtAnswer('v=DMARC1; p=none')],
		['example.com|TXT', txtAnswer('v=spf1 -all')],
		['example.com|MX', mxAnswer('10 mail.example.net.')]
	]);
	const calls = [];
	const runner = createRunner({
		enterpriseMode: false,
		dohQuery: async (name, type) => answers.get(`${name}|${type}`) || {}
	});
	const fetchImpl = async (url) => {
		calls.push(String(url));
		return {
			ok: true,
			status: 200,
			headers: { get: () => null },
			json: async () => ({ entities: [], nameservers: [] }),
			text: async () => ''
		};
	};

	const defaultResults = await withMockFetch(() => runner('example.com'), fetchImpl);
	assert.deepEqual(calls, []);
	assert.equal(defaultResults.meta.externalProbes, false);

	const optedInResults = await withMockFetch(() => runner('example.com', { externalProbes: true }), fetchImpl);
	assert.equal(optedInResults.meta.externalProbes, true);
	assert.ok(calls.some((url) => url === 'https://rdap.org/domain/example.com'));
	assert.ok(calls.some((url) => url === 'https://example.com/'));
	assert.ok(calls.some((url) => url === 'https://www.example.com/'));
	assert.ok(calls.some((url) => url === 'https://mta-sts.example.com/'));
});

test('enterprise diagnosis never follows BIMI or HTTPS probe URLs', async () => {
	const answers = new Map([
		['example.com|NS', nsAnswer('ns1.example.net.', 'ns2.example.net.')],
		['_dmarc.example.com|TXT', txtAnswer('v=DMARC1; p=none')],
		['example.com|TXT', txtAnswer('v=spf1 -all')],
		['default._bimi.example.com|TXT', txtAnswer('v=BIMI1; l=https://assets.example.net/logo.svg; a=https://assets.example.net/vmc.pem')],
		['example.com|MX', mxAnswer('10 mail.example.net.')]
	]);
	const calls = [];
	const runner = createRunner({
		enterpriseMode: true,
		dohQuery: async (name, type) => answers.get(`${name}|${type}`) || {}
	});

	await withMockFetch(
		() => runner('example.com', { externalProbes: true }),
		async (url) => {
			calls.push(String(url));
			throw new Error('unexpected external request');
		}
	);

	assert.deepEqual(calls, []);
});

test('public BIMI checks reject private destinations and do not auto-load images', async () => {
	const answers = new Map([
		['example.com|NS', nsAnswer('ns1.example.net.', 'ns2.example.net.')],
		['_dmarc.example.com|TXT', txtAnswer('v=DMARC1; p=none')],
		['example.com|TXT', txtAnswer('v=spf1 -all')],
		['default._bimi.example.com|TXT', txtAnswer('v=BIMI1; l=https://127.0.0.1:9443/logo.svg; a=https://192.168.1.9/vmc.pem')],
		['example.com|MX', mxAnswer('10 mail.example.net.')]
	]);
	const calls = [];
	const runner = createRunner({
		enterpriseMode: false,
		dohQuery: async (name, type) => answers.get(`${name}|${type}`) || {}
	});

	const results = await withMockFetch(
		() => runner('example.com', { externalProbes: true }),
		async (url, options = {}) => {
			calls.push({ url: String(url), redirect: options.redirect || '' });
			return {
				ok: true,
				status: 200,
				headers: { get: () => null },
				json: async () => ({ entities: [], nameservers: [] }),
				text: async () => ''
			};
		}
	);

	assert.equal(calls.some((call) => /127\.0\.0\.1|192\.168\.1\.9/.test(call.url)), false);
	assert.equal(calls.filter((call) => call.url !== 'https://rdap.org/domain/example.com').every((call) => call.redirect === 'error'), true);
	assert.match(results.bimi.findings.join(''), /private-network/);
});

test('Null MX is reported without provider or inbound TLS remediation', async () => {
	const answers = new Map([
		['example.com|NS', nsAnswer('ns1.example.net.', 'ns2.example.net.')],
		['_dmarc.example.com|TXT', txtAnswer('v=DMARC1; p=reject')],
		['example.com|TXT', txtAnswer('v=spf1 -all')],
		['google._domainkey.example.com|TXT', txtAnswer('v=DKIM1; p=')],
		['example.com|MX', mxAnswer('0 .')]
	]);
	const queries = [];
	const runner = createRunner({
		enterpriseMode: false,
		dohQuery: async (name, type) => {
			queries.push(`${name}|${type}`);
			return answers.get(`${name}|${type}`) || {};
		}
	});

	const results = await withMockFetch(() => runner('example.com'));

	assert.equal(results.mx.isNullMx, true);
	assert.equal(results.mailProvider.id, 'noInboundMail');
	assert.equal(results.score.overall, 100);
	assert.deepEqual(results.dmarc.findings, results.dkim.findings);
	assert.deepEqual(results.dmarc.findings, results.bimi.findings);
	assert.match(results.dmarc.findings[0], /mx\.noMailProfile\.title/);
	assert.equal(results.fixups.some((item) => /MTA-STS|TLS-RPT/.test(item.title)), false);
	assert.equal(results.fixups.some((item) => /DKIM|rua/.test(item.title)), false);
	assert.equal(results.priority.some((item) => /DKIM|rua/.test(item.title)), false);
	assert.equal(queries.some((query) => query.startsWith('_mta-sts.') || query.startsWith('_smtp._tls.')), false);
});

test('createRenderer keeps provider, diff and guides below the result', () => {
	const { t, tr, trf } = createTranslator();
	const report = createFakeReport();
	const renderer = createRenderer({
		esc,
		isJa: () => false,
		report,
		sanitizeUrl: (value) => String(value || ''),
		setSafeInnerHTML: (el, html) => {
			el.innerHTML = html;
		},
		statusText: (key) => ({
			configured: 'Configured',
			missing: 'Missing',
			partial: 'Partial',
			unverified: 'Unverified',
			optionalMissing: 'Optional / missing',
			none: 'None',
			optionalNone: 'Optional / none',
			likelyEnabled: 'Likely enabled',
			lightcheck: 'Light check',
			enabled: 'Enabled',
			disabled: 'Disabled'
		}[key] || key),
		t,
		tr,
		trf
	});

	renderer.renderResults({
		domain: 'example.com',
		errors: [],
		priority: [{ level: 'high', title: 'DMARC is p=none', action: 'Move toward quarantine' }],
		fixups: [{
			level: 'high',
			title: 'Add rua to DMARC',
			summary: 'Keep the current policy and add aggregate reports.',
			records: [{
				label: 'DMARC',
				host: '_dmarc.example.com',
				type: 'TXT',
				currentValue: 'v=DMARC1; p=none',
				suggestedValue: 'v=DMARC1; p=none; rua=mailto:postmaster@example.com',
				copyText: '_dmarc.example.com. 3600 IN TXT "v=DMARC1; p=none; rua=mailto:postmaster@example.com"'
			}],
			verify: 'dig +short TXT _dmarc.example.com',
			rollback: 'Restore the previous DMARC value.'
		}],
		mailProvider: {
			id: 'm365',
			name: 'Microsoft 365',
			confidence: 'High',
			reason: 'Likely Microsoft 365 based on MX/SPF/DKIM patterns.',
			signals: ['MX: protection.outlook.com']
		},
		meta: {
			timestamp: '2026-03-20T00:00:00.000Z',
			resolver: 'Cloudflare',
			records: [{ name: '_dmarc.example.com', type: 'TXT', ttl: 300, value: 'v=DMARC1; p=none' }]
		},
		score: {
			overall: 84,
			chips: ['DMARC: p=none', 'SPF:95'], deductions: { 'DMARC: p=none': 15, 'SPF:95': 1 },
			spf: 95,
			spfChips: ['~all']
		},
		dnsHosting: { provider: 'Cloudflare', links: [], findings: ['<div class="finding low"><strong>DNS host</strong></div>'] },
		registrar: { registrar: 'Namecheap', nameservers: [], findings: ['<div class="finding low"><strong>Registrar</strong></div>'] },
		dmarc: { record: 'v=DMARC1; p=none; rua=mailto:postmaster@example.com', findings: ['<div class="finding low"><strong>DMARC</strong></div>'] },
		spf: { records: ['v=spf1 include:spf.protection.outlook.com ~all'], findings: ['<div class="finding low"><strong>SPF</strong></div>'] },
		dkim: { selectors: ['selector1'], confirmedSelectors: ['selector1'], usesCname: true, findings: ['<div class="finding low"><strong>DKIM</strong></div>'] },
		bimi: { record: '', findings: ['<div class="finding low"><strong>BIMI</strong></div>'] },
		mx: { records: ['0 example-com.mail.protection.outlook.com.'], findings: ['<div class="finding low"><strong>MX</strong></div>'] },
		mta_sts: { record: '', tlsrpt: '', findings: ['<div class="finding med"><strong>MTA-STS</strong></div>'] },
		caa: { records: [], findings: ['<div class="finding low"><strong>CAA</strong></div>'] },
		dnssec: { ds: [], findings: ['<div class="finding low"><strong>DNSSEC</strong></div>'] },
		web: { checks: [{ ok: true }], findings: ['<div class="finding low"><strong>HTTPS</strong></div>'] },
		subdomains: { enabled: false, findings: ['<div class="finding low"><strong>Subdomain</strong></div>'] }
	});

	assert.match(report.innerHTML, /Action center/);
	assert.doesNotMatch(report.innerHTML, /How to read this result|Top priorities|Why needed/);
	assert.ok(report.innerHTML.indexOf('deduction-action') < report.innerHTML.indexOf('setup-details'));
	assert.match(report.innerHTML, /Enforcement readiness/);
	assert.match(report.innerHTML, /INSUFFICIENT_EVIDENCE/);
	assert.match(report.innerHTML, /Microsoft 365/);
	assert.match(report.innerHTML, /Current/);
	assert.match(report.innerHTML, /Suggested/);
	assert.match(report.innerHTML, /DMARC rollout map/);
	assert.match(report.innerHTML, /SPF fix path/);
	assert.match(report.innerHTML, /MX: protection\.outlook\.com/);
	assert.match(report.innerHTML, /Copy DNS line/);
	assert.doesNotMatch(report.innerHTML, /Configured<\/strong>/);
	assert.match(report.innerHTML, /<details class="repro-details">/);
	assert.ok(report.innerHTML.indexOf('report-grid') < report.innerHTML.indexOf('repro-details'));
});

test('a DNS-only run checks backup MX, respects opt-in, labels pasted policies and counts conflicting TXT once', async () => {
	const lookups = [];
	const runner = createRunner({
		enterpriseMode: false,
		dohQuery: async (name, type) => {
			lookups.push([name, type]);
			const reply = { Status: 0, AD: true };
			if (type === 'MX') return { ...reply, ...mxAnswer('10 mx1.example.com.', '20 mx2.example.com.') };
			if (type === 'NS') return { ...reply, ...nsAnswer('ns1.example.com.') };
			if (type === 'TLSA' && name.includes('mx1')) return { ...reply, Answer: [{ name, type: 52, data: '3 1 1 ' + 'ab'.repeat(32) }] };
			const records = {
				'example.com': ['v=spf1 -all', 'third-party-site-verification=xyz'],
				'_mta-sts.example.com': ['v=STSv1; id=first'],
				'_smtp._tls.example.com': ['v=TLSRPTv1; rua=mailto:tls@example.com', 'v=TLSRPTv1; rua=mailto:reports@example.com'],
				'_dmarc.example.com': ['v=DMARC1; p=reject; sp=reject; rua=mailto:d@example.com']
			};
			return type === 'TXT' ? { ...reply, ...txtAnswer(...(records[name] || [])) } : reply;
		}
	});
	const policy = 'version: STSv1\nmode: testing\nmx: *.example.com\nmax_age: 86400';
	const requests = [];
	const result = await withMockFetch(() => runner('example.com', { policyText: policy }), async url => { requests.push(url); throw new Error(); });
	assert.deepEqual(requests, []);
	assert.equal(result.mta_sts.state, 'testing');
	assert.equal(result.mta_sts.manual, true);
	assert.equal(result.dane.state, 'partial');
	assert.equal(lookups.filter(([, type]) => type === 'TLSA').length, 2);
	assert.ok(result.meta.records.some(r => r.type === 'TLSA' && r.name === '_25._tcp.mx1.example.com'));
	assert.deepEqual(result.score.checks.map(row => [row.protocol, row.deduction]), [
		['MTA-STS', 3], ['DANE', 3], ['TLS-RPT', 0], ['NS', 2], ['DNSSEC', 3], ['TXT · TLS-RPT', 3]
	]);
	assert.equal(result.score.overall, 100 - 14 - 18);
	const live = await withMockFetch(() => runner('example.com', { externalProbes: true, policyText: policy }), async url => {
		if (String(url) === 'https://mta-sts.example.com/.well-known/mta-sts.txt') {
			return new Response(policy.replace('testing', 'enforce'), { headers: { 'content-type': 'text/plain' } });
		}
		throw new Error();
	});
	assert.equal(live.mta_sts.state, 'enforce');
	assert.ok(!live.mta_sts.manual);
	assert.equal(live.score.overall, result.score.overall + 3);
});

test('DNS outages do not earn a perfect score or result in replacement records', async () => {
	for (const dohQuery of [async () => ({ Status: 2 }), async () => { throw new Error('timeout'); }, async () => ({ Status: 0, TC: true })]) {
		const result = await createRunner({ dohQuery })('example.com');
		assert.equal(result.score.overall, null);
		assert.equal(result.score.spf, null);
		assert.ok(result.score.checks.every(row => row.deduction === 0));
		assert.deepEqual(result.fixups.map(item => item.title), []);
	}
});

test('SC-02: SPF scoring, suggestions and exports agree on the first standalone all', async () => {
	const diagnose = (...records) => createRunner({
		dohQuery: async (name, type) => name === 'example.com' && type === 'TXT'
			? { Status: 0, ...txtAnswer(...records) } : { Status: 0 }
	})('example.com');
	for (const token of ['all', '+all', 'ALL']) {
		const result = await diagnose('v=spf1 include:mx-all ' + token);
		assert.equal(result.score.spf, 40);
		assert.equal(buildPortableReport(result).observations.spf.dangerousAll, true);
		const fix = result.fixups.find(item => item.title === 'Remove +all from SPF');
		assert.equal(fix.records[0].suggestedValue, 'v=spf1 include:mx-all ~all');
	}
	for (const value of ['v=spf1 include:mx-all', 'v=spf1 -all +all']) {
		const result = await diagnose(value);
		assert.equal(result.score.spf, value.includes('include:') ? 85 : 100);
		assert.equal(buildPortableReport(result).observations.spf.dangerousAll, false);
		assert.ok(!result.fixups.some(item => item.title === 'Remove +all from SPF'));
	}
	for (const prefix of ['', '+']) {
		assert.equal((await diagnose('v=spf1 ' + (prefix + 'include:a.example ').repeat(7) + '-all')).score.spf, 90);
		assert.equal((await diagnose('v=spf1 ' + prefix + 'ip4:192.0.2.1 -all')).score.spf, 92);
	}
	const multi = await diagnose('v=spf1 all', 'v=spf1 include:a.example +all');
	assert.equal(multi.fixups.find(f => f.title === 'Consolidate SPF into one record').records[0].suggestedValue,
		'v=spf1 include:a.example ~all');
});

test('SC-02: DKIM selector versions, delegation and conflicting RRsets are order independent', async () => {
	const selector = 'selector1._domainkey.example.com';
	const diagnose = (records, delegated = false) => createRunner({
		dohQuery: async (name, type) => {
			if (name === selector && type === 'CNAME' && delegated) {
				return { Status: 0, Answer: [{ type: 5, data: 'target.example.' }] };
			}
			if (name === (delegated ? 'target.example' : selector) && type === 'TXT') {
				return { Status: 0, ...txtAnswer(...records) };
			}
			return { Status: 0 };
		}
	})('example.com');
	for (const delegated of [false, true]) {
		const key = 'k=rsa; p=YWJj';
		const revoked = 'v=DKIM1; p=';
		assert.deepEqual((await diagnose([key], delegated)).dkim.confirmedSelectors, ['selector1']);
		assert.deepEqual((await diagnose(['v=DKIM10; ' + key], delegated)).dkim.confirmedSelectors, []);
		for (const records of [[revoked, key], [key, revoked]]) {
			const result = await diagnose(records, delegated);
			assert.deepEqual(result.dkim.confirmedSelectors, []);
			assert.equal(result.score.deductions['DKIM: missing'], 18);
			assert.equal(result.score.checks.find(row => row.protocol === 'TXT · DKIM').deduction, 0);
		}
	}
});

test('SC-04: incomplete CNAME resolution leaves DKIM unknown until recovery', async () => {
	let answer;
	const run = createRunner({ dohQuery: async (name, type) => {
		if (type !== 'CNAME' || !name.startsWith('selector1.')) return { Status: 0 };
		if (!answer) throw new Error('timeout');
		return answer;
	} });
	for (answer of [null, { Status: 2 }, { Status: 0, TC: true }]) {
		const result = await run('example.com');
		assert.equal(result.score.deductions['DKIM: unknown'], 0);
		assert.ok(!result.fixups.some(item => item.title === 'Enable DKIM in your sender'));
	}
	answer = { Status: 0 };
	assert.equal((await run('example.com')).score.deductions['DKIM: missing'], 18);
});

test('SC-02 reject a nonzero Null MX and version lookalikes without querying a malformed exchange', async () => {
	const queried = [];
	const results = await createRunner({ dohQuery: async (name, type) => {
		queried.push(type);
		if (type === 'MX') return { Status: 0, ...mxAnswer('10 .') };
		if (name.startsWith('_smtp._tls.')) return { Status: 0, ...txtAnswer('v=TLSRPTv10; rua=mailto:tls@example.com') };
		return { Status: 0 };
	} })('example.com');
	assert.equal(results.score.losses.MX, 4);
	assert.equal(results.mta_sts.reporting, 'missing');
	assert.equal(results.mta_sts.tlsrpt, '');
	assert.ok(!queried.includes('TLSA'));
});

test('worker mode is independent of other probes and stays off for enterprise, null MX, missing or invalid TXT', async () => {
	let record = 'v=STSv1; id=abc', mx = '10 mx.example.org.';
	const dohQuery = async (name, type) => ({
		Status: 0, ...(type === 'MX' ? mxAnswer(mx) : name === '_mta-sts.example.org' && record ? txtAnswer(record) : {})
	});
	const calls = [];
	const run = enterpriseMode => withMockFetch(
		() => createRunner({ enterpriseMode, dohQuery })('example.org', { workerPolicy: true }),
		async (url, init) => {
			calls.push([url, init.body]);
			return Response.json({ domain: 'example.org', status: 200, policy: { mode: 'enforce', mx: ['mx.example.org'], maxAge: 86400 } });
		}
	);
	const live = await run(false);
	assert.equal(live.mta_sts.state, 'enforce');
	assert.equal(live.meta.externalProbes, false);
	assert.equal(live.meta.workerPolicy, true);
	assert.equal((await run(true)).mta_sts.state, 'unchecked');
	mx = '0 .';
	await run(false);
	mx = '10 mx.example.org.';
	record = 'v=STSv1; id=';
	assert.equal((await run(false)).mta_sts.state, 'invalid');
	record = '';
	assert.equal((await run(false)).mta_sts.state, 'missing');
	assert.deepEqual(calls, [['/api/mta-sts', '{"domain":"example.org"}']]);
});

test('Japanese findings distinguish authentication results from receiver actions', async () => {
	const replies = new Map([
		['_dmarc.example.com|TXT', txtAnswer('v=DMARC1; p=quarantine; rua=mailto:postmaster@example.com')],
		['example.com|TXT', txtAnswer('v=spf1 ip4:192.0.2.10 -all')]
	]);
	const runner = createRunner({
		japanese: true,
		dohQuery: async (name, type) => replies.get(`${name}|${type}`) || {}
	});
	const results = await withMockFetch(() => runner('example.com'));
	const dmarc = results.dmarc.findings.map(JSON.parse).find(item => item.detail?.state === 'p=quarantine');
	const spf = results.spf.findings.map(JSON.parse).find(item => item.detail?.state === '-all');
	assert.match(dmarc.detail.reason, /不審なメールとして扱う方針.*実際の処理は受信側が決めます/);
	assert.match(spf.detail.reason, /SPF判定は Fail.*拒否するかは受信側が決めます/);
});
