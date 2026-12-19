"""Multi-format document parser for Contradiction Hunter."""

from __future__ import annotations

import csv
import hashlib
import io
import json
import os
import re
import shutil
import zipfile
from typing import Any, Optional
import xml.etree.ElementTree as ET

import fitz  # PyMuPDF

from .models import DocKind, ParsedDocument, SourceSegment

_ABBREV_RE = re.compile(
    r"\b(?:Mr|Mrs|Ms|Dr|Prof|Sgt|Insp|Lt|Capt|Col|Gen|St|Rd|Ave|Blvd|Ln|No|Rs|approx|est|vs|etc|e\.g|i\.e|Fig|Dept|Ref|[A-Z])\.$"
)
_PRE_LABEL_WORDS = {
    "bay",
    "gate",
    "sector",
    "zone",
    "wing",
    "dock",
    "lot",
    "unit",
    "room",
    "building",
    "platform",
    "terminal",
    "route",
    "plan",
    "option",
    "exhibit",
    "grade",
    "block",
    "tier",
}

_HEADER_KEY_RE = re.compile(
    r"^([A-Za-z][A-Za-z0-9 _-]{1,28})\s*:\s*(.+)$"
)


def _compute_sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _decode_bytes(data: bytes) -> str:
    for enc in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
        try:
            return data.decode(enc)
        except UnicodeDecodeError:
            continue
    return data.decode("utf-8", errors="replace")


def _clean_title_from_filename(filename: str) -> str:
    stem = os.path.splitext(os.path.basename(filename))[0]
    cleaned = re.sub(r"^\d+[_-]+", "", stem)
    cleaned = cleaned.replace("_", " ").replace("-", " ").strip()
    return cleaned.title() if cleaned else filename


def _split_sentences(text: str) -> list[str]:
    """Split prose text into clean verbatim sentences without breaking initials or decimals."""
    normalized = text.replace("\r\n", "\n").replace("\r", "\n")
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", normalized) if p.strip()]
    sentences: list[str] = []

    for para in paragraphs:
        # Collapse internal single newlines inside a paragraph into spaces
        lines = [ln.strip() for ln in para.splitlines() if ln.strip()]
        if not lines:
            continue
        # If lines look like bullet/numbered/header items without trailing punctuation, keep line boundaries
        if len(lines) > 1 and all(
            re.match(r"^([-*]|\d+[.)])\s+", ln) or not ln.endswith((".", "!", "?"))
            for ln in lines
        ):
            chunks = lines
        else:
            chunks = [" ".join(lines)]

        for chunk in chunks:
            # Strip markdown bullet prefix only if needed? Keep verbatim text as much as possible.
            tokens = chunk.split(" ")
            current: list[str] = []
            for idx, tok in enumerate(tokens):
                if not tok:
                    continue
                current.append(tok)
                stripped = tok.rstrip('"\')]}')
                if not stripped.endswith((".", "!", "?")):
                    continue
                # Avoid splitting on numbered list markers like "1." or initials/abbreviations,
                # while ALLOWING sentence-ending years like "2026."
                if re.match(r"^\d{1,2}\.$", stripped):
                    continue
                if stripped.endswith(".") and _ABBREV_RE.search(stripped):
                    # Allow sentence split when single uppercase letter follows a label word like "Bay B." or "Gate A."
                    prev_tok = current[-2].lower() if len(current) >= 2 else ""
                    if not (len(stripped) == 2 and stripped[0].isupper() and prev_tok in _PRE_LABEL_WORDS):
                        continue
                # Check if next token starts with lowercase (likely mid-sentence abbreviation)
                next_tok = tokens[idx + 1] if idx + 1 < len(tokens) else ""
                if (
                    stripped.endswith(".")
                    and len(stripped) <= 4
                    and next_tok
                    and next_tok[0].islower()
                ):
                    continue
                sent = " ".join(current).strip()
                if sent:
                    sentences.append(sent)
                current = []

            if current:
                rem = " ".join(current).strip()
                if rem:
                    sentences.append(rem)

    return sentences


def _extract_headers_and_body(text: str) -> tuple[dict[str, str], str]:
    """Extract leading metadata headers (Author, Title, Role, Document ID, Date Filed) and body."""
    normalized = text.replace("\r\n", "\n").replace("\r", "\n")
    lines = normalized.split("\n")
    headers: dict[str, str] = {}
    body_start = 0

    for idx, raw_line in enumerate(lines):
        line = raw_line.strip()
        if not line:
            if headers or idx == 0:
                body_start = idx + 1
                continue
            break
        # Markdown title line at very top
        if idx == 0 and line.startswith("#"):
            headers["title"] = line.lstrip("#").strip()
            body_start = idx + 1
            continue
        if line in ("---", "==="):
            body_start = idx + 1
            continue
        m = _HEADER_KEY_RE.match(line)
        if m and len(m.group(1).split()) <= 4 and not line.endswith("."):
            key = re.sub(r"\s+", "_", m.group(1).strip().lower())
            headers[key] = m.group(2).strip()
            body_start = idx + 1
        else:
            # Stop header scanning once normal prose starts
            break

    body = "\n".join(lines[body_start:]).strip()
    if not body:
        body = normalized.strip()
    return headers, body


def _parse_author_and_role(headers: dict[str, str]) -> tuple[Optional[str], Optional[str]]:
    raw_author = (
        headers.get("author")
        or headers.get("prepared_by")
        or headers.get("signed_by")
        or headers.get("statement_by")
        or headers.get("statement_of")
        or headers.get("witness")
    )
    role = headers.get("role") or headers.get("position")
    author: Optional[str] = raw_author

    if raw_author and not role:
        paren = re.match(r"^(.+?)\s*\(([^)]+)\)\s*$", raw_author)
        if paren:
            author = paren.group(1).strip()
            role = paren.group(2).strip()
        elif "," in raw_author:
            parts = [p.strip() for p in raw_author.split(",", 1)]
            if parts[0] and parts[1]:
                author = parts[0]
                role = parts[1]

    return (author or None), (role or None)


def _parse_narrative_text(
    filename: str,
    content: str,
    doc_id: str,
    sha256: str,
    doc_type: str,
    doc_kind: DocKind = "narrative",
    extra_warnings: Optional[list[str]] = None,
) -> ParsedDocument:
    warnings = list(extra_warnings or [])
    headers, body = _extract_headers_and_body(content)
    author, role = _parse_author_and_role(headers)
    title = headers.get("title") or headers.get("subject") or _clean_title_from_filename(filename)

    # Strip leading markdown markers from body lines if markdown
    if doc_type == "md":
        cleaned_lines = []
        for ln in body.splitlines():
            stripped = ln.strip()
            if stripped.startswith("#"):
                if not headers.get("title"):
                    title = stripped.lstrip("#").strip()
                continue
            cleaned_lines.append(ln)
        body = "\n".join(cleaned_lines).strip()

    sentences = _split_sentences(body)
    if not sentences and body.strip():
        sentences = [body.strip()]
    if not sentences:
        warnings.append(f"No readable text segments extracted from {filename}.")

    segments = [
        SourceSegment(
            segment_id=f"{doc_id}-seg-{idx}",
            doc_id=doc_id,
            ref=f"Sentence {idx}",
            text=sent,
        )
        for idx, sent in enumerate(sentences, start=1)
    ]

    return ParsedDocument(
        doc_id=doc_id,
        filename=filename,
        doc_type=doc_type,
        doc_kind=doc_kind,
        title=title,
        author=author,
        sha256=sha256,
        raw_text=content,
        segments=segments,
        parse_warnings=warnings,
        character_role=role,
    )


def _parse_csv_text(filename: str, content: str, doc_id: str, sha256: str) -> ParsedDocument:
    warnings: list[str] = []
    normalized = content.replace("\r\n", "\n").replace("\r", "\n")
    raw_lines = [ln for ln in normalized.splitlines() if ln.strip()]
    segments: list[SourceSegment] = []

    if not raw_lines:
        warnings.append(f"CSV file {filename} is empty.")
        return ParsedDocument(
            doc_id=doc_id,
            filename=filename,
            doc_type="csv",
            doc_kind="tabular",
            title=_clean_title_from_filename(filename),
            author=None,
            sha256=sha256,
            raw_text=content,
            segments=[],
            parse_warnings=warnings,
            character_role="Tabular Receipt / CSV",
        )

    reader = csv.DictReader(io.StringIO(normalized))
    fieldnames = reader.fieldnames or []
    rows = list(reader)

    id_col = None
    for candidate in (
        "record_id",
        "id",
        "entry_id",
        "row_id",
        "claim_id",
        "receipt_id",
        "tx_id",
        "order_id",
        "invoice_id",
    ):
        for fn in fieldnames:
            if fn and fn.strip().lower() == candidate:
                id_col = fn
                break
        if id_col:
            break

    use_raw_lines = len(raw_lines) == len(rows) + 1

    for idx, row in enumerate(rows, start=1):
        rec_id = (row.get(id_col) or "").strip() if id_col else ""
        ref = f"Row {idx} ({rec_id})" if rec_id else f"Row {idx}"
        if use_raw_lines:
            row_text = raw_lines[idx]
        else:
            buf = io.StringIO()
            writer = csv.writer(buf)
            writer.writerow([row.get(fn, "") for fn in fieldnames])
            row_text = buf.getvalue().strip()

        segments.append(
            SourceSegment(
                segment_id=f"{doc_id}-seg-{idx}",
                doc_id=doc_id,
                ref=ref,
                text=row_text,
            )
        )

    if not segments:
        warnings.append(f"No data rows found in CSV {filename}.")

    return ParsedDocument(
        doc_id=doc_id,
        filename=filename,
        doc_type="csv",
        doc_kind="tabular",
        title=_clean_title_from_filename(filename),
        author=None,
        sha256=sha256,
        raw_text=content,
        segments=segments,
        parse_warnings=warnings,
        character_role="Tabular Receipt / CSV",
    )


def _extract_json_entries(payload: Any) -> tuple[list[Any], Optional[str], Optional[str]]:
    """Return (entries_list, title_hint, author_hint)."""
    if isinstance(payload, list):
        return payload, None, None
    if isinstance(payload, dict):
        title_hint = (
            payload.get("title")
            or payload.get("facility")
            or payload.get("system")
            or payload.get("log_id")
        )
        author_hint = payload.get("author") or payload.get("source") or payload.get("device")
        for key in ("entries", "logs", "records", "events", "items", "rows", "data"):
            val = payload.get(key)
            if isinstance(val, list):
                return val, str(title_hint) if title_hint else None, str(author_hint) if author_hint else None
        # Generic JSON object: represent as single entry
        return [payload], str(title_hint) if title_hint else None, str(author_hint) if author_hint else None
    return [{"value": payload}], None, None


def _parse_json_text(filename: str, content: str, doc_id: str, sha256: str) -> ParsedDocument:
    warnings: list[str] = []
    try:
        payload = json.loads(content)
    except json.JSONDecodeError as exc:
        warnings.append(f"Invalid JSON syntax ({exc.msg}); falling back to line segmentation.")
        return _parse_narrative_text(
            filename=filename,
            content=content,
            doc_id=doc_id,
            sha256=sha256,
            doc_type="json",
            doc_kind="system_log",
            extra_warnings=warnings,
        )

    entries, title_hint, author_hint = _extract_json_entries(payload)
    segments: list[SourceSegment] = []

    for idx, entry in enumerate(entries, start=1):
        if isinstance(entry, dict):
            eid = (
                entry.get("entry_id")
                or entry.get("id")
                or entry.get("log_id")
                or entry.get("event_id")
                or entry.get("seq")
                or idx
            )
            seg_text = json.dumps(entry, ensure_ascii=False)
        else:
            eid = idx
            seg_text = json.dumps(entry, ensure_ascii=False)

        segments.append(
            SourceSegment(
                segment_id=f"{doc_id}-seg-{idx}",
                doc_id=doc_id,
                ref=f"entry_id: {eid}",
                text=seg_text,
            )
        )

    if not segments:
        warnings.append(f"No entries found in JSON {filename}.")

    return ParsedDocument(
        doc_id=doc_id,
        filename=filename,
        doc_type="json",
        doc_kind="system_log",
        title=title_hint or _clean_title_from_filename(filename),
        author=author_hint,
        sha256=sha256,
        raw_text=content,
        segments=segments,
        parse_warnings=warnings,
        character_role="Automated System Log",
    )


def _parse_pdf_bytes(filename: str, data: bytes, doc_id: str, sha256: str) -> ParsedDocument:
    warnings: list[str] = []
    segments: list[SourceSegment] = []
    page_texts: list[str] = []
    title: Optional[str] = None
    author: Optional[str] = None

    try:
        pdf_doc = fitz.open(stream=data, filetype="pdf")
    except Exception as exc:
        warnings.append(f"Failed to open PDF {filename}: {exc}")
        return ParsedDocument(
            doc_id=doc_id,
            filename=filename,
            doc_type="pdf",
            doc_kind="pdf_report",
            title=_clean_title_from_filename(filename),
            author=None,
            sha256=sha256,
            raw_text="",
            segments=[],
            parse_warnings=warnings,
            character_role="PDF Report",
        )

    try:
        meta = pdf_doc.metadata or {}
        if meta.get("title"):
            title = meta["title"].strip() or None
        if meta.get("author"):
            author = meta["author"].strip() or None

        seg_counter = 0
        for page_num in range(1, len(pdf_doc) + 1):
            page = pdf_doc[page_num - 1]
            page_text = (page.get_text("text") or "").strip()
            if not page_text:
                warnings.append(f"Page {page_num} contains no extractable text (may be scanned).")
                continue
            page_texts.append(page_text)
            headers, body = _extract_headers_and_body(page_text) if page_num == 1 else ({}, page_text)
            if page_num == 1:
                if not title and headers.get("title"):
                    title = headers["title"]
                h_author, _ = _parse_author_and_role(headers)
                if not author and h_author:
                    author = h_author
            sents = _split_sentences(body if page_num == 1 else page_text)
            if not sents and page_text:
                sents = [page_text]
            for sent_idx, sent in enumerate(sents, start=1):
                seg_counter += 1
                segments.append(
                    SourceSegment(
                        segment_id=f"{doc_id}-seg-{seg_counter}",
                        doc_id=doc_id,
                        ref=f"Page {page_num}, Sent {sent_idx}",
                        text=sent,
                    )
                )
    finally:
        pdf_doc.close()

    raw_text = "\n\n".join(page_texts)
    if not segments:
        warnings.append(f"PDF {filename} yielded no readable text; visual verification needed.")

    return ParsedDocument(
        doc_id=doc_id,
        filename=filename,
        doc_type="pdf",
        doc_kind="pdf_report",
        title=title or _clean_title_from_filename(filename),
        author=author,
        sha256=sha256,
        raw_text=raw_text,
        segments=segments,
        parse_warnings=warnings,
        character_role="PDF Report",
    )


def _extract_docx_text(data: bytes) -> str:
    """Extract paragraph and table text from .docx via stdlib zipfile + ElementTree."""
    ns = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    lines: list[str] = []

    with zipfile.ZipFile(io.BytesIO(data)) as zf:
        if "word/document.xml" not in zf.namelist():
            raise ValueError("Missing word/document.xml in DOCX archive")
        xml_bytes = zf.read("word/document.xml")

    root = ET.fromstring(xml_bytes)
    body = root.find(f"{ns}body")
    container = body if body is not None else root

    def _para_text(p_elem: ET.Element) -> str:
        parts: list[str] = []
        for elem in p_elem.iter():
            if elem.tag == f"{ns}t" and elem.text:
                parts.append(elem.text)
            elif elem.tag == f"{ns}tab":
                parts.append(" ")
            elif elem.tag in (f"{ns}br", f"{ns}cr"):
                parts.append("\n")
        return "".join(parts).strip()

    for child in container:
        if child.tag == f"{ns}p":
            txt = _para_text(child)
            if txt:
                lines.append(txt)
        elif child.tag == f"{ns}tbl":
            for tr in child.findall(f".//{ns}tr"):
                cells = []
                for tc in tr.findall(f"{ns}tc"):
                    cell_paras = [_para_text(p) for p in tc.findall(f".//{ns}p")]
                    cell_txt = " ".join(cp for cp in cell_paras if cp).strip()
                    if cell_txt:
                        cells.append(cell_txt)
                if cells:
                    lines.append(", ".join(cells))

    return "\n\n".join(lines)


def _parse_docx_bytes(filename: str, data: bytes, doc_id: str, sha256: str) -> ParsedDocument:
    warnings: list[str] = []
    try:
        raw_text = _extract_docx_text(data)
    except Exception as exc:
        warnings.append(f"Could not parse DOCX {filename}: {exc}")
        return ParsedDocument(
            doc_id=doc_id,
            filename=filename,
            doc_type="docx",
            doc_kind="narrative",
            title=_clean_title_from_filename(filename),
            author=None,
            sha256=sha256,
            raw_text="",
            segments=[],
            parse_warnings=warnings,
            character_role=None,
        )

    return _parse_narrative_text(
        filename=filename,
        content=raw_text,
        doc_id=doc_id,
        sha256=sha256,
        doc_type="docx",
        doc_kind="narrative",
        extra_warnings=warnings,
    )


def _parse_image_bytes(
    filename: str, data: bytes, doc_id: str, sha256: str, doc_type: str
) -> ParsedDocument:
    warnings: list[str] = []
    ocr_text = ""

    has_tesseract = bool(shutil.which("tesseract"))
    if has_tesseract:
        try:
            from PIL import Image
            import pytesseract

            img = Image.open(io.BytesIO(data))
            ocr_text = (pytesseract.image_to_string(img) or "").strip()
        except Exception as exc:
            warnings.append(
                f"OCR failed for {filename} ({exc}); visual verification needed."
            )
            ocr_text = ""
    else:
        warnings.append(
            f"OCR engine (tesseract binary) not installed on server for {filename}; visual verification needed."
        )

    segments: list[SourceSegment] = []
    if ocr_text:
        warnings.append(
            f"Text extracted from {filename} via OCR; please visually verify critical numbers and timestamps."
        )
        sents = _split_sentences(ocr_text)
        if not sents:
            sents = [ln.strip() for ln in ocr_text.splitlines() if ln.strip()]
        for idx, sent in enumerate(sents, start=1):
            segments.append(
                SourceSegment(
                    segment_id=f"{doc_id}-seg-{idx}",
                    doc_id=doc_id,
                    ref=f"OCR Sent {idx}",
                    text=sent,
                )
            )
    elif has_tesseract and not warnings:
        warnings.append(
            f"No readable text detected in image {filename}; visual verification needed."
        )

    return ParsedDocument(
        doc_id=doc_id,
        filename=filename,
        doc_type=doc_type,
        doc_kind="image_ocr",
        title=_clean_title_from_filename(filename),
        author=None,
        sha256=sha256,
        raw_text=ocr_text,
        segments=segments,
        parse_warnings=warnings,
        character_role="Image Evidence (OCR)",
    )


def parse_text_content(filename: str, content: str, doc_id: str) -> ParsedDocument:
    """Parse raw text content according to filename extension (.txt, .md, .csv, .json)."""
    ext = os.path.splitext(filename)[1].lower().lstrip(".") or "txt"
    sha256 = _compute_sha256(content.encode("utf-8"))

    if ext == "csv":
        return _parse_csv_text(filename, content, doc_id, sha256)
    if ext == "json":
        return _parse_json_text(filename, content, doc_id, sha256)
    doc_type = ext if ext in ("txt", "md") else "txt"
    return _parse_narrative_text(filename, content, doc_id, sha256, doc_type=doc_type)


def parse_file_bytes(filename: str, data: bytes, doc_id: str) -> ParsedDocument:
    """Parse uploaded file bytes (.txt, .md, .csv, .json, .pdf, .docx, .png, .jpg, .jpeg)."""
    ext = os.path.splitext(filename)[1].lower().lstrip(".") or "txt"
    sha256 = _compute_sha256(data)

    if ext == "pdf":
        return _parse_pdf_bytes(filename, data, doc_id, sha256)
    if ext == "docx":
        return _parse_docx_bytes(filename, data, doc_id, sha256)
    if ext in ("png", "jpg", "jpeg"):
        return _parse_image_bytes(filename, data, doc_id, sha256, doc_type=ext)

    text = _decode_bytes(data)
    if ext == "csv":
        return _parse_csv_text(filename, text, doc_id, sha256)
    if ext == "json":
        return _parse_json_text(filename, text, doc_id, sha256)

    doc_type = ext if ext in ("txt", "md") else "txt"
    return _parse_narrative_text(filename, text, doc_id, sha256, doc_type=doc_type)
