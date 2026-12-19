"""Generate a polished 7-slide widescreen PPTX deck for Contradiction Hunter."""

from __future__ import annotations

from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.util import Inches, Pt

# Cohesive App Palette (White + Slate + Indigo + Accents)
BG_LIGHT = RGBColor(0xF5, 0xF7, 0xFB)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)
SLATE_900 = RGBColor(0x0F, 0x17, 0x2A)
SLATE_700 = RGBColor(0x33, 0x41, 0x55)
SLATE_500 = RGBColor(0x64, 0x74, 0x8B)
SLATE_200 = RGBColor(0xE2, 0xE8, 0xF0)

INDIGO = RGBColor(0x4F, 0x46, 0xE5)
INDIGO_DARK = RGBColor(0x37, 0x30, 0xA3)
INDIGO_SOFT = RGBColor(0xEE, 0xF2, 0xFF)
INDIGO_BORDER = RGBColor(0xC7, 0xD2, 0xFE)

EMERALD = RGBColor(0x10, 0xB9, 0x81)
EMERALD_DARK = RGBColor(0x04, 0x78, 0x57)
EMERALD_SOFT = RGBColor(0xEC, 0xFD, 0xF5)

AMBER = RGBColor(0xF5, 0x9E, 0x0B)
AMBER_DARK = RGBColor(0xB4, 0x53, 0x09)
AMBER_SOFT = RGBColor(0xFF, 0xFB, 0xEB)

ROSE = RGBColor(0xE1, 0x1D, 0x48)
ROSE_SOFT = RGBColor(0xFF, 0xF1, 0xF2)

VIOLET = RGBColor(0x7C, 0x3A, 0xED)
VIOLET_SOFT = RGBColor(0xF5, 0xF3, 0xFF)

TEAL = RGBColor(0x0D, 0x94, 0x88)
TEAL_SOFT = RGBColor(0xF0, 0xFD, 0xFA)

FONT_HEAD = "Segoe UI"
FONT_BODY = "Segoe UI"


def set_bg(slide, color: RGBColor = BG_LIGHT) -> None:
    fill = slide.background.fill
    fill.solid()
    fill.fore_color.rgb = color


def add_rect(
    slide,
    left: float,
    top: float,
    width: float,
    height: float,
    fill_color: RGBColor,
    line_color: RGBColor | None = None,
    line_pt: float = 1.0,
    shape_type=MSO_SHAPE.ROUNDED_RECTANGLE,
    radius: float = 0.06,
):
    shape = slide.shapes.add_shape(shape_type, Inches(left), Inches(top), Inches(width), Inches(height))
    shape.fill.solid()
    shape.fill.fore_color.rgb = fill_color
    if line_color is not None:
        shape.line.color.rgb = line_color
        shape.line.width = Pt(line_pt)
    else:
        shape.line.fill.background()
    if shape_type == MSO_SHAPE.ROUNDED_RECTANGLE and shape.adjustments:
        shape.adjustments[0] = radius
    return shape


def add_card(
    slide,
    left: float,
    top: float,
    width: float,
    height: float,
    accent: RGBColor | None = None,
    fill: RGBColor = WHITE,
    border: RGBColor = SLATE_200,
):
    if accent is not None:
        add_rect(slide, left, top + 0.05, width, height, accent, None, radius=0.05)
    return add_rect(slide, left, top, width, height, fill, border, line_pt=1.0, radius=0.05)


def add_text(
    slide,
    left: float,
    top: float,
    width: float,
    height: float,
    text: str,
    size: float = 14,
    bold: bool = False,
    color: RGBColor = SLATE_900,
    align=PP_ALIGN.LEFT,
    anchor=MSO_ANCHOR.TOP,
    font_name: str = FONT_BODY,
):
    box = slide.shapes.add_textbox(Inches(left), Inches(top), Inches(width), Inches(height))
    tf = box.text_frame
    tf.word_wrap = True
    tf.vertical_anchor = anchor
    tf.margin_left = Inches(0.02)
    tf.margin_right = Inches(0.02)
    tf.margin_top = Inches(0.01)
    tf.margin_bottom = Inches(0.01)
    p = tf.paragraphs[0]
    p.alignment = align
    run = p.add_run()
    run.text = text
    run.font.name = font_name
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = color
    return box


def add_bullets(
    slide,
    left: float,
    top: float,
    width: float,
    height: float,
    items: list[str],
    size: float = 12.5,
    color: RGBColor = SLATE_700,
    space_after: float = 7,
    bullet_char: str = "•  ",
):
    box = slide.shapes.add_textbox(Inches(left), Inches(top), Inches(width), Inches(height))
    tf = box.text_frame
    tf.word_wrap = True
    tf.margin_left = Inches(0.02)
    tf.margin_right = Inches(0.02)
    tf.margin_top = Inches(0.02)
    tf.margin_bottom = Inches(0.02)
    for idx, item in enumerate(items):
        p = tf.paragraphs[0] if idx == 0 else tf.add_paragraph()
        p.space_after = Pt(space_after)
        r_b = p.add_run()
        r_b.text = bullet_char
        r_b.font.name = FONT_BODY
        r_b.font.size = Pt(size)
        r_b.font.bold = True
        r_b.font.color.rgb = INDIGO
        r_t = p.add_run()
        r_t.text = item
        r_t.font.name = FONT_BODY
        r_t.font.size = Pt(size)
        r_t.font.color.rgb = color
    return box


def add_header(slide, slide_num: int, eyebrow: str, title: str, subtitle: str) -> None:
    set_bg(slide, BG_LIGHT)
    # Top slim accent bar
    add_rect(slide, 0, 0, 13.333, 0.08, INDIGO, None, shape_type=MSO_SHAPE.RECTANGLE)
    # Eyebrow pill
    add_rect(slide, 0.65, 0.36, 2.35, 0.34, INDIGO_SOFT, INDIGO_BORDER, line_pt=1.0, radius=0.45)
    add_text(
        slide, 0.72, 0.36, 2.21, 0.34,
        f"{slide_num:02d}  ·  {eyebrow.upper()}",
        size=9.5, bold=True, color=INDIGO, align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE,
    )
    # Title
    add_text(slide, 0.65, 0.78, 10.6, 0.56, title, size=27, bold=True, color=SLATE_900, font_name=FONT_HEAD)
    # Subtitle
    add_text(slide, 0.65, 1.33, 11.4, 0.4, subtitle, size=13, color=SLATE_500)
    # Brand tag top-right
    add_text(
        slide, 10.4, 0.38, 2.28, 0.3,
        "Contradiction Hunter",
        size=11, bold=True, color=SLATE_500, align=PP_ALIGN.RIGHT,
    )
    # Footer line
    add_rect(slide, 0.65, 7.02, 12.03, 0.015, SLATE_200, None, shape_type=MSO_SHAPE.RECTANGLE)
    add_text(
        slide, 0.65, 7.08, 8.0, 0.3,
        "Contradiction Hunter  |  Cross-Document Fact Verification & Guided Investigation",
        size=9, color=SLATE_500,
    )
    add_text(
        slide, 11.4, 7.08, 1.28, 0.3,
        f"{slide_num} / 7",
        size=9.5, bold=True, color=INDIGO, align=PP_ALIGN.RIGHT,
    )


def add_pill(slide, left: float, top: float, width: float, height: float, text: str, bg: RGBColor, fg: RGBColor, size: float = 9.5):
    add_rect(slide, left, top, width, height, bg, None, radius=0.45)
    add_text(slide, left, top, width, height, text, size=size, bold=True, color=fg, align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE)


def set_notes(slide, text: str) -> None:
    slide.notes_slide.notes_text_frame.text = text


def build_deck(output_path: Path) -> None:
    prs = Presentation()
    prs.slide_width = Inches(13.333)
    prs.slide_height = Inches(7.5)
    blank = prs.slide_layouts[6]

    # ------------------------------------------------------------------
    # SLIDE 1: PROBLEM STATEMENT
    # ------------------------------------------------------------------
    s1 = prs.slides.add_slide(blank)
    add_header(
        s1, 1, "Problem Statement",
        "Inconsistent Facts Hide Across Scattered Reports",
        "Teams reviewing multiple statements, receipts, and logs waste hours catching clashes — or miss them entirely.",
    )

    # Big hero banner strip
    add_rect(s1, 0.65, 1.9, 12.03, 1.48, INDIGO, None, radius=0.06)
    add_rect(s1, 0.65, 3.32, 12.03, 0.08, INDIGO_DARK, None, shape_type=MSO_SHAPE.RECTANGLE)
    add_text(
        s1, 1.0, 2.08, 11.3, 0.45,
        "Contradiction Hunter — Cross-Statement Fact Verification",
        size=20, bold=True, color=WHITE,
    )
    add_text(
        s1, 1.0, 2.58, 11.2, 0.65,
        "Human witness notes, PDF incident reports, CSV invoices, Word memos, and JSON system logs all use different formats, date styles, and wording — making manual cross-checking slow, tiring, and prone to blind spots.",
        size=13, color=INDIGO_SOFT,
    )

    # 3 Problem Pain Cards
    pains = [
        (
            "01", "Scattered Multi-Format Records", ROSE, ROSE_SOFT,
            "Critical evidence is split across prose statements, spreadsheets, PDFs, emails, and automated timestamp logs — with inconsistent date formats and IDs.",
            "Example: \"9:00 PM\" vs \"2026-11-12T20:15+05:30\"",
        ),
        (
            "02", "Cognitive Overload & Oversight", AMBER_DARK, AMBER_SOFT,
            "Reviewers skim past subtle numeric, location, or event-order mismatches — especially across 8 to 15+ documents per case — or confuse unrelated items.",
            "Example: Mixing VAN-07 with VAN-19 trips",
        ),
        (
            "03", "Unreliable Naive AI Wrappers", VIOLET, VIOLET_SOFT,
            "Dumping all files into one chat prompt causes missed entities, hallucinated quotes, duplicate warnings, and overconfident accusations from typos.",
            "Need: Verbatim quotes + benign context",
        ),
    ]
    for i, (num, heading, accent, soft_bg, desc, ex) in enumerate(pains):
        x = 0.65 + i * 4.1
        add_card(s1, x, 3.72, 3.83, 2.95, accent=accent)
        add_pill(s1, x + 0.25, 3.96, 0.62, 0.36, num, soft_bg, accent, size=11)
        add_text(s1, x + 0.25, 4.46, 3.33, 0.56, heading, size=16, bold=True, color=SLATE_900)
        add_text(s1, x + 0.25, 5.05, 3.33, 1.0, desc, size=11.8, color=SLATE_700)
        add_rect(s1, x + 0.25, 6.08, 3.33, 0.4, soft_bg, None, radius=0.18)
        add_text(s1, x + 0.34, 6.08, 3.15, 0.4, ex, size=9.8, bold=True, color=accent, anchor=MSO_ANCHOR.MIDDLE)

    set_notes(s1, "Open by explaining why manual cross-document checking fails: formats differ, reviewers burn out, and generic LLM chat wrappers hallucinate quotes.")

    # ------------------------------------------------------------------
    # SLIDE 2: PROPOSED SOLUTION
    # ------------------------------------------------------------------
    s2 = prs.slides.add_slide(blank)
    add_header(
        s2, 2, "Proposed Solution",
        "Grounded Fact-Check Engine + Gamified Investigation UX",
        "Contradiction Hunter reads mixed documents, verifies every quote verbatim, and turns each case into a guided mission.",
    )

    # Left: 4 Conflict Detectors
    add_card(s2, 0.65, 1.9, 5.85, 4.85, accent=INDIGO)
    add_text(s2, 0.92, 2.1, 5.3, 0.4, "4 Deterministic + AI Conflict Detectors", size=16, bold=True, color=SLATE_900)
    add_text(s2, 0.92, 2.48, 5.3, 0.32, "Every flag cites exact source excerpts, confidence %, and benign possibilities.", size=11, color=SLATE_500)

    detectors = [
        ("DATE / TIME", "Normalizes AM/PM, DD/MM/YYYY & ISO timestamps; suppresses hedged estimates.", ROSE, ROSE_SOFT),
        ("LOCATION", "Flags conflicting gates, bays, or addresses for the same vehicle or event.", AMBER_DARK, AMBER_SOFT),
        ("QUANTITY", "Matches compatible units & batches across statements, invoices, and CSVs.", VIOLET, VIOLET_SOFT),
        ("SEQUENCE", "Detects before/after inversions between prose statements and system logs.", TEAL, TEAL_SOFT),
    ]
    for i, (tag, text, fg, bg) in enumerate(detectors):
        y = 2.95 + i * 0.9
        add_rect(s2, 0.92, y, 5.3, 0.76, bg, None, radius=0.14)
        add_pill(s2, 1.08, y + 0.2, 1.35, 0.36, tag, WHITE, fg, size=9.2)
        add_text(s2, 2.55, y + 0.12, 3.55, 0.54, text, size=10.8, color=SLATE_700, anchor=MSO_ANCHOR.MIDDLE)

    # Right: Interactive Preview + Dual Mode
    add_card(s2, 6.82, 1.9, 5.86, 2.58, accent=EMERALD)
    add_text(s2, 7.1, 2.08, 5.3, 0.38, "Live Side-by-Side Grounded Example", size=15, bold=True, color=SLATE_900)
    add_pill(s2, 10.65, 2.1, 1.75, 0.34, "QUOTE VERIFIED ✓", EMERALD_SOFT, EMERALD_DARK, size=8.8)

    add_rect(s2, 7.1, 2.6, 2.56, 1.22, AMBER_SOFT, AMBER, line_pt=1.0, radius=0.1)
    add_text(s2, 7.26, 2.7, 2.25, 0.26, "01_manager_statement.txt · S3", size=8.8, bold=True, color=AMBER_DARK)
    add_text(s2, 7.26, 3.0, 2.25, 0.4, "50 crates", size=20, bold=True, color=SLATE_900)
    add_text(s2, 7.26, 3.42, 2.25, 0.34, "“handed over 50 sealed crates”", size=9.2, color=SLATE_700)

    add_rect(s2, 9.84, 2.6, 2.56, 1.22, ROSE_SOFT, ROSE, line_pt=1.0, radius=0.1)
    add_text(s2, 10.0, 2.7, 2.25, 0.26, "02_delivery_receipt.csv · Row 2", size=8.8, bold=True, color=ROSE)
    add_text(s2, 10.0, 3.0, 2.25, 0.4, "38 crates", size=20, bold=True, color=SLATE_900)
    add_text(s2, 10.0, 3.42, 2.25, 0.34, "“REC-01, W-402, 38, crates”", size=9.2, color=SLATE_700)

    add_rect(s2, 7.1, 3.96, 5.3, 0.36, INDIGO_SOFT, None, radius=0.2)
    add_text(s2, 7.25, 3.96, 5.0, 0.36, "12-crate delta  ·  Benign check: split pallet, addendum slip, or typo?", size=9.8, bold=True, color=INDIGO_DARK, anchor=MSO_ANCHOR.MIDDLE)

    # Bottom right: Dual Experience Cards
    add_card(s2, 6.82, 4.72, 2.81, 2.03, accent=AMBER)
    add_text(s2, 7.05, 4.92, 2.35, 0.35, "Dynamic Detective Mode", size=13.5, bold=True, color=SLATE_900)
    add_bullets(s2, 7.05, 5.3, 2.38, 1.35, [
        "Winding path built live per upload",
        "Voice-guided clues & XP feedback",
        "Compare your verdict vs. AI",
    ], size=10.5, space_after=5)

    add_card(s2, 9.87, 4.72, 2.81, 2.03, accent=TEAL)
    add_text(s2, 10.1, 4.92, 2.35, 0.35, "Instant Audit & Study", size=13.5, bold=True, color=SLATE_900)
    add_bullets(s2, 10.1, 5.3, 2.38, 1.35, [
        "Timeline + structured Fact Cards",
        "5-lesson Student Study Academy",
        "PDF, DOCX, XLSX, CSV, MD export",
    ], size=10.5, space_after=5)

    set_notes(s2, "Highlight the two core differentiators: deterministic + Groq hybrid verification with verbatim quote grounding, wrapped in a dynamic Duolingo-style mission path that works on desktop and mobile.")

    # ------------------------------------------------------------------
    # SLIDE 3: TARGET USERS
    # ------------------------------------------------------------------
    s3 = prs.slides.add_slide(blank)
    add_header(
        s3, 3, "Target Users",
        "Built for Reviewers Who Verify — and Students Who Learn",
        "Serving both front-line teams drowning in case documents and learners practicing critical fact-checking.",
    )

    personas = [
        (
            "PRIMARY · ENTERPRISE", "Claims, Audit & Legal Teams", INDIGO, INDIGO_SOFT,
            "Insurance adjusters, corporate auditors, HR investigators, and paralegals.",
            [
                "Cross-check witness notes, invoices, and logs in seconds instead of hours",
                "Spot outlier counts & timeline inversions with exact page/row citations",
                "Export clean PDF, Word, or Excel audit reports ready for sign-off",
            ],
            "Saves hours per multi-document review",
        ),
        (
            "PRIMARY · OPERATIONS", "Logistics, QA & Security Leads", EMERALD_DARK, EMERALD_SOFT,
            "Warehouse supervisors, depot managers, and compliance officers.",
            [
                "Reconcile dispatch manifests, receiving sheets, and gate telemetry logs",
                "Keep unrelated trips isolated (no false alarms across batches)",
                "Surface neutral follow-up checks like clock drift or split shipments",
            ],
            "Cuts false-positive investigation noise",
        ),
        (
            "SECONDARY · EDUCATION", "Students & Junior Trainees", AMBER_DARK, AMBER_SOFT,
            "College learners, journalism students, and newly onboarded analysts.",
            [
                "Practice spotting discrepancies in 5 bite-sized Study Academy lessons",
                "Learn facts vs. opinions, timezone traps, and receipt math interactively",
                "Build streak/XP habits through mobile-friendly voice-guided scenarios",
            ],
            "Zero prior investigation background needed",
        ),
    ]
    for i, (tag, title, fg, bg, role, pts, outcome) in enumerate(personas):
        x = 0.65 + i * 4.1
        add_card(s3, x, 1.92, 3.83, 4.78, accent=fg)
        add_pill(s3, x + 0.24, 2.18, 2.25, 0.34, tag, bg, fg, size=8.6)
        add_text(s3, x + 0.24, 2.66, 3.35, 0.45, title, size=17, bold=True, color=SLATE_900)
        add_text(s3, x + 0.24, 3.12, 3.35, 0.56, role, size=11.3, color=SLATE_500)
        add_rect(s3, x + 0.24, 3.74, 3.35, 0.015, SLATE_200, None, shape_type=MSO_SHAPE.RECTANGLE)
        add_bullets(s3, x + 0.24, 3.9, 3.35, 1.95, pts, size=11.2, space_after=8)
        add_rect(s3, x + 0.24, 6.02, 3.35, 0.44, bg, None, radius=0.18)
        add_text(s3, x + 0.32, 6.02, 3.2, 0.44, outcome, size=10, bold=True, color=fg, align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE)

    set_notes(s3, "Point out that the same core engine serves both paying B2B teams (claims, audit, logistics) and B2C/campus training via Study Academy.")

    # ------------------------------------------------------------------
    # SLIDE 4: TECHNICAL APPROACH
    # ------------------------------------------------------------------
    s4 = prs.slides.add_slide(blank)
    add_header(
        s4, 4, "Technical Approach",
        "Async Hybrid Pipeline With Zero-Hallucination Grounding",
        "Separates fast ingestion, parallel Groq AI extraction, deterministic conflict math, and live SSE progress streaming.",
    )

    # 5-stage horizontal pipeline diagram
    stages = [
        ("1", "Multi-Format\nIngest", "TXT · PDF · DOCX\nCSV · JSON · SHA-256", INDIGO, INDIGO_SOFT),
        ("2", "Parallel Fact\nExtraction", "Groq Llama 3.3 70B\n+ Local Fallback", EMERALD_DARK, EMERALD_SOFT),
        ("3", "Entity & Event\nBucketing", "Isolates unrelated\nvehicles / batches", AMBER_DARK, AMBER_SOFT),
        ("4", "Rule + Quote\nVerification", "4 clash checks +\nRapidFuzz >= 90%", ROSE, ROSE_SOFT),
        ("5", "Dynamic Mission\n& Exports", "Clues, SSE, Charts\nPDF/DOCX/XLSX", VIOLET, VIOLET_SOFT),
    ]
    for i, (n, stitle, sdesc, fg, bg) in enumerate(stages):
        x = 0.65 + i * 2.46
        add_card(s4, x, 1.98, 2.18, 1.95, accent=fg)
        add_rect(s4, x + 0.84, 2.16, 0.5, 0.5, fg, None, shape_type=MSO_SHAPE.OVAL)
        add_text(s4, x + 0.84, 2.16, 0.5, 0.5, n, size=14, bold=True, color=WHITE, align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE)
        add_text(s4, x + 0.14, 2.74, 1.9, 0.56, stitle, size=12.5, bold=True, color=SLATE_900, align=PP_ALIGN.CENTER)
        add_rect(s4, x + 0.15, 3.34, 1.88, 0.48, bg, None, radius=0.14)
        add_text(s4, x + 0.15, 3.34, 1.88, 0.48, sdesc, size=8.8, bold=True, color=fg, align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE)
        if i < 4:
            arrow = add_rect(s4, x + 2.21, 2.8, 0.22, 0.28, INDIGO, None, shape_type=MSO_SHAPE.RIGHT_ARROW)
            arrow.shadow.inherit = False

    # Bottom 3 Architecture Pillars
    pillars = [
        ("Frontend & Mobile PWA", "Vercel Hosting", INDIGO, [
            "React 18 + Vite + TypeScript + Tailwind CSS",
            "Responsive desktop sidebar + 100dvh mobile app shell",
            "Installable standalone PWA manifest & app icon",
            "Pure SVG Analytics, JsonViewer, Head-to-Head Results",
        ]),
        ("Backend & Async API", "Render Hosting", EMERALD_DARK, [
            "Python 3.11 + FastAPI + Pydantic v2 (18 REST/SSE routes)",
            "HTTP 202 background jobs + live SSE progress stream",
            "PyMuPDF, stdlib OOXML DOCX, ReportLab PDF, XlsxWriter",
            "Automated pytest suite (8/8 passing) + zero-key fallback",
        ]),
        ("Cloud AI, Auth & Data", "Supabase + Groq", VIOLET, [
            "Supabase Postgres (RLS schema) + Google OAuth",
            "Groq API (llama-3.3-70b-versatile) JSON extraction",
            "ElevenLabs TTS with SHA-256 audio cache + Web Speech",
            "Automatic local SQLite sync fallback when offline",
        ]),
    ]
    for i, (ptitle, badge, fg, items) in enumerate(pillars):
        x = 0.65 + i * 4.1
        add_card(s4, x, 4.24, 3.83, 2.52, accent=fg)
        add_text(s4, x + 0.22, 4.44, 2.35, 0.36, ptitle, size=14, bold=True, color=SLATE_900)
        add_pill(s4, x + 2.5, 4.45, 1.12, 0.32, badge, INDIGO_SOFT, fg, size=8.4)
        add_bullets(s4, x + 0.22, 4.92, 3.38, 1.7, items, size=10.4, space_after=6.5)

    set_notes(s4, "Emphasize the engineering depth: 1 pass per document (not O(N²) pairwise LLM calls), HTTP 202 + SSE streaming, RapidFuzz verbatim quote grounding, and verified 8/8 pytest + live production deployment on Vercel & Render.")

    # ------------------------------------------------------------------
    # SLIDE 5: MARKET & BUSINESS POTENTIAL
    # ------------------------------------------------------------------
    s5 = prs.slides.add_slide(blank)
    add_header(
        s5, 5, "Market & Business Potential",
        "High-Value B2B SaaS Core With Built-In Training Funnel",
        "Every industry handling multi-source reports faces costly review delays and clerical discrepancies.",
    )

    # Left: 4 Verticals
    add_text(s5, 0.65, 1.9, 6.2, 0.36, "Target Commercial Verticals", size=15.5, bold=True, color=SLATE_900)
    verticals = [
        ("Insurance Claims", "Cross-check driver notes, bystander memos, repair CSVs & tow logs.", INDIGO, INDIGO_SOFT),
        ("Legal & Paralegal Discovery", "Organize mixed depositions, receipts & timelines with exact quotes.", EMERALD_DARK, EMERALD_SOFT),
        ("Supply Chain & Audits", "Reconcile manifests, warehouse tallies & gate scanner JSON logs.", AMBER_DARK, AMBER_SOFT),
        ("EdTech & Onboarding", "License Study Academy + Detective Mode to universities & academies.", VIOLET, VIOLET_SOFT),
    ]
    for i, (vtitle, vdesc, fg, bg) in enumerate(verticals):
        col = i % 2
        row = i // 2
        x = 0.65 + col * 3.12
        y = 2.36 + row * 1.48
        add_card(s5, x, y, 2.94, 1.3, accent=fg)
        add_rect(s5, x + 0.18, y + 0.18, 0.12, 0.3, fg, None, radius=0.3)
        add_text(s5, x + 0.38, y + 0.14, 2.38, 0.34, vtitle, size=12.8, bold=True, color=SLATE_900)
        add_text(s5, x + 0.18, y + 0.54, 2.58, 0.64, vdesc, size=10.3, color=SLATE_700)

    # Bottom-left value strip
    add_rect(s5, 0.65, 5.42, 6.06, 1.28, INDIGO, None, radius=0.06)
    add_text(s5, 0.9, 5.58, 5.55, 0.32, "Why Teams Switch From Spreadsheets & Generic Chat", size=12.5, bold=True, color=WHITE)
    add_text(
        s5, 0.9, 5.94, 5.55, 0.6,
        "Faster triage  ·  Lower false-positive rate  ·  Repeatable multi-format audits\nAuditable PDF/Word/Excel deliverables  ·  Zero setup via web & mobile PWA",
        size=10.6, color=INDIGO_SOFT,
    )

    # Right: Revenue / Pricing Model
    add_text(s5, 7.05, 1.9, 5.6, 0.36, "Revenue & Pricing Tiers", size=15.5, bold=True, color=SLATE_900)
    tiers = [
        ("FREE / STUDENT", "$0 / mo", "Study Academy + 3 cases/mo + PDF/MD exports to drive organic adoption.", SLATE_700, BG_LIGHT),
        ("PRO ANALYST", "$19 / user / mo", "Unlimited multi-format uploads, Groq AI hybrid mode, ElevenLabs voice & XLSX/DOCX.", INDIGO, INDIGO_SOFT),
        ("TEAM & ENTERPRISE", "Custom SaaS", "Shared workspaces, Supabase SSO/RLS, API access, custom rules & audit retention.", EMERALD_DARK, EMERALD_SOFT),
    ]
    for i, (name, price, desc, fg, bg) in enumerate(tiers):
        y = 2.36 + i * 1.48
        add_card(s5, 7.05, y, 5.63, 1.3, accent=fg, fill=WHITE)
        add_pill(s5, 7.28, y + 0.2, 1.85, 0.32, name, bg, fg, size=8.6)
        add_text(s5, 9.6, y + 0.16, 2.85, 0.38, price, size=18, bold=True, color=fg, align=PP_ALIGN.RIGHT)
        add_text(s5, 7.28, y + 0.64, 5.15, 0.52, desc, size=10.8, color=SLATE_700)

    set_notes(s5, "Position the gamified experience as a low-friction growth/training wedge that converts into high-retention B2B SaaS subscriptions for insurance, legal, audit, and logistics teams.")

    # ------------------------------------------------------------------
    # SLIDE 6: SCALABILITY & FUTURE SCOPE
    # ------------------------------------------------------------------
    s6 = prs.slides.add_slide(blank)
    add_header(
        s6, 6, "Scalability & Future Scope",
        "Engineered to Scale From 3 Files to Enterprise Archives",
        "Linear per-document extraction and entity bucketing avoid costly pairwise O(N²) comparisons as case sizes grow.",
    )

    # Verified Scale Strip (real test suite numbers!)
    add_card(s6, 0.65, 1.9, 12.03, 1.35, accent=EMERALD)
    add_text(s6, 0.92, 2.04, 5.5, 0.32, "ALREADY VERIFIED ACROSS 5 TEST SUITES", size=10, bold=True, color=EMERALD_DARK)
    metrics = [
        ("3 docs", "TXT / CSV / JSON → 4 clashes"),
        ("8 docs", "5 formats, 2p PDF → 5 clashes"),
        ("15 docs", "3× each format → 28 clashes"),
        ("5 clean", "Control set → 0 false alarms"),
        ("5p + 50r", "Long dossier → 103 facts"),
    ]
    for i, (val, sub) in enumerate(metrics):
        x = 0.92 + i * 2.34
        add_rect(s6, x, 2.42, 2.15, 0.66, EMERALD_SOFT, None, radius=0.14)
        add_text(s6, x, 2.46, 2.15, 0.32, val, size=14.5, bold=True, color=SLATE_900, align=PP_ALIGN.CENTER)
        add_text(s6, x, 2.77, 2.15, 0.25, sub, size=8.6, bold=True, color=EMERALD_DARK, align=PP_ALIGN.CENTER)

    # 3 Horizon Columns
    horizons = [
        ("NOW · LIVE MVP", "Deployed Cloud Stack", INDIGO, INDIGO_SOFT, [
            "Vercel frontend + Render FastAPI backend",
            "Supabase Postgres + Google OAuth live",
            "5-format ingestion & 5-format real exports",
            "Dynamic mission builder + Study Academy",
            "Mobile 100dvh PWA ready to install",
        ]),
        ("NEXT · PRODUCTION V1", "Performance & Depth", AMBER_DARK, AMBER_SOFT, [
            "Celery / Redis job queue for 100+ file cases",
            "Full normalized SQL table sync & pgvector search",
            "Cloud Vision OCR for scanned/handwritten receipts",
            "Consensus outlier grouping across large batches",
            "Multilingual voice packs (English, Hindi & more)",
        ]),
        ("LATER · ENTERPRISE", "Ecosystem & Integrations", VIOLET, VIOLET_SOFT, [
            "Google Drive, SharePoint & email intake connectors",
            "Collaborative team case boards & review sign-offs",
            "Custom domain rule packs (legal, finance, health)",
            "Webhook / REST API for claims & ERP automation",
            "SOC-2 audit logs, retention policies & SSO",
        ]),
    ]
    for i, (tag, heading, fg, bg, pts) in enumerate(horizons):
        x = 0.65 + i * 4.1
        add_card(s6, x, 3.55, 3.83, 3.16, accent=fg)
        add_pill(s6, x + 0.24, 3.78, 1.95, 0.34, tag, bg, fg, size=8.6)
        add_text(s6, x + 0.24, 4.22, 3.35, 0.38, heading, size=15.5, bold=True, color=SLATE_900)
        add_bullets(s6, x + 0.24, 4.68, 3.35, 1.9, pts, size=10.8, space_after=7)

    set_notes(s6, "Walk judges through the verified test suite numbers — especially the 15-doc 5-format stress test, the 5-page PDF + 50-row CSV long-form test, and the 5-doc clean control producing 0 false alarms.")

    # ------------------------------------------------------------------
    # SLIDE 7: IF WE HAD MORE TIME
    # ------------------------------------------------------------------
    s7 = prs.slides.add_slide(blank)
    add_header(
        s7, 7, "If We Had More Time",
        "Focused Next Engineering Milestones",
        "Concrete upgrades to deepen accuracy, collaboration, and real-world deployment readiness.",
    )

    next_items = [
        ("01", "Vision OCR & Handwriting Pipeline", "Upgrade image/receipt parsing with multimodal vision models, bounding-box highlights, and per-field OCR confidence flags.", INDIGO, INDIGO_SOFT),
        ("02", "Cross-Language Voice & Documents", "Support uploading regional-language statements paired with localized ElevenLabs voice briefings for broader accessibility.", EMERALD_DARK, EMERALD_SOFT),
        ("03", "Normalized Supabase Sync & Vector Retrieval", "Fan out writes into all normalized child tables plus pgvector semantic retrieval for 500+ page case archives.", VIOLET, VIOLET_SOFT),
        ("04", "Consensus Clustering & Alias Graph", "Add interactive entity-alias merging (e.g., \"the manager\" = \"M. Nair\") and majority-vs-outlier graph visualization.", AMBER_DARK, AMBER_SOFT),
        ("05", "Team Workspaces & Real-Time Comments", "Multi-reviewer assignment, approval workflows, versioned audit trail, and live collaboration across investigators.", TEAL, TEAL_SOFT),
        ("06", "Custom Evaluation Benchmarks", "Expand automated precision/recall regression testing across 50+ labeled adversarial cases and subtle wording traps.", ROSE, ROSE_SOFT),
    ]
    for i, (num, heading, desc, fg, bg) in enumerate(next_items):
        col = i % 3
        row = i // 3
        x = 0.65 + col * 4.1
        y = 1.94 + row * 1.85
        add_card(s7, x, y, 3.83, 1.62, accent=fg)
        add_pill(s7, x + 0.22, y + 0.2, 0.56, 0.34, num, bg, fg, size=10)
        add_text(s7, x + 0.9, y + 0.2, 2.75, 0.44, heading, size=13, bold=True, color=SLATE_900, anchor=MSO_ANCHOR.MIDDLE)
        add_text(s7, x + 0.22, y + 0.72, 3.4, 0.76, desc, size=10.6, color=SLATE_700)

    # Closing thank-you / CTA banner
    add_rect(s7, 0.65, 5.72, 12.03, 1.05, INDIGO, None, radius=0.06)
    add_rect(s7, 0.65, 6.7, 12.03, 0.07, INDIGO_DARK, None, shape_type=MSO_SHAPE.RECTANGLE)
    add_text(
        s7, 0.95, 5.88, 7.6, 0.38,
        "Thank You — Contradiction Hunter",
        size=19, bold=True, color=WHITE,
    )
    add_text(
        s7, 0.95, 6.28, 7.6, 0.3,
        "Spot the clash. Verify the facts. Build better decisions from scattered records.",
        size=11.5, color=INDIGO_SOFT,
    )
    add_rect(s7, 8.95, 5.95, 3.45, 0.56, WHITE, None, radius=0.22)
    add_text(
        s7, 8.95, 5.95, 3.45, 0.56,
        "Live Demo  ·  Web & Mobile PWA",
        size=11.5, bold=True, color=INDIGO, align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE,
    )

    set_notes(s7, "Close with honesty and clear engineering vision: OCR bounding boxes, normalized pgvector archive search, entity-alias resolution, and team review workflows.")

    output_path.parent.mkdir(parents=True, exist_ok=True)
    prs.save(str(output_path))
    print(f"Saved {len(prs.slides)}-slide PPTX to: {output_path} ({output_path.stat().st_size} bytes)")


if __name__ == "__main__":
    build_deck(Path(__file__).resolve().parent / "Contradiction_Hunter_Pitch.pptx")
