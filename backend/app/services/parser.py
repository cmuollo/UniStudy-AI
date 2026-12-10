import io
import math
import re
from typing import Any, Dict, List, Optional, Tuple
from docx import Document
from pypdf import PdfReader

CHARS_PER_ESTIMATED_PAGE = 2500
DEFAULT_PDF_CHUNK_PAGES = 15

CHAPTER_HEADING_RE = re.compile(
    r"^(?:Capitolo|Chapter|Sezione|Section|Parte|Part|Lezione|Modulo|Unit[àa])\s+[\dIVX]+[\s:.\-–—].*|"
    r"^\d+(?:\.\d+)?\s+[A-ZÀ-Ü][^\n]{3,80}$",
    re.IGNORECASE,
)


def _decode_bytes(file_bytes: bytes) -> str:
    """Decodifica byte di testo UTF-8 con fallback latin-1."""
    for encoding in ("utf-8-sig", "utf-8", "iso-8859-1"):
        try:
            return file_bytes.decode(encoding)
        except UnicodeDecodeError:
            continue
    return file_bytes.decode("utf-8", errors="replace")


def _extract_braced_arg(text: str, start_idx: int) -> Tuple[str, int]:
    """Estrae un argomento tra parentesi graffe bilanciate partendo dall'indice di '{'."""
    if start_idx >= len(text) or text[start_idx] != "{":
        return "", start_idx
    depth = 0
    buf: List[str] = []
    i = start_idx
    while i < len(text):
        ch = text[i]
        if ch == "\\" and i + 1 < len(text):
            buf.append(text[i : i + 2])
            i += 2
            continue
        if ch == "{":
            if depth > 0:
                buf.append(ch)
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                return "".join(buf), i + 1
            buf.append(ch)
        else:
            buf.append(ch)
        i += 1
    return "".join(buf), len(text)


def _replace_macro_with_arg(text: str, macro: str, prefix: str = "", suffix: str = "") -> str:
    """Sostituisce una macro LaTeX a singolo argomento preservando il contenuto."""
    pattern = re.compile(rf"\\{macro}\*?\s*\{{")
    out: List[str] = []
    pos = 0
    for match in pattern.finditer(text):
        if match.start() < pos:
            continue
        out.append(text[pos : match.start()])
        brace_idx = match.end() - 1
        inner, end_idx = _extract_braced_arg(text, brace_idx)
        out.append(f"{prefix}{inner.strip()}{suffix}")
        pos = end_idx
    out.append(text[pos:])
    return "".join(out)


def _strip_macro_completely(text: str, macro: str) -> str:
    """Rimuove completamente una macro LaTeX e il suo argomento tra graffe."""
    pattern = re.compile(rf"\\{macro}\*?\s*\{{")
    out: List[str] = []
    pos = 0
    for match in pattern.finditer(text):
        if match.start() < pos:
            continue
        out.append(text[pos : match.start()])
        _, end_idx = _extract_braced_arg(text, match.end() - 1)
        pos = end_idx
    out.append(text[pos:])
    return "".join(out)


def clean_latex_text(raw: str) -> str:
    """
    Pulisce un file .tex rimuovendo preambolo e boilerplate LaTeX,
    ma preservando matematica ($...$, $$...$$, \\[...\\], equation/align) e blocchi di codice.
    """
    text = raw.replace("\r\n", "\n").replace("\r", "\n")

    # Estrai solo il corpo del documento se presente \begin{document}...\end{document}
    doc_match = re.search(
        r"\\begin\{document\}([\s\S]*?)\\end\{document\}",
        text,
    )
    if doc_match:
        text = doc_match.group(1)
    else:
        # Rimuovi comunque righe tipiche di preambolo se non c'è \begin{document}
        text = re.sub(
            r"^\s*\\(?:documentclass|usepackage|usetikzlibrary|geometry|hypersetup|bibliographystyle|newtheorem|theoremstyle|DeclareMathOperator|newcommand|renewcommand|author|date|title)(?:\[[^\]]*\])?\{[^\n]*\}\s*$",
            "",
            text,
            flags=re.MULTILINE,
        )

    # Proteggi blocchi di codice (lstlisting, verbatim, minted, algorithmic)
    code_placeholders: List[str] = []

    def _stash_code(match: re.Match) -> str:
        env_name = match.group(1).lower()
        body = match.group(2).strip("\n")
        lang = "python" if "python" in body.lower() else ""
        if env_name == "algorithmic":
            lang = "text"
        idx = len(code_placeholders)
        code_placeholders.append(f"\n```{lang}\n{body}\n```\n")
        return f"@@CODE_BLOCK_{idx}@@"

    text = re.sub(
        r"\\begin\{(lstlisting|verbatim|minted|algorithmic)\*?\}(?:\[[^\]]*\])?(?:\{[^}]*\})?([\s\S]*?)\\end\{\1\*?\}",
        _stash_code,
        text,
        flags=re.IGNORECASE,
    )

    # Rimuovi commenti LaTeX non escaped (%...)
    text = re.sub(r"(?<!\\)%[^\n]*", "", text)

    # Normalizza delimitatori matematici per KaTeX
    text = re.sub(r"\\\[([\s\S]*?)\\\]", lambda m: f"\n$$\n{m.group(1).strip()}\n$$\n", text)
    text = re.sub(r"\\\(([\s\S]*?)\\\)", lambda m: f"${m.group(1).strip()}$", text)

    # Converti ambienti matematici in display math $$...$$
    for env in ("equation", "align", "gather", "multline", "eqnarray", "flalign"):
        text = re.sub(
            rf"\\begin\{{{env}\*?\}}([\s\S]*?)\\end\{{{env}\*?\}}",
            lambda m: f"\n$$\n{m.group(1).strip()}\n$$\n",
            text,
        )

    # Converti ambienti teorema/definizione/dimostrazione in intestazioni leggibili
    env_labels = {
        "theorem": "Teorema",
        "teorema": "Teorema",
        "lemma": "Lemma",
        "proposition": "Proposizione",
        "proposizione": "Proposizione",
        "corollary": "Corollario",
        "corollario": "Corollario",
        "definition": "Definizione",
        "definizione": "Definizione",
        "proof": "Dimostrazione",
        "dimostrazione": "Dimostrazione",
        "example": "Esempio",
        "esempio": "Esempio",
        "remark": "Osservazione",
        "osservazione": "Osservazione",
    }
    for env_key, label in env_labels.items():
        text = re.sub(
            rf"\\begin\{{{env_key}\}}(?:\[([^\]]*)\])?",
            lambda m, lb=label: f"\n**{lb}" + (f" ({m.group(1)})" if m.group(1) else "") + ":**\n",
            text,
            flags=re.IGNORECASE,
        )
        text = re.sub(rf"\\end\{{{env_key}\}}", "\n", text, flags=re.IGNORECASE)

    # Converti intestazioni di sezione in Markdown
    text = _replace_macro_with_arg(text, "part", "\n# ", "\n")
    text = _replace_macro_with_arg(text, "chapter", "\n# ", "\n")
    text = _replace_macro_with_arg(text, "section", "\n## ", "\n")
    text = _replace_macro_with_arg(text, "subsection", "\n### ", "\n")
    text = _replace_macro_with_arg(text, "subsubsection", "\n#### ", "\n")
    text = _replace_macro_with_arg(text, "paragraph", "\n**", "** ")

    # Formattazione testo comune
    text = _replace_macro_with_arg(text, "textbf", "**", "**")
    text = _replace_macro_with_arg(text, "emph", "*", "*")
    text = _replace_macro_with_arg(text, "textit", "*", "*")
    text = _replace_macro_with_arg(text, "texttt", "`", "`")
    text = _replace_macro_with_arg(text, "underline", "", "")
    text = _replace_macro_with_arg(text, "caption", "\n*Didascalia:* ", "\n")

    # Liste
    text = re.sub(r"\\begin\{(?:itemize|enumerate|description)\}(?:\[[^\]]*\])?", "\n", text)
    text = re.sub(r"\\end\{(?:itemize|enumerate|description)\}", "\n", text)
    text = re.sub(r"\\item(?:\[([^\]]*)\])?\s*", lambda m: f"\n- **{m.group(1)}:** " if m.group(1) else "\n- ", text)

    # Ambienti figure/tabelle/center: mantieni contenuto testuale (es. caption) ma rimuovi wrapper
    text = re.sub(r"\\begin\{(?:figure|table|center|minipage|frame|block)\}(?:\[[^\]]*\])?(?:\{[^}]*\})?", "\n", text)
    text = re.sub(r"\\end\{(?:figure|table|center|minipage|frame|block)\}", "\n", text)

    # Rimuovi macro di puro layout o metadati
    for drop_macro in ("label", "cite", "citep", "citet", "ref", "eqref", "pageref", "vspace", "hspace", "bibliography", "includegraphics"):
        text = _strip_macro_completely(text, drop_macro)

    text = re.sub(
        r"\\(?:centering|raggedright|raggedleft|newpage|clearpage|cleardoublepage|maketitle|tableofcontents|listoffigures|noindent|smallskip|medskip|bigskip|hline|toprule|midrule|bottomrule)\b",
        "",
        text,
    )

    # Ripristina i blocchi di codice protetti
    for idx, block in enumerate(code_placeholders):
        text = text.replace(f"@@CODE_BLOCK_{idx}@@", block)

    # Pulisci spazi multipli
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def clean_markdown_text(raw: str) -> str:
    """Normalizza un file Markdown preservando code block e matematica KaTeX."""
    text = raw.replace("\r\n", "\n").replace("\r", "\n")

    code_placeholders: List[str] = []

    def _stash_fenced(match: re.Match) -> str:
        idx = len(code_placeholders)
        code_placeholders.append(match.group(0))
        return f"@@MD_CODE_{idx}@@"

    text = re.sub(r"```[\s\S]*?```", _stash_fenced, text)
    text = re.sub(r"\\\[([\s\S]*?)\\\]", lambda m: f"\n$$\n{m.group(1).strip()}\n$$\n", text)
    text = re.sub(r"\\\(([\s\S]*?)\\\)", lambda m: f"${m.group(1).strip()}$", text)

    for idx, block in enumerate(code_placeholders):
        text = text.replace(f"@@MD_CODE_{idx}@@", block)

    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def _flatten_pdf_outline(reader: PdfReader, outline: Any, depth: int = 0) -> List[Tuple[str, int]]:
    """Appiattisce l'indice (TOC) di un PDF in coppie (titolo, pagina_1_based)."""
    items: List[Tuple[str, int]] = []
    if not outline or depth > 2:
        return items

    for entry in outline:
        if isinstance(entry, list):
            items.extend(_flatten_pdf_outline(reader, entry, depth + 1))
        else:
            try:
                title = str(getattr(entry, "title", "") or "").strip()
                page_idx = reader.get_destination_page_number(entry)
                if title and page_idx is not None and page_idx >= 0:
                    items.append((title, page_idx + 1))
            except Exception:
                continue
    return items


def _build_pdf_sections(reader: PdfReader) -> List[Dict[str, Any]]:
    """Costruisce l'elenco di capitoli/sezioni o blocchi da 15 pagine di un PDF."""
    total_pages = len(reader.pages)
    if total_pages == 0:
        raise ValueError("Il file PDF non contiene pagine leggibili.")

    candidates: List[Tuple[str, int]] = []

    # 1. Prova TOC nativo PDF
    try:
        raw_outline = getattr(reader, "outline", None)
        if raw_outline:
            candidates = _flatten_pdf_outline(reader, raw_outline)
    except Exception:
        candidates = []

    # Deduplica per pagina mantenendo l'ordine
    deduped: List[Tuple[str, int]] = []
    seen_pages = set()
    for title, start_page in sorted(candidates, key=lambda x: x[1]):
        if 1 <= start_page <= total_pages and start_page not in seen_pages:
            seen_pages.add(start_page)
            clean_title = re.sub(r"\s+", " ", title)[:90]
            deduped.append((clean_title, start_page))

    # 2. Se il TOC ha meno di 2 voci, scansiona le prime righe di ogni pagina
    if len(deduped) < 2 and total_pages > 1:
        heading_hits: List[Tuple[str, int]] = []
        for idx, page in enumerate(reader.pages):
            try:
                page_txt = page.extract_text() or ""
            except Exception:
                continue
            lines = [ln.strip() for ln in page_txt.splitlines() if ln.strip()][:5]
            for ln in lines:
                if len(ln) <= 95 and CHAPTER_HEADING_RE.match(ln):
                    heading_hits.append((ln[:90], idx + 1))
                    break

        if len(heading_hits) >= 2:
            deduped = heading_hits

    sections: List[Dict[str, Any]] = []
    if len(deduped) >= 2:
        # Se il primo capitolo parte dopo pagina 1, aggiungi l'introduzione
        if deduped[0][1] > 1:
            sections.append(
                {
                    "id": "sec_0",
                    "title": "Introduzione / Indice iniziale",
                    "startPage": 1,
                    "endPage": deduped[0][1] - 1,
                }
            )
        for i, (title, start_p) in enumerate(deduped):
            end_p = deduped[i + 1][1] - 1 if i + 1 < len(deduped) else total_pages
            if end_p < start_p:
                end_p = start_p
            sections.append(
                {
                    "id": f"sec_{i + 1}",
                    "title": title,
                    "startPage": start_p,
                    "endPage": end_p,
                }
            )
        return sections

    # 3. Fallback: suddivisione automatica in blocchi da 15 pagine per PDF grandi
    if total_pages > DEFAULT_PDF_CHUNK_PAGES:
        chunk_idx = 1
        for start_p in range(1, total_pages + 1, DEFAULT_PDF_CHUNK_PAGES):
            end_p = min(total_pages, start_p + DEFAULT_PDF_CHUNK_PAGES - 1)
            sections.append(
                {
                    "id": f"sec_{chunk_idx}",
                    "title": f"Blocco {chunk_idx} (Pagine {start_p}–{end_p})",
                    "startPage": start_p,
                    "endPage": end_p,
                }
            )
            chunk_idx += 1
    else:
        sections.append(
            {
                "id": "sec_1",
                "title": f"Documento completo (Pagine 1–{total_pages})",
                "startPage": 1,
                "endPage": total_pages,
            }
        )

    return sections


def _split_text_sections(text: str, ext: str) -> List[Dict[str, Any]]:
    """Suddivide un testo (.tex, .md, .txt, .docx) in sezioni logiche selezionabili."""
    sections: List[Dict[str, Any]] = []

    if ext == "tex":
        pattern = re.compile(r"(^|\n)\s*\\(chapter|section)\*?\{([^\n{}]{1,100})\}")
        matches = list(pattern.finditer(text))
        if len(matches) >= 2:
            for i, m in enumerate(matches):
                start_pos = m.start()
                end_pos = matches[i + 1].start() if i + 1 < len(matches) else len(text)
                chunk = text[start_pos:end_pos]
                est_start = max(1, math.floor(start_pos / CHARS_PER_ESTIMATED_PAGE) + 1)
                est_end = max(est_start, math.ceil(end_pos / CHARS_PER_ESTIMATED_PAGE))
                sections.append(
                    {
                        "id": f"sec_{i + 1}",
                        "title": m.group(3).strip(),
                        "startPage": est_start,
                        "endPage": est_end,
                        "charCount": len(chunk),
                        "_startChar": start_pos,
                        "_endChar": end_pos,
                    }
                )
            return sections

    if ext == "md":
        pattern = re.compile(r"(?:^|\n)(#{1,2})\s+([^\n]{2,100})")
        matches = list(pattern.finditer(text))
        if len(matches) >= 2:
            for i, m in enumerate(matches):
                start_pos = m.start()
                end_pos = matches[i + 1].start() if i + 1 < len(matches) else len(text)
                chunk = text[start_pos:end_pos]
                est_start = max(1, math.floor(start_pos / CHARS_PER_ESTIMATED_PAGE) + 1)
                est_end = max(est_start, math.ceil(end_pos / CHARS_PER_ESTIMATED_PAGE))
                sections.append(
                    {
                        "id": f"sec_{i + 1}",
                        "title": m.group(2).strip(),
                        "startPage": est_start,
                        "endPage": est_end,
                        "charCount": len(chunk),
                        "_startChar": start_pos,
                        "_endChar": end_pos,
                    }
                )
            return sections

    # Fallback: blocchi da ~15.000 caratteri per documenti testuali molto lunghi
    chunk_size = 15000
    if len(text) > chunk_size:
        idx = 1
        for start_pos in range(0, len(text), chunk_size):
            end_pos = min(len(text), start_pos + chunk_size)
            est_start = max(1, math.floor(start_pos / CHARS_PER_ESTIMATED_PAGE) + 1)
            est_end = max(est_start, math.ceil(end_pos / CHARS_PER_ESTIMATED_PAGE))
            sections.append(
                {
                    "id": f"sec_{idx}",
                    "title": f"Sezione {idx} (~pp. {est_start}–{est_end})",
                    "startPage": est_start,
                    "endPage": est_end,
                    "charCount": end_pos - start_pos,
                    "_startChar": start_pos,
                    "_endChar": end_pos,
                }
            )
            idx += 1
        return sections

    est_pages = max(1, math.ceil(len(text) / CHARS_PER_ESTIMATED_PAGE))
    sections.append(
        {
            "id": "sec_1",
            "title": "Documento completo",
            "startPage": 1,
            "endPage": est_pages,
            "charCount": len(text),
            "_startChar": 0,
            "_endChar": len(text),
        }
    )
    return sections


def _parse_docx_raw(file_bytes: bytes) -> str:
    """Estrae testo da un file Word (.docx)."""
    try:
        doc = Document(io.BytesIO(file_bytes))
    except Exception as exc:
        raise ValueError(f"Impossibile aprire il file DOCX: {exc}") from exc
    paragraphs = [p.text for p in doc.paragraphs if p.text and p.text.strip()]
    return "\n\n".join(paragraphs)


def inspect_file(file_bytes: bytes, filename: str) -> Dict[str, Any]:
    """Analizza la struttura di un file caricato (PDF, TeX, MD, TXT, DOCX) senza inviarlo subito a Gemini."""
    if not filename or "." not in filename:
        raise ValueError("Nome file non valido o privo di estensione.")

    ext = filename.rsplit(".", 1)[-1].lower()

    if ext == "pdf":
        try:
            reader = PdfReader(io.BytesIO(file_bytes))
        except Exception as exc:
            raise ValueError(f"File PDF danneggiato o illeggibile: {exc}") from exc

        total_pages = len(reader.pages)
        sections = _build_pdf_sections(reader)
        return {
            "filename": filename,
            "fileType": "pdf",
            "totalPages": total_pages,
            "sections": sections,
        }

    if ext in ("tex", "md", "txt", "docx", "doc"):
        if ext in ("docx", "doc"):
            raw_text = _parse_docx_raw(file_bytes)
        else:
            raw_text = _decode_bytes(file_bytes)

        if not raw_text.strip():
            raise ValueError("Il file caricato è vuoto o non contiene testo leggibile.")

        raw_sections = _split_text_sections(raw_text, ext)
        total_pages = max(1, math.ceil(len(raw_text) / CHARS_PER_ESTIMATED_PAGE))
        public_sections = [
            {
                "id": s["id"],
                "title": s["title"],
                "startPage": s["startPage"],
                "endPage": s["endPage"],
                "charCount": s.get("charCount"),
            }
            for s in raw_sections
        ]
        return {
            "filename": filename,
            "fileType": ext,
            "totalPages": total_pages,
            "sections": public_sections,
        }

    raise ValueError(
        f"Formato non supportato (.{ext}). Formati accettati: PDF, LaTeX (.tex), Markdown (.md), TXT e DOCX."
    )


def extract_text_from_file(
    file_bytes: bytes,
    filename: str,
    start_page: Optional[int] = None,
    end_page: Optional[int] = None,
    section_id: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Estrae il testo pulito dal file, applicando la selezione di pagine (PDF)
    o di sezione (.tex/.md/.txt/.docx) e preservando la matematica per KaTeX.
    """
    if not filename or "." not in filename:
        raise ValueError("Nome file non valido o privo di estensione.")

    ext = filename.rsplit(".", 1)[-1].lower()

    if ext == "pdf":
        try:
            reader = PdfReader(io.BytesIO(file_bytes))
        except Exception as exc:
            raise ValueError(f"Impossibile leggere il PDF: {exc}") from exc

        total_pages = len(reader.pages)
        if total_pages == 0:
            raise ValueError("Il file PDF non contiene pagine.")

        if section_id and (start_page is None or end_page is None):
            sections = _build_pdf_sections(reader)
            matched = next((s for s in sections if s["id"] == section_id), None)
            if matched:
                start_page = matched["startPage"]
                end_page = matched["endPage"]

        s_page = max(1, start_page if start_page is not None else 1)
        e_page = min(total_pages, end_page if end_page is not None else total_pages)
        if s_page > e_page:
            raise ValueError(
                f"Intervallo pagine non valido ({s_page}–{e_page}). La pagina iniziale deve essere minore o uguale a quella finale."
            )

        extracted_pages: List[str] = []
        for idx in range(s_page - 1, e_page):
            try:
                txt = reader.pages[idx].extract_text() or ""
            except Exception:
                txt = ""
            if txt.strip():
                extracted_pages.append(txt.strip())

        full_text = "\n\n".join(extracted_pages).strip()
        if not full_text:
            raise ValueError(
                f"Nessun testo estraibile nelle pagine {s_page}–{e_page}. Il PDF potrebbe essere composto da sole immagini scansionate."
            )

        return {
            "text": full_text,
            "pageCount": e_page - s_page + 1,
            "pageRange": f"pp. {s_page}–{e_page}",
        }

    if ext in ("tex", "md", "txt", "docx", "doc"):
        if ext in ("docx", "doc"):
            raw_text = _parse_docx_raw(file_bytes)
        else:
            raw_text = _decode_bytes(file_bytes)

        if not raw_text.strip():
            raise ValueError("Il file caricato è vuoto.")

        page_range: Optional[str] = None
        selected_raw = raw_text

        if section_id:
            raw_sections = _split_text_sections(raw_text, ext)
            matched = next((s for s in raw_sections if s["id"] == section_id), None)
            if matched:
                selected_raw = raw_text[matched["_startChar"] : matched["_endChar"]]
                page_range = f"~pp. {matched['startPage']}–{matched['endPage']}"

        if ext == "tex":
            cleaned = clean_latex_text(selected_raw)
        elif ext == "md":
            cleaned = clean_markdown_text(selected_raw)
        else:
            cleaned = selected_raw.strip()

        if not cleaned:
            raise ValueError("Dopo la pulizia del documento non è rimasto testo studiabile.")

        est_pages = max(1, math.ceil(len(cleaned) / CHARS_PER_ESTIMATED_PAGE))
        return {
            "text": cleaned,
            "pageCount": est_pages,
            "pageRange": page_range or f"~{est_pages} pag.",
        }

    raise ValueError(
        f"Formato non supportato (.{ext}). Formati accettati: PDF, LaTeX (.tex), Markdown (.md), TXT e DOCX."
    )
