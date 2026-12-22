# Frontend Integration

**Power Apps · ETL interface contract v2 · Solution 1.0.0.8**

The ETL backend already runs in the existing Power Platform solution and checks agency access before each request. The frontend submits commands using the signed-in user's Dataverse connection, displays validation results and collects confirmation or cancellation. Complete the [security configuration in the developer handover](DEVELOPER_HANDOVER.md) before enabling the feature.

## Environment & existing components

| Component | Location in the existing environment |
|---|---|
| Existing canvas app | Solution → Apps |
| Import Batch | Solution → Tables → Import Batch |
| [YDM - Import Data](power-automate/import-data.json) | Solution → Cloud flows → YDM - Import Data |
| [YDM - Cleanup Staging](power-automate/cleanup-staging.json) | Solution → Cloud flows → YDM - Cleanup Staging |
| YDM - Test File Upload | Solution → Cloud flows → YDM - Test File Upload (disabled) |

The test upload flow is a manual development utility, not a dependency of the finished UI. Keep it disabled except during controlled development testing.

**Dataverse:** `ydm_importbatch` (table) · `ydm_importbatchs` (Web API entity set). Retain the generated `ydm_importbatchid` throughout the wizard.

## Quick integration test

With team agreement, temporarily enable **YDM - Test File Upload** to test the backend independently of the new Power Apps UI. Its configured connection user must have the appropriate import role and agency Owner team membership. Disable the helper afterwards.

Save the following synthetic sample as `people-quick-test.csv`. Change the valid surname to a unique synthetic value for a fresh creation test.

```csv
Person Ref,Forename,Surname,DOB,Sex,Education
P-QUICK-1,Demo,NorthbridgeQuickA,2010-06-04,F,In education or training
P-QUICK-2,Demo,NorthbridgeQuickB,invalid,M,In education or training
```

| Step | Action | Expected result |
|---|---|---|
| 1. Upload | Open YDM - Test File Upload → Run/Test manually. Enter a unique import name, upload the CSV and use record type `People`. Verify the flow's configured agency and connection user are authorised for testing. | A new Import Batch is created, the file uploaded, and `ydm_request = Submit`. |
| 2. Review | In Power Apps, open Solution → Tables → Import Batch → Data. Find the new batch and refresh until validation finishes. | `Awaiting confirmation`; total 2, valid 1, rejected 1. The preview reports the invalid DOB. |
| 3. Confirm | As the authorised creator/admin, set `ydm_request = Confirm` on the same batch and save. Refresh until the final status appears. | `Partial success`; imported 1, rejected 1 for a fresh synthetic person. The valid person appears in the People table and app list after refresh. |
| 4. Optional cancel | Submit a separate authorised batch and set `ydm_request = Cancel` when awaiting confirmation. | `Cancelled`; no target writes from that batch. |

If the record type or agency is configured inside the test flow rather than supplied as a manual input, verify it there before running. Check the run history of **YDM - Import Data** for failures. Replaying an identical valid person may yield `Unchanged` instead of another insertion. Use only synthetic data in the development environment; refer to the [handover testing approach](DEVELOPER_HANDOVER.md#testing-and-demonstration).

## Proposed import experience

Extend the existing home-screen FAB (+) with an **Import data** option for authorised import users only. Keep the wizard linear; do not build a separate validation or loading flow.

```mermaid
flowchart LR
    A["Home · FAB (+)"] --> B["Import data"]
    B --> C["1. Upload"]
    C -->|"Validate / Submit"| F{"Access authorised?"}
    F -->|"Yes"| V["Validate data"]
    F -->|"No"| G["Access denied"]
    V -->|"Valid rows available"| D["2. Review"]
    V -->|"Validation fails"| I["Show validation feedback"]
    D -->|"Confirm or Cancel"| K{"Access rechecked"}
    K -->|"Authorised · Confirm"| E["3. Results"]
    K -->|"Authorised · Cancel"| H["Cancelled"]
    K -->|"Denied"| G
```

Cancel is available before loading begins. Confirm and Cancel also require backend authorisation; denied requests do not proceed. Done returns to the existing application.

### 1. Upload

```text
+----------------------------------------------------------+
| Import data                            [History]         |
| [1 Upload] ------ 2 Review ------ 3 Results              |
|                                                          |
| Import name  [ People import test                  ]     |
| Agency         Local Authority (assigned)                |
| Record type  [ People                             v ]    |
| File         [ police-people.csv       ] [ Browse ]      |
|                CSV, JSON or XLSX                         |
|                                                          |
| [Cancel]                                      [Validate] |
+----------------------------------------------------------+
```

| Field | Dataverse column | Value / example |
|---|---|---|
| Import name | `ydm_importname` | People import test |
| Agency (read-only) | `ydm_agency` | Resolved from the signed-in user’s authorised agency context |
| Record type | `ydm_recordtype` | `People` or `Incidents` |
| Uploaded file | `ydm_file` | File column; preserve original filename |
| Initial status | `ydm_processingstatus` | `Draft` (server-side enforcement to configure) |
| Initial request | `ydm_request` | `None` |

**Validate:** Create batch in the authorised agency's owning business unit → upload file to that batch → set `ydm_request = Submit`. Preserve the authenticated creator. The Dataverse-triggered backend checks access before processing.

Resolve the agency in the background from the signed-in user’s approved business unit, Owner team memberships and import role. Operators and agency admins use their assigned agency. For central admins, use an explicitly authorised agency context; if multiple agencies are available, resolve the context before creating a batch. Do not expose an unrestricted agency selector. Block submission when no authorised agency is resolved.

| Format | Input requirement |
|---|---|
| CSV | Column headers in first row |
| JSON | Array of flat objects |
| XLSX | Worksheet named `Data`, with headers in the first used row |

Supported limits: 1–100 data rows, up to 40 columns. Use the configured People/Incidents header mappings from the workflow.

### 2. Review & confirm

```text
+----------------------------------------------------------+
| Import data                                              |
| 1 Upload ------ [2 Review] ------ 3 Results              |
|                                                          |
| Awaiting confirmation                                    |
|                                                          |
| Total: 3        Valid: 1        Rejected: 2              |
|                                                          |
| Row  Ref   Name               Validation / issue         |
| 1    P001  Demo NorthbridgeA  Valid                      |
| 2    P002  Demo NorthbridgeB  Invalid DOB                |
| 3    P003  Demo NorthbridgeC  Unknown gender             |
|                                                          |
| Unmapped column: extrafield                              |
| Only accepted rows proceed to import planning.           |
|                                                          |
| [Cancel]                                 [Confirm import]|
+----------------------------------------------------------+
```

| Display | Dataverse column | Example |
|---|---|---|
| Total | `ydm_totalrecords` | 3 |
| Valid | `ydm_validrecords` | 1 |
| Rejected | `ydm_rejectedrecords` | 2 |
| Preview and issues | `ydm_validationresult` | JSON text (100,000 characters) |

Parse `ydm_validationresult` to build the preview. Use the following keys from its `rows` array unless otherwise indicated.

| Preview content | JSON keys |
|---|---|
| Row / source reference | `row`, `source_id` |
| People | `first_name`, `last_name`, `dob` |
| Incidents | `incident_number`, `occurred_on`, `incident_type` |
| Optional involvement | `person_source_id`, `first_name`, `last_name`, `role` |
| Optional location | `address_line1`, `address_line2`, `town`, `postcode`, `sector`, `location_text` |
| Validation feedback | `errors` (empty array = valid) |
| Unmapped columns / file error | Top-level `unmapped_columns`, `error` (if present) |

**Confirm import:** Set `ydm_request = Confirm` on the same batch only when awaiting confirmation and the valid count is greater than zero. **Cancel:** Set `ydm_request = Cancel` before loading begins. Operators act on their own batches; authorised agency/central admins may also confirm or cancel an eligible creator's pending batch within their permitted agencies.

Display choice labels rather than numeric codes. Valid rows are accepted for planning, not guaranteed to be imported.

### 3. Results

```text
+----------------------------------------------------------+
| Import data                                              |
| 1 Upload ------ 2 Review ------ [3 Results]              |
|                                                          |
| Partial success                                          |
|                                                          |
| Total: 3   Imported: 1   Unchanged: 0   Rejected: 2      |
|                                                          |
| Row   Outcome         Reason                             |
| 1     Imported        -                                  |
| 2     Rejected        Invalid DOB                        |
| 3     Rejected        Unknown gender                     |
|                                                          |
| [View history]                                    [Done] |
+----------------------------------------------------------+
```

| Display | Dataverse column / JSON keys |
|---|---|
| Batch outcome | `ydm_processingstatus` |
| Number imported (source rows) | `ydm_importedrecords` |
| Detailed results | `ydm_importresult` (JSON text; 100,000 characters) |
| Counts within result JSON | `total`, `imported`, `unchanged`, `rejected`, `review`, `failed`, `partial` |
| Row outcomes within result JSON | `rows[].row`, `status`, `reason` |
| Completion time | `ydm_completedat` (when populated) |

Show nonzero review, failure and partial/uncertain counts. A dry-run result (`dryRun: true`) or an interim manifest is not a completed import. **Done** returns to the app and refreshes affected data.

## Workflow state & history

Use `ydm_processingstatus` to control screens and button availability. Commands are written to `ydm_request`; the backend owns status, counts and results. Configure server-side Draft creation and protect these fields from direct user edits.

| Status | Frontend behaviour |
|---|---|
| `Draft` | Enable Validate after upload for the creator; allow authorised Cancel |
| `Validating` | Show progress; disable import controls |
| `Awaiting confirmation` | Show preview; allow Confirm when valid rows exist, or Cancel |
| `Importing` | Show progress; disable import controls |
| `Completed` / `Partial success` | Display final import results |
| `Failed` / `Needs review` | Display available validation or import feedback; no automatic retry |
| `Cancelled` | Show cancelled outcome |

Refresh the same batch ID using bounded polling. Prevent duplicate commands and freeze agency, record type and uploaded file after submission. A reset request of `None` is not a completion signal; Cancel does not roll back writes. Denied or stale requests may leave the batch unchanged, so show a generic access/processing message on failure or timeout rather than polling indefinitely.

**Import history** shows only batches the signed-in user can read through Dataverse and reuses import name, record type, agency, `ydm_file_name`, processing status, counts and completion time. Selecting a batch opens its saved preview or results.

Dataverse and backend permissions must independently enforce the signed-in user's authorised agency and restrict access to batches and results. Do not rely on the frontend's read-only agency display for security. See the [remaining developer configuration](DEVELOPER_HANDOVER.md).
