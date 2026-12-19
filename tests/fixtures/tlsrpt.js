import { gzip } from 'pako';

export function example(count = 42, domain = 'example.com') {
	return {
		'organization-name': 'Google Inc.',
		'date-range': { 'start-datetime': '2026-01-02T00:00:00Z', 'end-datetime': '2026-01-02T23:59:59Z' },
		'contact-info': 'smtp-tls-reporting@google.com',
		'report-id': '2026-01-02T00:00:00Z_' + domain,
		policies: [{
			policy: { 'policy-type': 'no-policy-found', 'policy-domain': domain },
			summary: { 'total-successful-session-count': count, 'total-failure-session-count': 0 }
		}]
	};
}

export function quoted(count = 42, domain = 'example.com') {
	const json = JSON.stringify(example(count, domain));
	const gz = gzip(new TextEncoder().encode(json));
	const rendered = new TextDecoder('windows-1252').decode(gz)
		.replace(/[\x00-\x1f\x7f\u0081\u008d\u008f\u0090\u009d\u00a0]/g, ' ');
	const text = 'Report Domain: ' + domain + ' Submitter: google.com Report-ID: <2026.01.02T00.00.00Z+sample@google.com>\r\n'
		+ '> application/tlsrpt+gzip\r\n> ------------\r\n> ' + rendered;
	return { text, json, gz, rendered };
}
