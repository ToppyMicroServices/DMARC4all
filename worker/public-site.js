import { canonicalPagePath, languageCode, pagePath, PUBLIC_PAGES } from '../src/language.js';
import mtaSts from './mta-sts.js';

const legacyPages = new Map(PUBLIC_PAGES.flatMap(page => [
	[pagePath(page), page],
	['/' + page + '.html', page],
]));
legacyPages.set('/index', 'index');

export default {
	fetch(request, env) {
		const url = new URL(request.url);
		if (url.pathname === '/api/mta-sts') return mtaSts.fetch(request, env);

		const page = legacyPages.get(url.pathname);
		const lang = languageCode(url.searchParams.get('lang'));
		if (page && lang && (request.method === 'GET' || request.method === 'HEAD')) {
			url.pathname = canonicalPagePath(page, lang);
			url.searchParams.delete('lang');
			return Response.redirect(url.href, 301);
		}
		return env.ASSETS.fetch(request);
	}
};
