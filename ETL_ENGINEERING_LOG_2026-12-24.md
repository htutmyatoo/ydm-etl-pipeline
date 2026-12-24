# YDM ETL — Incident Investigation and Reliability Improvements

**Date:** 24 December 2026  
**Project:** Northumbria Police — Youth Disorder Mapping (YDM)  
**Scope:** ETL backend, Office Scripts and Power Automate error handling

## 1. Reported issue

During multi-agency acceptance testing, a Together for Children tester reported that two import batches could not complete validation. The application displayed **“No response from the import service”** and testing was paused.

| Test | Scenario | Observed result |
| --- | --- | --- |
| TEST-TFC-03 (Y3) | JSON incident import with a person involvement | Batch eventually marked Failed; no records imported. |
| TEST-TFC-N4 (Y2) | CSV people import to prepare a batch for another user's authorisation test | One Failed batch and one Draft batch; the intended confirmation test could not proceed. |

The system developer checked the flow history and confirmed that the new agency access checks passed. Both affected submissions failed at `Transform_Data` (Excel Online — Run script) with HTTP 502 Bad Gateway after approximately 12–14 minutes of retries.

## 2. Investigation and findings

| Investigation | Finding |
| --- | --- |
| Authorisation and batch history | A separate rejected-authorisation run was identified, but it did not belong to the affected tester's two failed imports. |
| Failed flow run | `Set_Validating` and `Extract_Data` succeeded. `Transform_Data` failed; `Save_Validation_Results` was skipped, explaining the missing validation counts. |
| Excel staging | `Stage_Excel_Workbook` was skipped as expected for CSV/JSON submissions; these formats use the existing processor workbook. |
| Independent reproduction | Subsequent submissions through the test upload flow and Power Apps reached Awaiting confirmation. The same JSON incident input returned structured validation errors instead of HTTP 502. |
| Workbook and Office Scripts | The Excel web script pane showed a third-party-cookie-related error. This concerns the interactive browser session and does not establish the cause of the cloud connector failure. |

**Conclusion:** The reported failure occurred at the Excel Online connector, after successful access checks and file extraction. The subsequent successful submissions suggest the service/configuration issue may have been intermittent. A permanent underlying cause was not established; workbook locking, connector availability and permissions were not conclusively ruled out. The separate data-validation rejection was identified as an application-level restriction, not proof of the original HTTP 502 cause.

## 3. Office Script validation update

The JSON test used a realistic fictional incident reference rather than the original fixture convention. It was rejected by the synthetic-only validation rules, which unnecessarily restricted acceptance testing.

Both Office Scripts were updated in [pull request #1](https://github.com/htutmyatoo/ydm-etl-pipeline/pull/1).

| Rule | Previous restriction | Revised validation |
| --- | --- | --- |
| Person identity | Prescribed Demo Northbridge names | Required names and valid identity fields |
| Date of birth | Artificial minimum age of nine | Valid calendar date, not in the future |
| Structured address | Synthetic tag, Northbridge and ZZ postcode | Required address components and structurally valid UK postcode |
| Incident number | SYNTH- prefix | Stable non-empty reference, maximum 20 characters, normalised to uppercase |
| Location and summary | Synthetic tags | Meaningful location, summary or structured address |
| Incident involvement | Synthetic fixture identity | Required person reference, names, DOB and role; unique existing same-agency person match |

The changes preserve agency authorisation, owner-team bindings, duplicate checks, existing-record conflict handling and load dependencies. They also restore incident-person field mapping in the exported normaliser, which appeared older than the live script.

**Verification:** 15 isolated regression checks passed, covering CSV, JSON and mocked XLSX inputs, legacy fixtures, invalid values, duplicate prevention, valid involvement and cross-agency/mismatched identity rejection. The PR was created against the repository baseline; the live Office Scripts must be compared and retested before replacement. At the time of documentation, the default-branch normaliser still contained the previous restrictions. Real operational data remains outside the approved synthetic testing scope.

## 4. Bounded retry policy

The default retries delayed error reporting. A bounded exponential policy was configured in the flow to tolerate brief connector failures while reducing prolonged waits.

| Setting | Configuration |
| --- | --- |
| Policy | Exponential interval |
| Count | 2 retries (3 attempts including the original) |
| Base interval | PT30S |
| Minimum interval | PT15S |
| Maximum interval | PT1M |

Target Office Script actions: `Transform_Data`, `Prepare_Lookups`, `Generate_Load_Plan` and `Summarise_Import`. These actions calculate outputs rather than create Dataverse records directly. Record-write retry semantics were not changed.

The estimated retry delay is 45–90 seconds, excluding action execution time. This is not a guaranteed overall runtime or a fix for the underlying HTTP 502 error.

Reference: [Microsoft — robust error handling](https://learn.microsoft.com/power-automate/guidance/coding-guidelines/error-handling).

## 5. Centralised failure handling

The agreed design consolidates the separate `Handle_Validation_Failure` and `Handle_Import_Failure` paths into one `Handle_ETL_Failure` scope after `Route_Request`. The implementation guide was prepared to reuse the existing result columns and protect partially executed imports.

```mermaid
flowchart TD
    A["Route Request: Submit / Confirm / Cancel"] -->|Failed or timed out| B["Find Failed Actions"]
    B --> C["Failed Action / Error Code"]
    C --> D["Build Error Result"]
    D --> E["Get Failed Batch"]
    E --> F{"Failure stage and current batch state"}
    F -->|Validation| G["Save Validation Result; mark Failed"]
    F -->|Import execution| H["Merge Import Result; mark Needs review"]
    F -->|Other or already final| I["Preserve current batch"]
    G --> J["Terminate as Failed"]
    H --> J
    I --> J
```

| Failure | Error response | Batch state |
| --- | --- | --- |
| Validation technical failure | Save sanitised JSON in Validation Result | Failed |
| Import execution failure | Merge error fields into Import Result, preserving the existing manifest and write outcomes | Needs review if still Importing |
| Unauthorised request | Existing pre-routing authorisation rejection | No unauthorised batch modification |
| Normal row-level validation rejection | Existing validation rows and error arrays | Existing validation behaviour |

**Illustrative output:**

```json
{
  "version": 2,
  "errorCode": "SERVICE_UNAVAILABLE",
  "error": "The import service is temporarily unavailable. Please try again later.",
  "stage": "Validation",
  "failedAction": "Transform_Data",
  "httpStatus": 502,
  "runId": "example-run-id"
}
```

The error catalogue distinguishes service unavailability, throttling, processing timeouts, execution failures and unexpected errors. HTTP 400 is not automatically treated as an invalid file. The Build Error Result Compose action exposes a sanitised diagnostic summary in run history, while the frontend reads the existing Validation Result or Import Result column. No new Dataverse columns or Office Scripts are required for error reporting. Raw technical details remain in restricted flow run history.

The central handler's run-after behaviour and guarded updates must be confirmed in the live environment before relying on the migration. Individual loop failures may still require inspection inside the original action.

## 6. Verification and outstanding work

| Item | Status / evidence |
| --- | --- |
| Independent submissions via test upload and UI | Passed — reached Awaiting confirmation. |
| Generalised Office Script validation | 15 local regression checks passed; PR created. Live deployment and integration testing not confirmed. |
| Bounded retry settings | Configuration reported completed; behaviour under an actual transient failure not yet verified. |
| Central failure-handling scope | Design and implementation guide completed; live test outcome not yet provided. |
| Technical-failure test fixture | Prepared: `people-validation-failure-test.json` contains a deliberately unsupported nested JSON object; expected outcome is Failed, zero imported records and a sanitised error. |
| Together for Children Y2/Y3 retest | Pending tester confirmation after deployment. |
| HTTP 502 root cause | Unresolved; monitor connector availability if the error recurs. |

The next acceptance milestone is to verify the updated central handler through a synthetic failed submission, regress normal Submit/Confirm behaviour, and resume the previously blocked multi-agency tests. Export the updated solution and synchronise the repository after live verification.
