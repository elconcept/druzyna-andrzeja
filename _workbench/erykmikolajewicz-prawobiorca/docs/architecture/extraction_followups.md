# Extraction: deferred document limits

The Docling memory review on 2026-11-14 deferred document rejection rules and timeouts.

## Document limits

`DocumentConverter.convert()` uses the effectively unlimited defaults for `max_file_size` and `max_num_pages`. `PdfPipelineOptions.document_timeout` is unset. Before adding limits, work through these decisions.

- Choose file-size and page-count limits from the actual document corpus, including long legal acts.
- Coordinate upload limits with object storage and the worker. Return explicit API errors for rejected documents.
- Align conversion timeouts with the core HTTP client's 1500-second timeout and Cloud Run's 1800-second request timeout.
- Verify cancellation and cleanup. Native parser or model work can continue after a disconnect or HTTP timeout. A pipeline timeout alone cannot guarantee a hard process deadline.
- Test oversized, overlong, malformed and slow documents, including cleanup after failure.

## Deployment concurrency

The review left local conversion concurrency unchanged. Cloud Run sets `--concurrency=1`. A single local ASGI worker can still run overlapping requests. Consider a separate conversion limit if that causes RAM spikes.
