# Extraction: Docling memory and CPU timing

The extraction service uses a single cached Docling converter, CPU inference and RapidOCR
with `backend="torch", lang=["iso:pl"]`. The container downloads the matching Polish model
with `--rapidocr-backend-lang torch:pl`; initialization and conversion work without network access.
TableFormer and layout analysis remain enabled with their existing defaults.

The service copies uploads into a temporary directory in 1 MiB chunks. It removes the directory after success or after a copy or conversion failure. Multipart storage and the temporary PDF still exist during conversion, but Python no longer allocates an extra full-file `bytes` object.

This tuning uses the existing application and deployment concurrency. See [extraction follow-ups](extraction_followups.md) for document limits, timeouts and partial conversions.

## Benchmark method

`apps/extraction/scripts/benchmark_docling.py` runs three configurations with the same
models and dependencies:

| Profile | OCR/layout/table batch | Stage queue | Parser threads | Parser result buffer |
|---|---:|---:|---:|---:|
| `default` | 4 | 100 | 4 | 32 |
| `balanced` | 4 | 8 | 2 | 4 |
| `compact` | 1 | 4 | 2 | 2 |

The parser result buffer is separate from the pipeline queue. Reducing the queue alone
does not limit parser read-ahead. See [Docling PR 4804](https://github.com/docling-project/docling/pull/4804).

Run one profile at a time in a fresh process or container. Use the same CPU and memory limits and stop other extraction jobs. The script initializes models, optionally warms them up with a PDF, then times `convert()` with `time.perf_counter()`. Timing excludes JSON serialization and artifact writes.

Peak RSS in MiB covers the entire process, including initialization, warmup and earlier conversions. It cannot measure an individual request or total Cloud Run instance memory. Native and model caches can survive garbage collection.

After building the extraction image, run the benchmark from the repository root.

```bash
mkdir -p /tmp/docling-timing
for profile in default compact balanced; do
  podman run --rm --userns=keep-id --network=none --cpus=4 --memory=8g \
    -e HF_HUB_OFFLINE=1 \
    -v "$PWD:/repo:ro" -v /tmp/docling-timing:/results \
    --entrypoint python localhost/prawobiorca/extraction:latest \
    /repo/apps/extraction/scripts/benchmark_docling.py \
    --profile "$profile" --repeats 2 --output-dir /results \
    --warmup /repo/apps/extraction/tests/data/pwr-regulamin_2025_slice_7-9.pdf \
    '/repo/apps/core/scripts/files/PWr - regulamin studiow.pdf' \
    > "/tmp/docling-timing/timing-$profile.log" 2>&1 || break
done
```

Compare conversion time, RSS, output JSON and SHA-256 hashes. Every profile enables OCR and table recognition. Keep the OCR language fixed to isolate buffering effects. To compare the previous image with its default Chinese model, use `--ocr-language ch` and a separate output directory.

Integration tests cover the existing PDF/JSON fixtures and `polish-scan.pdf`. This synthetic document has no text layer or user data. Its Pillow and DejaVu Sans raster tests Polish diacritics. Use it to validate the OCR language and model, not to estimate typical OCR performance.

## Measurements on 2026-11-14

Host: Intel Core i7-13650HX, Linux, Podman; each timing container is limited to 4 CPUs and 8 GiB.
Dependencies: Docling 2.145.0, docling-parse 7.24.2, Torch 2.15.0+cpu, RapidOCR 3.10.0.
Measurements are local estimates, not Cloud Run latency guarantees. Model initialization is
reported separately from conversion. Earlier audit runs overlapped and are not used for timing decisions.

Full document: `PWr - regulamin studiow.pdf` (48 pages), two conversions per profile after warmup.
Every run produced the same output: 600 items, 4 tables, SHA-256 `a8b7fc7c…9798b23a`.

| Profile | Conversion 1 | Conversion 2 | Process peak RSS | RSS after GC |
|---|---:|---:|---:|---:|
| `default` | 106.2 s | 114.5 s | 3847 MiB | 2402 MiB |
| `balanced` | 126.8 s | 111.8 s | 3348 MiB | 2182 MiB |
| `compact` | 105.6 s | 113.8 s | 2750 MiB | 1839 MiB |

A first `balanced` run (160.3 s / 205.1 s) overlapped with another extraction container on the
same host and was discarded.

The service uses `compact`. On 4 CPUs, it reduced peak RSS by about 1.1 GiB (≈29%) with the same output. Timing varied more between runs than between profiles. Larger batches and buffers showed no speed advantage in these measurements.
