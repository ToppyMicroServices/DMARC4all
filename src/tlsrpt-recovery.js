// Only compare a known serialization with surviving evidence. No remote lookup.
import { gzip } from '../vendor/pako_deflate.min.js?v=23';
import { readBytes, ReportError } from './tlsrpt-analysis.js?v=23';

const legacy = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';
const unsupported = '残っている文字列と CRC32 を照合できません。元のメールから .json.gz を保存して「添付ファイル」で開いてください。';

function asBytes(value) {
	const bytes = [];
	for (const char of value) {
		let code = char.charCodeAt(0);
		if (code > 255) {
			const index = legacy.indexOf(char);
			if (index === -1) throw new ReportError(unsupported, 'mismatch');
			code = index + 128;
		}
		bytes.push(code);
	}
	return Uint8Array.from(bytes);
}

// Mail clients may replace controls with spaces and reflow whitespace.
function visible(bytes) {
	return bytes.filter(byte => byte > 32 && ![127, 129, 141, 143, 144, 157, 160].includes(byte));
}

const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
	let n = index;
	for (let bit = 0; bit < 8; bit++) n = (n >>> 1) ^ ((n & 1) ? 0xedb88320 : 0);
	return n;
});

function updateCrc(crc, ascii) {
	for (let i = 0; i < ascii.length; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ ascii.charCodeAt(i)) & 255];
	return crc;
}

function googleSummary(domain, day) {
	const start = day + 'T00:00:00Z';
	return JSON.stringify({
		'organization-name': 'Google Inc.',
		'date-range': { 'start-datetime': start, 'end-datetime': day + 'T23:59:59Z' },
		'contact-info': 'smtp-tls-reporting@google.com',
		'report-id': start + '_' + domain,
		policies: [{
			policy: { 'policy-type': 'no-policy-found', 'policy-domain': domain },
			summary: { 'total-successful-session-count': 0, 'total-failure-session-count': 0 }
		}]
	});
}

function reconstruct(bytes, domain, day) {
	const observed = visible(bytes);
	if (observed[0] !== 0x8b || observed.length < 100 || observed.length > 1024) throw new ReportError(unsupported, 'mismatch');
	const template = googleSummary(domain, day);
	const split = template.indexOf('0,"total-failure-session-count"');
	const prefix = template.slice(0, split);
	const suffix = template.slice(split + 1);
	const seed = updateCrc(-1, prefix);
	const view = new DataView(observed.buffer, observed.byteOffset, observed.length);
	// For this template only the low byte of ISIZE can be visible after CRC32.
	const last = view.getUint32(observed.length - 4, true);
	const penultimate = view.getUint32(observed.length - 5, true);
	let match;
	for (let count = 0; count < 100000; count++) {
		const digits = String(count);
		const crc = ~updateCrc(updateCrc(seed, digits), suffix) >>> 0;
		if (crc !== last && crc !== penultimate) continue;
		const compressed = gzip(new TextEncoder().encode(prefix + digits + suffix));
		if (visible(compressed.slice(-8, -4)).length !== 4) continue;
		const comparison = visible(compressed);
		if (comparison.length !== observed.length || !comparison.every((byte, i) => byte === observed[i])) continue;
		if (match) throw new ReportError(unsupported, 'mismatch');
		match = { compressed, crc32: crc.toString(16).padStart(8, '0').toUpperCase() };
	}
	if (!match) throw new ReportError(unsupported, 'mismatch');
	return match;
}

export function quoteMetadata(text) {
	const domain = text.match(/Report Domain:\s*([a-z0-9.-]+)/i)?.[1]?.toLowerCase() || '';
	const date = text.match(/Report-ID:\s*<?(\d{4})[.-](\d\d)[.-](\d\d)T/i);
	return { domain, day: date ? date.slice(1).join('-') : '' };
}

export async function readQuote(input, { domain = '', day = '' } = {}) {
	if (input.length > 65536) throw new ReportError('貼り付けは 65,536 文字までです。大きいレポートは添付ファイルで開いてください。', 'size');
	const text = input.replace(/\r\n?/g, '\n').replace(/^(?:> ?)+/gm, '').trim();
	if (!text) throw new ReportError('引用された文字化け部分を貼り付けてください。', 'mismatch');
	if (text.startsWith('{')) return readBytes(new TextEncoder().encode(text));
	const encoded = text.match(/^H4sI[A-Za-z0-9+/=]*(?:\n[A-Za-z0-9+/=]+)*/m);
	if (encoded) {
		let binary;
		try {
			binary = atob(encoded[0]);
		} catch {
			throw new ReportError('Base64 の文字列が不完全です。添付部分の全行をコピーし直してください。', 'mismatch');
		}
		return readBytes(asBytes(binary));
	}
	const marker = text.search(/[‹\x8b]/);
	if (marker < 0) throw new ReportError('gzip の先頭が見つかりません。件名に加えて、本文の文字化け部分も貼り付けてください。', 'mismatch');
	const metadata = quoteMetadata(text);
	domain = domain.trim().toLowerCase() || metadata.domain;
	day = day || metadata.day;
	if (domain.length > 253 || !domain.split('.').every(part => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part))
		|| !/^\d{4}-\d\d-\d\d$/.test(day) || !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day) {
		throw new ReportError('件名の Report Domain と Report-ID の日付（UTC）を入力してください。', 'badDate');
	}
	const { compressed, crc32 } = reconstruct(asBytes(text.slice(marker)), domain, day);
	// Decode again via the standard gzip reader, which validates CRC32 and ISIZE.
	const report = await readBytes(compressed);
	return { ...report, crc32 };
}
