import { currentLanguage, mountLanguageMenu } from './language.js?v=23';
import { TLS_MESSAGES } from './tlsrpt-i18n.js?v=23';
import { readReport, readBytes, ReportError } from './tlsrpt-analysis.js?v=23';
import { readQuote, quoteMetadata } from './tlsrpt-recovery.js?v=23';
import { registerPwa } from './pwa.js?v=23';

const byId = id => document.getElementById(id);
const file = byId('report-file');
const quote = byId('quote');
const domain = byId('report-domain');
const day = byId('report-day');
const status = byId('status');
const results = byId('results');
const report = byId('report');
let lang, dateTime, number;
let sequence = 0;
let download, latest, lastError, statusKey;
const t = key => TLS_MESSAGES[lang][key];

function showStatus(key, error) {
	statusKey = key;
	lastError = error;
	status.textContent = lang === 'ja' && error ? error.message : key ? t(key) : '';
}

function applyLanguage(code) {
	lang = code;
	document.documentElement.lang = lang;
	document.title = t('title') + ' | DMARC4all';
	document.querySelector('meta[name="description"]').content = t('intro');
	for (const node of document.querySelectorAll('[data-tls]')) node.textContent = t(node.dataset.tls);
	for (const node of document.querySelectorAll('[data-tls-label]')) node.setAttribute('aria-label', t(node.dataset.tlsLabel));
	dateTime = new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'medium', timeZone: lang === 'ja' ? 'Asia/Tokyo' : 'UTC' });
	number = new Intl.NumberFormat(lang);
	if (latest) render(latest);
	showStatus(statusKey, lastError);
}

function element(tag, text, className) {
	const node = document.createElement(tag);
	if (text !== undefined) node.textContent = text;
	if (className) node.className = className;
	return node;
}

function field(list, key, value) {
	if (value) list.append(element('dt', key), element('dd', value));
}

function explain(group) {
	if (group.type === 'no-policy-found') return [t('noPolicy'), t('noHint')];
	if (group.type === 'tlsa') return [lang === 'ja' ? 'DANE（TLSA）' : 'DANE (TLSA)', t('tlsa')];
	if (group.type === 'sts') {
		const modes = new Map([['testing', 'testHint'], ['enforce', 'enforceHint'], ['none', 'noneHint']]);
		return ['MTA-STS', t(modes.get(group.mode) || 'unknown')];
	}
	return [t('other'), group.type];
}

function failures(errors) {
	const section = element('section', undefined, 'errors');
	const title = element('h4');
	const more = element('button', t('more'), 'btn-secondary');
	more.type = 'button';
	section.append(title, more);
	let index = 0;
	function appendBatch() {
		const end = Math.min(index + 20, errors.length);
		for (; index < end; index++) {
			const item = errors[index];
			const code = item['result-type'];
			const card = element('div', undefined, 'error');
			const list = element('dl', undefined, 'detail');
			card.append(element('p', Object.hasOwn(t('reasons'), code) ? t('reasons')[code] : code), list);
			field(list, t('fail'), number.format(item['failed-session-count']));
			field(list, t('reason'), code);
			field(list, t('rx') + ' · MX', item['receiving-mx-hostname']);
			field(list, t('rx') + ' · IP', item['receiving-ip']);
			field(list, t('tx') + ' · IP', item['sending-mta-ip']);
			field(list, t('code'), item['failure-reason-code']);
			section.insertBefore(card, more);
		}
		title.textContent = t('errors') + ' (' + number.format(index) + ' / ' + number.format(errors.length) + ')';
		more.hidden = index === errors.length;
	}
	more.addEventListener('click', appendBatch);
	appendBatch();
	return section;
}

function policyCard(group) {
	const card = element('article');
	card.dataset.policy = group.type;
	const [title, description] = explain(group);
	const counts = element('dl', undefined, 'counts');
	for (const [key, label] of [['success', t('ok')], ['failure', t('fail')]]) {
		const value = element('dd', number.format(group[key]), group[key] ? key : '');
		value.dataset[key] = group[key];
		const block = element('div');
		block.append(element('dt', label), value);
		counts.append(block);
	}
	card.append(element('h3', group.domain), counts, element('h4', title, group.type === 'no-policy-found' ? 'warn' : ''), element('p', description));
	if (group.errors.length) card.append(failures(group.errors));
	else if (group.failure) card.append(element('p', t('missing'), 'warn'));
	const detail = element('details');
	const list = element('dl', undefined, 'detail');
	field(list, t('type'), group.type);
	field(list, t('rx') + ' · MX', group.hosts.join('\n'));
	field(list, t('raw'), group.strings.join('\n'));
	detail.append(element('summary', t('details')), list);
	card.append(detail);
	return card;
}

function render(data) {
	latest = data;
	const info = element('dl', undefined, 'metadata');
	field(info, t('org'), data.organization);
	field(info, t('period') + ' (UTC)', data.start.toISOString() + '\n' + data.end.toISOString());
	field(info, lang === 'ja' ? 'レポート ID' : 'Report-ID', data.id);
	if (data.crc32) field(info, 'CRC32', data.crc32 + ' · ' + t('crc'));
	const context = element('details', undefined, 'context');
	context.append(element('summary', t('context')), info);
	const period = dateTime.format(data.start) + ' – ' + dateTime.format(data.end) + (lang === 'ja' ? '（日本時間）' : ' UTC');
	report.replaceChildren(element('p', period), context, element('p', t('limit')), ...data.groups.map(policyCard));
	download = new Blob([data.json], { type: 'application/json' });
	results.hidden = false;
}

function resetResult() {
	sequence++;
	download = latest = undefined;
	results.hidden = true;
	report.replaceChildren();
	showStatus('');
	status.dataset.state = 'idle';
	delete status.dataset.source;
}

function clearInput() {
	resetResult();
	for (const control of [file, quote, domain, day]) control.value = '';
}

async function run(source, load) {
	resetResult();
	const ticket = sequence;
	status.dataset.state = 'loading';
	showStatus('loading');
	try {
		const data = await load();
		if (ticket !== sequence) return;
		render(data);
		status.dataset.source = data.crc32 ? 'recovered' : source;
		status.dataset.state = 'ready';
		showStatus(source === 'sample' ? 'example' : data.crc32 ? 'restored' : data.gzip ? 'gzip' : 'json');
	} catch (error) {
		if (ticket !== sequence) return;
		resetResult();
		status.dataset.state = 'error';
		if (error instanceof ReportError) showStatus(error.code, error);
		else showStatus('bad');
	}
	status.focus({ preventScroll: true });
	status.scrollIntoView({ block: results.hidden ? 'nearest' : 'start' });
}

function loadFiles(files) {
	const selected = files[0];
	const count = files.length;
	file.value = '';
	run('file', () => {
		if (count !== 1) throw new ReportError('ファイルを 1 件ずつ選んでください。');
		return readReport(selected);
	});
}

for (const mode of ['file', 'quote']) {
	byId(mode + '-mode').addEventListener('click', () => {
		if (byId(mode + '-mode').getAttribute('aria-pressed') === 'true') return;
		clearInput();
		for (const name of ['file', 'quote']) {
			byId(name + '-mode').setAttribute('aria-pressed', String(name === mode));
			byId(name + '-pane').hidden = name !== mode;
		}
	});
}
file.addEventListener('change', () => { if (file.files.length) loadFiles(file.files); });
const drop = byId('drop');
drop.addEventListener('dragover', event => {
	event.preventDefault();
	drop.classList.add('active');
});
drop.addEventListener('dragleave', () => drop.classList.remove('active'));
drop.addEventListener('drop', event => {
	event.preventDefault();
	drop.classList.remove('active');
	loadFiles(event.dataTransfer.files);
});
quote.addEventListener('input', () => {
	resetResult();
	const metadata = quoteMetadata(quote.value.slice(0, 65536));
	domain.value = metadata.domain;
	day.value = metadata.day;
});
for (const control of [domain, day]) control.addEventListener('input', resetResult);
byId('recover').addEventListener('click', () => run('quote', () => readQuote(quote.value, { domain: domain.value, day: day.value })));
byId('clear').addEventListener('click', clearInput);
window.addEventListener('pagehide', clearInput);
byId('download').addEventListener('click', () => {
	if (!download) return;
	const url = URL.createObjectURL(download);
	const a = element('a');
	a.href = url;
	a.download = status.dataset.source === 'sample' ? 'tlsrpt-sample.json' : 'tlsrpt.json';
	a.click();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
});
byId('sample').addEventListener('click', () => run('sample', () => readBytes(new TextEncoder().encode(JSON.stringify({
	'organization-name': 'Example Mail',
	'report-id': 'sample.example.com',
	'date-range': { 'start-datetime': '2026-01-01T00:00:00Z', 'end-datetime': '2026-01-01T23:59:59Z' },
	policies: [{
		policy: { 'policy-type': 'sts', 'policy-domain': 'example.com', 'policy-string': ['version: STSv1', 'mode: testing', 'mx: mx.example.com', 'max_age: 86400'] },
		summary: { 'total-successful-session-count': 35, 'total-failure-session-count': 1 },
		'failure-details': [{ 'result-type': 'certificate-expired', 'receiving-mx-hostname': 'mx.example.com', 'failed-session-count': 1 }]
	}]
})))));
applyLanguage(currentLanguage().lang);
mountLanguageMenu(applyLanguage);
for (const control of document.querySelectorAll('[data-on-ready]')) control.disabled = false;
registerPwa();
