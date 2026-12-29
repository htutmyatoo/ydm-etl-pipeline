# Youth Disorder Mapping — ETL Pipeline

**Northumbria Police Business Challenge · University of Sunderland**

A data integration backend for the Youth Disorder Mapping system. Authorised partner-agency staff can import People and Incidents data through Power Apps, with standardisation, validation, same-agency duplicate prevention and relational loading into Dataverse. Developed as an academic project using synthetic data.

## How it works

```mermaid
flowchart TD
    A["Power Apps · CSV, JSON or XLSX upload"] --> B{"Submit authorised?"}
    B -->|"Yes"| C["Extract, normalise and validate"]
    B -->|"No"| X["Request denied"]
    C -->|"Valid rows available"| D["Review validation results"]
    C -->|"No valid rows"| F["Failed · validation feedback"]
    D --> E{"Confirm or cancel authorised?"}
    E -->|"Confirm"| G["Match records and generate load plan"]
    E -->|"Cancel"| H["Cancelled"]
    E -->|"Denied"| X
    G --> I{"Writes enabled and plan executable?"}
    I -->|"Yes"| J["Execute approved plan and summarise"]
    I -->|"No"| K["Dry-run result · awaiting confirmation"]
    J --> L["Dataverse · records and relationships"]
    L --> M["Power Apps · results and history"]
    F --> M
    H --> M
    K --> M
```

Validation and loading are separate stages. Existing records are reused within the authorised agency where matching rules permit. Power Apps displays the saved preview and results. See [Frontend Integration](FRONTEND_INTEGRATION.md) for the interface contract.

## Power Apps interface

**Import upload**

![Power Apps import upload form](evidence/import-upload-ui.png)

**Import history**

![Power Apps import history and batch outcomes](evidence/import-history.png)

## Technology & contribution

| Technology | Role |
|---|---|
| Power Automate | Import orchestration, request authorisation, error handling and scheduled cleanup |
| Office Scripts (TypeScript) | Data normalisation, matching and load planning |
| Microsoft Dataverse | Relational data storage, agency-level permissions and import tracking (100,000-character result columns) |
| Excel Online / OneDrive for Business | File processing and temporary staging |
| Power Apps | Import wizard, validation review, results and history |

**My contribution:** Designed, implemented and tested the ETL backend, including validation, duplicate prevention, relational loading, authorisation, reliability controls and staging management. The system developer implemented the Power Apps interface.

**Related contribution:** [Community Safety Analytics Dashboard](https://github.com/htutmyatoo/community-safety-dashboard) — proposed analytics and dashboard improvements for the same Power Apps system.

## Import controls and reliability

### Configurable import controls

| Environment variable | Default | Purpose |
|---|---|---|
| `ydm_SyntheticOnlyImport` | Yes | Enforce synthetic-only checks during validation and confirmation; redact non-compliant preview rows |
| `ydm_ExecuteWrites` | No | Enable approved Dataverse writes; otherwise save a dry-run result |

General data integrity checks remain active in both modes. Only verified synthetic data is used in the university environment.

### Bounded retry policy

```mermaid
flowchart LR
    A["Run Office Script"] --> B{"Outcome"}
    B -->|"Succeeded"| C["Continue processing"]
    B -->|"Retryable failure"| D{"Retries available?"}
    D -->|"Yes"| E["Exponential backoff"]
    E --> A
    D -->|"No"| F["Centralised error handler"]
    B -->|"Non-retryable failure"| F
```

Applied to `Transform_Data`, `Prepare_Lookups`, `Generate_Load_Plan` and `Summarise_Import`: **2 retries**, 30-second interval, 15-second minimum, 1-minute maximum. The policy applies to script execution, not Dataverse writes.

### Centralised error handling

```mermaid
flowchart TD
    A["Route Request failed or timed out"] --> B["Handle ETL Failure · resolve safe error message"]
    B --> C{"Failure stage"}
    C -->|"Validation"| D["Failed · save validation result"]
    C -->|"Active import"| E["Needs review · preserve and merge import results"]
    C -->|"Other / already final"| F["Preserve batch"]
    D --> G["Terminate as Failed"]
    E --> G
    F --> G
```

Recognised errors return specific, user-friendly messages; unexpected errors return a safe fallback and run reference. Technical diagnostics remain in restricted run history. See the [engineering log](REPORT_LOG_2026-12-24.md) for implementation details.

## System testing

Selected functional and configuration checks using synthetic data. Evidence is shared across related test cases.

| Test case | Description | Expected output | Actual output | Result | Evidence |
|---|---|---|---|---|---|
| Multi-format integration | Import People and Incidents using CSV, JSON and XLSX | Supported formats processed and valid records persisted | Valid records imported from all three formats and visible in the application | Passed | [History](evidence/import-history.png), [Person profile](evidence/person-relational-links.png) |
| Relational integrity | Import connected people, addresses and incidents | Create missing records and links; reuse existing records | Person–address links created; existing addresses reused; one incident linked to two people | Passed | [Person profile](evidence/person-relational-links.png), [Incident involvements](evidence/incident-multiple-involvements.png) |
| Duplicate prevention | Replay existing records across formats and replan an existing incident in the same agency | No duplicate records or relationships | Mixed replay: 1 unchanged, 1 imported; incident replay: 0 planned operations | Passed | [Replay results](evidence/duplicate-prevention-results.png), [History](evidence/import-history.png) |
| Validation preview | Submit People data with valid and invalid rows | Display row-level validation before confirmation | 1 valid, 1 rejected; rejection reason displayed | Passed | [Review](evidence/validation-preview.png) |
| Partial import | Submit and confirm a batch containing valid and invalid rows | Import accepted rows and reject invalid rows with reasons | 1 source row imported, 2 rejected; Partial success | Passed | [Results](evidence/partial-import-results.png), [History](evidence/import-history.png) |
| Invalid file handling | Submit malformed JSON or inconsistent CSV | Reject file without writing target records; display safe feedback | Failed; 0 imported; specific CSV column-count error shown | Passed | [History](evidence/import-history.png), [CSV error](evidence/invalid-csv-results.png) |
| Cancellation | Cancel a pending import after validation | Cancelled; no target records written | Cancelled; 0 imported | Passed | [Cancellation](evidence/cancellation-results.png) |
| Staging lifecycle | Run scheduled cleanup for expired Excel workbooks | Remove expired temporary files | Cleanup succeeded; staging folder cleared | Passed | [Cleanup run](evidence/staging-cleanup-run.png), [Staging folder](evidence/staging-folder-empty.png) |
| Synthetic-mode enforcement | Submit a non-compliant synthetic incident reference, then correct it | Reject non-compliant rows; accept valid synthetic rows | Invalid reference rejected; corrected reference accepted | Passed | [Verification log](REPORT_LOG_2026-12-24.md#3-verification) |
| Configurable write control | Test dry-run and enabled write modes | No target writes in dry-run mode; authorised records loaded when enabled | Dry-run planning and actual Dataverse import verified | Passed | [Verification log](REPORT_LOG_2026-12-24.md#3-verification) |
| Bounded retries | Inspect Office Script retry configuration | All four actions use the bounded policy | All four action configurations verified in the exported flow | Verified | [Verification log](REPORT_LOG_2026-12-24.md#3-verification), [Flow](power-automate/import-data.json) |

**Evidence note:** Where screenshot summary counts differ from individual row outcomes, the row-level results are used in the table.

## Repository

| Component | Type | Purpose | Source / Location |
|---|---|---|---|
| YDM - Import Data | Automated cloud flow | Orchestrates agency access checks, validation, confirmation, cancellation, data loading and centralised error handling | [import-data.json](power-automate/import-data.json) |
| YDM - Cleanup Staging | Scheduled cloud flow | Removes expired temporary Excel workbooks | [cleanup-staging.json](power-automate/cleanup-staging.json) |
| YDM - Test File Upload | Instant cloud flow | Independent developer testing utility (disabled in solution export) | [test-upload.json](power-automate/test-upload.json) |
| Normalize Import | Office Script (TypeScript) | Standardises and validates CSV, JSON and Excel data | [normalize-import.ts](office-scripts/normalize-import.ts) |
| Plan Import | Office Script (TypeScript) | Resolves existing records, prevents duplicates and generates load plans and results | [plan-import.ts](office-scripts/plan-import.ts) |
| Frontend Integration | Integration record | Import wizard contract, Dataverse mappings and integration testing | [FRONTEND_INTEGRATION.md](FRONTEND_INTEGRATION.md) |
| Developer Handover | Project record | Backend integration, security configuration and deployment notes | [DEVELOPER_HANDOVER.md](DEVELOPER_HANDOVER.md) |
| Incident investigation and improvements | Engineering log | Reliability design, investigation and verification record | [REPORT_LOG_2026-12-24.md](REPORT_LOG_2026-12-24.md) |
| Test evidence | Screenshots | Selected functional and regression test results | [evidence/](evidence/) |

The backend runs in the **Youth Disorder Mapping** Power Platform solution, with OneDrive for Business used for file processing and temporary staging in the university environment.
