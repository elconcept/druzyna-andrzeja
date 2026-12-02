# AI Module (LLM Service)

The module generates formal letters and student applications in DOCX format from case details, student data and related legal provisions.

## 1. Architecture and Integration

### Case application API

`src/core_service/framework/api/endpoints/cases.py` exposes these operations.

| Endpoint | Result |
| --- | --- |
| `POST /api/cases/{caseId}/applications` | Saves an `IN_PROGRESS` application, queues generation and returns `202` with its ID. A missing or unpublished template returns `404`. Invalid values return `422` with the field names. |
| `GET /api/cases/{caseId}/applications` | Lists each `ApplicationRepresentation` and its generation status. |
| `GET /api/cases/{caseId}/applications/{applicationId}/download-url` | Returns a presigned DOCX URL for a `GENERATED` application, otherwise `409`. |
| `DELETE /api/cases/{caseId}/applications/{applicationId}` | Deletes the application and its file. |

`NewApplication` (`src/core_service/application/dtos/applications.py`) carries a published template's `templateId`, the situation `description` and `fieldValues`. The administrator supplies the template's `instructions`, fields and DOCX file in object storage. `ApplicationTemplate.validate_field_values` in `src/core_service/domain/entities/application_template.py` checks the submitted values.

The application keeps a copy of the template name (`template_name`). Deleting the template sets `template_id` to `NULL`. The frontend displays the template name while `name` is `null`. The LLM generates the name from the situation description (`prompts/application_name.md`), and the worker saves it with status `GENERATED`. `ApplicationGenerationStatus` in `src/core_service/domain/value_objects/applications.py` defines `IN_PROGRESS`, `GENERATED` and `FAILED`.

### Generation components

- `src/core_service/application/use_cases/applications.py` defines `AddApplication`, `GenerateApplication`, `FailApplicationGeneration`, `ListApplications`, `GetApplicationDownloadUrl` and `DeleteApplication`.
- `AddApplication` saves the application. In the same transaction, `PostgresApplicationGenerationScheduler` (`src/core_service/infrastructure/tasks/applications.py`) queues `generate_application` (`src/core_service/framework/workers/applications.py`). The worker runs `GenerateApplication`.
- `src/core_service/application/ports/applications.py` defines `ApplicationWriter` and `ApplicationRenderer`.

| Adapter | Responsibility |
| --- | --- |
| `LlmApplicationWriter` (`src/core_service/infrastructure/ai_services/application_writer.py`) | Renders `src/core_service/infrastructure/ai_services/prompts/application.md` with Jinja2, template instructions and case data. Uses `LlmChat` for content. A separate `write_name` call uses `src/core_service/infrastructure/ai_services/prompts/application_name.md`. |
| `LlmChat` (`src/core_service/infrastructure/ai_services/llm_chat.py`) | Calls the OpenAI-compatible chat endpoint on Vertex AI (GCP) or the OVMS `llm` container (on-premises and local, port 8083 in `just dev` and 8080 in the cluster). |
| `DocxApplicationRenderer` (`src/core_service/infrastructure/docx/docx_renderer.py`) | Renders the DOCX from storage in a `SandboxedEnvironment` and returns `bytes`. Inputs include field values, `current_date` and `paragraphs` (`CURRENT_DATE_TEMPLATE_VARIABLE` and `CONTENT_TEMPLATE_VARIABLE`). |
| `SqlaApplicationsRepository` (`src/core_service/infrastructure/relational_db/repositories/applications.py`) | Stores applications in `applications`. Deleting a case cascades to its applications. |
| `S3ApplicationsStorage` (`src/core_service/infrastructure/object_storage/repository.py`) | Stores DOCX files under `applications/{id}`. |

`LLM_SERVICE_*` variables configure the client (`src/core_service/shared/settings/ai_services.py`). Only `LLM_SERVICE_URL` (the base URL including `/v1`) is required. On GCP, `LLM_SERVICE_USE_GOOGLE_AUTH=true` enables a Workload Identity OAuth token through `src/core_service/infrastructure/ai_services/openai_client/google_auth.py`.

## 2. Application Templates

Administrators manage templates. Signed-in users can select published templates. Each use case checks the `Caller` through `check_can_manage_application_templates` or `check_can_read_published_application_templates` in `src/core_service/domain/services/application_template_access.py`.

Template endpoints live in `src/core_service/framework/api/endpoints/application_templates.py`.

- `GET /api/application-templates/published` returns published templates (`PublishedApplicationTemplate`) with descriptions and field definitions, without AI instructions. It is available to logged-in users.
- `GET /api/application-templates/published/search` searches published templates by name, optionally assisted by their descriptions; see [Template Descriptions](#5-template-descriptions).
- `GET /api/application-templates` and `GET /api/application-templates/{templateId}` return templates (`ApplicationTemplateRepresentation`) regardless of status.
- `POST /api/application-templates` accepts a template name, saves the template with default instructions and returns a presigned POST for uploading the DOCX file.
- `POST /api/application-templates/{templateId}/confirm-upload` reads the DOCX and inspects its variables outside the transaction. Under `SELECT ... FOR UPDATE`, `ApplicationTemplate.confirm_upload` creates default fields and moves a `NOT_UPLOADED` template to `DRAFT`. A missing file or repeated confirmation (including concurrent requests) returns `409`. An invalid DOCX template returns `422`.
- `PUT /api/application-templates/{templateId}` saves the name, instructions, description and fields from `ApplicationTemplateDetailsData`. Only a `DRAFT` accepts edits (otherwise `409`). Invalid fields or a suborganization without an organization return `422`.
- `POST /api/application-templates/{templateId}/publish` publishes a `DRAFT` template with non-empty instructions (`ApplicationTemplate.publish`, otherwise `409`).
- `POST /api/application-templates/{templateId}/unpublish` returns a published template to `DRAFT` (`409` otherwise).
- `GET /api/application-templates/{templateId}/download-url` returns a presigned URL for the DOCX file (`409` if the file has not been uploaded). The frontend uses it to download and preview the template.
- `POST /api/application-templates/{templateId}/description-generation` schedules description generation; see [Template Descriptions](#5-template-descriptions).
- `DELETE /api/application-templates/{templateId}` deletes the template and its file. Generated applications are kept, with `template_id` set to `NULL`.

`ApplicationTemplateStatus` (`src/core_service/domain/value_objects/application_templates.py`) starts at `NOT_UPLOADED`, then moves to `DRAFT`. Publishing and unpublishing switch between `DRAFT` and `PUBLISHED`. The `ApplicationTemplate` entity enforces these transitions in `src/core_service/domain/entities/application_template.py`.

The DOCX is a Jinja2 template for docxtpl. Put the heading, addressee, salutation, closing and signature in the template. Include `paragraphs` for the generated content. Rendering fills `current_date` automatically. `ApplicationTemplate.confirm_upload` turns each remaining variable into a field.

Each `ApplicationTemplateField` has a variable name, label, type, `required` and `passToAi`. It can also have a default value, `pattern` or `options`. Under `ApplicationTemplate.update_details` and `ApplicationTemplateField.check_config`, fields must match template variables exactly once. Defaults must pass the same validation as user input.

| Type | Rule |
| --- | --- |
| `TEXT` | Only text fields accept a regex `pattern`. It must be valid. If set, the whole value must match. |
| `NUMBER` | The number must be finite. |
| `SELECT` | `options` are required for this type and forbidden for others. The value must match one of them. |
| `DATE` | Use `dd.mm.yyyy`. |

`ApplicationTemplate.validate_field_values` checks submissions with `ApplicationTemplateField.accepts` for each field. Administrators edit AI instructions in Markdown. New templates use the defaults in `src/core_service/infrastructure/ai_services/prompts/application_template_instructions.md`.

**Implementation:** `src/core_service/application/use_cases/application_templates.py` defines `ListApplicationTemplates`, `GetApplicationTemplate`, `ListPublishedApplicationTemplates`, `AddApplicationTemplate`, `ConfirmApplicationTemplateUpload`, `UpdateApplicationTemplate`, `PublishApplicationTemplate`, `UnpublishApplicationTemplate`, `DeleteApplicationTemplate` and `GetApplicationTemplateDownloadUrl`.

`src/core_service/application/ports/application_templates.py` defines `ApplicationTemplateInspector` and `ApplicationTemplateInstructionsProvider`.

- `DocxTemplateInspector` (`src/core_service/infrastructure/docx/template_inspector.py`) reads DOCX variables in a `SandboxedEnvironment` and extracts paragraph and table-cell text for descriptions.
- `PromptsApplicationTemplateInstructionsProvider` (`src/core_service/infrastructure/ai_services/application_template_instructions.py`) supplies the default instructions.
- `SqlaApplicationTemplatesRepository` (`src/core_service/infrastructure/relational_db/repositories/application_templates.py`) uses the `application_templates` table. `S3ApplicationTemplatesStorage` (`src/core_service/infrastructure/object_storage/repository.py`) stores files under `application_templates/{id}`.

## 3. Application Generation Pipeline

1. `core` saves an `IN_PROGRESS` application and queues the Taskiq job in one transaction. Only the task arguments hold the `NewApplication` form data. The broker deletes the task row after execution.
2. The worker loads the template's instructions, fields and DOCX, plus provisions pinned to the case. It marks the application `FAILED` if the template is missing or unpublished, or if `ApplicationTemplate.validate_field_values` rejects the values under the current configuration.
3. Jinja2 renders the instructions followed by XML data blocks: `<dane_wniosku>` for fields marked `passToAi`, `<opis_sytuacji>` for the situation and `<podstawa_prawna>` for provisions.
4. The LLM writes the justification, then generates a short name in a separate call.
5. docxtpl inserts the generated text into the DOCX template.
6. The worker saves the name and file in their respective stores and sets `GENERATED`. The frontend polls while any application is `IN_PROGRESS` and downloads the finished file through a presigned URL.

If the LLM raises `ServiceUnavailable`, `SmartRetryMiddleware` retries with increasing delays using `locked_until` in `task_messages`. The application stays `IN_PROGRESS` between attempts. On the final failure it becomes `FAILED`. `is_last_attempt` in `infrastructure/tasks/connection.py` reads the `_retries` and `max_retries` labels.

Other errors or exceeding `MAX_APPLICATION_GENERATION_DELIVERIES` set `FAILED` immediately. If someone deletes the application or case during generation, the worker exits without saving a file.

## 4. Regulation Descriptions

Administrators can generate a 2–4 sentence description of a regulation for semantic search. It describes the subject, audience and main areas covered. It omits deadlines, amounts and unit numbers. The worker stores the description and its search vector together.

- **Generation status:** `DescriptionStatus` (`src/core_service/domain/value_objects/descriptions.py`, shared by regulations and templates): `NOT_REQUESTED`, `IN_PROGRESS`, `GENERATED`, `FAILED`, returned as `descriptionStatus` in `RegulationRepresentation`. Transitions are methods of the `Regulation` entity (`src/core_service/domain/entities/regulation.py`), shared with templates through `Describable` (`src/core_service/domain/entities/describable.py`).
- **Request on creation:** `POST /api/regulations` with `generateDescription: true` (administrator only, otherwise `403`) saves the regulation with description status `IN_PROGRESS`. After setting `PREPARED`, `PrepareRegulation` schedules description generation in the same transaction. The description uses the sections saved during preparation, without extracting the document again.
- **Regeneration:** `POST /api/regulations/{regulationId}/description-generation` (administrator only) sets `IN_PROGRESS` and schedules the task. It returns `409` if the regulation is not prepared or its description is already being generated.
- **Worker:** `generate_regulation_description` in `src/core_service/framework/workers/regulations.py` runs `GenerateRegulationDescription`. `create_description_source` in `src/core_service/domain/services/regulation_description.py` supplies the document name, up to `MAX_DESCRIPTION_HEADINGS` chapter and unit titles without numbers, and the first `MAX_DESCRIPTION_BEGINNING_CHARS` characters. The prompt lives in `src/core_service/infrastructure/ai_services/prompts/regulation_description.md`.
- **Vector updates:** The worker sets `regulations.description_vector` for generated text using `embedding-batch` on GCP. A manual edit (`PATCH /api/regulations/{regulationId}`, `UpdateRegulation`) calls `embedding` synchronously outside the transaction. An unavailable service returns `503` and leaves the regulation intact. Removing the description clears its vector.
- **Search:** `GET /api/regulations/search` (`SearchRegulations`) embeds the natural-language `query` through `embedding`. It accepts `threshold` (minimum similarity) and list filters `scope`, `documentType`, `organizationId` and `suborganizationId`. Results contain only regulations with description vectors. Each `RegulationSearchResult` includes the regulation and its cosine similarity (`score`), highest first.
- **Failures:** `ServiceUnavailable` retries the task, and `FAILED` is set only after the last attempt fails. Other errors or exceeding `MAX_REGULATION_DESCRIPTION_GENERATION_DELIVERIES` set `FAILED` immediately.
- **UI:** Only administrators see “Wygeneruj opis przez AI”. The upload dialog selects it by default. Prepared regulations offer the same action in their details. During generation, the frontend disables description editing and polls the list. On the main screen, `RegulationsSearchForm` searches public and private descriptions, shows similarity scores and stores the search parameters in the URL. Users can set a relevance threshold and sort by name or relevance.

### Section Summaries

For each editorial unit in a public regulation, an administrator can request a label of 2–4 words and a description of 1–2 sentences. The Document Search View displays them in its table of contents.

- **Storage:** nullable `summary_label` and `summary` columns of `regulations_sections`, returned as `summary_label` and `summary` in `SectionRepresentation` and `SearchResult`. The regulation stores the generation status in `section_summaries_status` (`DescriptionStatus`), returned as `sectionSummariesStatus` in `RegulationRepresentation`. Transitions are methods of the `Regulation` entity.
- **Public regulations only:** `check_can_generate_section_summaries` (`src/core_service/domain/services/regulation_access.py`) allows only an administrator and only a public regulation (`403` otherwise). `POST /api/regulations` with `generateSectionSummaries: true` for a private regulation returns `422`.
- **Request on creation:** `generateSectionSummaries: true` saves the regulation with status `IN_PROGRESS`, and `PrepareRegulation` schedules the task after setting `PREPARED`, as with descriptions.
- **Regeneration:** `POST /api/regulations/{regulationId}/section-summaries-generation` (use case `RegenerateSectionSummaries`) sets `IN_PROGRESS`, clears existing summaries and schedules the task in one transaction. It returns `409` if the regulation is not prepared or summaries are already being generated.
- **Batches:** `create_summary_batches` (`src/core_service/domain/services/section_summaries.py`) groups consecutive sections by chapter, using the breadcrumb without the unit. It splits long chapters at `MAX_SUMMARY_BATCH_SECTIONS`, keeps their chapter name and truncates texts at `MAX_SUMMARY_SECTION_CHARS`. Repealed units (`(uchylony)`, `(uchylona)`, `(uchylone)`) get “Uchylony” without an LLM call.
- **Worker:** `generate_section_summaries` (`src/core_service/framework/workers/regulations.py`) runs `GenerateSectionSummaries`. Each batch uses one LLM call with `prompts/section_summaries.md` and up to `SECTION_SUMMARIES_MAX_TOKENS` output tokens. The worker commits each batch separately. Retries process sections still missing a summary. `LlmSectionSummariesWriter` expects a JSON array. An invalid response raises `ServiceUnavailable` and triggers a retry. A missing section only produces a log entry. Failures follow the regulation description rules, with delivery limit `MAX_SECTION_SUMMARIES_GENERATION_DELIVERIES`.
- **UI:** For public uploads, administrators see “Wygeneruj podsumowania artykułów przez AI” selected by default. Prepared public regulations show the status and “Wygeneruj podsumowania przez AI” in their details. The table of contents shows each label after its unit number, with a description tooltip on desktop. A note at the bottom identifies AI-generated descriptions. Result cards show the regulation text.

## 5. Template Descriptions

An administrator can generate a template description of 1–3 sentences covering the request, addressee and when to use the template. Users see it during selection. Its vector supports template search.

- **Generation status:** `DescriptionStatus` (`src/core_service/domain/value_objects/descriptions.py`): `NOT_REQUESTED`, `IN_PROGRESS`, `GENERATED`, `FAILED`, returned as `descriptionStatus` in `ApplicationTemplateRepresentation`. Transitions are methods of the `ApplicationTemplate` entity (`src/core_service/domain/entities/application_template.py`).
- **Request:** `POST /api/application-templates/{templateId}/description-generation` (use case `RegenerateApplicationTemplateDescription`, administrator only) sets `IN_PROGRESS` and schedules the task in the same transaction. It returns `202`, `404` for a missing template, and `409` if the template is not `DRAFT` or description generation is already in progress.
- **Background task:** `generate_application_template_description` (`src/core_service/framework/workers/applications.py`), use case `GenerateApplicationTemplateDescription`. The LLM input (`ApplicationTemplate.create_description_source`, `src/core_service/domain/entities/application_template.py`) contains the template name, AI instructions (up to `MAX_DESCRIPTION_INSTRUCTIONS_CHARS` characters), field labels and DOCX text fetched from object storage (up to `MAX_DESCRIPTION_CONTENT_CHARS` characters). Prompt: `src/core_service/infrastructure/ai_services/prompts/application_template_description.md`. It instructs the LLM to omit general editorial guidelines shared by the default instructions of all templates.
- **Ports and adapters:** `ApplicationTemplateDescriptionWriter` (`src/core_service/application/ports/application_templates.py`, adapter `src/core_service/infrastructure/ai_services/application_template_description_writer.py`) and `ApplicationTemplateDescriptionGenerationScheduler` (`src/core_service/application/ports/tasks.py`, adapter `PostgresApplicationTemplateDescriptionGenerationScheduler` in `src/core_service/infrastructure/tasks/application_templates.py`).
- **Vector updates:** The worker stores the generated vector in `application_templates.description_vector`. A manual edit (`PUT /api/application-templates/{templateId}`, `UpdateApplicationTemplate`) calls `embedding` synchronously outside the transaction. Saving may wait for a cold start on GCP. If the service is unavailable, the request returns `503` and leaves the template intact. Removing the description clears the vector.
- **Search:** Signed-in users call `GET /api/application-templates/published/search` (`SearchPublishedApplicationTemplates`) with `query`, `aiAssisted` and optional organization filters (`organizationId`, `suborganizationId`). The API returns ranked `PublishedApplicationTemplate` entries without scores.
    - By default, `pg_trgm` ranks names by descending `word_similarity` after `unaccent` removes Polish diacritics. The cutoff is `TEMPLATE_NAME_SIMILARITY_THRESHOLD`.
    - Hybrid search requires `aiAssisted` and a space after at least one word. `is_semantic_search_query` in `src/core_service/domain/services/application_templates.py` checks this condition. The service embeds the full query and ranks by `TEMPLATE_NAME_SCORE_WEIGHT · name similarity + (1 − TEMPLATE_NAME_SCORE_WEIGHT) · description cosine similarity`. A missing vector contributes 0 cosine similarity. No threshold is applied; the best `HYBRID_TEMPLATE_SEARCH_LIMIT` results are returned.
- **Failures:** `ServiceUnavailable` retries the task, and `FAILED` is set only after the last attempt fails. Other errors or exceeding `MAX_APPLICATION_TEMPLATE_DESCRIPTION_GENERATION_DELIVERIES` set `FAILED` immediately.
- **Editor:** `ApplicationTemplateEditor` shows “Opis szablonu”. Clicking “Wygeneruj opis przez AI” saves the draft first. The editor disables the form and polls until generation finishes.
- **Application form:** In `GeneratePdfForm`, “Rodzaj wniosku” searches after a pause in typing (the default `el-select` debounce). It shows a loading state, then templates in backend ranking order with descriptions in tooltips. If the search fails, it shows an error and the full list. “Wyszukiwanie AI” enables hybrid search.

## 6. Models

| Environment | Model | Notes |
| --- | --- | --- |
| **GCP** | `google/gemini-3.5-flash-lite` (Vertex AI) | Serverless, billed per token. The `eu` multi-region (`aiplatform.eu.rep.googleapis.com`) processes data only within the EU. Requires `roles/aiplatform.user` (`scripts/cloud/cloud_inith.sh`). |
| **On-premise** | `OpenVINO/Qwen3.6-35B-A3B-int4-ov` (OVMS, `qwen-3.6-35b`) | `deploy/overlays/onprem/llm.yaml`, on CPU of the club's k3s server. Mixture of experts, about 3B active parameters, about 20 GB of RAM. |
| **Local development** | `OpenVINO/Qwen3.5-9B-int4-ov` (OVMS, `qwen-3.5-9b`) | `apps/core/scripts/dev.py` and `deploy/components/self-hosted/llm.yaml` (kind), on CPU. Dense, about 6 GB. |

Previously tested: `OpenVINO/Qwen2.5-7B-Instruct-int4-ov`, `OpenVINO/gemma-2b-it-int8-ov` (no `system` role, limited Polish corpus), `OpenVINO/gemma-4-E4B-it-int8-ov` (`Segmentation fault` in OVMS 2026.3), `google/gemma-4-26b-a4b-it-maas` and `OpenVINO/gemma-4-26b-a4b-it-int4-ov` (replaced by Gemini 3.5 Flash-Lite and Qwen 3.6 35B A3B for better results).

## 7. Manual E2E Verification

See the [Manual E2E Test](tests/manual_e2e_test.md) for the complete user flow: login, case creation, regulation search, and DOCX generation and download.
