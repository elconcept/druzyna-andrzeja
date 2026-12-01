# Legal Documents Parsing

A PDF becomes searchable in two stages. Docling extracts text and layout. The parser groups provisions by their legal numbering and splits long units into chunks for embedding.

---

## Pipeline Overview

```text
PDF ──► extraction (Docling) ──► [{label, text}, ...] ──► LegalStructureParser ──► [LegalUnit, ...]
                                                                                              │
                                                                           RegulationAct chunking
                                                                                              ▼
                                                                     [RegulationSection, ...] ──► chunk embeddings
```

`extraction` returns a flat list of text elements with layout labels such as `section_header`, `list_item`, `text` and `page_header`. The `core` domain layer interprets their legal structure.

---

## Why Layout Labels Are Not Enough

Grouping by `section_header` works when each editorial unit starts with a visual heading. For example, the PWr study regulations put `§ 5 .` on a separate centered line. In the `Dziennik Ustaw` format, an article often starts in the same paragraph as its first subsection.


```json
{"label": "text", "text": "Art. 107. 1. Student jest obowiązany postępować zgodnie z treścią ślubowania..."}
{"label": "text", "text": "Art. 108. 1. Studenta skreśla się z listy studentów w przypadku:"}
```

Docling labels these paragraphs `text` and only chapter headings `section_header`. Grouping by label would create one section per chapter, split articles across chunks and give them all the same header, such as `"Rozdział 5Pracownicy uczelni"`.

Two other layout signals have limits.

- `TextItem.formatting` is not populated by the PDF pipeline used by the service, so bold headings cannot be detected.
- `TextItem.prov[0].bbox.l` is the minimum over all lines of a block, so paragraph indentation is only visible for
  single-line blocks — `Art. 107.` reports `l=72.0`, while the two-line `Art. 109.` already reports `l=51.0`.

The parser reads numbering from the text using the rules for Polish legal acts in *Zasady techniki prawodawczej*.

---

## Editorial Units

| Unit | Notation | Recognised as |
|------|----------|---------------|
| załącznik | `Załącznik 6`, `Załącznik nr 1` | top-level breadcrumb segment, closes every division before it |
| dział / rozdział / oddział / część / księga / tytuł | `Rozdział 4`, `DZIAŁ VII`, `DZIAŁ XIVA`, `KSIĘGA PIERWSZA` | breadcrumb segment (`LegalUnit.path`) |
| artykuł | `Art. 107.` | presentation unit (`UnitType.ARTICLE`) |
| paragraf | `§ 6 .` | presentation unit (`UnitType.PARAGRAPH`) or content, see below |
| ustęp | `1.` | element boundary, kept in `LegalUnitElement.subsection` |
| punkt | `1)` | element boundary, inherits the subsection above it |
| litera | `a)` | element boundary, inherits the subsection above it |

If the document contains an article marker (`Art.`), the parser treats `§` as content within the article, as in `Art. 5. § 2.`. Documents without articles, including university regulations and internal rules, use `§` as their top-level unit.

A content element must start with the marker. The capital `Art.` distinguishes an article from an inline reference such as `"o których mowa w art. 86 ust. 1 pkt 1-4"`. A `section_header` can contain a marker anywhere: `§ 5 . Title`, `Title § 2`, or a bare `§ 1` below the title. In the last case, the preceding heading supplies the unit title.

Divisions are recognized only in elements labelled `section_header`: in Polish acts they are always centered headings, which Docling detects reliably. The exception is an attachment marker such as `Załącznik nr 1`, which Docling labels as `text`. Such an element is promoted to a heading only when it consists of the marker alone, possibly repeated or followed by a footnote marker. A sentence such as `Załącznik nr 1 określa wzór…` stays content.

Division numbers can have a letter suffix (`DZIAŁ XIVA`), run into the title (`Rozdział VIIndywidualna…`), or use a feminine ordinal (`KSIĘGA PIERWSZA`, `CZĘŚĆ DRUGA`). A division repeated on a later page, such as `Załącznik nr 1` on every attachment page, is ignored.

A `section_header` without a division keyword becomes the lowest breadcrumb level, which supports unstructured documents. If it titles unnumbered content, it is removed from the path at the next numbered unit. Otherwise a heading like `Słownik pojęć` would appear on every later paragraph.

Docling also mislabels provisions as headers, so the following `section_header` elements are kept as content of the
current unit:

- an element opening with a subsection (`2a.`), a point (`1)`) or a letter (`a)`), optionally preceded by the `<`
  marking a provision not yet in force or the `[` marking a repealed one,
- an element opening with a dash — a continuation of the text above (`-uczelnia podaje do wiadomości…`),
- an article opening its first subsection (`Art. 19. 1. W skład rady uczelni wchodzi:`) — articles never have
  titles, so a header-labelled article is always treated as content, and so is a paragraph whose header continues
  with a subsection (`§ 3. 1. …`).

The cost is that a genuinely numbered heading such as `1. Postanowienia ogólne` is treated as content too.

In documents with articles, the text before the first numbered unit is discarded. This preamble can include a promulgation notice, amending acts or implemented directives. Documents numbered with `§` keep their opening text.

---

## Text Normalization

Before the structure is recovered, every element's text is cleaned of extraction artefacts:

- **Whitespace**, including non-breaking spaces and the byte order mark (`﻿`), is collapsed, so an element
  holding only a BOM — Docling emits one at the top of every `Dziennik Ustaw` page — becomes empty and is dropped.
- **Footnote markers** are removed when they follow a unit or subsection number (`§ 18. 1. 12) Protokół…` →
  `§ 18. 1. Protokół…`, `§ 20. 13) 1. Wzór…` → `§ 20. 1. Wzór…`) or close an element after punctuation
  (`…odnotowuje się w: 11)` → `…odnotowuje się w:`). Otherwise the marker would hide the subsection number,
  or be mistaken for a point. The footnotes themselves are dropped as noise.
- **Paragraph numbers split by OCR** (`§ 3 0. Przeniesienia…`) are joined (`§ 30.`). A paragraph number is never
  followed directly by a subsection number without a dot in between, so the space can only be an extraction artefact.
- **Footnote markers closing a header** (`OBWIESZCZENIE MINISTRA … 1)`) are removed.
- **Superscript numbers**, which Docling renders in brackets (`Art. 764 [1] .`, `§ 1 [1] .`, `TYTUŁ VI [1]`), are
  converted to superscript digits (`Art. 764¹.`), so these units are recognised and shown as in the official text.
- **Hyphenated words** split across lines (`złoże -nia`) are joined, but only on pages that also contain a spaced
  dash (` - `). Docling renders a dash as ` -` in some documents (`braku -numer`, `student -osoba`), so a hyphenation
  can be told apart from a dash only on a page whose dashes are demonstrably spaced. Pages are delimited by
  `page_header` / `page_footer` elements.

---

## Sections and Chunks

`RegulationAct` creates one `RegulationSection` per unit with content. Each section holds 1..N `SectionChunk` objects for retrieval. Readers see the whole editorial unit even when a long article needs several embeddings.

Each section keeps the full unit text in `text` and the full breadcrumb in `header`. Short articles are never merged with their neighbours. Chunks follow these rules.

- Whole subsections (`1.`) are packed into chunks of at most `CHUNK_MAX_TOKENS` tokens (200). Only a subsection that alone exceeds the budget is split at its points (`1)`), and only such a point at its letters (`a)`). Parts of a split subsection or point never share a chunk with their neighbours and are balanced to similar sizes without adding chunks.
- An element longer than the budget is split at sentence boundaries and, as a last resort, by token count. Nothing raises: a single oversized paragraph must not fail the regulation.
- `embed_title` is used only for the embedding prefix: the breadcrumb, trimmed from the top when too long, plus a subsection range such as `ust. 6-8`, extended with `(część 2/4)` when ranges repeat. The displayed `section.header` has no suffix.
- A chunk that starts inside a split subsection or point repeats its lead-in in `embed_title`, for example *"2. Do zadań rektora należy w szczególności:"*. The chunk's `text` and `span` still cover only the original fragment. Lead-ins are limited to `MAX_CONTEXT_TOKENS_SHARE` of the budget; the outermost ones are dropped first.
- The limit applies to the whole `SectionChunk.embedding_text`: the prefix, `embed_title` with its suffix and the content. If a chunk still exceeds it, the whole section is split again with a smaller budget, down to `MIN_CONTENT_TOKENS`.

---

## Scoring

Search ranks chunks within each section by cosine similarity. The section score uses the two best matches.

```text
score = 0.8 * best_chunk + 0.2 * second_best_chunk       (section with 2+ chunks)
score = 1.0 * best_chunk                                 (section with exactly 1 chunk)
```

`PRIMARY_CHUNK_SCORE_WEIGHT` sets the primary weight. The two weights sum to 1, so the displayed score stays on the cosine scale. `SqlaSectionsRepository.search` computes the score and applies `threshold` and `limit` in one SQL statement.

---

## Extending the Parser

New patterns belong in `../../apps/core/src/core_service/domain/services/legal_structure_parser.py`, as module-level
constants next to the existing ones. When adding a unit type, remember to:

1. add its pattern and, for divisions, its rank in `DIVISION_RANKS`,
2. decide how it interacts with the article-versus-paragraph rule in `_detect_unit_type`,
3. cover it with a regression test in `../../apps/core/tests/unit/domain/services/test_legal_structure_parser.py`,
   preferably against a real extraction fixture from `../../apps/core/tests/data`.
