// Synthetic RUA inputs for examples/diagnosis-result.example.json.
function report(id, days, aligned, unknown = 0) {
	const begin = Date.UTC(2026, 6, 1) / 1000;
	const end = begin + days * 86400 - 1;
	const record = (count, dkim) => `<record>
		<row>
			<source_ip>192.0.2.10</source_ip><count>${count}</count>
			<policy_evaluated><disposition>none</disposition>${dkim}<spf>fail</spf></policy_evaluated>
		</row>
		<identifiers><header_from>example.com</header_from></identifiers>
	</record>`;
	// The second record omits the DKIM evaluation to model incomplete receiver evidence.
	return `<feedback xmlns="urn:ietf:params:xml:ns:dmarc-2.0">
		<version>1.0</version>
		<report_metadata>
			<org_name>Example Receiver</org_name><email>dmarc@example.net</email><report_id>${id}</report_id>
			<date_range><begin>${begin}</begin><end>${end}</end></date_range>
		</report_metadata>
		<policy_published><domain>example.com</domain><p>none</p></policy_published>
		${record(aligned, '<dkim>pass</dkim>')}
		${unknown ? record(unknown, '') : ''}
	</feedback>`;
}

export const allAlignedXml = report('complete', 7, 100);
export const partialUnknownXml = report('partial', 7, 96, 4);
export const nearThresholdXml = report('near-threshold', 7, 9799, 201);
export const insufficientXml = report('single-day', 1, 20);
