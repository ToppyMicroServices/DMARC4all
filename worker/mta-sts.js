// Only the public STS policy is read. The endpoint never relays arbitrary responses.
import { parseStsPolicy, publicPolicyDomain } from '../src/transport.js';

const maxBytes = 65536;
const endpoint = '/api/mta-sts';

function json(data, status = 200) {
	return Response.json(data, { status, headers: {
		'Cache-Control': 'private, no-store',
		'X-Content-Type-Options': 'nosniff',
		'Cross-Origin-Resource-Policy': 'same-origin',
		'X-Robots-Tag': 'noindex'
	} });
}

async function readLimited(message, limit) {
	if (!message.body || Number(message.headers.get('content-length')) > limit) {
		await message.body?.cancel();
		return null;
	}
	const reader = message.body.getReader();
	const bytes = new Uint8Array(limit);
	let size = 0;
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			if (size + value.byteLength > limit) {
				await reader.cancel();
				return null;
			}
			bytes.set(value, size);
			size += value.byteLength;
		}
	} finally {
		reader.releaseLock();
	}
	return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size));
}

export async function readPublicPolicy(domain, requestPolicy = fetch) {
	if (!publicPolicyDomain(domain)) return json({ error: 'domain' }, 400);
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 6000);
	try {
		const response = await requestPolicy('https://mta-sts.' + domain + '/.well-known/mta-sts.txt', {
			headers: { Accept: 'text/plain' }, method: 'GET', redirect: 'manual',
			cache: 'no-store', signal: controller.signal
		});
		const status = response.status;
		const plain = /^text\/plain(?:\s*;|$)/i.test(response.headers.get('content-type') || '');
		if (status !== 200 || !plain) {
			await response.body?.cancel();
			return json({ domain, status, policy: null });
		}
		const text = await readLimited(response, maxBytes);
		if (text === null) return json({ error: 'limit' }, 502);
		// Return only the recognized fields. Discard extensions, response headers and unparsed content.
		return json({ domain, status, policy: parseStsPolicy(text) });
	} catch {
		return json({ error: 'unconfirmed' }, 502);
	} finally {
		clearTimeout(timer);
	}
}

export default {
	async fetch(request, env) {
		const url = new URL(request.url);
		if (url.pathname !== endpoint || url.search) return new Response('Not found', { status: 404 });
		if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
		if (request.headers.get('origin') !== url.origin
			|| ![null, 'same-origin'].includes(request.headers.get('sec-fetch-site'))) return json({ error: 'origin' }, 403);
		if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || '')) return json({ error: 'type' }, 415);
		let payload;
		try {
			payload = JSON.parse(await readLimited(request, 512));
		} catch {
			return json({ error: 'input' }, 400);
		}
		if (!publicPolicyDomain(payload?.domain) || Object.keys(payload).length !== 1) return json({ error: 'domain' }, 400);
		const key = 'dmarc4all-sts:' + (request.headers.get('CF-Connecting-IP') || 'local');
		const { success } = await env.STS_LIMIT.limit({ key });
		if (!success) return json({ error: 'busy' }, 429);
		return readPublicPolicy(payload.domain);
	}
};
