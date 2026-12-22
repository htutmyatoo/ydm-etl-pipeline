# Developer Handover

**Youth Disorder Mapping · Solution 1.0.0.8**

The ETL backend is implemented for frontend integration. The following configuration and deployment work remains with the system developer and LA IT.

## Backend updates

| Component | Update |
|---|---|
| Import Batch | Validation Result (`ydm_validationresult`) and Import Result (`ydm_importresult`) increased from 2,000 to 100,000 characters. The 100-row parser limit remains; oversized results must fail safely. |
| YDM - Import Data | Added `Validate Import Access` before Submit, Confirm and Cancel. It checks the creator, requester, active agency, business unit, team membership and row version. Unauthorised or stale requests are blocked. |
| Flows | Removed the obsolete **YDM - ETL - Import Data**. **YDM - Test File Upload** is disabled but retained for controlled testing. |

## Security configuration

Create the following Dataverse roles using their exact names and assign them through approved, non-default agency Owner teams.

| Role | Access scope |
|---|---|
| `YDM Import Operator` | Create and write own batches; read batches within the agency BU. |
| `YDM Agency Import Admin` | Create own batches; read/write within the agency BU, including confirming or cancelling eligible pending batches. |
| `YDM Central Import Admin` | Administer eligible batches across explicitly authorised agency BUs only. |

Existing YDM Admin access or direct role assignment alone does not meet the flow's authorisation checks.

| Configuration | Required action |
|---|---|
| Agencies and teams | Set each active agency's `ydm_businessunitid`. Assign approved users to the relevant Owner teams; central admins require explicit membership in each authorised agency BU. Maintain exactly one qualifying **YDM Record Owner** team per agency for imported records. |
| Batch permissions | Grant required lookup and append access. Avoid unnecessary Delete, Assign, Share and organisation-wide privileges. Create batches in the correct agency BU under the actual user's identity; issue requests using the signed-in user's Dataverse connection. |
| Data integrity | Protect backend-owned status, counts, results and completion fields. Enforce agency ownership, Draft creation, valid state transitions and immutable submitted files/details server-side. Add an atomic, version-bound claim before loading; the existing row-version check is not atomic. |
| Auditing | Enable auditing at environment, Import Batch table and relevant column levels with approved retention. Restrict access to audit and run history, protect sensitive inputs/outputs, and record request, actor, agency, batch and outcome. |

See [Frontend Integration](FRONTEND_INTEGRATION.md) for app requirements.

## Operational deployment

The demo currently uses the developer's university OneDrive for Business and connections. LA IT should provision approved shared storage and an organisation-managed execution identity before operational use.

| Dependency | Migration |
|---|---|
| Storage | Recreate `YDM-ETL-Staging` and a blank `YDM-ETL-Processor.xlsx` in an approved shared SharePoint document library. |
| Office Scripts | Recreate [Normalize Import](office-scripts/normalize-import.ts) and [Plan Import](office-scripts/plan-import.ts) from the repository source and save them to the shared library. |
| Cloud flows | Reconfigure **YDM - Import Data** and **YDM - Cleanup Staging** for the shared locations, including **Run script from SharePoint library** actions and managed connections with appropriate permissions and licensing. |

## Testing and demonstration

Retain the existing synthetic Demo Northbridge records as evidence for the final report and demonstration. Further controlled synthetic testing may use the existing development environment with team agreement. Remove new test records and test-only links when no longer needed; use a separate environment for destructive tests or major changes.

Functional tests passed before the security update. Security configuration and acceptance testing remain outstanding. All synthetic records must be excluded from operational deployment.
