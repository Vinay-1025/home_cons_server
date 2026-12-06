# REST API Reference (`/api/v1`)

All endpoints except `/health` and `/auth/*` public routes require `Authorization: Bearer <accessToken>`. Project-scoped routes enforce ownership/membership authorization on every request.

## Authentication (`/api/v1/auth`)

| Method | Endpoint | Description |
| --- | --- | --- |
| POST | `/auth/register` | Register homeowner account & issue token pair |
| POST | `/auth/login` | Authenticate & issue access + refresh tokens |
| POST | `/auth/refresh` | Rotate refresh token and issue new access token |
| POST | `/auth/logout` | Revoke active refresh token (or `allSessions: true`) |
| POST | `/auth/forgot-password` | Generate 1-hour password reset token |
| POST | `/auth/reset-password` | Reset password and revoke existing sessions |
| GET | `/auth/me` | Fetch current user profile & preferences |
| PATCH | `/auth/me` | Update profile, theme preference, notification settings |

## Projects (`/api/v1/projects`)

| Method | Endpoint | Description |
| --- | --- | --- |
| GET | `/projects` | List projects owned by or shared with current user |
| POST | `/projects` | Create a new construction project |
| GET | `/projects/:projectId` | Get project details |
| PATCH | `/projects/:projectId` | Update project settings (budget, areaSqFt, currency) |
| DELETE | `/projects/:projectId` | Archive project |
| GET | `/projects/:projectId/dashboard` | Aggregated Home Dashboard payload |

## Construction Sections & Tasks

| Method | Endpoint | Description |
| --- | --- | --- |
| GET | `/projects/:projectId/sections` | List user-defined sections (`?includeArchived=true`) |
| POST | `/projects/:projectId/sections` | Create section (supports optional `parentSectionId`) |
| PATCH | `/projects/:projectId/sections/reorder` | Persist section display order / nesting |
| GET | `/projects/:projectId/sections/:sectionId/overview` | Section overview metrics, budget, workdays, stopped days |
| GET | `/projects/:projectId/sections/:sectionId/tabs` | All 9 section-scoped tab records |
| PATCH | `/projects/:projectId/sections/:sectionId` | Edit section details |
| POST | `/projects/:projectId/sections/:sectionId/archive` | Archive section safely |
| POST | `/projects/:projectId/sections/:sectionId/complete` | Complete section & create `WorkCompletionSummary` |
| POST | `/projects/:projectId/sections/:sectionId/reopen` | Reopen completed section with audit trail |
| GET/POST | `/projects/:projectId/sections/:sectionId/tasks` | List or create section subtasks |
| PATCH/DELETE | `/projects/:projectId/sections/:sectionId/tasks/:taskId` | Update or archive subtask & recalculate progress |

## Daily Work Logs & Work Stoppages

| Method | Endpoint | Description |
| --- | --- | --- |
| GET/POST | `/projects/:projectId/work-logs` | Filterable paginated daily work diary |
| PATCH/DELETE | `/projects/:projectId/work-logs/:logId` | Edit (with optimistic version check) or archive log |
| GET/POST | `/projects/:projectId/stoppages` | Record/list work stoppages (section or entire project) |
| PATCH | `/projects/:projectId/stoppages/:stoppageId` | Update stoppage / record actual restart date |

## Labour & Materials

| Method | Endpoint | Description |
| --- | --- | --- |
| GET/POST | `/projects/:projectId/workers` | Worker directory with earned & pending wage totals |
| GET | `/projects/:projectId/workers/:workerId/history` | Worker attendance & section history |
| GET/POST | `/projects/:projectId/attendance` | Log attendance & auto-calculate wages |
| PATCH | `/projects/:projectId/attendance/:attendanceId/override-wage` | Override wage with required reason & audit entry |
| GET/POST | `/projects/:projectId/materials` | Material catalog, optional inventory & supplier price comparison |
| GET/POST | `/projects/:projectId/suppliers` | Supplier directory with outstanding balances |
| GET | `/projects/:projectId/suppliers/:supplierId/history` | Supplier purchase history |

## Financial Management

| Method | Endpoint | Description |
| --- | --- | --- |
| GET | `/projects/:projectId/finance/overview` | Canonical financial totals (`?sectionId=`) |
| GET/POST | `/projects/:projectId/purchases` | Multi-item purchase invoices with partial payments |
| GET/POST | `/projects/:projectId/expenses` | Standalone expenses |
| GET/POST | `/projects/:projectId/payments` | Record payments against purchases, expenses, wages, or advances |
| GET | `/projects/:projectId/transactions` | Multi-filter canonical transaction ledger |
| POST | `/projects/:projectId/transactions/adjustment` | Record refunds, credits, or adjustments |
| GET/POST | `/projects/:projectId/budgets` | Section/category budget allocations |

## Cloudinary Media, Documents, Insights, Reports & Offline Sync

| Method | Endpoint | Description |
| --- | --- | --- |
| POST | `/projects/:projectId/attachments/upload` | Multipart upload to private Cloudinary storage |
| POST | `/projects/:projectId/attachments/presign` | Generate signed direct-upload params for Cloudinary |
| GET | `/projects/:projectId/attachments` | List media with time-limited signed URLs |
| GET/POST | `/projects/:projectId/documents` | Categorized document repository |
| GET | `/projects/:projectId/insights/grid` | Filterable & sortable section grid |
| GET | `/projects/:projectId/insights/timeline` | Unified chronological event stream |
| GET | `/projects/:projectId/insights/calendar` | Monthly calendar day statuses |
| GET | `/projects/:projectId/insights/calendar/:date` | Activity breakdown for specific date |
| GET | `/projects/:projectId/insights/analytics` | Real-data progress, cost/sq.ft., spending & trends |
| GET | `/projects/:projectId/search?q=...` | Global project search |
| GET/POST | `/projects/:projectId/milestones` | Project milestones |
| GET | `/projects/:projectId/notifications` | User project notifications |
| GET | `/projects/:projectId/reports/:reportType` | Reports in `json`, `csv`, `xlsx`, or `pdf` (`?format=`) |
| POST | `/projects/:projectId/sync/batch` | Idempotent offline batch sync (`clientGeneratedId`) |
