import re
import httpx
from bs4 import BeautifulSoup

_UNISA_BASE_URL = (
    "https://corsi.unisa.it/ingegneria-informatica-magistrale/didattica/insegnamenti"
)

_UNISA_SOURCES: list[tuple[str, str]] = [
    (
        "Artificial Intelligence & Robotics",
        f"{_UNISA_BASE_URL}?anno=2026&cds_id=500854&percorso=0",
    ),
    (
        "Cybersecurity",
        f"{_UNISA_BASE_URL}?anno=2026&cds_id=500854&percorso=1",
    ),
    (
        "Enterprise Software Architectures",
        f"{_UNISA_BASE_URL}?anno=2026&cds_id=500854&percorso=2",
    ),
    (
        "IoT & Embedded Systems",
        f"{_UNISA_BASE_URL}?anno=2026&cds_id=500854&percorso=3",
    ),
    (
        "",
        f"{_UNISA_BASE_URL}?tab=insegnamenti&anno=2026&cds_id=500854&percorso=",
    ),
]

_EXCLUDED_COURSE_KEYWORDS = (
    "PROVA FINALE",
    "ORIENTAMENTO AL LAVORO",
    "TIROCINIO",
    "STAGE",
    "ALTRE ATTIVIT",
    "ULTERIORI CONOSCENZE",
)

_LOWERCASE_WORDS = {
    "a",
    "ad",
    "and",
    "con",
    "da",
    "degli",
    "dei",
    "del",
    "dell",
    "della",
    "delle",
    "dello",
    "di",
    "e",
    "ed",
    "for",
    "fra",
    "gli",
    "i",
    "il",
    "in",
    "l",
    "la",
    "le",
    "lo",
    "o",
    "of",
    "on",
    "or",
    "per",
    "su",
    "the",
    "to",
    "tra",
    "un",
    "una",
    "uno",
    "with",
}

_ACRONYM_MAP = {
    "ai": "AI",
    "api": "API",
    "cpu": "CPU",
    "devops": "DevOps",
    "fpga": "FPGA",
    "gpu": "GPU",
    "ict": "ICT",
    "iot": "IoT",
    "it": "IT",
    "llm": "LLM",
    "llms": "LLMs",
    "ml": "ML",
    "nlp": "NLP",
    "soc": "SoC",
}


def _format_unisa_course_name(raw_name: str) -> str:
    """Converte un titolo di insegnamento maiuscolo in Title Case leggibile preservando gli acronimi."""
    cleaned = " ".join(raw_name.strip().split())
    words = cleaned.split(" ")
    formatted_words: list[str] = []

    def _format_token(token: str, is_first: bool) -> str:
        lower = token.lower()
        if lower in _ACRONYM_MAP:
            return _ACRONYM_MAP[lower]
        if not is_first and lower in _LOWERCASE_WORDS:
            return lower
        return lower[:1].upper() + lower[1:]

    for idx, word in enumerate(words):
        if "'" in word:
            prefix, rest = word.split("'", 1)
            prefix_fmt = _format_token(prefix, is_first=(idx == 0))
            rest_fmt = _format_token(rest, is_first=True) if rest else ""
            formatted_words.append(f"{prefix_fmt}'{rest_fmt}")
        elif "-" in word:
            parts = word.split("-")
            formatted_words.append(
                "-".join(
                    _format_token(part, is_first=(idx == 0 or p_idx > 0))
                    for p_idx, part in enumerate(parts)
                )
            )
        else:
            formatted_words.append(_format_token(word, is_first=(idx == 0)))

    return " ".join(formatted_words)


def _normalize_course_key(raw_name: str) -> str:
    return re.sub(r"\s+", " ", raw_name.strip().upper())


def scrape_unisa_magistrale_catalog() -> list[dict]:
    """
    Effettua scraping delle pagine ufficiali del Corso di Laurea Magistrale in
    Ingegneria Informatica UNISA (anno=2026&cds_id=500854) e restituisce
    il catalogo deduplicato degli insegnamenti reali con CFU >= 3.
    """
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
        )
    }

    catalog_by_key: dict[str, dict] = {}

    with httpx.Client(timeout=20.0, follow_redirects=True) as client:
        for curriculum_name, url in _UNISA_SOURCES:
            response = client.get(url, headers=headers)
            response.raise_for_status()

            soup = BeautifulSoup(response.text, "html.parser")
            for row in soup.select("table tr"):
                strong = row.select_one("strong.tts") or row.select_one("strong")
                if not strong:
                    continue

                raw_title = " ".join(strong.get_text(" ", strip=True).split())
                if not raw_title:
                    continue

                key = _normalize_course_key(raw_title)
                if any(excl in key for excl in _EXCLUDED_COURSE_KEYWORDS):
                    continue

                row_text = " ".join(row.get_text(" ", strip=True).split())

                cfu_match = re.search(r"(\d+)\s*CFU\b", row_text, re.IGNORECASE)
                cfu = int(cfu_match.group(1)) if cfu_match else 0
                if cfu < 3:
                    continue

                code_match = re.search(r"\bcod\.\s*([A-Z0-9]+)", row_text, re.IGNORECASE)
                code = code_match.group(1).upper() if code_match else ""

                row_upper = row_text.upper()
                if "PRIMO SEMESTRE" in row_upper:
                    semester = "1° Semestre"
                elif "SECONDO SEMESTRE" in row_upper:
                    semester = "2° Semestre"
                else:
                    semester = ""

                if key not in catalog_by_key:
                    catalog_by_key[key] = {
                        "name": _format_unisa_course_name(raw_title),
                        "code": code,
                        "cfu": cfu,
                        "semester": semester,
                        "curricula": [],
                    }
                else:
                    entry = catalog_by_key[key]
                    if not entry["code"] and code:
                        entry["code"] = code
                    if not entry["semester"] and semester:
                        entry["semester"] = semester
                    if cfu > entry["cfu"]:
                        entry["cfu"] = cfu

                if curriculum_name and curriculum_name not in catalog_by_key[key]["curricula"]:
                    catalog_by_key[key]["curricula"].append(curriculum_name)

    sorted_entries = sorted(catalog_by_key.values(), key=lambda item: item["name"].lower())
    result: list[dict] = []
    for idx, entry in enumerate(sorted_entries, start=1):
        curricula = entry["curricula"] or ["Offerta Formativa LM-32"]
        result.append(
            {
                "id": f"unisa_{idx}",
                "name": entry["name"],
                "code": entry["code"],
                "cfu": entry["cfu"],
                "semester": entry["semester"],
                "curricula": curricula,
            }
        )

    return result


async def scrape_url_text(url: str) -> str:
    """Scarica una pagina web ed estrae il testo principale pulito."""
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
        )
    }

    async with httpx.AsyncClient(timeout=15.0, follow_redirects=True) as client:
        response = await client.get(url, headers=headers)
        response.raise_for_status()

    soup = BeautifulSoup(response.text, "html.parser")

    for element in soup(["script", "style", "nav", "header", "footer", "aside", "iframe", "noscript"]):
        element.decompose()

    lines = (line.strip() for line in soup.get_text().splitlines())
    chunks = (phrase.strip() for line in lines for phrase in line.split("  "))
    text_content = "\n".join(chunk for chunk in chunks if chunk)

    if not text_content:
        raise ValueError("Impossibile estrarre testo leggibile dall'URL indicato.")

    return text_content
