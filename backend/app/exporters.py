"""Multi-format case audit report exporters (PDF, DOCX, XLSX, CSV, Markdown)."""

from __future__ import annotations

import csv
from dataclasses import dataclass
from datetime import datetime, timezone
import io
import math
import re
from typing import Any
from xml.sax.saxutils import escape as xml_escape
import zipfile

from reportlab.graphics.charts.barcharts import VerticalBarChart
from reportlab.graphics.charts.piecharts import Pie
from reportlab.graphics.shapes import Circle, Drawing, Rect, String
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas as pdf_canvas
from reportlab.platypus import (
    KeepTogether,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)
import xlsxwriter

from .models import CONFLICT_TYPES, CaseDetail, ConflictFlag, DEFAULT_DISCLAIMER

EXPORT_FORMATS: tuple[str, ...] = ("pdf", "docx", "xlsx", "csv", "md")

_MEDIA_TYPES: dict[str, str] = {
    "pdf": "application/pdf",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "csv": "text/csv; charset=utf-8",
    "md": "text/markdown; charset=utf-8",
}

_TYPE_LABELS: dict[str, str] = {
    "DATE_TIME": "Date/Time",
    "LOCATION": "Location",
    "QUANTITY": "Quantity",
    "SEQUENCE": "Sequence",
}

_XML_INVALID_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")


def _clean_text(value: Any) -> str:
    """Convert any value to a safe string without illegal XML 1.0 control chars."""
    if value is None:
        return ""
    return _XML_INVALID_RE.sub("", str(value))


def _escape_html(value: Any) -> str:
    """Escape dynamic text for ReportLab Paragraph / XML markup."""
    return xml_escape(_clean_text(value), {'"': "&quot;", "'": "&apos;"}).replace("\n", "<br/>")


def _escape_xml(value: Any) -> str:
    """Escape dynamic text for OOXML nodes."""
    return xml_escape(_clean_text(value), {'"': "&quot;", "'": "&apos;"})


def _safe_case_filename(case_id: str, fmt: str) -> str:
    safe_id = "".join(ch for ch in case_id if ch.isalnum() or ch in ("-", "_")) or "case"
    return f"case_{safe_id}_audit.{fmt}"


@dataclass(frozen=True)
class _ReportContext:
    """Normalized metrics and metadata shared across all export renderers."""

    generated_at: str
    engine_mode: str
    disclaimer: str
    fictional_notice: str
    files_parsed: int
    files_total: int
    facts_extracted: int
    conflicts_count: int
    confirmed_count: int
    dismissed_count: int
    pending_count: int
    agreement_display: str
    type_counts: dict[str, int]


def _collect_context(case: CaseDetail) -> _ReportContext:
    summary = case.summary
    generated_at = datetime.now(timezone.utc).replace(microsecond=0).strftime("%Y-%m-%d %H:%M:%S UTC")
    engine_mode = summary.engine_mode if summary else "deterministic-local"
    disclaimer = (summary.disclaimer if summary and summary.disclaimer else DEFAULT_DISCLAIMER)
    fictional_notice = (
        "Fictional Data Notice: Preloaded sample cases use fictional scenarios for audit demonstration."
        if case.is_sample
        else "Audit Notice: Findings are grounded verbatim in uploaded source documents."
    )
    files_parsed = summary.files_parsed if summary else len(case.documents)
    files_total = summary.files_total if summary else len(case.documents)
    facts_extracted = summary.facts_extracted if summary else len(case.facts)

    confirmed = sum(1 for c in case.conflicts if c.verdict == "confirmed")
    dismissed = sum(1 for c in case.conflicts if c.verdict == "dismissed")
    pending = sum(1 for c in case.conflicts if c.verdict == "pending")

    if case.user_verdict and case.user_verdict.submitted:
        agreement_display = f"{case.user_verdict.agreement_score}%"
    else:
        agreement_display = "N/A"

    type_counts = {ctype: 0 for ctype in CONFLICT_TYPES}
    for conflict in case.conflicts:
        if conflict.type in type_counts:
            type_counts[conflict.type] += 1

    return _ReportContext(
        generated_at=generated_at,
        engine_mode=engine_mode,
        disclaimer=disclaimer,
        fictional_notice=fictional_notice,
        files_parsed=files_parsed,
        files_total=files_total,
        facts_extracted=facts_extracted,
        conflicts_count=len(case.conflicts),
        confirmed_count=confirmed,
        dismissed_count=dismissed,
        pending_count=pending,
        agreement_display=agreement_display,
        type_counts=type_counts,
    )


# ---------------------------------------------------------------------------
# PDF Renderer (ReportLab A4 Executive Audit Report)
# ---------------------------------------------------------------------------


class _AuditNumberedCanvas(pdf_canvas.Canvas):
    """Canvas subclass that stamps the mandatory ethical footer and Page X of Y."""

    def __init__(self, *args: Any, disclaimer: str = DEFAULT_DISCLAIMER, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self._saved_page_states: list[dict[str, Any]] = []
        self._disclaimer = disclaimer

    def showPage(self) -> None:
        self._saved_page_states.append(dict(self.__dict__))
        self._startPage()

    def save(self) -> None:
        total_pages = len(self._saved_page_states)
        for state in self._saved_page_states:
            self.__dict__.update(state)
            self._draw_footer(total_pages)
            super().showPage()
        super().save()

    def _draw_footer(self, total_pages: int) -> None:
        page_w, _ = A4
        self.saveState()
        self.setStrokeColor(colors.HexColor("#CBD5E1"))
        self.setLineWidth(0.6)
        self.line(36, 36, page_w - 36, 36)

        self.setFont("Helvetica-Oblique", 7.5)
        self.setFillColor(colors.HexColor("#475569"))
        self.drawString(36, 22, self._disclaimer)

        self.setFont("Helvetica-Bold", 7.5)
        self.setFillColor(colors.HexColor("#312E81"))
        self.drawRightString(page_w - 36, 22, f"Page {self._pageNumber} of {total_pages}")
        self.restoreState()


def _build_type_bar_drawing(ctx: _ReportContext) -> Drawing:
    """Create a color-coded ReportLab vector bar chart of discrepancy types."""
    drawing = Drawing(246, 152)
    drawing.add(
        Rect(0, 0, 246, 152, rx=6, ry=6, fillColor=colors.HexColor("#F8FAFC"), strokeColor=colors.HexColor("#E2E8F0"), strokeWidth=0.8)
    )
    drawing.add(
        String(12, 134, "Discrepancy Types", fontName="Helvetica-Bold", fontSize=9.5, fillColor=colors.HexColor("#1E1B4B"))
    )

    counts = [
        ctx.type_counts["DATE_TIME"],
        ctx.type_counts["LOCATION"],
        ctx.type_counts["QUANTITY"],
        ctx.type_counts["SEQUENCE"],
    ]
    max_val = max(counts) if any(counts) else 0
    y_max = max(2, int(math.ceil(max_val * 1.25)) if max_val > 0 else 2)
    y_step = max(1, int(math.ceil(y_max / 4)))

    chart = VerticalBarChart()
    chart.x = 30
    chart.y = 26
    chart.width = 202
    chart.height = 94
    chart.data = [counts]
    chart.strokeColor = None
    chart.groupSpacing = 12
    chart.barSpacing = 2
    chart.valueAxis.valueMin = 0
    chart.valueAxis.valueMax = y_max
    chart.valueAxis.valueStep = y_step
    chart.valueAxis.labels.fontName = "Helvetica"
    chart.valueAxis.labels.fontSize = 7.5
    chart.valueAxis.labels.fillColor = colors.HexColor("#64748B")
    chart.valueAxis.strokeColor = colors.HexColor("#CBD5E1")
    chart.valueAxis.gridStrokeColor = colors.HexColor("#E2E8F0")
    chart.valueAxis.visibleGrid = True

    chart.categoryAxis.categoryNames = ["Date/Time", "Location", "Quantity", "Sequence"]
    chart.categoryAxis.labels.fontName = "Helvetica-Bold"
    chart.categoryAxis.labels.fontSize = 7.5
    chart.categoryAxis.labels.fillColor = colors.HexColor("#334155")
    chart.categoryAxis.strokeColor = colors.HexColor("#CBD5E1")

    palette = [
        colors.HexColor("#DC2626"),  # Crimson - Date/Time
        colors.HexColor("#D97706"),  # Amber - Location
        colors.HexColor("#7C3AED"),  # Violet - Quantity
        colors.HexColor("#0D9488"),  # Teal - Sequence
    ]
    for idx, bar_color in enumerate(palette):
        chart.bars[(0, idx)].fillColor = bar_color
        chart.bars[(0, idx)].strokeColor = bar_color

    chart.barLabelFormat = "%d"
    chart.barLabels.nudge = 5
    chart.barLabels.fontName = "Helvetica-Bold"
    chart.barLabels.fontSize = 7.5
    chart.barLabels.fillColor = colors.HexColor("#1E293B")

    drawing.add(chart)
    return drawing


def _build_review_donut_drawing(ctx: _ReportContext) -> Drawing:
    """Create a ReportLab vector donut chart of human review status (safe on 0 conflicts)."""
    drawing = Drawing(246, 152)
    drawing.add(
        Rect(0, 0, 246, 152, rx=6, ry=6, fillColor=colors.HexColor("#F8FAFC"), strokeColor=colors.HexColor("#E2E8F0"), strokeWidth=0.8)
    )
    drawing.add(
        String(12, 134, "Review Status Breakdown", fontName="Helvetica-Bold", fontSize=9.5, fillColor=colors.HexColor("#1E1B4B"))
    )

    items = [
        ("Confirmed", ctx.confirmed_count, colors.HexColor("#059669")),
        ("Dismissed", ctx.dismissed_count, colors.HexColor("#64748B")),
        ("Pending", ctx.pending_count, colors.HexColor("#D97706")),
    ]
    total = sum(cnt for _, cnt, _ in items)

    if total == 0:
        cx, cy = 64, 72
        drawing.add(
            Circle(cx, cy, 42, fillColor=colors.HexColor("#E2E8F0"), strokeColor=colors.HexColor("#CBD5E1"), strokeWidth=1)
        )
        drawing.add(Circle(cx, cy, 22, fillColor=colors.HexColor("#F8FAFC"), strokeColor=colors.HexColor("#CBD5E1"), strokeWidth=0.8))
        drawing.add(String(cx - 18, cy - 3, "0 Flags", fontName="Helvetica-Bold", fontSize=8, fillColor=colors.HexColor("#475569")))
    else:
        non_zero = [(label, cnt, col) for label, cnt, col in items if cnt > 0]
        pie = Pie()
        pie.x = 20
        pie.y = 26
        pie.width = 88
        pie.height = 88
        pie.startAngle = 90
        pie.direction = "clockwise"
        pie.innerRadiusFraction = 0.52
        pie.data = [cnt for _, cnt, _ in non_zero]
        pie.labels = ["" for _ in non_zero]
        pie.slices.strokeColor = colors.white
        pie.slices.strokeWidth = 1.2
        for idx, (_, _, col) in enumerate(non_zero):
            pie.slices[idx].fillColor = col
        drawing.add(pie)
        drawing.add(
            String(55, 67, str(total), textAnchor="middle", fontName="Helvetica-Bold", fontSize=11, fillColor=colors.HexColor("#0F172A"))
        )
        drawing.add(
            String(64, 57, "total", textAnchor="middle", fontName="Helvetica", fontSize=7, fillColor=colors.HexColor("#64748B"))
        )

    # Legend on the right side
    y_cursor = 96
    for label, cnt, col in items:
        drawing.add(Rect(130, y_cursor, 9, 9, rx=2, ry=2, fillColor=col, strokeColor=None))
        drawing.add(String(144, y_cursor + 1.5, f"{label}: {cnt}", fontName="Helvetica-Bold", fontSize=8.5, fillColor=colors.HexColor("#1E293B")))
        y_cursor -= 24

    return drawing


def _conflict_type_color(ctype: str) -> colors.Color:
    return {
        "DATE_TIME": colors.HexColor("#DC2626"),
        "LOCATION": colors.HexColor("#D97706"),
        "QUANTITY": colors.HexColor("#7C3AED"),
        "SEQUENCE": colors.HexColor("#0D9488"),
    }.get(ctype, colors.HexColor("#4F46E5"))


def _verdict_badge_color(verdict: str) -> colors.Color:
    return {
        "confirmed": colors.HexColor("#059669"),
        "dismissed": colors.HexColor("#64748B"),
        "pending": colors.HexColor("#D97706"),
    }.get(verdict, colors.HexColor("#D97706"))


def _build_pdf(case: CaseDetail, ctx: _ReportContext) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=36,
        rightMargin=36,
        topMargin=32,
        bottomMargin=48,
        title=f"Contradiction Hunter — {case.title}",
        author="Contradiction Hunter",
    )

    base_styles = getSampleStyleSheet()
    s_header_title = ParagraphStyle(
        "HeaderTitle",
        parent=base_styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=15,
        leading=19,
        textColor=colors.white,
    )
    s_header_sub = ParagraphStyle(
        "HeaderSub",
        parent=base_styles["Normal"],
        fontName="Helvetica",
        fontSize=9,
        leading=12,
        textColor=colors.HexColor("#E0E7FF"),
    )
    s_meta = ParagraphStyle(
        "MetaText",
        parent=base_styles["Normal"],
        fontName="Helvetica",
        fontSize=8.5,
        leading=12,
        textColor=colors.HexColor("#334155"),
    )
    s_section = ParagraphStyle(
        "SectionTitle",
        parent=base_styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=11.5,
        leading=15,
        textColor=colors.HexColor("#1E1B4B"),
        spaceBefore=10,
        spaceAfter=5,
    )
    s_body = ParagraphStyle(
        "BodySmall",
        parent=base_styles["Normal"],
        fontName="Helvetica",
        fontSize=8.5,
        leading=11.5,
        textColor=colors.HexColor("#1E293B"),
    )
    s_body_muted = ParagraphStyle(
        "BodyMuted",
        parent=s_body,
        fontSize=8,
        leading=11,
        textColor=colors.HexColor("#475569"),
    )
    s_quote = ParagraphStyle(
        "QuoteText",
        parent=s_body,
        fontName="Helvetica-Oblique",
        fontSize=8,
        leading=11,
        textColor=colors.HexColor("#0F172A"),
    )
    s_kpi_val = ParagraphStyle(
        "KpiVal",
        parent=base_styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=13,
        leading=16,
        alignment=1,
        textColor=colors.HexColor("#1E1B4B"),
    )
    s_kpi_lbl = ParagraphStyle(
        "KpiLbl",
        parent=base_styles["Normal"],
        fontName="Helvetica",
        fontSize=7.2,
        leading=9.5,
        alignment=1,
        textColor=colors.HexColor("#475569"),
    )
    s_tbl_hdr = ParagraphStyle(
        "TblHdr",
        parent=base_styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=8,
        leading=10.5,
        textColor=colors.white,
    )
    s_tbl_cell = ParagraphStyle(
        "TblCell",
        parent=base_styles["Normal"],
        fontName="Helvetica",
        fontSize=7.8,
        leading=10.5,
        textColor=colors.HexColor("#1E293B"),
    )

    story: list[Any] = []

    # 1. Branded Indigo Header Bar
    banner_rows = [
        [
            Paragraph("Contradiction Hunter — Case Audit Report", s_header_title),
        ],
        [
            Paragraph(
                f"<b>{_escape_html(case.title)}</b> — {_escape_html(case.subtitle)}",
                s_header_sub,
            )
        ],
    ]
    banner = Table(banner_rows, colWidths=[523])
    banner.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#312E81")),
                ("LEFTPADDING", (0, 0), (-1, -1), 14),
                ("RIGHTPADDING", (0, 0), (-1, -1), 14),
                ("TOPPADDING", (0, 0), (0, 0), 11),
                ("BOTTOMPADDING", (0, 0), (0, 0), 2),
                ("TOPPADDING", (0, 1), (0, 1), 0),
                ("BOTTOMPADDING", (0, 1), (0, 1), 11),
            ]
        )
    )
    story.append(banner)

    meta_block = Table(
        [
            [
                Paragraph(
                    f"<b>Case ID:</b> {_escape_html(case.case_id)} &nbsp;&nbsp;|&nbsp;&nbsp; "
                    f"<b>Generated:</b> {_escape_html(ctx.generated_at)} &nbsp;&nbsp;|&nbsp;&nbsp; "
                    f"<b>Engine:</b> {_escape_html(ctx.engine_mode)}",
                    s_meta,
                )
            ],
            [Paragraph(_escape_html(ctx.fictional_notice), s_body_muted)],
        ],
        colWidths=[523],
    )
    meta_block.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#EEF2FF")),
                ("BOX", (0, 0), (-1, -1), 0.7, colors.HexColor("#C7D2FE")),
                ("LEFTPADDING", (0, 0), (-1, -1), 10),
                ("RIGHTPADDING", (0, 0), (-1, -1), 10),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    story.append(meta_block)
    story.append(Spacer(1, 10))

    # 2. 6-tile KPI Summary Row
    kpis = [
        ("Files Parsed", f"{ctx.files_parsed}/{ctx.files_total}"),
        ("Facts Extracted", str(ctx.facts_extracted)),
        ("Potential Conflicts", str(ctx.conflicts_count)),
        ("Confirmed", str(ctx.confirmed_count)),
        ("Dismissed", str(ctx.dismissed_count)),
        ("Agreement %", ctx.agreement_display),
    ]
    kpi_table = Table(
        [
            [Paragraph(_escape_html(val), s_kpi_val) for _, val in kpis],
            [Paragraph(_escape_html(lbl), s_kpi_lbl) for lbl, _ in kpis],
        ],
        colWidths=[87, 87, 87, 87, 87, 88],
    )
    kpi_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#F8FAFC")),
                ("BOX", (0, 0), (-1, -1), 0.7, colors.HexColor("#CBD5E1")),
                ("INNERGRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#E2E8F0")),
                ("TOPPADDING", (0, 0), (-1, 0), 8),
                ("BOTTOMPADDING", (0, 0), (-1, 0), 2),
                ("TOPPADDING", (0, 1), (-1, 1), 1),
                ("BOTTOMPADDING", (0, 1), (-1, 1), 7),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ]
        )
    )
    story.append(kpi_table)
    story.append(Spacer(1, 10))

    # 3. 2 Embedded Vector Charts Side-by-Side
    charts_row = Table(
        [[_build_type_bar_drawing(ctx), "", _build_review_donut_drawing(ctx)]],
        colWidths=[246, 31, 246],
    )
    charts_row.setStyle(
        TableStyle(
            [
                ("LEFTPADDING", (0, 0), (-1, -1), 0),
                ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                ("TOPPADDING", (0, 0), (-1, -1), 0),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ]
        )
    )
    story.append(charts_row)
    story.append(Spacer(1, 8))

    # 4. Flagged Discrepancies (KeepTogether cards)
    story.append(Paragraph(f"Flagged Discrepancies ({len(case.conflicts)})", s_section))
    if not case.conflicts:
        empty_box = Table(
            [[Paragraph("No cross-document discrepancies were flagged in this case.", s_body)]],
            colWidths=[523],
        )
        empty_box.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#ECFDF5")),
                    ("BOX", (0, 0), (-1, -1), 0.7, colors.HexColor("#A7F3D0")),
                    ("PADDING", (0, 0), (-1, -1), 8),
                ]
            )
        )
        story.append(empty_box)
    else:
        for idx, conflict in enumerate(case.conflicts, start=1):
            type_color = _conflict_type_color(conflict.type)
            verdict_color = _verdict_badge_color(conflict.verdict)
            type_label = _TYPE_LABELS.get(conflict.type, conflict.type)

            card_hdr = Table(
                [
                    [
                        Paragraph(
                            f"<b>#{idx} [{_escape_html(type_label)}]</b> {_escape_html(conflict.entity_label)}",
                            ParagraphStyle("CHdrL", parent=s_tbl_hdr, fontSize=8.5),
                        ),
                        Paragraph(
                            f"Confidence: {conflict.confidence}% ({_escape_html(conflict.confidence_label)})",
                            ParagraphStyle("CHdrR", parent=s_tbl_hdr, fontSize=8, alignment=2),
                        ),
                    ]
                ],
                colWidths=[353, 170],
            )
            card_hdr.setStyle(
                TableStyle(
                    [
                        ("BACKGROUND", (0, 0), (-1, -1), type_color),
                        ("LEFTPADDING", (0, 0), (-1, -1), 8),
                        ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                        ("TOPPADDING", (0, 0), (-1, -1), 5),
                        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                    ]
                )
            )

            delta_part = f" &nbsp;|&nbsp; <b>Delta:</b> {_escape_html(conflict.delta)}" if conflict.delta else ""
            meta_row = Table(
                [
                    [
                        Paragraph(
                            f"<b>Summary:</b> {_escape_html(conflict.summary)}{delta_part}",
                            s_body,
                        )
                    ]
                ],
                colWidths=[523],
            )
            meta_row.setStyle(
                TableStyle(
                    [
                        ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#F8FAFC")),
                        ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
                        ("LEFTPADDING", (0, 0), (-1, -1), 8),
                        ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                        ("TOPPADDING", (0, 0), (-1, -1), 5),
                        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                    ]
                )
            )

            def _side_cell(side_label: str, side: Any) -> list[Any]:
                return [
                    Paragraph(
                        f"<b>{_escape_html(side_label)}:</b> {_escape_html(side.filename)} "
                        f"<font color='#64748B'>({_escape_html(side.source_ref)})</font>",
                        s_tbl_cell,
                    ),
                    Spacer(1, 2),
                    Paragraph(f"<b>Claimed Value:</b> {_escape_html(side.value)}", s_tbl_cell),
                    Spacer(1, 2),
                    Paragraph(f"&ldquo;{_escape_html(side.exact_quote)}&rdquo;", s_quote),
                ]

            ab_table = Table(
                [[_side_cell("Source A", conflict.source_a), _side_cell("Source B", conflict.source_b)]],
                colWidths=[261, 262],
            )
            ab_table.setStyle(
                TableStyle(
                    [
                        ("BACKGROUND", (0, 0), (0, 0), colors.HexColor("#FFFFFF")),
                        ("BACKGROUND", (1, 0), (1, 0), colors.HexColor("#FFFFFF")),
                        ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
                        ("INNERGRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
                        ("LEFTPADDING", (0, 0), (-1, -1), 8),
                        ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                        ("TOPPADDING", (0, 0), (-1, -1), 6),
                        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                        ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ]
                )
            )

            benign_text = "; ".join(conflict.benign_explanations) if conflict.benign_explanations else "None recorded"
            note_text = conflict.reviewer_note.strip() or "No reviewer note recorded."
            verdict_hex = verdict_color.hexval()[2:] if hasattr(verdict_color, "hexval") else "475569"
            footer_row = Table(
                [
                    [
                        Paragraph(
                            f"<b>Benign Possibilities:</b> {_escape_html(benign_text)}<br/>"
                            f"<b>Human Verdict:</b> <font color='#{verdict_hex}'><b>{_escape_html(conflict.verdict.upper())}</b></font>"
                            f" &nbsp;|&nbsp; <b>Reviewer Note:</b> {_escape_html(note_text)}",
                            s_body_muted,
                        )
                    ]
                ],
                colWidths=[523],
            )
            footer_row.setStyle(
                TableStyle(
                    [
                        ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#F1F5F9")),
                        ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
                        ("LEFTPADDING", (0, 0), (-1, -1), 8),
                        ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                        ("TOPPADDING", (0, 0), (-1, -1), 5),
                        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                    ]
                )
            )

            story.append(KeepTogether([card_hdr, meta_row, ab_table, footer_row, Spacer(1, 9)]))

    # 5. Chronological Timeline (repeat header row on overflow)
    story.append(Paragraph(f"Chronological Timeline ({len(case.timeline)})", s_section))
    if not case.timeline:
        story.append(Paragraph("No timestamped timeline events were extracted.", s_body_muted))
    else:
        tl_rows: list[list[Any]] = [
            [
                Paragraph("Time", s_tbl_hdr),
                Paragraph("Source / Ref", s_tbl_hdr),
                Paragraph("Event & Entity", s_tbl_hdr),
                Paragraph("Location", s_tbl_hdr),
                Paragraph("Verbatim Excerpt", s_tbl_hdr),
            ]
        ]
        for entry in case.timeline:
            flag_suffix = f" [Flags: {', '.join(entry.flagged_conflict_ids)}]" if entry.flagged_conflict_ids else ""
            tl_rows.append(
                [
                    Paragraph(_escape_html(entry.display_time or entry.timestamp_iso), s_tbl_cell),
                    Paragraph(f"{_escape_html(entry.filename)}<br/><font color='#64748B'>{_escape_html(entry.source_ref)}</font>", s_tbl_cell),
                    Paragraph(f"<b>{_escape_html(entry.event_label)}</b><br/>{_escape_html(entry.entity)}{_escape_html(flag_suffix)}", s_tbl_cell),
                    Paragraph(_escape_html(entry.location or "—"), s_tbl_cell),
                    Paragraph(_escape_html(entry.exact_quote), s_tbl_cell),
                ]
            )
        tl_table = Table(tl_rows, colWidths=[82, 98, 115, 75, 153], repeatRows=1)
        tl_table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#312E81")),
                    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F8FAFC")]),
                    ("BOX", (0, 0), (-1, -1), 0.6, colors.HexColor("#CBD5E1")),
                    ("INNERGRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#E2E8F0")),
                    ("LEFTPADDING", (0, 0), (-1, -1), 6),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                    ("TOPPADDING", (0, 0), (-1, -1), 5),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ]
            )
        )
        story.append(tl_table)

    story.append(Spacer(1, 8))

    # 6. Benign Controls & Unchecked Claims
    story.append(
        Paragraph(
            f"Benign Controls ({len(case.benign_notes)}) & Unchecked Claims ({len(case.unchecked_claims)})",
            s_section,
        )
    )
    if case.benign_notes:
        bn_rows: list[list[Any]] = [
            [
                Paragraph("Control Kind", s_tbl_hdr),
                Paragraph("Title", s_tbl_hdr),
                Paragraph("Explanation & Related Refs", s_tbl_hdr),
            ]
        ]
        for note in case.benign_notes:
            refs = f" (Refs: {', '.join(note.related_refs)})" if note.related_refs else ""
            bn_rows.append(
                [
                    Paragraph(_escape_html(note.kind), s_tbl_cell),
                    Paragraph(_escape_html(note.title), s_tbl_cell),
                    Paragraph(_escape_html(f"{note.description}{refs}"), s_tbl_cell),
                ]
            )
        bn_table = Table(bn_rows, colWidths=[105, 130, 288], repeatRows=1)
        bn_table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#475569")),
                    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F8FAFC")]),
                    ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
                    ("INNERGRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#E2E8F0")),
                    ("PADDING", (0, 0), (-1, -1), 5),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ]
            )
        )
        story.append(bn_table)
        story.append(Spacer(1, 6))
    else:
        story.append(Paragraph("No benign suppression controls recorded.", s_body_muted))

    if case.unchecked_claims:
        uc_rows: list[list[Any]] = [
            [
                Paragraph("Source File & Ref", s_tbl_hdr),
                Paragraph("Unchecked Claim Quote", s_tbl_hdr),
                Paragraph("Reason Unverified", s_tbl_hdr),
            ]
        ]
        for claim in case.unchecked_claims:
            uc_rows.append(
                [
                    Paragraph(f"{_escape_html(claim.filename)}<br/><font color='#64748B'>{_escape_html(claim.source_ref)}</font>", s_tbl_cell),
                    Paragraph(_escape_html(claim.exact_quote), s_tbl_cell),
                    Paragraph(_escape_html(claim.reason), s_tbl_cell),
                ]
            )
        uc_table = Table(uc_rows, colWidths=[125, 228, 170], repeatRows=1)
        uc_table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#475569")),
                    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F8FAFC")]),
                    ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
                    ("INNERGRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#E2E8F0")),
                    ("PADDING", (0, 0), (-1, -1), 5),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ]
            )
        )
        story.append(uc_table)
    else:
        story.append(Paragraph("No single-source unchecked claims recorded.", s_body_muted))

    doc.build(
        story,
        canvasmaker=lambda *args, **kwargs: _AuditNumberedCanvas(
            *args, disclaimer=ctx.disclaimer, **kwargs
        ),
    )
    return buf.getvalue()


# ---------------------------------------------------------------------------
# DOCX Renderer (Pure Python stdlib zipfile + escaped OOXML)
# ---------------------------------------------------------------------------


_DOCX_CONTENT_TYPES = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>
"""

_DOCX_ROOT_RELS = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>
"""

_DOCX_DOC_RELS = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>
"""

_DOCX_STYLES = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:rPr>
      <w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>
      <w:color w:val="1E293B"/>
      <w:sz w:val="20"/>
    </w:rPr>
    <w:pPr>
      <w:spacing w:after="100" w:line="260" w:lineRule="auto"/>
    </w:pPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Title">
    <w:name w:val="Title"/>
    <w:basedOn w:val="Normal"/>
    <w:rPr>
      <w:b/>
      <w:color w:val="312E81"/>
      <w:sz w:val="34"/>
    </w:rPr>
    <w:pPr>
      <w:spacing w:before="60" w:after="80"/>
    </w:pPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/>
    <w:basedOn w:val="Normal"/>
    <w:rPr>
      <w:b/>
      <w:color w:val="312E81"/>
      <w:sz w:val="26"/>
    </w:rPr>
    <w:pPr>
      <w:spacing w:before="200" w:after="80"/>
    </w:pPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/>
    <w:basedOn w:val="Normal"/>
    <w:rPr>
      <w:b/>
      <w:color w:val="4338CA"/>
      <w:sz w:val="22"/>
    </w:rPr>
    <w:pPr>
      <w:spacing w:before="140" w:after="60"/>
    </w:pPr>
  </w:style>
</w:styles>
"""


def _w_para(
    text: str = "",
    *,
    style: str = "Normal",
    bold: bool = False,
    italic: bool = False,
    color: str | None = None,
    sz: int | None = None,
) -> str:
    style_xml = f'<w:pStyle w:val="{_escape_xml(style)}"/>' if style else ""
    rpr_parts = []
    if bold:
        rpr_parts.append("<w:b/>")
    if italic:
        rpr_parts.append("<w:i/>")
    if color:
        rpr_parts.append(f'<w:color w:val="{_escape_xml(color)}"/>')
    if sz:
        rpr_parts.append(f'<w:sz w:val="{sz}"/>')
    rpr_xml = f"<w:rPr>{''.join(rpr_parts)}</w:rPr>" if rpr_parts else ""
    return (
        f"<w:p><w:pPr>{style_xml}</w:pPr>"
        f'<w:r>{rpr_xml}<w:t xml:space="preserve">{_escape_xml(text)}</w:t></w:r>'
        f"</w:p>"
    )


def _w_table(rows: list[list[str]], *, col_widths_dxa: list[int], header_fill: str = "312E81") -> str:
    tbl_pr = (
        "<w:tblPr>"
        '<w:tblW w:w="9600" w:type="dxa"/>'
        "<w:tblBorders>"
        '<w:top w:val="single" w:sz="6" w:space="0" w:color="CBD5E1"/>'
        '<w:left w:val="single" w:sz="6" w:space="0" w:color="CBD5E1"/>'
        '<w:bottom w:val="single" w:sz="6" w:space="0" w:color="CBD5E1"/>'
        '<w:right w:val="single" w:sz="6" w:space="0" w:color="CBD5E1"/>'
        '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>'
        '<w:insideV w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>'
        "</w:tblBorders>"
        "</w:tblPr>"
    )
    grid = "<w:tblGrid>" + "".join(f'<w:gridCol w:w="{w}"/>' for w in col_widths_dxa) + "</w:tblGrid>"
    tr_xml: list[str] = []
    for r_idx, row in enumerate(rows):
        is_hdr = r_idx == 0
        fill = header_fill if is_hdr else ("F8FAFC" if r_idx % 2 == 0 else "FFFFFF")
        cells_xml: list[str] = []
        for c_idx, cell_text in enumerate(row):
            width = col_widths_dxa[c_idx] if c_idx < len(col_widths_dxa) else 1600
            p_xml = _w_para(
                cell_text,
                style="",
                bold=is_hdr,
                color="FFFFFF" if is_hdr else "1E293B",
                sz=18,
            )
            cells_xml.append(
                f"<w:tc><w:tcPr>"
                f'<w:tcW w:w="{width}" w:type="dxa"/>'
                f'<w:shd w:val="clear" w:color="auto" w:fill="{fill}"/>'
                f'<w:tcMar><w:top w:w="90" w:type="dxa"/><w:bottom w:w="90" w:type="dxa"/>'
                f'<w:left w:w="120" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tcMar>'
                f"</w:tcPr>{p_xml}</w:tc>"
            )
        hdr_tag = "<w:trPr><w:tblHeader/></w:trPr>" if is_hdr else ""
        tr_xml.append(f"<w:tr>{hdr_tag}{''.join(cells_xml)}</w:tr>")
    return f"<w:tbl>{tbl_pr}{grid}{''.join(tr_xml)}</w:tbl>"


def _build_docx(case: CaseDetail, ctx: _ReportContext) -> bytes:
    parts: list[str] = []
    parts.append(_w_para("Contradiction Hunter — Case Audit Report", style="Title"))
    parts.append(_w_para(f"{case.title} — {case.subtitle}", style="Heading2"))
    parts.append(
        _w_para(
            f"Case ID: {case.case_id} | Generated: {ctx.generated_at} | Engine: {ctx.engine_mode}",
            color="475569",
            sz=18,
        )
    )
    parts.append(_w_para(ctx.fictional_notice, italic=True, color="475569", sz=18))

    # KPI Summary Table
    parts.append(_w_para("Executive Summary", style="Heading1"))
    parts.append(
        _w_table(
            [
                ["Files Parsed", "Facts Extracted", "Potential Conflicts", "Confirmed", "Dismissed", "Agreement %"],
                [
                    f"{ctx.files_parsed}/{ctx.files_total}",
                    str(ctx.facts_extracted),
                    str(ctx.conflicts_count),
                    str(ctx.confirmed_count),
                    str(ctx.dismissed_count),
                    ctx.agreement_display,
                ],
            ],
            col_widths_dxa=[1600, 1600, 1600, 1600, 1600, 1600],
        )
    )

    # Discrepancies
    parts.append(_w_para(f"Flagged Discrepancies ({len(case.conflicts)})", style="Heading1"))
    if not case.conflicts:
        parts.append(_w_para("No cross-document discrepancies were flagged in this case."))
    else:
        for idx, c in enumerate(case.conflicts, start=1):
            type_lbl = _TYPE_LABELS.get(c.type, c.type)
            parts.append(
                _w_para(
                    f"#{idx} [{type_lbl}] {c.entity_label} — {c.confidence}% ({c.confidence_label})",
                    style="Heading2",
                )
            )
            delta_str = f" | Delta: {c.delta}" if c.delta else ""
            parts.append(_w_para(f"Summary: {c.summary}{delta_str}"))
            parts.append(
                _w_table(
                    [
                        [
                            f"Source A: {c.source_a.filename} ({c.source_a.source_ref})",
                            f"Source B: {c.source_b.filename} ({c.source_b.source_ref})",
                        ],
                        [
                            f"Value: {c.source_a.value}\nQuote: \"{c.source_a.exact_quote}\"",
                            f"Value: {c.source_b.value}\nQuote: \"{c.source_b.exact_quote}\"",
                        ],
                    ],
                    col_widths_dxa=[4800, 4800],
                    header_fill="4338CA",
                )
            )
            benign_str = "; ".join(c.benign_explanations) if c.benign_explanations else "None recorded"
            note_str = c.reviewer_note.strip() or "No reviewer note recorded."
            parts.append(_w_para(f"Benign Explanations: {benign_str}", sz=18, color="475569"))
            parts.append(
                _w_para(
                    f"Human Verdict: {c.verdict.upper()} | Reviewer Note: {note_str}",
                    bold=True,
                    sz=18,
                    color="1E293B",
                )
            )

    # Timeline
    parts.append(_w_para(f"Chronological Timeline ({len(case.timeline)})", style="Heading1"))
    if not case.timeline:
        parts.append(_w_para("No timestamped timeline events were extracted."))
    else:
        tl_rows = [["Time", "Source / Ref", "Event & Entity", "Location", "Verbatim Excerpt"]]
        for entry in case.timeline:
            tl_rows.append(
                [
                    entry.display_time or entry.timestamp_iso,
                    f"{entry.filename} ({entry.source_ref})",
                    f"{entry.event_label} — {entry.entity}",
                    entry.location or "—",
                    entry.exact_quote,
                ]
            )
        parts.append(_w_table(tl_rows, col_widths_dxa=[1400, 1900, 2100, 1400, 2800]))

    # Benign Controls & Unchecked Claims
    parts.append(
        _w_para(
            f"Benign Controls ({len(case.benign_notes)}) & Unchecked Claims ({len(case.unchecked_claims)})",
            style="Heading1",
        )
    )
    if case.benign_notes:
        for note in case.benign_notes:
            refs = f" [Refs: {', '.join(note.related_refs)}]" if note.related_refs else ""
            parts.append(_w_para(f"• [{note.kind}] {note.title}: {note.description}{refs}"))
    else:
        parts.append(_w_para("No benign suppression controls recorded."))

    if case.unchecked_claims:
        for claim in case.unchecked_claims:
            parts.append(
                _w_para(
                    f"• {claim.filename} ({claim.source_ref}): \"{claim.exact_quote}\" — {claim.reason}"
                )
            )
    else:
        parts.append(_w_para("No single-source unchecked claims recorded."))

    # Ethical Disclaimer
    parts.append(_w_para("Review & Ethical Disclaimer", style="Heading1"))
    parts.append(_w_para(ctx.disclaimer, italic=True, bold=True, color="312E81"))

    document_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        f"<w:body>{''.join(parts)}"
        '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>'
        '<w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080"/>'
        "</w:sectPr>"
        "</w:body></w:document>"
    )

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", _DOCX_CONTENT_TYPES)
        zf.writestr("_rels/.rels", _DOCX_ROOT_RELS)
        zf.writestr("word/_rels/document.xml.rels", _DOCX_DOC_RELS)
        zf.writestr("word/styles.xml", _DOCX_STYLES)
        zf.writestr("word/document.xml", document_xml)
    return buf.getvalue()


# ---------------------------------------------------------------------------
# XLSX Renderer (XlsxWriter 5-sheet styled workbook)
# ---------------------------------------------------------------------------


def _write_xlsx_table_sheet(
    wb: xlsxwriter.Workbook,
    sheet_name: str,
    headers: list[str],
    rows: list[list[Any]],
    col_widths: list[int],
    hdr_fmt: Any,
    cell_fmt: Any,
    num_fmt: Any,
) -> None:
    ws = wb.add_worksheet(sheet_name)
    ws.freeze_panes(1, 0)
    ws.set_row(0, 24)
    for col_idx, header in enumerate(headers):
        ws.write_string(0, col_idx, header, hdr_fmt)
        width = col_widths[col_idx] if col_idx < len(col_widths) else 20
        ws.set_column(col_idx, col_idx, width)

    for r_idx, row in enumerate(rows, start=1):
        for c_idx, val in enumerate(row):
            if isinstance(val, (int, float)) and not isinstance(val, bool):
                ws.write_number(r_idx, c_idx, val, num_fmt)
            else:
                ws.write_string(r_idx, c_idx, _clean_text(val), cell_fmt)

    last_row = max(1, len(rows))
    ws.autofilter(0, 0, last_row, max(0, len(headers) - 1))


def _build_xlsx(case: CaseDetail, ctx: _ReportContext) -> bytes:
    buf = io.BytesIO()
    wb = xlsxwriter.Workbook(buf, {"in_memory": True})

    title_fmt = wb.add_format(
        {"bold": True, "font_size": 14, "font_color": "#FFFFFF", "bg_color": "#312E81", "valign": "vcenter", "indent": 1}
    )
    hdr_fmt = wb.add_format(
        {"bold": True, "font_size": 10, "font_color": "#FFFFFF", "bg_color": "#312E81", "valign": "vcenter", "text_wrap": True, "border": 1}
    )
    sub_hdr_fmt = wb.add_format(
        {"bold": True, "font_size": 10, "font_color": "#1E1B4B", "bg_color": "#E0E7FF", "valign": "vcenter", "border": 1}
    )
    cell_fmt = wb.add_format({"font_size": 10, "valign": "top", "text_wrap": True, "border": 1})
    num_fmt = wb.add_format({"font_size": 10, "valign": "top", "border": 1, "align": "right"})

    # Sheet 1: Summary
    ws_sum = wb.add_worksheet("Summary")
    ws_sum.set_column(0, 0, 26)
    ws_sum.set_column(1, 1, 56)
    ws_sum.set_column(2, 5, 18)
    ws_sum.merge_range(0, 0, 0, 5, "Contradiction Hunter — Case Audit Report", title_fmt)
    ws_sum.set_row(0, 28)

    meta_rows = [
        ("Case ID", case.case_id),
        ("Title", case.title),
        ("Subtitle", case.subtitle),
        ("Difficulty", case.difficulty),
        ("Status", case.status),
        ("Engine Mode", ctx.engine_mode),
        ("Generated UTC", ctx.generated_at),
        ("Notice", ctx.fictional_notice),
        ("Disclaimer", ctx.disclaimer),
    ]
    row_ptr = 2
    ws_sum.write_string(row_ptr, 0, "Case Metadata", hdr_fmt)
    ws_sum.write_string(row_ptr, 1, "Value", hdr_fmt)
    row_ptr += 1
    for k, v in meta_rows:
        ws_sum.write_string(row_ptr, 0, k, sub_hdr_fmt)
        ws_sum.write_string(row_ptr, 1, _clean_text(v), cell_fmt)
        row_ptr += 1

    row_ptr += 1
    ws_sum.write_string(row_ptr, 0, "KPI Metric", hdr_fmt)
    ws_sum.write_string(row_ptr, 1, "Value", hdr_fmt)
    row_ptr += 1
    kpi_rows = [
        ("Files Parsed", f"{ctx.files_parsed}/{ctx.files_total}"),
        ("Facts Extracted", ctx.facts_extracted),
        ("Potential Conflicts", ctx.conflicts_count),
        ("Confirmed Conflicts", ctx.confirmed_count),
        ("Dismissed Conflicts", ctx.dismissed_count),
        ("Pending Conflicts", ctx.pending_count),
        ("Agreement %", ctx.agreement_display),
    ]
    for k, v in kpi_rows:
        ws_sum.write_string(row_ptr, 0, k, sub_hdr_fmt)
        if isinstance(v, int):
            ws_sum.write_number(row_ptr, 1, v, num_fmt)
        else:
            ws_sum.write_string(row_ptr, 1, _clean_text(v), cell_fmt)
        row_ptr += 1

    row_ptr += 1
    doc_headers = ["Doc ID", "Filename", "Type", "Kind", "Segments", "SHA-256"]
    for c_idx, h in enumerate(doc_headers):
        ws_sum.write_string(row_ptr, c_idx, h, hdr_fmt)
    row_ptr += 1
    for d in case.documents:
        ws_sum.write_string(row_ptr, 0, d.doc_id, cell_fmt)
        ws_sum.write_string(row_ptr, 1, d.filename, cell_fmt)
        ws_sum.write_string(row_ptr, 2, d.doc_type, cell_fmt)
        ws_sum.write_string(row_ptr, 3, d.doc_kind, cell_fmt)
        ws_sum.write_number(row_ptr, 4, len(d.segments), num_fmt)
        ws_sum.write_string(row_ptr, 5, d.sha256[:16], cell_fmt)
        row_ptr += 1

    # Sheet 2: Conflicts
    conflict_headers = [
        "Conflict ID",
        "Type",
        "Entity",
        "Confidence %",
        "Confidence Label",
        "Delta",
        "Verdict",
        "Reviewer Note",
        "Summary",
        "Source A File",
        "Source A Ref",
        "Source A Value",
        "Source A Quote",
        "Source B File",
        "Source B Ref",
        "Source B Value",
        "Source B Quote",
        "Benign Explanations",
    ]
    conflict_rows = [
        [
            c.conflict_id,
            c.type,
            c.entity_label,
            c.confidence,
            c.confidence_label,
            c.delta or "",
            c.verdict,
            c.reviewer_note,
            c.summary,
            c.source_a.filename,
            c.source_a.source_ref,
            c.source_a.value,
            c.source_a.exact_quote,
            c.source_b.filename,
            c.source_b.source_ref,
            c.source_b.value,
            c.source_b.exact_quote,
            " | ".join(c.benign_explanations),
        ]
        for c in case.conflicts
    ]
    _write_xlsx_table_sheet(
        wb,
        "Conflicts",
        conflict_headers,
        conflict_rows,
        [14, 13, 24, 13, 15, 22, 12, 28, 34, 22, 14, 20, 38, 22, 14, 20, 38, 38],
        hdr_fmt,
        cell_fmt,
        num_fmt,
    )

    # Sheet 3: Timeline
    timeline_headers = [
        "Timestamp (ISO)",
        "Display Time",
        "Filename",
        "Source Ref",
        "Event Label",
        "Event Type",
        "Entity",
        "Location",
        "Certainty",
        "Flagged Conflict IDs",
        "Exact Quote",
    ]
    timeline_rows = [
        [
            t.timestamp_iso,
            t.display_time,
            t.filename,
            t.source_ref,
            t.event_label,
            t.event_type,
            t.entity,
            t.location or "",
            t.certainty,
            ", ".join(t.flagged_conflict_ids),
            t.exact_quote,
        ]
        for t in case.timeline
    ]
    _write_xlsx_table_sheet(
        wb,
        "Timeline",
        timeline_headers,
        timeline_rows,
        [22, 18, 22, 14, 22, 16, 22, 18, 12, 20, 42],
        hdr_fmt,
        cell_fmt,
        num_fmt,
    )

    # Sheet 4: Facts
    facts_headers = [
        "Fact ID",
        "Filename",
        "Source Ref",
        "Event Type",
        "Bucket Key",
        "Entities",
        "Date (ISO)",
        "Time (24h)",
        "Location",
        "Quantity",
        "Unit",
        "Certainty",
        "Exact Quote",
    ]
    facts_rows = [
        [
            f.fact_id,
            f.filename,
            f.source_ref,
            f.event_type,
            f.bucket_key,
            ", ".join(f.entity_ids),
            f.date_iso or "",
            f.time_24h or "",
            f.location or "",
            f.quantity if f.quantity is not None else "",
            f.unit or "",
            f.certainty,
            f.exact_quote,
        ]
        for f in case.facts
    ]
    _write_xlsx_table_sheet(
        wb,
        "Facts",
        facts_headers,
        facts_rows,
        [14, 22, 14, 18, 22, 22, 13, 12, 18, 11, 11, 12, 42],
        hdr_fmt,
        cell_fmt,
        num_fmt,
    )

    # Sheet 5: Benign & Unchecked
    bu_headers = ["Category", "ID / Kind", "Title / Filename", "Source / Related Refs", "Description / Quote", "Reason / Notes"]
    bu_rows: list[list[Any]] = []
    for bn in case.benign_notes:
        bu_rows.append(
            [
                "Benign Control",
                bn.kind,
                bn.title,
                ", ".join(bn.related_refs),
                bn.description,
                f"Note ID: {bn.note_id}",
            ]
        )
    for uc in case.unchecked_claims:
        bu_rows.append(
            [
                "Unchecked Claim",
                uc.fact_id,
                uc.filename,
                uc.source_ref,
                uc.exact_quote,
                uc.reason,
            ]
        )
    _write_xlsx_table_sheet(
        wb,
        "Benign & Unchecked",
        bu_headers,
        bu_rows,
        [18, 18, 26, 22, 44, 34],
        hdr_fmt,
        cell_fmt,
        num_fmt,
    )

    wb.close()
    return buf.getvalue()


# ---------------------------------------------------------------------------
# CSV Renderer (UTF-8 with BOM flat discrepancy spreadsheet)
# ---------------------------------------------------------------------------


_CSV_HEADERS = [
    "Conflict ID",
    "Type",
    "Entity",
    "Delta",
    "Confidence %",
    "Verdict",
    "Reviewer Note",
    "Source A File",
    "Source A Ref",
    "Source A Value",
    "Source A Quote",
    "Source B File",
    "Source B Ref",
    "Source B Value",
    "Source B Quote",
    "Benign Explanations",
]


def _build_csv(case: CaseDetail, _ctx: _ReportContext) -> bytes:
    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator="\r\n")
    writer.writerow(_CSV_HEADERS)
    for c in case.conflicts:
        writer.writerow(
            [
                c.conflict_id,
                c.type,
                c.entity_label,
                c.delta or "",
                c.confidence,
                c.verdict,
                c.reviewer_note,
                c.source_a.filename,
                c.source_a.source_ref,
                c.source_a.value,
                c.source_a.exact_quote,
                c.source_b.filename,
                c.source_b.source_ref,
                c.source_b.value,
                c.source_b.exact_quote,
                " | ".join(c.benign_explanations),
            ]
        )
    return buf.getvalue().encode("utf-8-sig")


# ---------------------------------------------------------------------------
# Markdown Renderer
# ---------------------------------------------------------------------------


def _md_cell(value: Any) -> str:
    return _clean_text(value).replace("|", "\\|").replace("\r\n", " ").replace("\n", " ")


def _build_markdown(case: CaseDetail, ctx: _ReportContext) -> bytes:
    lines: list[str] = [
        "# Contradiction Hunter — Case Audit Report",
        "",
        f"## {case.title}",
        f"*{case.subtitle}*",
        "",
        f"- **Case ID:** `{case.case_id}`",
        f"- **Generated:** {ctx.generated_at}",
        f"- **Engine Mode:** `{ctx.engine_mode}`",
        f"- **Notice:** {ctx.fictional_notice}",
        "",
        "## Executive Summary KPIs",
        "",
        "| Metric | Value |",
        "| --- | --- |",
        f"| Files Parsed | {ctx.files_parsed}/{ctx.files_total} |",
        f"| Facts Extracted | {ctx.facts_extracted} |",
        f"| Potential Conflicts | {ctx.conflicts_count} |",
        f"| Confirmed | {ctx.confirmed_count} |",
        f"| Dismissed | {ctx.dismissed_count} |",
        f"| Agreement % | {ctx.agreement_display} |",
        "",
        f"## Flagged Discrepancies ({len(case.conflicts)})",
        "",
    ]

    if not case.conflicts:
        lines.append("_No cross-document discrepancies were flagged in this case._")
        lines.append("")
    else:
        for idx, c in enumerate(case.conflicts, start=1):
            type_lbl = _TYPE_LABELS.get(c.type, c.type)
            lines.extend(
                [
                    f"### #{idx}. [{type_lbl}] {c.entity_label}",
                    "",
                    f"- **Conflict ID:** `{c.conflict_id}`",
                    f"- **Confidence:** {c.confidence}% ({c.confidence_label})",
                    f"- **Delta:** {c.delta or '—'}",
                    f"- **Summary:** {c.summary}",
                    f"- **Human Verdict:** `{c.verdict.upper()}`",
                    f"- **Reviewer Note:** {c.reviewer_note.strip() or 'No reviewer note recorded.'}",
                    "",
                    f"**Source A — `{c.source_a.filename}` (`{c.source_a.source_ref}`)** · Value: `{c.source_a.value}`",
                    f"> {c.source_a.exact_quote}",
                    "",
                    f"**Source B — `{c.source_b.filename}` (`{c.source_b.source_ref}`)** · Value: `{c.source_b.value}`",
                    f"> {c.source_b.exact_quote}",
                    "",
                    "**Benign Explanations:**",
                ]
            )
            if c.benign_explanations:
                for exp in c.benign_explanations:
                    lines.append(f"- {exp}")
            else:
                lines.append("- None recorded")
            lines.append("")

    lines.extend([f"## Chronological Timeline ({len(case.timeline)})", ""])
    if not case.timeline:
        lines.append("_No timestamped timeline events were extracted._")
    else:
        lines.extend(
            [
                "| Time | Source | Event & Entity | Location | Excerpt |",
                "| --- | --- | --- | --- | --- |",
            ]
        )
        for t in case.timeline:
            lines.append(
                f"| {_md_cell(t.display_time or t.timestamp_iso)} "
                f"| {_md_cell(f'{t.filename} ({t.source_ref})')} "
                f"| {_md_cell(f'{t.event_label} — {t.entity}')} "
                f"| {_md_cell(t.location or '—')} "
                f"| {_md_cell(t.exact_quote)} |"
            )
    lines.append("")

    lines.extend(
        [
            f"## Benign Controls ({len(case.benign_notes)}) & Unchecked Claims ({len(case.unchecked_claims)})",
            "",
        ]
    )
    if case.benign_notes:
        lines.append("### Benign Controls")
        for bn in case.benign_notes:
            refs = f" *(Refs: {', '.join(bn.related_refs)})*" if bn.related_refs else ""
            lines.append(f"- **[{bn.kind}] {bn.title}:** {bn.description}{refs}")
        lines.append("")
    if case.unchecked_claims:
        lines.append("### Unchecked Claims")
        for uc in case.unchecked_claims:
            lines.append(f"- **`{uc.filename}` (`{uc.source_ref}`):** \"{uc.exact_quote}\" — *{uc.reason}*")
        lines.append("")

    lines.extend(
        [
            "---",
            f"> **Disclaimer:** {ctx.disclaimer}",
            "",
        ]
    )
    return "\n".join(lines).encode("utf-8")


# ---------------------------------------------------------------------------
# Public Dispatcher
# ---------------------------------------------------------------------------


_BUILDERS = {
    "pdf": _build_pdf,
    "docx": _build_docx,
    "xlsx": _build_xlsx,
    "csv": _build_csv,
    "md": _build_markdown,
}


def build_export(case: CaseDetail, fmt: str) -> tuple[bytes, str, str]:
    """Build an exported audit report in one of EXPORT_FORMATS.

    Returns ``(file_bytes, media_type, filename)``.
    Raises ``ValueError`` for unsupported formats (including ``json``).
    """
    normalized = (fmt or "").strip().lower()
    if normalized not in EXPORT_FORMATS:
        raise ValueError(
            "Unsupported export format. Choose one of: pdf, docx, xlsx, csv, md."
        )

    ctx = _collect_context(case)
    data = _BUILDERS[normalized](case, ctx)
    media_type = _MEDIA_TYPES[normalized]
    filename = _safe_case_filename(case.case_id, normalized)
    return data, media_type, filename
