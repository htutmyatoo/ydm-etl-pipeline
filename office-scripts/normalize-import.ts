type Cell = string | number | boolean | null;
type Row = { [key: string]: Cell };
type Profile = { [key: string]: string };
interface ResultRow { row: number; source_id: string; first_name: string; last_name: string; dob: string; gender: number | null; education: number | null; occurred_on: string; incident_type: number | null; incident_status: number | null; incident_number: string; workstream: string; sector: string; location_text: string; summary: string; address_line1: string; address_line2: string; town: string; postcode: string; address_type: number | null; person_source_id: string; role: number | null; errors: string[]; }
function main(workbook: ExcelScript.Workbook, format: string, rawText: string, recordType: string, mappingJson: string, syntheticOnlyImport: boolean = true): string {
  let rows: Row[];
  if (format === 'xlsx') {
    const sheet = workbook.getWorksheet('Data');
    if (!sheet) throw new Error('Excel requires a worksheet named Data.');
    const range = sheet.getUsedRange(true);
    if (!range) throw new Error('Empty workbook.');
    if (range.getRowCount() > 101 || range.getColumnCount() > 40) throw new Error('MVP limit: 100 rows, 40 columns.');
    rows = tabular(range.getTexts());
  } else if (format === 'csv') {
    rows = tabular(parseCsv(rawText.replace(/^\uFEFF/, '')));
  } else if (format === 'json') {
    const input = JSON.parse(rawText.replace(/^\uFEFF/, '')) as Row[];
    if (!Array.isArray(input)) throw new Error('JSON must be an array of flat objects.');
    rows = input.map((r) => {
      if (!r || typeof r !== 'object' || Array.isArray(r)) throw new Error('Expected a flat object.');
      const clean: Row = {};
      Object.keys(r).forEach(k => {
        const v = r[k]; if (v !== null && !['string', 'number', 'boolean'].includes(typeof v)) throw new Error('Nested JSON unsupported.');
        const n = header(k); if (!n || Object.prototype.hasOwnProperty.call(clean, n)) throw new Error('Empty/duplicate column.');
        clean[n] = v;
      });
      return clean;
    });
  } else throw new Error('Unsupported file format.');
  if (recordType !== 'People' && recordType !== 'Incidents') throw new Error('Invalid record type.');
  if (!rows.length || rows.length > 100 || rows.some(r => Object.keys(r).length > 40)) throw new Error('MVP limit: 1–100 rows, 40 columns.');
  const p = JSON.parse(mappingJson) as Profile;
  const keys = ['source_id', 'first_name', 'last_name', 'dob', 'gender', 'education', 'occurred_on', 'incident_type', 'incident_status', 'incident_number', 'workstream', 'sector', 'location_text', 'summary', 'address_line1', 'address_line2', 'town', 'postcode', 'address_type', 'person_source_id', 'role'];
  const used = new Set<string>();
  Object.keys(p).forEach(k => {
    if (!keys.includes(k) || typeof p[k] !== 'string' || !header(p[k])) throw new Error('Invalid mapping profile.');
    const n = header(p[k]); if (used.has(n)) throw new Error('Source column mapped more than once.'); used.add(n);
  });
  const headers = Array.from(new Set(rows.flatMap(r => Object.keys(r))));
  const required = recordType === 'People' ? ['source_id', 'first_name', 'last_name', 'dob'] : ['source_id', 'occurred_on', 'incident_type', 'workstream', 'sector'];
  const missing = required.filter(k => !p[k] || !headers.includes(header(p[k])));
  if (missing.length) throw new Error('Missing required columns: ' + missing.join(', '));
  const unmapped = headers.filter(h => !used.has(h));
  const seen: { [key: string]: number } = {};
  const syntheticRejected = new Set<number>();
  const result: ResultRow[] = rows.map((r, i) => {
    const errors: string[] = [];
    const val = (key: string): string => {
      const x = p[key] ? r[header(p[key])] : null;
      const s = x === null || x === undefined ? '' : String(x).trim().replace(/\s+/g, ' ');
      return /^(n\/a|null)$/i.test(s) ? '' : s;
    };
    const bounded = (key: string, max: number): string => { const s = val(key); if (s.length > max) errors.push(key + ' too long'); return s; };
    const source_id = val('source_id');
    if (!/^[A-Za-z0-9_-]{1,60}$/.test(source_id)) errors.push('Invalid or missing source_id');
    const normId = source_id.toUpperCase(); seen[normId] = (seen[normId] || 0) + 1;
    const choice = (key: string, labels: { [key: string]: number }): number | null => {
      const s = val(key).toLowerCase(); if (!s) return null;
      if (!Object.prototype.hasOwnProperty.call(labels, s)) { errors.push('Unknown ' + key); return null; } return labels[s];
    };
    const row: ResultRow = { row: i + 1, source_id: normId, first_name: '', last_name: '', dob: '', gender: null, education: null, occurred_on: '', incident_type: null, incident_status: null, incident_number: '', workstream: '', sector: bounded('sector', 100), location_text: '', summary: '', address_line1: bounded('address_line1', 200), address_line2: bounded('address_line2', 200), town: bounded('town', 100), postcode: val('postcode').toUpperCase().replace(/\s/g, ''), address_type: null, person_source_id: '', role: null, errors };
    if (row.postcode) { if (!/^(?:GIR0AA|[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2})$/.test(row.postcode)) errors.push('Invalid UK postcode format'); else row.postcode = row.postcode.slice(0, -3) + ' ' + row.postcode.slice(-3); }
    if (row.address_line1) { if (!row.town || !row.postcode) errors.push('Town and postcode are required for a structured address'); }
    else if (row.address_line2 || row.town || row.postcode) errors.push('Incomplete structured address');
    if (recordType === 'People') {
      row.first_name = bounded('first_name', 100); row.last_name = bounded('last_name', 100);
      if (!row.first_name || !row.last_name) errors.push('First and last name required');
      row.dob = dateOnly(val('dob'));
      if (!row.dob || row.dob > new Date().toISOString().slice(0, 10)) errors.push('Invalid or future date of birth');
      row.gender = choice('gender', { 'male': 374200000, 'm': 374200000, 'female': 374200001, 'f': 374200001, 'non-binary': 374200002, 'not known': 374200003, 'prefer not to say': 374200004 });
      row.education = choice('education', { 'in education or training': 374200000, 'currently excluded': 374200001, 'neet': 374200002, 'home educated': 374200003, 'unknown': 374200004 });
      row.address_type = choice('address_type', { 'home': 374200000, 'associated': 374200001, 'school': 374200002, 'frequented': 374200003, 'relative': 977140001 });
      if (row.address_line1 && row.address_type === null) errors.push('Address type required when supplied');
    } else {
      row.occurred_on = incidentDate(val('occurred_on'));
      if (!row.occurred_on || Date.parse(row.occurred_on) > Date.now()) errors.push('Invalid or future incident timestamp');
      row.incident_type = choice('incident_type', { 'asb': 374200000, 'anti-social behaviour': 374200000, 'criminal damage': 374200001, 'assault': 374200002, 'robbery': 374200003, 'theft': 374200004, 'public order': 374200005, 'drugs': 374200006, 'weapons possession': 374200007, 'vehicle-related': 374200008, 'fire-setting': 374200009, 'other': 374200010 });
      if (row.incident_type === null) errors.push('Incident type required');
      row.incident_status = choice('incident_status', { 'open': 374200000, 'under investigation': 374200001, 'closed': 374200002, 'no further action': 374200003 });
      row.workstream = bounded('workstream', 5).toUpperCase(); if (!/^[A-Z0-9]{1,5}$/.test(row.workstream) || !row.sector) errors.push('Valid workstream and sector required by import policy');
      row.incident_number = val('incident_number').toUpperCase();
      if (!row.incident_number || row.incident_number.length > 20 || /[\u0000-\u001F\u007F]/.test(row.incident_number)) errors.push('A stable Incident Number (max 20 characters) is required');
      row.location_text = bounded('location_text', 300); row.summary = bounded('summary', 4000);
      if (!row.location_text && !row.summary && !row.address_line1) errors.push('Location, summary or structured address required');
      row.person_source_id = val('person_source_id').toUpperCase();
      if (row.person_source_id && !/^[A-Z0-9_-]{1,60}$/.test(row.person_source_id)) errors.push('Invalid linked person source ID');
      row.role = choice('role', { 'suspect': 374200000, 'victim': 374200001, 'witness': 374200002, 'involved': 374200003, 'reported by': 374200004 });
      // An involvement must resolve to an existing person in the batch agency.
      row.first_name = bounded('first_name', 100); row.last_name = bounded('last_name', 100);
      const dobText = val('dob');
      row.dob = dateOnly(dobText);
      if (row.person_source_id || row.first_name || row.last_name || dobText || row.role !== null) {
        if (!row.person_source_id || !row.first_name || !row.last_name || !row.dob || row.dob > new Date().toISOString().slice(0, 10) || row.role === null) errors.push('Involvement requires Person source ID, first name, last name, valid non-future DOB and role');
      }
    }
    if (syntheticOnlyImport !== false) {
      const violations = syntheticViolations(row, recordType);
      if (violations.length) {
        errors.push(...violations);
        syntheticRejected.add(row.row);
      }
    }
    return row;
  });
  result.forEach(r => {
    if (!r.source_id || seen[r.source_id] <= 1) return;

    if (recordType === 'People') {
      r.errors.push('Repeated source ID in file');
    } else {
      const peers = result.filter(
        p => p.source_id === r.source_id
      );

      if (!r.person_source_id || peers.filter(
        p => p.person_source_id === r.person_source_id
      ).length > 1) {
        r.errors.push('Repeated incident row or involvement');
      }
    }
  });

  // Do not copy nonconforming fixture data into the persisted validation preview.
  // Keep row numbers and safe error descriptions so the existing UI can report rejections.
  const previewRows = result.map(r => syntheticRejected.has(r.row) ? redactRejectedRow(r) : r);
  return JSON.stringify({
    version: 2,
    recordType,
    total: result.length,
    accepted: result.filter(r => !r.errors.length).length,
    rejected: result.filter(r => r.errors.length).length,
    unmapped_columns: unmapped,
    rows: previewRows
  });
}
function header(s: string): string { return s.trim().toLowerCase().replace(/[^a-z0-9]/g, ''); }
function tabular(data: string[][]): Row[] {
  if (data.length < 2) throw new Error('Header and at least one data row required.');
  const headers = data[0].map(header); if (headers.some(h => !h) || new Set(headers).size !== headers.length) throw new Error('Empty or duplicate headers.');
  return data.slice(1).filter(r => r.some(c => c.trim() !== '')).map(r => { if (r.length !== headers.length) throw new Error('Inconsistent column count.'); const o: Row = {}; headers.forEach((h, i) => o[h] = r[i]); return o; });
}
function parseCsv(text: string): string[][] {
  const out: string[][] = []; let row: string[] = [], field = '', quoted = false, closed = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]; if (quoted) { if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else { quoted = false; closed = true; } } else field += c; continue; }
    if (c === ',') { row.push(field); field = ''; closed = false; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(field); out.push(row); row = []; field = ''; closed = false; }
    else if (c === '"' && !field && !closed) quoted = true;
    else { if (closed || c === '"') throw new Error('Invalid CSV quote'); field += c; }
  }
  if (quoted) throw new Error('Unclosed CSV quote'); if (field || row.length || closed) { row.push(field); out.push(row); } return out;
}
function dateOnly(s: string): string {
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); let iso = s;
  if (!m) { m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s); if (!m) return ''; iso = m[3] + '-' + m[2] + '-' + m[1]; }
  const d = new Date(iso + 'T00:00:00Z'); return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : '';
}
function incidentDate(s: string): string {
  const m = /^(\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4})[ T](\d{2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:\d{2})$/.exec(s);
  if (!m) return ''; const day = dateOnly(m[1]); if (!day || +m[2] > 23 || +m[3] > 59 || +(m[4] || '0') > 59) return '';
  const d = new Date(day + 'T' + m[2] + ':' + m[3] + ':' + (m[4] || '00') + m[5]); return isNaN(d.getTime()) ? '' : d.toISOString();
}

// Fixture safeguards are not a detector of real personal data. Keep these rules
// identical in Normalize Import and Plan Import; standard validation still applies.
function syntheticViolations(row: { first_name: string; last_name: string; dob: string; person_source_id: string; role: number | null; address_line1: string; address_line2: string; town: string; postcode: string; incident_number: string; location_text: string; summary: string; }, recordType: string): string[] {
  const errors: string[] = [];
  const tagged = (value: string): boolean => /^\[SYNTHETIC\]/i.test(value);
  const hasPerson = recordType === 'People' || Boolean(row.person_source_id || row.first_name || row.last_name || row.dob || row.role !== null);
  if (hasPerson && !((/^Demo$/i.test(row.first_name) && /^Northbridge[A-Za-z0-9_-]+$/i.test(row.last_name)) || (/^Testimp$/i.test(row.first_name) && /^ZzTest[A-Za-z0-9_-]+$/i.test(row.last_name)))) errors.push('Synthetic mode: use an approved synthetic person name');
  if (row.postcode && !/^ZZ/i.test(row.postcode)) errors.push('Synthetic mode: use a fictional ZZ postcode');
  if ((row.address_line1 || row.address_line2 || row.town || row.postcode) && (!tagged(row.address_line1) || !row.postcode)) errors.push('Synthetic mode: structured address requires [SYNTHETIC] and a fictional postcode');
  if (recordType === 'Incidents') {
    if (!/^(?:SYNTH|TEST)-[A-Z0-9_-]+$/.test(row.incident_number)) errors.push('Synthetic mode: incident number must start with SYNTH- or TEST-');
    if (row.location_text && !tagged(row.location_text)) errors.push('Synthetic mode: location must be tagged [SYNTHETIC]');
    if (row.summary && !tagged(row.summary)) errors.push('Synthetic mode: summary must be tagged [SYNTHETIC]');
  }
  return errors;
}
function redactRejectedRow(r: ResultRow): ResultRow {
  return { row: r.row, source_id: '', first_name: '', last_name: '', dob: '', gender: null, education: null, occurred_on: '', incident_type: null, incident_status: null, incident_number: '', workstream: '', sector: '', location_text: '', summary: '', address_line1: '', address_line2: '', town: '', postcode: '', address_type: null, person_source_id: '', role: null, errors: r.errors };
}
