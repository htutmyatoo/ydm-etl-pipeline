// YDM - Plan Import | v2 | dynamic Incident resolution.
// No I/O or workbook writes. All Dataverse calls belong to Power Automate.
type Value = string | number | boolean | null;
type Fields = { [name: string]: Value };
interface Row { row: number; source_id: string; first_name: string; last_name: string; dob: string; gender: number | null; education: number | null; occurred_on: string; incident_type: number | null; incident_status: number | null; incident_number: string; workstream: string; sector: string; location_text: string; summary: string; address_line1: string; address_line2: string; town: string; postcode: string; address_type: number | null; person_source_id: string; role: number | null; errors: string[]; }
interface Preview { version: number; recordType: string; total: number; accepted: number; rejected: number; rows: Row[]; }
interface Configuration { syntheticOnlyImport?: boolean; approvedAgencyId: string; ownerTeamId: string; executeWrites: boolean; executorMode: string; primaryRuleApproved: boolean; incidentWritesApproved: boolean; navigation: { [table: string]: { [column: string]: string } }; }
interface Query { id: string; table: string; fetchXml: string; }
interface LookupResult { id: string; status: string; complete: boolean; records: Fields[]; }
interface Binding { column: string; target: string; id: string; }
interface Operation { id: string; sequence: number; primaryKey: string; table: string; key: string; fields: Fields; bindings: Binding[]; bindingIds: { [column: string]: string }; payload: Fields; dependsOn: string[]; }
interface Decision { row: number; status: string; reason: string; operations: string[]; }
interface ManifestOperation { id: string; table: string; dependsOn: string[]; }
interface Plan { version: number; executable: boolean; operations: Operation[]; decisions: Decision[]; manifest: { version: number; operations: ManifestOperation[]; decisions: Decision[] }; }
interface WriteResult { id: string; status: string; recordId: string; }
interface Metadata { entity: string; id: string; cols: string[]; }
function main(workbook: ExcelScript.Workbook, mode: string, previewJson: string, agencyId: string, configurationJson: string, lookupResultsJson: string, guidPoolJson: string, planJson: string, writeResultsJson: string): string {
  if (mode === 'summarise') return JSON.stringify(summarise(JSON.parse(planJson) as Plan, JSON.parse(writeResultsJson) as WriteResult[]));
  if (mode !== 'prepare' && mode !== 'plan') throw new Error('Unsupported planner mode');
  const preview = JSON.parse(previewJson) as Preview;
  const config = JSON.parse(configurationJson) as Configuration;
  const agency = guid(agencyId);
  if (agency !== guid(config.approvedAgencyId)) throw new Error('Batch agency does not match the approved agency');
  guid(config.ownerTeamId);
  if (preview.version !== 2 || !['People', 'Incidents'].includes(preview.recordType) || !Array.isArray(preview.rows) || preview.rows.length !== preview.total || preview.total < 1 || preview.total > 100) throw new Error('Invalid validation snapshot');
  const valid = preview.rows.filter(r => Array.isArray(r.errors) && r.errors.length === 0);
  if (valid.length !== preview.accepted || preview.rejected !== preview.total - valid.length || valid.length < 1 || new Set(preview.rows.map(r => r.row)).size !== preview.total) throw new Error('Snapshot count mismatch');
  // Recheck essential data constraints before resolving lookups or planning writes.
  for (const r of valid) {
    // Only an explicit boolean false disables the fixture checks. Re-evaluate at Confirm.
    if (config.syntheticOnlyImport !== false) {
      const violations = syntheticViolations(r, preview.recordType);
      if (violations.length) throw new Error('Row ' + r.row + ': ' + violations.join('; '));
    }
    if (preview.recordType === 'People' && (!validName(r.first_name) || !validName(r.last_name) || !validDob(r.dob))) throw new Error('Submit a fresh snapshot with valid Person identity');
    if (r.address_line1) {
      if (!r.town || !/^(?:GIR 0AA|[A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2})$/.test(r.postcode) || r.address_line1.length > 200 || r.address_line2.length > 200 || r.town.length > 100) throw new Error('Invalid structured address');
      if (preview.recordType === 'People' && ![374200000, 374200001, 374200002, 374200003, 977140001].includes(r.address_type as number)) throw new Error('Valid address type required');
    } else if (r.address_line2 || r.town || r.postcode) throw new Error('Incomplete structured address');
    if (preview.recordType === 'Incidents') {
      if (!r.location_text && !r.summary && !r.address_line1) throw new Error('Location, summary or structured address required');
      if (!r.incident_number.trim() || r.incident_number.length > 20 || /[\u0000-\u001F\u007F]/.test(r.incident_number) || r.incident_number !== r.incident_number.toUpperCase() || !/^[A-Z0-9]{1,5}$/.test(r.workstream) || !r.sector.trim() || !Number.isFinite(Date.parse(r.occurred_on)) || Date.parse(r.occurred_on) > Date.now() || r.incident_type === null) throw new Error('Submit a fresh incident snapshot with a stable Incident Number, workstream, sector, incident type and valid date');
      if (r.person_source_id || r.first_name || r.last_name || r.dob || r.role !== null) {
        if (!/^[A-Z0-9_-]{1,60}$/.test(r.person_source_id) || !validName(r.first_name) || !validName(r.last_name) || !validDob(r.dob) || ![374200000, 374200001, 374200002, 374200003, 374200004].includes(r.role as number)) throw new Error('Submit a fresh incident snapshot with valid linked Person identity and role');
      }
    }
  }
  const requests: Query[] = [];
  const registry = new Map<string, string>();
  const meta = metadata();
  const register = (table: string, filter: string, links: string = '', columns: string[] = []): string => {
    const m = meta[table];
    const fetchXml = `<fetch top="101"><entity name="${m.entity}">${(columns.length ? columns : m.cols).map(c => `<attribute name="${c}"/>`).join('')}${filter}${links}</entity></fetch>`;
    const key = table + '|' + fetchXml;
    const previous = registry.get(key);
    if (previous) return previous;
    const id = 'q' + (requests.length + 1);
    requests.push({ id, table, fetchXml }); registry.set(key, id); return id;
  };
  const agencyFilter = eq('ydm_agencyid', agency);
  const personFilter = (r: Row): string => and([agencyFilter, eq('ydm_firstname', r.first_name), eq('ydm_lastname', r.last_name)]);
  const personQuery = (r: Row): string => register('ydm_persons', personFilter(r));
  const addressQuery = (r: Row): string => register('ydm_addresses', and([agencyFilter, or([eq('ydm_postcode', r.postcode), eq('ydm_postcode', r.postcode.replace(/\s/g, ''))])]));
  const sectorQuery = (r: Row): string => register('ydm_sectors', or([eq('ydm_name', r.sector), eq('ydm_code', r.sector)]));
  const workQuery = (r: Row): string => register('ydm_workstreams', and([eq('ydm_prefix', r.workstream), eq('ydm_isactive', '1')]));
  const personLinksQuery = (r: Row): string => register('ydm_personaddresses', and([agencyFilter]), `<link-entity name="ydm_person" from="ydm_personid" to="ydm_personid" link-type="inner" alias="p">${personFilter(r)}</link-entity>`);
  const incidentFilter = (r: Row): string => and([agencyFilter, eq('ydm_incidentnumber', r.incident_number)]);
  const incidentQuery = (r: Row): string => register('ydm_incidents', incidentFilter(r));
  const involvedQuery = (r: Row): string => personQuery(r);
  const incidentLinksQuery = (r: Row): string => register('ydm_incidentinvolvements', and([agencyFilter]), `<link-entity name="ydm_incident" from="ydm_incidentid" to="ydm_incidentid" link-type="inner" alias="i">${incidentFilter(r)}</link-entity>`);
  const refPrefix = (r: Row): string => r.workstream + '-' + ukDate(r.occurred_on).replace(/-/g, '') + '-';
  // Global reference namespace, not globally readable incident details. Active alternate key is the final collision guard.
  const referenceQuery = (r: Row): string => register('ydm_incidents', and([`<condition attribute="ydm_name" operator="begins-with" value="${xml(refPrefix(r))}"/>`]), '', ['ydm_incidentid', 'ydm_name']);
  for (const r of valid) {
    if (r.address_line1) addressQuery(r);
    if (r.sector) sectorQuery(r);
    if (preview.recordType === 'People') { personQuery(r); if (r.address_line1) personLinksQuery(r); }
    else if (config.incidentWritesApproved) {
      incidentQuery(r); workQuery(r); incidentLinksQuery(r); referenceQuery(r);
      if (r.role !== null) involvedQuery(r);
    }
  }
  if (mode === 'prepare') return JSON.stringify({ version: 2, requests });
  const results = JSON.parse(lookupResultsJson) as LookupResult[];
  if (!Array.isArray(results) || results.length !== requests.length || new Set(results.map(r => r.id)).size !== requests.length) throw new Error('Lookup results do not match the plan');
  const matches = new Map<string, Fields[]>();
  for (const q of requests) {
    const result = results.find(r => r.id === q.id);
    if (!result || result.status !== 'Succeeded' || result.complete !== true || !Array.isArray(result.records) || result.records.length > 100) throw new Error('Incomplete or failed lookup: ' + q.id);
    matches.set(q.id, result.records);
  }
  const get = (id: string): Fields[] => { const v = matches.get(id); if (!v) throw new Error('Missing lookup ' + id); return v; };
  const pool = JSON.parse(guidPoolJson) as string[];
  if (!Array.isArray(pool) || pool.length < valid.length * 3 || new Set(pool.map(x => guid(x))).size !== pool.length) throw new Error('Unique GUID pool required (three per valid row)');
  let nextId = 0;
  const operations: Operation[] = [];
  const decisions: Decision[] = [];
  const existingIds = new Set<string>();
  for (const q of requests) for (const r of get(q.id)) existingIds.add(guid(String(r[meta[q.table].id] || '')));
  if (pool.some(id => existingIds.has(guid(id)))) throw new Error('GUID pool overlaps retrieved records');
  const owner = guid(config.ownerTeamId);
  const bind = (column: string, target: string, id: string): Binding => ({ column, target, id: guid(id) });
  const add = (table: string, key: string, fields: Fields, bindings: Binding[], dependencies: string[]): Operation => {
    const existing = operations.find(o => o.table === table && o.key === key);
    if (existing) return existing;
    const id = guid(pool[nextId++]);
    fields[meta[table].id] = id;
    const all = bindings.concat([bind('ydm_agencyid', 'ydm_agencies', agency), bind('ownerid', 'teams', owner)]);
    const payload: Fields = {};
    const bindingIds: { [column: string]: string } = {};
    Object.keys(fields).forEach(k => { if (fields[k] !== null && fields[k] !== '') payload[k] = fields[k]; });
    for (const b of all) {
      bindingIds[b.column] = b.id;
      const n = (config.navigation[table] || {})[b.column];
      if (n) { if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(n)) throw new Error('Invalid navigation configuration'); payload[n + '@odata.bind'] = '/' + b.target + '(' + b.id + ')'; }
    }
    const op: Operation = { id, sequence: operations.length + 1, primaryKey: meta[table].id, table, key, fields, bindings: all, bindingIds, payload, dependsOn: Array.from(new Set(dependencies)) }; operations.push(op); return op;
  };
  const identity = (r: Row): string => JSON.stringify([norm(r.first_name), norm(r.last_name), r.dob]);
  const allocateReference = (r: Row): string => {
    const prefix = refPrefix(r);
    const names = get(referenceQuery(r)).map(x => String(x['ydm_name'] || ''))
      .concat(operations.filter(o => o.table === 'ydm_incidents').map(o => String(o.fields['ydm_name'] || '')));
    let max = 0;
    for (const name of names) {
      if (!name.toUpperCase().startsWith(prefix)) continue;
      const suffix = name.slice(prefix.length);
      if (!/^(0[1-9]|[1-9]\d)$/.test(suffix)) review('Unexpected reference format for workstream/day');
      max = Math.max(max, Number(suffix));
    }
    if (max >= 99) review('Incident reference sequence exhausted for workstream/day');
    return prefix + String(max + 1).padStart(2, '0');
  };
  const addressKey = (r: Row): string => JSON.stringify([norm(r.address_line1), norm(r.address_line2), norm(r.town), norm(r.postcode).replace(/\s/g, '')]);
  const incidentCore = (r: Row): string => JSON.stringify([r.occurred_on, r.incident_type, r.incident_status, r.incident_number, r.workstream, r.sector, r.location_text, r.summary, addressKey(r)]);
  const personCore = (r: Row): string => JSON.stringify([identity(r), r.gender, r.education]);
  const review = (reason: string): never => { throw new Error('REVIEW: ' + reason); };
  const rowId = (r: Fields, table: string): string => guid(String(r[meta[table].id] || ''));
  const exactlyOne = (a: Fields[], label: string): Fields => { if (a.length !== 1) review(label + ' not uniquely resolved'); return a[0]; };
  const assertAgency = (r: Fields): void => { if (String(r['_ydm_agencyid_value'] || '').toLowerCase() !== agency) review('Agency mismatch or inaccessible lookup'); if (r['statecode'] === 1) review('Inactive record requires review'); };
  const sectorId = (r: Row): string => r.sector ? rowId(exactlyOne(get(sectorQuery(r)), 'Sector'), 'ydm_sectors') : '';
  const fieldConflict = (actual: Value, expected: Value): boolean => expected !== null && expected !== '' && (actual === null || actual === undefined || String(actual) !== String(expected));
  for (const r of preview.rows) {
    if (r.errors.length) { decisions.push({ row: r.row, status: 'Rejected', reason: r.errors.join('; '), operations: [] }); continue; }
    const start = operations.length;
    const used: string[] = [];
    const use = (op: Operation): string => { used.push(op.id); return op.id; };
    const dep = (id: string): string[] => operations.some(o => o.id === id) ? [id] : [];
    try {
      const peers = valid.filter(x => x.source_id === r.source_id);
      if (peers.some(x => preview.recordType === 'People' ? personCore(x) !== personCore(r) : incidentCore(x) !== incidentCore(r))) review('Conflicting rows with the same source ID');
      if (preview.recordType === 'People' && valid.some(x => x.source_id !== r.source_id && norm(x.first_name) === norm(r.first_name) && norm(x.last_name) === norm(r.last_name))) review('Same person name under multiple source IDs');
      if (preview.recordType === 'People' && r.address_line1 && peers.some(x => x.address_line1 && addressKey(x) === addressKey(r) && x.address_type !== r.address_type)) review('Conflicting address types in the file');
      if (preview.recordType === 'People' && new Set(peers.filter(x => x.address_type === 374200000 && x.address_line1).map(x => addressKey(x))).size > 1) review('Multiple different Home addresses require primary-address review');
      if (r.address_line1 && valid.some(x => x.address_line1 && addressKey(x) === addressKey(r) && x.sector !== r.sector)) review('Shared address has conflicting sectors');
      const sector = sectorId(r);
      let address = '', addressFields: Fields | null = null;
      if (r.address_line1) {
        const candidates = get(addressQuery(r));
        const similar = candidates.filter(a => norm(String(a['ydm_line1'] || '')) === norm(r.address_line1));
        const exact = similar.filter(a => JSON.stringify([norm(String(a['ydm_line1'] || '')), norm(String(a['ydm_line2'] || '')), norm(String(a['ydm_town'] || '')), norm(String(a['ydm_postcode'] || '')).replace(/\s/g, '')]) === addressKey(r));
        if (similar.length !== exact.length || exact.length > 1) review('Ambiguous or differently specified address');
        if (exact.length === 1) { assertAgency(exact[0]); address = rowId(exact[0], 'ydm_addresses'); if (sector && String(exact[0]['_ydm_sectorid_value'] || '') !== sector) review('Existing address sector conflicts or is missing'); }
        else addressFields = { ydm_name: [r.address_line1, r.address_line2, r.town, r.postcode].filter(x => Boolean(x)).join(', '), ydm_line1: r.address_line1, ydm_line2: r.address_line2, ydm_town: r.town, ydm_postcode: r.postcode };
      }
      let mainId = '', mainFields: Fields | null = null, links: Fields[] = [], work = '', involved = '', ref = '';
      if (preview.recordType === 'People') {
        const people = get(personQuery(r));
        if (people.length > 1) review('Multiple person candidates');
        if (people.length === 1) { const p = people[0]; assertAgency(p); if (String(p['ydm_dateofbirth'] || '').slice(0, 10) !== r.dob) review('Name matches but DOB differs or is missing'); if (fieldConflict(p['ydm_gender'], r.gender) || fieldConflict(p['ydm_educationstatus'], r.education)) review('Existing person attributes conflict or are missing'); mainId = rowId(p, 'ydm_persons'); }
        else mainFields = { ydm_name: r.first_name + ' ' + r.last_name, ydm_firstname: r.first_name, ydm_lastname: r.last_name, ydm_dateofbirth: r.dob, ydm_gender: r.gender, ydm_educationstatus: r.education };
        if (r.address_line1) links = get(personLinksQuery(r));
      } else {
        if (!config.incidentWritesApproved) review('Incident numbering and matching rules not approved');
        if (valid.some(x => x.source_id !== r.source_id && x.incident_number === r.incident_number)) review('Incident Number shared by different source IDs');
        work = rowId(exactlyOne(get(workQuery(r)), 'Active Workstream'), 'ydm_workstreams');
        if (!sector) review('Sector required');
        if (r.role !== null) {
          const p = exactlyOne(get(involvedQuery(r)), 'Involved person'); assertAgency(p);
          if (norm(String(p['ydm_firstname'] || '')) !== norm(r.first_name) || norm(String(p['ydm_lastname'] || '')) !== norm(r.last_name) || String(p['ydm_dateofbirth'] || '').slice(0, 10) !== r.dob) review('Involved Person identity does not match the supplied name and DOB');
          involved = rowId(p, 'ydm_persons');
        }
        if (r.role !== null && peers.some(x => x.role !== null && identity(x) === identity(r) && x.role !== r.role)) review('Conflicting involvement roles');
        const incidents = get(incidentQuery(r));
        if (incidents.length > 1) review('Multiple incident candidates');
        if (incidents.length === 1) {
          const i = incidents[0]; assertAgency(i);
          ref = String(i['ydm_name'] || '');
          if (!ref.startsWith(refPrefix(r)) || !(/^(0[1-9]|[1-9]\d)$/.test(ref.slice(refPrefix(r).length)))) review('Existing Incident reference conflicts with workstream or UK date');
          if (Date.parse(String(i['ydm_occurredon'] || '')) !== Date.parse(r.occurred_on) || i['ydm_incidenttype'] !== r.incident_type || String(i['_ydm_sectorid_value'] || '') !== sector || String(i['_ydm_workstream_value'] || '') !== work || fieldConflict(i['ydm_status'], r.incident_status) || fieldConflict(i['ydm_incidentnumber'], r.incident_number) || fieldConflict(i['ydm_locationtext'], r.location_text) || fieldConflict(i['ydm_summary'], r.summary)) review('Existing incident conflicts with supplied facts');
          if (r.address_line1 && (!address || String(i['_ydm_addressid_value'] || '') !== address)) review('Existing incident location cannot be overwritten');
          mainId = rowId(i, 'ydm_incidents');
        } else {
          const earlier = operations.find(o => o.table === 'ydm_incidents' && o.key === r.incident_number);
          if (earlier) { ref = String(earlier.fields['ydm_name']); mainFields = { ...earlier.fields }; }
          else { ref = allocateReference(r); mainFields = { ydm_name: ref, ydm_occurredon: r.occurred_on, ydm_incidenttype: r.incident_type, ydm_incidentnumber: r.incident_number, ydm_locationtext: r.location_text, ydm_status: r.incident_status, ydm_summary: r.summary }; }
        }
        links = get(incidentLinksQuery(r));
      }
      // Evaluate links before scheduling writes. New parent IDs cannot already have links.
      let linkRequired = false, primary = false;
      if (preview.recordType === 'People' && r.address_line1) {
        if (links.some(l => String(l['_ydm_personid_value'] || '') !== mainId)) review('Unexpected person-address lookup result');
        links.forEach(l => assertAgency(l));
        const found = address && mainId ? links.filter(l => String(l['_ydm_addressid_value'] || '') === address) : [];
        if (found.length > 1 || found.some(l => l['ydm_addresstype'] !== r.address_type || Boolean(l['ydm_todate']))) review('Conflicting or historical address relationship');
        if (found.length === 0) {
          if (!config.primaryRuleApproved) review('Primary-address rule not approved');
          const planned = operations.filter(o => o.table === 'ydm_personaddresses' && o.key.startsWith(r.source_id + '|'));
          const primaries = links.filter(l => l['ydm_isprimary'] === true && !l['ydm_todate']).length + planned.filter(o => o.fields['ydm_isprimary'] === true).length;
          if (primaries > 1) review('Multiple primary addresses');
          if (primaries === 0 && (links.length > 0 || r.address_type !== 374200000)) review('Primary address needs review');
          primary = primaries === 0; linkRequired = true;
        }
      }
      if (preview.recordType === 'Incidents' && involved) {
        links.forEach(l => assertAgency(l));
        const found = mainId ? links.filter(l => String(l['_ydm_incidentid_value'] || '') === mainId && String(l['_ydm_personid_value'] || '') === involved) : [];
        if (found.length > 1 || found.some(l => l['ydm_role'] !== r.role)) review('Conflicting incident involvement');
        linkRequired = found.length === 0;
      }
      if (addressFields) address = use(add('ydm_addresses', addressKey(r), addressFields, sector ? [bind('ydm_sectorid', 'ydm_sectors', sector)] : [], []));
      if (mainFields) {
        const b: Binding[] = [];
        if (preview.recordType === 'Incidents') { if (address) b.push(bind('ydm_addressid', 'ydm_addresses', address)); b.push(bind('ydm_sectorid', 'ydm_sectors', sector), bind('ydm_workstream', 'ydm_workstreams', work)); }
        mainId = use(add(preview.recordType === 'People' ? 'ydm_persons' : 'ydm_incidents', preview.recordType === 'People' ? identity(r) : r.incident_number, mainFields, b, preview.recordType === 'Incidents' ? dep(address) : []));
      }
      if (linkRequired && preview.recordType === 'People') use(add('ydm_personaddresses', r.source_id + '|' + address, { ydm_name: r.first_name + ' ' + r.last_name + ' - address', ydm_addresstype: r.address_type, ydm_isprimary: primary }, [bind('ydm_personid', 'ydm_persons', mainId), bind('ydm_addressid', 'ydm_addresses', address)], dep(mainId).concat(dep(address))));
      if (linkRequired && preview.recordType === 'Incidents') use(add('ydm_incidentinvolvements', mainId + '|' + involved, { ydm_name: ref + ' - ' + r.first_name + ' ' + r.last_name, ydm_role: r.role, ydm_occurredon: r.occurred_on }, [bind('ydm_incidentid', 'ydm_incidents', mainId), bind('ydm_personid', 'ydm_persons', involved), bind('ydm_sectorid', 'ydm_sectors', sector)], dep(mainId)));
      decisions.push({ row: r.row, status: used.length ? 'Planned' : 'Unchanged', reason: used.length ? 'Planned for import execution.' : 'Matching records already exist. No new records are required.', operations: Array.from(new Set(used)) });
    } catch (e) {
      const reason = (e as Error).message;
      if (!reason.startsWith('REVIEW: ')) throw e;
      operations.splice(start); // No writes have happened; discard only this row's new plan entries.
      decisions.push({ row: r.row, status: 'Needs review', reason: explainReview(reason.slice(8)), operations: [] });
    }
  }
  const executable = config.executorMode === 'typed' || (config.executorMode === 'generic' && operations.every(o => o.bindings.every(b => Boolean((config.navigation[o.table] || {})[b.column]))));
  const manifest = { version: 2, operations: operations.map(o => ({ id: o.id, table: o.table, dependsOn: o.dependsOn })), decisions };
  return JSON.stringify({ version: 2, executable, operations, decisions, manifest } as Plan);
}
function explainReview(reason: string): string {
  const guidance: { [key: string]: string } = {
    'Involved person not uniquely resolved': 'Check that the person exists in your agency and that the supplied name and date of birth match.',
    'Involved Person identity does not match the supplied name and DOB': 'Check the supplied person details against the existing record.',
    'Multiple person candidates': 'Ask your administrator to resolve the duplicate person records.',
    'Name matches but DOB differs or is missing': 'Verify the date of birth before importing this person.',
    'Existing person attributes conflict or are missing': 'Review the existing person details before importing.',
    'Sector not uniquely resolved': 'Check the sector against the approved sector list.',
    'Active Workstream not uniquely resolved': 'Check that the selected workstream is active and valid.',
    'Ambiguous or differently specified address': 'Check the structured address against existing records.',
    'Existing incident conflicts with supplied facts': 'Review the existing incident and the information in your file.',
    'Agency mismatch or inaccessible lookup': 'Contact your administrator to review the agency or access permissions.',
    'Inactive record requires review': 'Contact your administrator to review the inactive record.',
    'Conflicting rows with the same source ID': 'Check for conflicting entries in your file.'
  };
  return reason + '. ' + (guidance[reason] || 'Review this record with your administrator.');
}
function summarise(plan: Plan, writes: WriteResult[]): { version: number; total: number; imported: number; unchanged: number; rejected: number; review: number; failed: number; partial: number; status: string; rows: Decision[]; writes: WriteResult[] } {
  if (plan.version !== 2 || !Array.isArray(plan.operations) || !Array.isArray(plan.decisions) || !Array.isArray(writes)) throw new Error('Invalid summarisation input');
  const actual = new Map<string, string>();
  for (const w of writes) { if (w.id === 'start') continue; if (!plan.operations.some(o => o.id === w.id) || actual.has(w.id)) throw new Error('Unexpected write outcome'); actual.set(w.id, w.status === 'succeeded' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(w.recordId) ? 'succeeded' : w.status === 'blocked' ? 'blocked' : w.status === 'failed' ? 'failed' : 'unknown'); }
  const labels: { [table: string]: string } = {
    ydm_persons: 'Person',
    ydm_addresses: 'Address',
    ydm_personaddresses: 'Person-address relationship',
    ydm_incidents: 'Incident',
    ydm_incidentinvolvements: 'Incident involvement'
  };
  const rows = plan.decisions.map(r => {
    if (r.status !== 'Planned') return r;
    const states = r.operations.map(id => actual.get(id) || 'unknown');
    const status = states.every(s => s === 'succeeded') ? 'Imported'
      : states.some(s => s === 'succeeded' || s === 'unknown') ? 'Partial / uncertain'
      : 'Failed';
    if (status === 'Imported') {
      return { ...r, status, reason: 'All required import operations completed successfully.' };
    }
    const describe = (state: string): string => {
      const names = r.operations
        .filter((id, i) => states[i] === state)
        .map(id => {
          const op = plan.operations.find(o => o.id === id);
          return op ? labels[op.table] || 'Record' : 'Record';
        });
      return Array.from(new Set(names)).join(', ');
    };
    const details: string[] = [];
    const successful = states.filter(s => s === 'succeeded').length;
    if (successful > 0) details.push(successful + ' of ' + states.length + ' required operations completed.');
    if (states.includes('failed')) details.push('Failed: ' + describe('failed') + '.');
    if (states.includes('blocked')) details.push('Not attempted: ' + describe('blocked') + '.');
    if (states.includes('unknown')) details.push('Could not verify: ' + describe('unknown') + '.');
    details.push('Contact your administrator before retrying.');
    return { ...r, status, reason: details.join(' ') };
  });
  const count = (s: string): number => rows.filter(r => r.status === s).length;
  const imported = count('Imported'), unchanged = count('Unchanged'), rejected = count('Rejected'), review = count('Needs review'), failed = count('Failed'), partial = count('Partial / uncertain');
  const status = partial ? 'Needs review' : (review || failed || rejected) ? (imported || unchanged ? 'Partial success' : review ? 'Needs review' : 'Failed') : 'Completed';
  return { version: 2, total: rows.length, imported, unchanged, rejected, review, failed, partial, status, rows, writes: writes.filter(w => w.id !== 'start') };
}
function metadata(): { [table: string]: Metadata } {
  return {
    ydm_persons: { entity: 'ydm_person', id: 'ydm_personid', cols: ['ydm_personid', 'ydm_firstname', 'ydm_lastname', 'ydm_dateofbirth', 'ydm_gender', 'ydm_educationstatus', 'ydm_agencyid', 'statecode'] },
    ydm_addresses: { entity: 'ydm_address', id: 'ydm_addressid', cols: ['ydm_addressid', 'ydm_line1', 'ydm_line2', 'ydm_town', 'ydm_postcode', 'ydm_agencyid', 'ydm_sectorid', 'statecode'] },
    ydm_personaddresses: { entity: 'ydm_personaddress', id: 'ydm_personaddressid', cols: ['ydm_personaddressid', 'ydm_personid', 'ydm_addressid', 'ydm_addresstype', 'ydm_isprimary', 'ydm_todate', 'ydm_agencyid', 'statecode'] },
    ydm_incidents: { entity: 'ydm_incident', id: 'ydm_incidentid', cols: ['ydm_incidentid', 'ydm_name', 'ydm_occurredon', 'ydm_incidenttype', 'ydm_incidentnumber', 'ydm_locationtext', 'ydm_status', 'ydm_summary', 'ydm_addressid', 'ydm_agencyid', 'ydm_sectorid', 'ydm_workstream', 'statecode'] },
    ydm_incidentinvolvements: { entity: 'ydm_incidentinvolvement', id: 'ydm_incidentinvolvementid', cols: ['ydm_incidentinvolvementid', 'ydm_incidentid', 'ydm_personid', 'ydm_role', 'ydm_agencyid', 'statecode'] },
    ydm_sectors: { entity: 'ydm_sector', id: 'ydm_sectorid', cols: ['ydm_sectorid', 'ydm_name', 'ydm_code'] },
    ydm_workstreams: { entity: 'ydm_workstream', id: 'ydm_workstreamid', cols: ['ydm_workstreamid', 'ydm_prefix', 'ydm_isactive'] }
  };
}
function validName(s: string): boolean { return typeof s === 'string' && s.trim().length > 0 && s.length <= 100; }
function validDob(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s && s <= new Date().toISOString().slice(0, 10);
}
function guid(s: string): string { if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) throw new Error('Invalid GUID'); return s.toLowerCase(); }
function norm(s: string): string { return s.trim().toLowerCase().replace(/\s+/g, ' '); }
function xml(s: string): string { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;'); }
function eq(column: string, value: string): string { return `<condition attribute="${column}" operator="eq" value="${xml(value)}"/>`; }
function and(parts: string[]): string { return '<filter type="and">' + parts.join('') + '</filter>'; }
function or(parts: string[]): string { return '<filter type="or">' + parts.join('') + '</filter>'; }

// UK local date for the existing workstream-date-sequence naming convention.
function ukDate(iso: string): string {
  const date = new Date(iso); if (!Number.isFinite(date.getTime())) throw new Error('Invalid incident date');
  const year = date.getUTCFullYear();
  const lastSunday = (month: number): number => { const d = new Date(Date.UTC(year, month + 1, 0, 1)); d.setUTCDate(d.getUTCDate() - d.getUTCDay()); return d.getTime(); };
  const bst = date.getTime() >= lastSunday(2) && date.getTime() < lastSunday(9);
  return new Date(date.getTime() + (bst ? 3600000 : 0)).toISOString().slice(0, 10);
}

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
