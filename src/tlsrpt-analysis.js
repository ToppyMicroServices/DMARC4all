// RFC 8460 aggregate reports. Keep file handling independent of the DOM.
const MiB = 1024 * 1024;
const maxInput = 5 * MiB;
const maxOutput = 10 * MiB;

export class ReportError extends Error {
	constructor(message, code = 'bad') {
		super(message);
		this.code = code;
	}
}

function requireValue(ok, message = 'TLS-RPT の形式を確認してください。必要な項目がないか、値が正しくありません。', code) {
	if (!ok) throw new ReportError(message, code);
}

function text(value, max = 1024) {
	requireValue(typeof value === 'string' && value.trim().length > 0 && value.length <= max);
	return value.trim();
}

function timestamp(value) {
	const raw = text(value, 64);
	const date = new Date(raw);
	const day = raw.slice(0, 10);
	const valid = /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/i.test(raw)
		&& Number.isFinite(date.getTime()) && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;
	requireValue(valid, '集計日時が正しくありません。タイムゾーンを含む日時が必要です。');
	return date;
}

function count(value) {
	requireValue(Number.isSafeInteger(value) && value >= 0, '接続件数が正しくありません。0 以上の整数が必要です。');
	return value;
}

function list(value) {
	if (value == null) return [];
	requireValue(Array.isArray(value) && value.length <= 100);
	return value.map(item => text(item, 4096));
}

export function analyzeReport(report) {
	const policies = report?.policies;
	requireValue(Array.isArray(policies) && policies.length > 0,
		'TLS-RPT の集計データが見つかりません。メールに添付された JSON または gzip を選んでください。');
	requireValue(policies.length <= 100, 'ポリシーの上限は 100 件です。', 'size');
	const start = timestamp(report['date-range']?.['start-datetime']);
	const end = timestamp(report['date-range']?.['end-datetime']);
	requireValue(start <= end, '集計期間の開始と終了が逆になっています。');
	let totalDetails = 0;
	const groups = policies.map(entry => {
		const policy = entry?.policy;
		const summary = entry?.summary;
		const type = text(policy?.['policy-type'], 64);
		const domain = text(policy['policy-domain'], 255);
		const success = count(summary?.['total-successful-session-count']);
		const failure = count(summary?.['total-failure-session-count']);
		const strings = list(policy['policy-string']);
		const hosts = list(policy['mx-host']);
		const mode = type === 'sts'
			? strings.join('\n').match(/^\s*mode\s*:\s*(enforce|testing|none)\s*$/im)?.[1].toLowerCase()
			: undefined;
		const errors = entry['failure-details'] ?? [];
		requireValue(Array.isArray(errors));
		totalDetails += errors.length;
		requireValue(totalDetails <= 10000, '失敗の詳細は合計 10,000 件まで表示できます。', 'size');
		for (const detail of errors) {
			text(detail?.['result-type'], 128);
			count(detail['failed-session-count']);
			for (const key of ['receiving-mx-hostname', 'receiving-ip', 'sending-mta-ip', 'failure-reason-code']) {
				if (detail[key] != null) requireValue(typeof detail[key] === 'string' && detail[key].length <= 2048);
			}
		}
		return { type, domain, success, failure, strings, hosts, mode, errors };
	});
	return {
		organization: report['organization-name'] ? text(report['organization-name']) : '記載なし',
		id: text(report['report-id']), start, end, groups
	};
}

// Bound each input chunk as well as the decompressed output, including when
// a browser returns all compressed bytes in a single File.stream() chunk.
async function decompress(bytes) {
	requireValue(typeof DecompressionStream === 'function',
		'このブラウザは gzip に対応していません。端末で展開して JSON を選んでください。');
	let offset = 0;
	const source = new ReadableStream({
		pull(controller) {
			if (offset >= bytes.length) return controller.close();
			controller.enqueue(bytes.subarray(offset, offset + 8192));
			offset += 8192;
		}
	});
	const reader = source.pipeThrough(new DecompressionStream('gzip')).getReader();
	const chunks = [];
	let size = 0;
	try {
		while (true) {
			const { value, done } = await reader.read();
			if (done) break;
			size += value.byteLength;
			if (size > maxOutput) {
				await reader.cancel();
				throw new ReportError('展開後の容量が 10 MiB を超えたため中止しました。', 'size');
			}
			chunks.push(value);
		}
	} catch (error) {
		if (error instanceof ReportError) throw error;
		throw new ReportError('gzip を展開できません。元のメールから添付ファイルを保存し直してください。');
	} finally {
		reader.releaseLock();
	}
	const output = new Uint8Array(size);
	let position = 0;
	for (const chunk of chunks) {
		output.set(chunk, position);
		position += chunk.byteLength;
	}
	return output;
}

export async function readReport(file) {
	requireValue(file.size > 0, '空のファイルです。元の添付ファイルを選んでください。');
	requireValue(file.size <= maxInput, '読み込めるファイルは 5 MiB までです。', 'size');
	return readBytes(new Uint8Array(await file.arrayBuffer()));
}

export async function readBytes(input) {
	requireValue(input.byteLength <= maxInput, '読み込めるデータは 5 MiB までです。', 'size');
	const gzip = input[0] === 0x1f && input[1] === 0x8b;
	const bytes = gzip ? await decompress(input) : input;
	let json;
	try {
		json = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
	} catch {
		throw new ReportError('UTF-8 の JSON を読み込めません。元の JSON または gzip を選んでください。');
	}
	requireValue(!json.trimStart().startsWith('<'), 'XML や HTML は対象外です。DMARC の XML は RUA 解析で開けます。', 'xml');
	let report;
	try {
		report = JSON.parse(json);
	} catch {
		throw new ReportError('JSON として読み込めません。メール本文のコピーではなく、元の添付ファイルを選んでください。');
	}
	return { ...analyzeReport(report), json, gzip };
}
