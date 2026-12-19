import { readReport, readBytes, ReportError } from './tlsrpt-analysis.js?v=21';
import { readQuote, quoteMetadata } from './tlsrpt-recovery.js?v=21';
import { registerPwa } from './pwa.js?v=21';

const byId = id => document.getElementById(id);
const file = byId('report-file');
const quote = byId('quote');
const domain = byId('report-domain');
const day = byId('report-day');
const status = byId('status');
const results = byId('results');
const report = byId('report');
const japan = new Intl.DateTimeFormat('ja-JP', { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'Asia/Tokyo' });
const number = new Intl.NumberFormat('ja-JP');
let sequence = 0;
let download;
const reasons = new Map([
	['starttls-not-supported', '受信サーバーが STARTTLS に対応していません。'],
	['certificate-host-mismatch', '証明書の名前と接続先のホスト名が一致しません。'],
	['certificate-expired', '証明書の有効期限が切れています。'],
	['certificate-not-trusted', '証明書の信頼性を確認できません。'],
	['validation-failure', 'TLS の検証に失敗しました。'],
	['tlsa-invalid', 'TLSA レコードを検証できません。'],
	['dnssec-invalid', 'DNSSEC の検証に失敗しました。'],
	['dane-required', '必要な DANE の検証を完了できません。'],
	['sts-policy-fetch-error', 'MTA-STS のポリシーを取得できません。'],
	['sts-policy-invalid', 'MTA-STS のポリシーが無効です。'],
	['sts-webpki-invalid', 'MTA-STS 配信先の HTTPS 証明書を検証できません。']
]);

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
	if (group.type === 'no-policy-found') {
		return ['ポリシーを検出できず', '送信側は対象のポリシーを見つけられませんでした。暗号化されずに届いたという意味ではありません。現在の設定は別途ご確認ください。'];
	}
	if (group.type === 'tlsa') return ['DANE（TLSA）', '送信側が報告した TLSA レコードに基づく接続の集計です。'];
	if (group.type === 'sts') {
		const modes = {
			testing: 'testing（テスト中）。ポリシーに合わない接続も配送される場合があります。',
			enforce: 'enforce（強制）。対応する送信側はポリシーを満たす接続でのみ配送します。',
			none: 'none（適用なし）。MTA-STS による制限はありません。'
		};
		return ['MTA-STS', modes[group.mode] || 'この報告から適用モードは特定できません。'];
	}
	return ['その他のポリシー', '未対応の種類です。元のポリシーと集計値を表示します。'];
}

function failures(errors) {
	const section = element('section', undefined, 'errors');
	const title = element('h4');
	const more = element('button', '次の 20 件を表示', 'btn-secondary');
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
			card.append(element('p', reasons.get(code) || '報告元のエラーコードを確認してください。'), list);
			field(list, '失敗件数', number.format(item['failed-session-count']));
			field(list, 'エラー種別', code);
			field(list, '受信 MX', item['receiving-mx-hostname']);
			field(list, '受信 IP', item['receiving-ip']);
			field(list, '送信 IP', item['sending-mta-ip']);
			field(list, '補足コード', item['failure-reason-code']);
			section.insertBefore(card, more);
		}
		title.textContent = '失敗の内訳（' + index + ' / ' + errors.length + ' 項目）';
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
	for (const [key, label] of [['success', '成功した接続'], ['failure', '失敗した接続']]) {
		const value = element('dd', number.format(group[key]), group[key] ? key : '');
		value.dataset[key] = group[key];
		const block = element('div');
		block.append(element('dt', label), value);
		counts.append(block);
	}
	card.append(element('h3', group.domain), counts, element('h4', title, group.type === 'no-policy-found' ? 'warn' : ''), element('p', description));
	if (group.errors.length) card.append(failures(group.errors));
	else if (group.failure) card.append(element('p', '失敗の内訳は報告されていません。', 'warn'));
	const detail = element('details');
	const list = element('dl', undefined, 'detail');
	field(list, 'ポリシー種別', group.type);
	field(list, '受信 MX', group.hosts.join('\n'));
	field(list, 'ポリシー原文', group.strings.join('\n'));
	detail.append(element('summary', 'ポリシーの詳細'), list);
	card.append(detail);
	return card;
}

function render(data) {
	const info = element('dl', undefined, 'metadata');
	field(info, '報告元', data.organization);
	field(info, '集計期間（日本時間）', japan.format(data.start) + ' 〜 ' + japan.format(data.end));
	field(info, '集計期間（UTC）', data.start.toISOString() + '\n' + data.end.toISOString());
	field(info, 'レポート ID', data.id);
	if (data.crc32) field(info, '復元時の CRC32', data.crc32 + '（一致）。送信者の本人確認には使えません。');
	const context = element('details', undefined, 'context');
	context.append(element('summary', '報告元・集計期間・レポート ID'), info);
	const period = japan.format(data.start) + ' 〜 ' + japan.format(data.end) + '（日本時間）';
	report.replaceChildren(element('p', period), context, element('p', '接続単位の集計です。個別のメールへの適用や到着は判定できません。'), ...data.groups.map(policyCard));
	download = new Blob([data.json], { type: 'application/json' });
	results.hidden = false;
}

function resetResult() {
	sequence++;
	download = undefined;
	results.hidden = true;
	report.replaceChildren();
	status.textContent = '';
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
	status.textContent = 'ブラウザ内で解析しています…';
	try {
		const data = await load();
		if (ticket !== sequence) return;
		render(data);
		status.dataset.source = data.crc32 ? 'recovered' : source;
		status.dataset.state = 'ready';
		status.textContent = source === 'sample' ? 'サンプルを表示中（架空のデータ）'
			: data.crc32 ? '引用文から復元しました。残存文字と CRC32 が一致しました。'
				: (data.gzip ? 'gzip を展開し、整合性を確認しました。' : 'JSON を読み込みました。');
	} catch (error) {
		if (ticket !== sequence) return;
		resetResult();
		status.dataset.state = 'error';
		status.textContent = error instanceof ReportError ? error.message : '読み込めませんでした。添付ファイルを保存し直してください。';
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
registerPwa();
