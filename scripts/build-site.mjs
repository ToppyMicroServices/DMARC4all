import { buildLocalized } from './build-localized.mjs';
import { copyFileSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const publicDirs = new Set(['assets', 'docs', 'examples', 'i18n', 'schemas', 'src', 'vendor']);
const rootFiles = new Set([
	'LICENSE', 'NOTICE', 'README.md', 'CONTRIBUTING.md', 'CODE_OF_CONDUCT.md', 'SECURITY.md',
	'llms.txt', 'llms-full.txt', 'robots.txt', 'toppy_dns_email_auth_service_spec.txt', 'sitemap.xml',
	'app.js', 'authentication_graph.js', 'document_i18n.js', 'header_analyzer.js',
	'rua_analyzer.js', 'rua_config.js', 'rua_i18n.js', 'site.js', 'sw.js', 'tr_en_strings.json'
]);

export function copyPublicFiles(output, relative = '') {
	for (const entry of readdirSync(join(root, relative), { withFileTypes: true })) {
		const name = entry.name;
		if (name.startsWith('.')) continue;
		const path = join(relative, name);
		if (entry.isDirectory()) {
			if (relative || publicDirs.has(name)) copyPublicFiles(output, path);
			continue;
		}
		if (!entry.isFile()) continue; // Never follow symlinks.
		const publish = relative
			? /\.(?:css|html|ico|js|json|LICENSE|md|png|svg|txt|webmanifest|woff2|xml)$/.test(name)
			: rootFiles.has(name) || /\.(?:css|html|ico|png|svg|webmanifest)$/.test(name);
		if (!publish) continue;
		const target = join(output, path);
		mkdirSync(dirname(target), { recursive: true });
		copyFileSync(join(root, path), target);
	}
	if (!relative) buildLocalized(output, root);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const output = join(root, 'dist');
	rmSync(output, { recursive: true, force: true });
	copyPublicFiles(output);
}
