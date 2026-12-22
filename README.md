# Youth Disorder Mapping — ETL Pipeline

**Northumbria Police Business Challenge · University of Sunderland**

A data integration backend that enables authorised partner-agency staff to import people and incident data into the existing Youth Disorder Mapping system. It standardises incoming files, identifies invalid records, avoids duplicates and links related information. Developed as an academic project and tested with synthetic data.

## How it works

```mermaid
flowchart TD
    A["CSV · JSON · Excel"] --> I{"Import access authorised?"}
    I -->|"Yes"| B["Extract, standardise and validate"]
    I -->|"No"| J["Request denied"]
    B -->|"Valid rows available"| C{"Review and confirm"}
    B -->|"Validation fails"| D["Report errors"]
    C -->|"Confirm or Cancel"| K{"Access rechecked"}
    K -->|"Authorised · Confirm"| E["Match and load records"]
    K -->|"Authorised · Cancel"| F["Cancelled"]
    K -->|"Denied"| J
    E --> G["Dataverse"]
    G --> H["Power Apps"]
```

The pipeline separates validation from loading, allowing users to review data quality before committing records. Existing people, addresses and incidents are reused where matching rules permit. The backend checks agency access before Submit, Confirm and Cancel.

## Technology & contribution

| Technology | Role |
|---|---|
| Power Automate | Import orchestration, request authorisation and scheduled cleanup |
| Office Scripts (TypeScript) | Data normalisation, matching and load planning |
| Microsoft Dataverse | Relational data storage, import tracking and agency-level permissions |
| Excel Online / OneDrive for Business | File processing and temporary staging |
| Power Apps | Existing application |

**My contribution:** Designed, implemented and tested the ETL backend, including data validation, duplicate prevention, relational loading, import control and temporary file management. Solution **1.0.0.8** adds agency-based request authorisation and increases both result columns from 2,000 to 100,000 characters.

**Related contribution:** [Community Safety Analytics Dashboard](https://github.com/htutmyatoo/community-safety-dashboard) — proposed analytics and dashboard improvements for the same Power Apps system.

## System testing

Functional testing before the security update covered the following core scenarios using synthetic data in the university environment.

| Test case | Description | Expected output | Actual output | Result |
|---|---|---|---|---|
| Multi-format integration | Import People and Incidents using CSV, JSON and XLSX | Supported formats processed and valid records persisted | Valid records imported from all three formats and visible in the application | Passed |
| Relational integrity | Import connected people, addresses and incidents | Create missing records and links; reuse existing records | Person–address links created; existing addresses reused; one incident linked to two people | Passed |
| Duplicate prevention | Replay existing records across formats and replan an existing incident | No duplicate records or relationships | Mixed replay: 1 unchanged, 1 imported; incident replay: 0 planned operations | Passed |
| Partial import | Submit a batch containing valid and invalid rows | Import accepted rows and reject invalid rows with reasons | 1 source row imported, 2 rejected; Partial success | Passed |
| Invalid file handling | Submit malformed JSON | Reject file without writing target records | Failed; no target records created | Passed |
| Cancellation | Cancel a pending import after validation | Cancelled; no target records written | Cancelled; 0 imported; validation preview retained | Passed |
| Staging lifecycle | Run scheduled cleanup for expired Excel workbooks | Remove expired temporary files | Staging folder cleared after scheduled cleanup | Passed |

These results summarise earlier development-stage checks. Access-control configuration and security acceptance testing remain outstanding; see the [developer handover](DEVELOPER_HANDOVER.md).

The manual **YDM - Test File Upload** flow is disabled for handover. Developers can temporarily enable it in the configured development environment, with team agreement, to test the pipeline independently of the frontend. See the [quick integration test](FRONTEND_INTEGRATION.md#quick-integration-test).

## Repository

| Component | Type | Purpose | Source / Location |
|---|---|---|---|
| YDM - Import Data | Automated cloud flow | Orchestrates agency access checks, validation, confirmation, cancellation and data loading | [import-data.json](power-automate/import-data.json) |
| YDM - Cleanup Staging | Scheduled cloud flow | Removes expired temporary Excel workbooks | [cleanup-staging.json](power-automate/cleanup-staging.json) |
| YDM - Test File Upload | Instant cloud flow | Tests the ETL pipeline independently of the frontend (disabled) | [test-upload.json](power-automate/test-upload.json)|
| Normalize Import | Office Script (TypeScript) | Standardises and validates CSV, JSON and Excel data | [normalize-import.ts](office-scripts/normalize-import.ts) |
| Plan Import | Office Script (TypeScript) | Resolves existing records, prevents duplicates and generates load plans and results | [plan-import.ts](office-scripts/plan-import.ts) |
| Frontend Integration | Developer documentation | Defines UI requirements, Dataverse mappings and integration testing | [FRONTEND_INTEGRATION.md](FRONTEND_INTEGRATION.md) |
| Developer Handover | Developer documentation | Summarises completed updates and outstanding system configuration | [DEVELOPER_HANDOVER.md](DEVELOPER_HANDOVER.md) |

The backend is configured in the **Youth Disorder Mapping** Power Platform solution. The development environment uses university OneDrive for Business. See the [developer handover](DEVELOPER_HANDOVER.md) for operational deployment and remaining configuration.
