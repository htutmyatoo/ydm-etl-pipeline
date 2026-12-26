# YDM ETL — Incident Investigation and Reliability Improvements

**Date:** 24 December 2026  
**Project:** Northumbria Police — Youth Disorder Mapping (YDM)

## 1. Incident report

During multi-agency acceptance testing, a Together for Children tester reported that the application displayed "No response from the import service" and the following batches could not complete validation.

| Test | Observed result |
| --- | --- |
| TEST-TFC-03 (Y3) — JSON incident import | Failed; zero records imported. |
| TEST-TFC-N4 (Y2) — CSV people import | Failed import and an additional Draft batch; the intended confirmation test could not proceed. |

### Investigation

- Agency access checks and file extraction succeeded.
- `Transform_Data` failed with Excel Online HTTP 502 (Bad Gateway), following approximately 12–14 minutes of retries.
- Subsequent independent submissions through the test upload flow and Power Apps successfully reached validation.

The evidence identifies the Excel Online connector as the failing action, but does not establish the underlying cause. The failure may have been intermittent.

## 2. Improvements

### Configurable validation and import execution

The Office Scripts retain mandatory data integrity checks and support configurable synthetic-only validation. Incident-person field mappings are aligned between normalisation and planning.

| Environment variable | Default | Purpose |
| --- | --- | --- |
| `ydm_SyntheticOnlyImport` | Yes | Enforce approved synthetic data conventions during validation and confirmation. |
| `ydm_ExecuteWrites` | No | Enable actual Dataverse writes when authorised; otherwise generate a dry-run manifest. |

Synthetic mode checks approved fictional names, ZZ postcodes, synthetic address/location tags and `SYNTH-` or `TEST-` incident references. Non-compliant preview rows are redacted. General field, identity and relationship checks remain in effect regardless of the mode.

The student environment must use synthetic data only. LA IT may disable synthetic mode following the required DPIA and approval. The flag is a safeguard, not a substitute for using verified synthetic input files.

### Bounded retry policy

| Policy | Retries | Interval | Minimum | Maximum |
| --- | --- | --- | --- | --- |
| Exponential | 2 | `PT30S` | `PT15S` | `PT1M` |

Applied to `Transform_Data`, `Prepare_Lookups`, `Generate_Load_Plan` and `Summarise_Import`. This limits waiting between attempts for transient service failures without changing Dataverse write retry behaviour.

### Centralised error handling

```mermaid
flowchart LR
    A[Route Request] -->|Failed or timed out| B[Handle ETL Failure]
    B --> C[Resolve Error Message]
    C --> D{Failure stage}
    D -->|Validation| E[Save Validation Result]
    D -->|Import| F[Merge Import Result]
    D -->|Other or already final| G[Preserve batch]
    E --> H[Terminate as Failed]
    F --> H
    G --> H
```

| Error or outcome | Handling |
| --- | --- |
| Invalid import file | Safe, specific validation message for recognised HTTP 400 errors. |
| Technical validation failure | Mark batch Failed and save diagnostic result. |
| Technical import failure | Mark an active importing batch Needs review and preserve existing results. |
| Record-level outcome | Explain validation rejection, matching conflicts, unchanged records and incomplete write operations. |
| Unexpected failure | Safe fallback message and run reference; detailed diagnostics remain in restricted run history. |

The existing result columns and JSON contracts are retained. No additional Dataverse columns are required. Agency authorisation, duplicate prevention, owner-team bindings and load dependencies are preserved.

## 3. Verification

| Verification | Result |
| --- | --- |
| Independent CSV and JSON submissions | Passed |
| Synthetic-mode enforcement and corrected synthetic incident reference | Passed |
| User-facing errors for missing columns, invalid CSV and nested JSON | Passed |
| Record-level planning and execution outcome messages | Passed in local simulations |
| Configurable write control and actual Dataverse import | Passed |
| Retry policy configuration for all four scripts | Verified in exported flow; transient failure behaviour not retested |
| Multi-agency acceptance testing | Pending team retest |

## 4. Acceptance testing

Keep both environment variables enabled for end-to-end synthetic import testing. Disable `ydm_ExecuteWrites` for dry runs. After changing a variable, refresh the flow and verify the effective setting before testing.

Resume multi-agency testing using fresh synthetic batches. The HTTP 502 root cause remains unconfirmed and should be investigated if the failure recurs.

**Implementation:** [Power Automate flow](power-automate/import-data.json) · [Office Scripts](office-scripts/)
