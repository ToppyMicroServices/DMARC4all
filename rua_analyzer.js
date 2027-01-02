import { Gunzip, unzipSync } from './vendor/fflate.browser.js?v=23';
import { assessEnforcementReadiness, formatReadinessRate, isReadinessApplicable, readinessEvidenceFromDiagnosis } from './src/authentication-core.js?v=24';
import { downloadJson } from './src/local-export.js?v=23';
import { registerPwa } from './src/pwa.js?v=23';
import { RUA_ANALYZER_MESSAGES } from './src/rua-analyzer-i18n.js?v=24';
import { createToolI18n } from './src/tool-i18n.js?v=24';
import {
	MAX_RUA_FILES,
	MAX_RUA_TOTAL_INPUT_BYTES,
	assertRuaPolicyDomain,
	parseRuaInputs,
	summarizeRuaReports
} from './src/rua-analysis.js?v=23';

const form = document.getElementById('rua-analysis-form');
const filesInput = document.getElementById('rua-analysis-files');
const fileName = document.getElementById('rua-analysis-file-name');
const diagnosisInput = document.getElementById('rua-diagnosis-file');
const diagnosisFileName = document.getElementById('rua-diagnosis-file-name');
const result = document.getElementById('rua-analysis-result');
const exportButton = document.getElementById('rua-analysis-export');
const submitButton = document.getElementById('rua-analysis-submit');
const t = createToolI18n(RUA_ANALYZER_MESSAGES);
let analysis = null;
let lastError = null;
let submitting = null;
let inputVersion = 0;

registerPwa();

function initializeLocalizedPage() {
	document.title = t('page.documentTitle');
	const description = document.querySelector('meta[name="description"]');
	if (description) description.setAttribute('content', t('page.description'));
	updateFileNames();
	if (submitting) submitButton.textContent = t('page.analyzing');
	if (analysis) renderAnalysis();
	else if (lastError) renderError(lastError);
	else renderPending();
}

initializeLocalizedPage();
t.onLanguageChange(initializeLocalizedPage);

function element(name, text = '', className = '') {
	const node = document.createElement(name);
	if (className) node.className = className;
	if (text) node.textContent = text;
	return node;
}

function row(parent, cells, header = false) {
	const item = element('tr');
	for (const value of cells) {
		const cell = element(header ? 'th' : 'td', value);
		if (header) cell.scope = 'col';
		item.append(cell);
	}
	parent.append(item);
}

function percentage(part, total) {
	return formatReadinessRate(total ? part / total : 0, 1);
}

function translatedValue(prefix, value) {
	const token = String(value || 'unknown');
	const key = `${prefix}.${token}`;
	const translated = t(key);
	return translated === key ? token : translated;
}

function translatedFailureReason(reason) {
	const value = String(reason || 'authentication-result-unavailable');
	if (value.startsWith('override:')) return t('failure.override', { type: value.slice('override:'.length) || 'other' });
	return translatedValue('failure', value);
}

function failureRows(contributors) {
	return contributors.map((item) => ({
		value: [item.sourceIp, item.fromDomain, item.reasons.map(translatedFailureReason).join(', ')].filter(Boolean).join(' | '),
		count: item.count
	}));
}

function translatedRows(items, prefix) {
	return items.map((item) => ({ ...item, value: translatedValue(prefix, item.value) }));
}

function invalidateExport() {
	analysis = null;
	lastError = null;
	if (exportButton) exportButton.disabled = true;
}

function updateFileNames() {
	const files = Array.from(filesInput.files);
	fileName.textContent = files.length ? files.map(file => file.name).join(', ') : t('page.noFiles');
	diagnosisFileName.textContent = diagnosisInput.files[0]?.name || t('page.noDiagnosis');
}

function renderPending() {
	const message = submitting?.version === inputVersion ? 'page.analyzing'
		: filesInput.files.length ? 'page.pending' : 'page.waiting';
	result.replaceChildren(element('p', t(message), 'muted'));
}

function renderTable(title, headings, items) {
	const section = element('section', '', 'rua-analysis-section');
	section.append(element('h2', title));
	if (!items.length) {
		section.append(element('p', t('common.noRecords'), 'muted'));
		return section;
	}
	const displayedItems = items.slice(0, 20);
	if (displayedItems.length < items.length) {
		const note = element('p', t('tables.rowsShown', { shown: displayedItems.length, total: items.length }), 'tiny muted');
		note.setAttribute('role', 'note');
		section.append(note);
	}
	const table = element('table', '', 'rua-analysis-table');
	const caption = element('caption', title, 'visually-hidden');
	table.append(caption);
	const thead = element('thead');
	row(thead, headings, true);
	table.append(thead);
	const tbody = element('tbody');
	for (const item of displayedItems) row(tbody, [item.value, String(item.count)]);
	table.append(tbody);
	section.append(table);
	return section;
}

function renderReadiness({ diagnosis, data, inventoryConfirmed }) {
	const section = element('section', '', 'rua-analysis-section');
	section.append(element('h2', t('readiness.title')));
	if (!diagnosis) {
		section.append(element('p', t('readiness.addDiagnosis'), 'muted'));
		return section;
	}
	if (!isReadinessApplicable(diagnosis)) {
		section.append(element('p', t('readiness.notApplicable'), 'muted'));
		return section;
	}
	const label = element('label', '', 'flex-label');
	const checkbox = element('input', '', 'w-auto');
	checkbox.type = 'checkbox';
	checkbox.id = 'rua-inventory-confirmed';
	checkbox.autocomplete = 'off';
	checkbox.checked = inventoryConfirmed;
	label.append(checkbox, element('span', t('readiness.inventory', { domain: data.domain })));
	const decision = element('div');
	section.append(label, decision);
	checkbox.addEventListener('change', () => {
		analysis.inventoryConfirmed = checkbox.checked;
		renderDecision(decision, diagnosis, data.summary, checkbox.checked);
	});
	renderDecision(decision, diagnosis, data.summary, inventoryConfirmed);
	return section;
}

function renderDecision(section, diagnosis, summary, inventoryConfirmed) {
	const assessment = assessEnforcementReadiness({
		...readinessEvidenceFromDiagnosis(diagnosis, summary, { inventoryConfirmed }),
		sourceLinks: {
			dmarc: ['diagnosis.observations.dmarc'],
			spf: ['diagnosis.observations.spf'],
			dkim: ['diagnosis.observations.dkim'],
			dns: ['diagnosis.evidence.dnsRecords'],
			rua: ['rua.summary']
		}
	});
	const { thresholds, observationDays, totalMessages } = assessment.evidence;
	section.replaceChildren();
	appendReadinessRow(section, t('readiness.decision'), translatedValue('decision', assessment.decision));
	appendReadinessRow(section, t('readiness.window'), t('readiness.observed', { days: observationDays, count: totalMessages }));
	const rate = (label, observed, op, target) =>
		`${t(label)} ${percentage(observed, totalMessages)} (${op} ${Number((target * 100).toFixed(2))}%)`;
	const explanations = {
		RUA_VOLUME_INSUFFICIENT: t('readiness.volume', { count: totalMessages, min: thresholds.minimumMessages }),
		RUA_WINDOW_INSUFFICIENT: t('readiness.period', { days: observationDays, min: thresholds.minimumObservationDays }),
		SUBDOMAIN_COVERAGE_UNKNOWN: t('readiness.checkInventory'),
		RUA_ALIGNMENT_BELOW_TARGET: rate('metrics.aligned', summary.alignedMessages, '≥', thresholds.minimumAlignedRate),
		RUA_UNALIGNED_RATE_HIGH: rate('metrics.unaligned', summary.unalignedMessages, '≤', 1 - thresholds.minimumAlignedRate),
		RUA_UNKNOWN_RATE_HIGH: rate('metrics.unknown', summary.unknownMessages, '≤', thresholds.maximumUnknownRate),
		SPF_ONLY_DEPENDENCY_HIGH: rate('readiness.spfOnly', summary.spfOnlyMessages, '≤', thresholds.maximumSpfOnlyRate)
	};
	const actionable = assessment.reasons.filter((reason) => reason.category !== 'warning');
	for (const [title, reasons] of [['readiness.blockers', actionable], ['readiness.warnings', assessment.decisionWarnings]]) {
		if (!reasons.length) continue;
		section.append(element('h3', t(title)));
		const list = element('ul', '', 'list');
		for (const reason of reasons) {
			const item = element('li');
			item.append(element('strong', explanations[reason.code] || t('readiness.condition')));
			item.append(element('div', `${reason.code} · ${t('common.evidence')} ${reason.evidence.join(', ')}`, 'tiny muted'));
			list.append(item);
		}
		section.append(list);
	}
}

function appendReadinessRow(parent, label, value) {
	const line = element('p');
	line.append(element('strong', `${label}: `));
	line.append(document.createTextNode(String(value)));
	parent.append(line);
}

function prepareAnalysis(reports, diagnosis) {
	const summary = summarizeRuaReports(reports);
	const expectedPolicyDomain = diagnosis?.authentication?.source?.domain || diagnosis?.domain;
	if (diagnosis && !expectedPolicyDomain) throw localizedError('error.invalidDiagnosis');
	const reportDomains = [...new Set(reports.map((item) => item.report && item.report.policy && item.report.policy.domain).filter(Boolean))];
	if (expectedPolicyDomain || reportDomains.length) assertRuaPolicyDomain(reports, expectedPolicyDomain || reportDomains[0]);
	const data = {
		format: 'dmarc4all-rua-analysis',
		schemaVersion: '1.0.0',
		domain: expectedPolicyDomain || reportDomains[0] || '',
		reports,
		summary
	};
	// Keep the operator's confirmation local to this result and out of the graph export.
	return { data, diagnosis, inventoryConfirmed: false };
}

function renderAnalysis() {
	const { reports, summary } = analysis.data;
	if (exportButton) exportButton.disabled = false;
	result.replaceChildren();
	const metrics = element('section', '', 'rua-analysis-metrics');
	for (const [label, value] of [
		[t('metrics.total'), summary.totalMessages],
		[t('metrics.aligned'), `${percentage(summary.alignedMessages, summary.totalMessages)} (${summary.alignedMessages})`],
		[t('metrics.unaligned'), `${percentage(summary.unalignedMessages, summary.totalMessages)} (${summary.unalignedMessages})`],
		[t('metrics.unknown'), `${percentage(summary.unknownMessages, summary.totalMessages)} (${summary.unknownMessages})`],
		[t('metrics.reports'), reports.length]
	]) {
		const metric = element('div', '', 'rua-analysis-metric');
		metric.append(element('span', label));
		metric.append(element('strong', String(value)));
		metrics.append(metric);
	}
	result.append(metrics);
	result.append(renderReadiness(analysis));
	result.append(renderTable(t('tables.topSources'), [t('tables.sourceIp'), t('common.messages')], summary.bySourceIp));
	result.append(renderTable(t('tables.contributors'), [t('tables.sourceCause'), t('common.messages')], failureRows(summary.failureContributors)));
	result.append(renderTable(t('tables.disposition'), [t('tables.dispositionValue'), t('common.messages')], translatedRows(summary.byDisposition, 'value')));
	result.append(renderTable(t('tables.alignment'), [t('tables.alignmentValue'), t('common.messages')], translatedRows(summary.byAlignment, 'value')));
	result.append(renderTable(t('tables.reporters'), [t('tables.reporter'), t('common.messages')], summary.byReporter));
	result.append(renderTable(t('tables.fromDomains'), [t('tables.fromDomain'), t('common.messages')], summary.byFromDomain));
	result.append(renderTable(t('tables.dkimDomains'), [t('tables.dkimDomain'), t('common.messages')], summary.byDkimDomain));
	result.append(renderTable(t('tables.spfDomains'), [t('tables.spfDomain'), t('common.messages')], summary.bySpfDomain));
	result.append(renderTable(t('tables.reportDates'), [t('tables.date'), t('common.messages')], summary.byDate));
}

function errorMessageKey(error) {
	if (error && error.i18nKey) return error.i18nKey;
	const message = String(error && error.message || error || '');
	if (/policy domain/i.test(message)) return 'error.domainMismatch';
	if (/DTD|entity declarations|unsafe entry path/i.test(message)) return 'error.unsafe';
	if (/parser dependenc|Gzip dependency|ZIP dependency/i.test(message)) return 'error.parser';
	if (/exceeds|limit|too many|file count|record count|safe integer|compression ratio/i.test(message)) return 'error.limits';
	if (/Malformed|missing the feedback|Unsupported RFC|ambiguous|Invalid |precedes|no XML report|invalid .*data|unexpected EOF|UTF-8/i.test(message)) return 'error.malformed';
	return 'error.unexpected';
}

function renderError(error) {
	invalidateExport();
	lastError = error;
	result.replaceChildren();
	const panel = element('section', '', 'rua-analysis-error');
	panel.append(element('h2', t('error.title')));
	panel.append(element('p', t(errorMessageKey(error), error && error.i18nVariables)));
	result.append(panel);
}

function localizedError(key, variables = {}) {
	const error = new TypeError(t(key, variables));
	error.i18nKey = key;
	error.i18nVariables = variables;
	return error;
}

async function selectedInputs() {
	const files = [...(filesInput.files || [])];
	if (!files.length) throw localizedError('error.selectOne');
	if (files.length > MAX_RUA_FILES) throw localizedError('error.selectLimit', { count: MAX_RUA_FILES });
	const totalSize = files.reduce((total, file) => total + file.size, 0);
	if (totalSize > MAX_RUA_TOTAL_INPUT_BYTES) throw localizedError('error.inputLimit');
	return Promise.all(files.map(async (file) => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })));
}

async function selectedDiagnosis() {
	const [file] = diagnosisInput && diagnosisInput.files || [];
	if (!file) return null;
	if (file.size > 2 * 1024 * 1024) throw localizedError('error.diagnosisLimit');
	const diagnosis = JSON.parse(await file.text());
	if (!diagnosis || diagnosis.format !== 'dmarc4all-diagnosis' || !diagnosis.observations) {
		throw localizedError('error.invalidDiagnosis');
	}
	return diagnosis;
}

for (const input of [filesInput, diagnosisInput]) {
	input.addEventListener('change', () => {
		inputVersion += 1;
		invalidateExport();
		updateFileNames();
		renderPending();
	});
}

if (form) {
	form.addEventListener('submit', async (event) => {
		event.preventDefault();
		if (submitting) return;
		const submittedVersion = inputVersion;
		invalidateExport();
		submitting = { version: submittedVersion };
		renderPending();
		form.setAttribute('aria-busy', 'true');
		result.setAttribute('aria-busy', 'true');
		if (submitButton) {
			submitButton.disabled = true;
			submitButton.textContent = t('page.analyzing');
		}
		try {
			if (!globalThis.fxp || !globalThis.fxp.XMLParser || !globalThis.fxp.XMLValidator) throw localizedError('error.parser');
			const [inputs, diagnosis] = await Promise.all([selectedInputs(), selectedDiagnosis()]);
			if (submittedVersion !== inputVersion) return;
			const reports = parseRuaInputs(inputs, {
				XMLParser: globalThis.fxp.XMLParser,
				XMLValidator: globalThis.fxp.XMLValidator,
				Gunzip,
				unzipSync
			});
			analysis = prepareAnalysis(reports, diagnosis);
			renderAnalysis();
		} catch (error) {
			if (submittedVersion === inputVersion) renderError(error);
		} finally {
			submitting = null;
			form.removeAttribute('aria-busy');
			result.removeAttribute('aria-busy');
			if (submitButton) {
				submitButton.disabled = false;
				submitButton.textContent = t('page.analyze');
			}
		}
	});
}

if (exportButton) {
	exportButton.addEventListener('click', () => {
		if (!analysis) return;
		downloadJson(`dmarc4all-rua-${analysis.data.domain || 'reports'}.json`, analysis.data);
	});
}
