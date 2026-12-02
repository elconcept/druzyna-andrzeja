# External Services

---

## Relational Database

### Technology Choice and Justification

PostgreSQL provides durable storage, supports scaling and handles types such as JSON. Python has fast C and Cython drivers for PostgreSQL, including asynchronous drivers.

### Scope of Use

Store application data in Postgres by default. Use another store when Postgres lacks a required feature or cannot meet performance needs.

### Abstraction Layer and Integration

Repositories keep SQLAlchemy ORM queries together and isolate the application layer from database details.

### Capabilities and Plans

The team could replace Postgres but considers a change unlikely.

---

## Extraction Service

The `core` worker sends a PDF to `POST /parse-regulation` through `HttpRegulationSplitter`. Docling returns layout labels and text as `{label, text}` elements. The worker parses legal structure, splits text into chunks and calls the [Embedding Service](#embedding-service).

Only `ConversionStatus.SUCCESS` returns text for indexing.

| Conversion result | HTTP response | Preparation failure reason |
| --- | --- | --- |
| `PARTIAL_SUCCESS` (for example, a failed page) | 422, `INCOMPLETE_CONVERSION` | `INCOMPLETE_DOCUMENT` |
| Docling `ConversionError` | 422, `CONVERSION_FAILED` | `UNREADABLE_DOCUMENT` |

For either 422 response, `HttpRegulationSplitter` raises `RegulationDocumentRejected`. The worker marks the regulation `FAILED` and records the `preparation_failure_reason` without retrying. Unexpected extraction errors return HTTP 500 and trigger retries. Other failures use `PROCESSING_ERROR`. Users who can manage the regulation can see the reason.

See [Backend](backend.md#23-extraction) for deployment details and
[Legal Documents Parsing](legal_documents_parsing.md) for the processing pipeline.
[Extraction tuning](extraction_tuning.md) documents the OCR configuration and memory/timing measurements;
[follow-ups](extraction_followups.md) track deferred document limits.

---

## Embedding Service

### Technology Choice and Justification

OpenVINO Model Server (OVMS) serves `sdadas/mmlw-retrieval-roberta-large-v2` directly on CPU with int8 weights in every environment. This Polish RoBERTa model produces 1024-dimensional vectors with a 512-token context. The team chose it for its Polish retrieval results on PL-MTEB relative to its size. It replaces a custom FastAPI and ONNX Runtime app running EmbeddingGemma-300m.

### Scope of Use

The worker embeds regulation chunks and the API embeds search queries. Both call `/v3/embeddings` with model `mmlw-retrieval-roberta-large-v2`. Prefix queries with `[query]: ` and send chunks as `{title}\n{text}`. OVMS applies CLS pooling and L2 normalization.

### Abstraction Layer and Integration

Hugging Face has no pre-converted OpenVINO build for this model, and the OVMS image lacks `optimum-cli`. The `embedding` build first exports the model in `python:3.12-slim` with `optimum-cli export openvino --weight-format int8` and `convert_tokenizer`. The final OVMS image includes the model and serves it with `--task=embeddings --pooling=CLS`. Startup needs no download, conversion or volume. `core` uses the same `tokenizer.json` to count tokens locally and size chunks.

### Capabilities and Future Plans

The database schema fixes the vector length. Re-embed all regulations when changing models.

---

## LLM Service

### Technology Choice and Justification

All deployments use the same OpenAI-compatible chat client. They differ in URL, model name and authentication.

- **GCP.** Vertex AI serves Gemini 3.5 Flash-Lite (`google/gemini-3.5-flash-lite`). It bills per token, so there is no idle LLM charge or separate LLM deployment. The `eu` endpoint (`aiplatform.eu.rep.googleapis.com`) keeps processing in the EU. The `core` Workload Identity needs `roles/aiplatform.user` for its OAuth access token.
- **On-premises (the club's server).** OVMS serves the int4 OpenVINO IR build of Qwen 3.6 35B A3B (`OpenVINO/Qwen3.6-35B-A3B-int4-ov`). This mixture-of-experts model uses about 3B active parameters per token. Continuous batching and PagedAttention serve it on CPU without a custom app.
- **Local development.** OVMS serves the dense `OpenVINO/Qwen3.5-9B-int4-ov` (about 6 GB) in `just dev` and `just run-locally`, so a developer machine does not need the 20 GB of RAM of the on-premises model.

### Scope of Use

The `core` Taskiq worker drafts applications and letters in the background through `/chat/completions`. It requests `google/gemini-3.5-flash-lite` on GCP, `qwen-3.6-35b` on-premises and `qwen-3.5-9b` locally.

### Abstraction Layer and Integration

On first start, OVMS downloads `--source_model` from Hugging Face to a persistent volume. Local and on-premises deployments reuse that copy on restart and need no custom image.

### Capabilities and Future Plans

Planned work includes streaming responses and exploring multi-turn conversational agents.

---

## Object Storage

### Technology Choice and Justification

Object storage keeps large files out of Postgres and file transfers off the `core` API. One S3 client serves RustFS (a Podman container on-premises) and Google Cloud Storage (through its S3 interoperability API).

### Scope of Use
Object storage holds both public and private files:

- **Public files** (e.g., legal acts and university regulations) are accessible via a presigned/standard URL.
- **Private user files** are available only through presigned URLs with a limited validity period.

For uploads, `core` registers the metadata and returns a presigned POST URL and form fields. The browser uploads directly to storage and confirms the upload with `core`, which schedules processing.
For downloads, `core` returns a presigned GET URL and the browser reads from storage. The Taskiq worker reads raw bytes for extraction, chunking and embedding.

### Abstraction Layer and Integration

The application defines a storage `Protocol`. One `aiobotocore` adapter implements it for RustFS and GCS. Its main client uses `OBJECT_STORAGE_ENDPOINT_URL` for internal calls. Its presign client uses `OBJECT_STORAGE_PUBLIC_ENDPOINT_URL` so the browser gets a reachable URL even when storage uses a private cluster hostname.

### Capabilities and Future Plans

The team also considered serving files from a filesystem with Nginx. That approach made scaling and access control harder. Another S3-compatible backend can use the existing adapter.
