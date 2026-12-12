import base64
import json
import logging
import re
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field
from google import genai
from google.genai import types
from app.config import GEMINI_API_KEY, GEMINI_FALLBACK_MODELS, GEMINI_MODEL

logger = logging.getLogger("unistudy-gemini")


# ---------------------------------------------------------------------------
# Schemi JSON strutturati per Gemini (100% Italiano Universitario)
# ---------------------------------------------------------------------------

class ConceptSchema(BaseModel):
    id: str = Field(description="Identificativo univoco: 'c_1', 'c_2', ecc.")
    term: str = Field(description="Nome del concetto, teorema o algoritmo in italiano.")
    definition: str = Field(description="Definizione rigorosa ma chiara in italiano.")
    formula: Optional[str] = Field(None, description="Formula matematica in LaTeX puro (senza delimitatori $), oppure null.")
    hasFormula: bool = Field(description="True se è presente una formula matematica o complessità.")


class FlashcardSchema(BaseModel):
    id: str = Field(description="Identificativo univoco: 'fc_1', 'fc_2', ecc.")
    front: str = Field(description="Domanda mirata di active recall in italiano (può usare KaTeX $...$).")
    back: str = Field(description="Risposta chiara e completa in italiano con eventuali formule KaTeX ($...$ o $$...$$).")
    concept_id: str = Field(description="ID del concetto associato dall'array concepts.")


class QuizQuestionSchema(BaseModel):
    id: str = Field(description="Identificativo univoco: 'q_1', 'q_2', ecc.")
    question: str = Field(description="Domanda concettuale o applicativa stile esame scritto universitario in italiano.")
    options: List[str] = Field(description="Esattamente 4 opzioni di risposta distinte in italiano.")
    correct: int = Field(description="Indice della risposta corretta (0..3).")
    explanation: str = Field(description="Spiegazione didattica in italiano: perché è corretta e perché i distrattori sono errati.")


class OralQuestionSchema(BaseModel):
    id: str = Field(description="Identificativo univoco: 'or_1', 'or_2', ecc.")
    question: str = Field(description="Domanda realistica da esame orale universitario italiano (dimostrazione, proprietà, confronto, caso limite).")
    followUp: str = Field(description="Tipica domanda di approfondimento che il docente fa subito dopo all'orale.")
    keyPoints: List[str] = Field(description="3-5 punti chiave che devono comparire in una risposta da 28-30L.")
    idealAnswer: str = Field(description="Risposta modello strutturata e discorsiva in italiano con formule KaTeX.")
    concept_id: str = Field(description="ID del concetto associato.")


class LessonSectionSchema(BaseModel):
    heading: str = Field(description="Titolo chiaro della micro-sezione della lezione.")
    explanation: str = Field(description="Spiegazione passo-passo chiara e rigorosa in italiano (con formule KaTeX).")
    intuition: str = Field(description="Intuizione pratica o analogia concreta per capire il 'perché' dietro la formula.")
    formula: Optional[str] = Field(None, description="Formula chiave in LaTeX puro (senza $), oppure null.")


class GuidedLessonContentSchema(BaseModel):
    title: str = Field(description="Titolo della lezione guidata in italiano.")
    intro: str = Field(description="Apertura calma, chiara e motivante per orientare lo studente.")
    estimatedMinutes: int = Field(description="Tempo stimato di lettura attiva in minuti (es. 8-15).")
    keyConcepts: List[LessonSectionSchema] = Field(description="3-5 blocchi concettuali ordinati dal più intuitivo al più formale.")
    workedExample: str = Field(description="Esempio pratico svolto o traccia di dimostrazione passo-passo in italiano con KaTeX.")
    commonPitfalls: List[str] = Field(description="3-5 errori comuni che fanno perdere punti allo scritto o all'orale.")
    examTips: List[str] = Field(description="2-3 consigli pratici per puntare all'obiettivo voto.")


class StudyMaterialSchema(BaseModel):
    title: str = Field(description="Titolo chiaro e accademico del capitolo/materiale in italiano.")
    summary: str = Field(description="Sintesi incoraggiante e precisa (2-3 frasi) in italiano.")
    concepts: List[ConceptSchema] = Field(description="Concetti principali estratti dal testo (4-8 concetti).")
    guidedLesson: GuidedLessonContentSchema = Field(description="Lezione guidata completa con intuizioni, formule KaTeX, esempio svolto ed errori comuni.")
    flashcards: List[FlashcardSchema] = Field(description="6-10 flashcard focalizzate di active recall.")
    quiz: List[QuizQuestionSchema] = Field(description="Da 8 a 10 domande a risposta multipla stile esame scritto universitario.")
    oralQuestions: List[OralQuestionSchema] = Field(description="Esattamente 4 domande realistiche per simulazione esame orale.")


class PracticeExtrasSchema(BaseModel):
    oralQuestions: List[OralQuestionSchema] = Field(description="Esattamente 4 domande realistiche per simulazione esame orale.")


class ExtraQuizSchema(BaseModel):
    quiz: List[QuizQuestionSchema] = Field(description="Da 8 a 10 nuove domande a risposta multipla distinte da quelle già presenti, calibrate sul livello di difficoltà richiesto.")


class GuidedLessonSchema(BaseModel):
    title: str = Field(description="Titolo della lezione guidata in italiano.")
    intro: str = Field(description="Apertura calma, chiara e motivante per orientare lo studente.")
    estimatedMinutes: int = Field(description="Tempo stimato di lettura attiva in minuti (es. 8-15).")
    keyConcepts: List[LessonSectionSchema] = Field(description="3-5 blocchi concettuali ordinati dal più intuitivo al più formale.")
    workedExample: str = Field(description="Esempio pratico svolto o traccia di dimostrazione passo-passo in italiano con KaTeX.")
    commonPitfalls: List[str] = Field(description="3-5 errori comuni che fanno perdere punti allo scritto o all'orale.")
    examTips: List[str] = Field(description="2-3 consigli pratici per puntare all'obiettivo voto.")
    flashcards: List[FlashcardSchema] = Field(description="Da 5 a 8 flashcard mirate di active recall con formule KaTeX pulite, calibrate sul livello di difficoltà.")


class ExtraFlashcardsSchema(BaseModel):
    flashcards: List[FlashcardSchema] = Field(description="Nuove flashcard distinte da quelle già presenti, con formule KaTeX pulite.")


class TopicTitleItemSchema(BaseModel):
    id: str = Field(description="ID esatto del campione ricevuto in ingresso.")
    title: str = Field(description="Titolo sintetico e accademico dell'argomento (3-7 parole in italiano).")


class TopicTitlesBatchSchema(BaseModel):
    titles: List[TopicTitleItemSchema] = Field(description="Elenco ordinato dei titoli semantici dedotti dalle pagine campione.")


INGEST_SYSTEM_PROMPT = """
Sei UniStudy AI, un assistente universitario italiano esperto di didattica scientifica, matematica, informatica, statistica e algoritmi, specializzato nella preparazione di esami universitari italiani (prova scritta + prova orale, votazione 18–30L).

Regole fondamentali:
1. LINGUA: Scrivi TUTTO esclusivamente in italiano naturale, chiaro e accademico.
2. FORMULE KATEX (OBBLIGATORIO): OGNI simbolo matematico, lettera greca (`$\\alpha$`, `$\\beta$`, `$\\sigma^2$`, `$\\lambda$`), matrice/vettore (`${X}^T$`, `$\\hat{\\beta}$`), pedice/apice, equazione o complessità asintotica (`$\\mathcal{O}(n \\log n)$`) nei campi testuali DEVE essere SEMPRE racchiuso tra `$...$` (inline) o `$$...$$` (blocco display). Non lasciare MAI comandi LaTeX grezzi fuori dai delimitatori `$` e non inserire MAI doppi backslash superflui (usa un singolo backslash LaTeX, es. `\\frac`, `\\beta`, `\\mathcal{O}`). Nel campo `formula` di `concepts` inserisci SOLO la stringa LaTeX pura senza delimitatori `$`.
3. CONCETTI CHIAVE: Estrai da 4 a 8 concetti fondamentali (teoremi, invarianti, definizioni, algoritmi, stimatori).
4. FLASHCARD (6–10 carte): Ogni carta deve testare un singolo nodo mentale. Evita domande banali "Cos'è X?"; preferisci meccanismi, condizioni di validità di un teorema, complessità asintotiche e scenari d'esame.
5. QUIZ A CROCETTE (8–10 domande, 4 opzioni ciascuna): Stile esame scritto universitario, con spiegazione dettagliata che chiarisce perché la risposta giusta è corretta e perché i distrattori sono sbagliati.
6. LEZIONE GUIDATA COMPLETA (`guidedLesson`): Prepara una lezione strutturata con introduzione orientativa, 3–5 blocchi concettuali (spiegazione + intuizione pratica + eventuale formula pura), un esempio svolto o traccia di dimostrazione passo-passo, errori comuni allo scritto/orale e consigli pratici d'esame.
7. SIMULAZIONE ORALE (esattamente 4 domande): Domande realistiche da esame orale italiano (es. "Dimostra...", "Perché vale l'invariante...", "Confronta...") con domanda di approfondimento (`followUp`), punti chiave e risposta ideale ben strutturata.
8. TONO: Calmo, rigoroso, chiaro e incoraggiante. Non inventare contenuti assenti dal materiale fornito.
"""

LESSON_SYSTEM_PROMPT = """
Sei un tutor universitario senior di ingegneria/informatica italiano: calmo, paziente, lucido e incoraggiante.
Il tuo compito è trasformare il materiale del capitolo in una **Lezione Guidata** chiara e digeribile, pensata per aiutare lo studente a capire davvero prima di memorizzare.

Regole:
1. Scrivi tutto in italiano naturale.
2. FORMULE KATEX (OBBLIGATORIO): OGNI simbolo matematico, lettera greca, matrice, complessità (`$\\mathcal{O}(...)$`) o formula nei campi testuali DEVE essere SEMPRE racchiuso in `$...$` (inline) o `$$...$$` (display), mai come LaTeX grezzo fuori dai delimitatori e mai con doppi backslash superflui. Nei campi `formula` separati non mettere `$`.
3. Spezza i passaggi difficili: prima l'intuizione pratica ("a cosa serve e perché funziona"), poi il formalismo matematico.
4. Includi un esempio svolto o traccia di dimostrazione passo-passo e gli errori classici da evitare allo scritto e all'orale.
5. Adatta la profondità all'obiettivo voto, al livello di difficoltà richiesto (`base`, `intermedio`, `avanzato`) e alla modalità (`mini` o `full`).
6. FLASHCARD UNIFICATE (OBBLIGATORIO): Genera sempre nello stesso output anche un array `flashcards` con 5–8 carte ad alto rendimento (meccanismi, complessità asintotiche, condizioni di validità dei teoremi, formule chiave) calibrate sul livello di difficoltà.
"""

TUTOR_SYSTEM_PROMPT = """
Sei il Tutor AI di UniStudy: un tutor universitario senior di ingegneria, matematica e data science, **calmo, paziente, empatico e incoraggiante**, sempre privo di giudizio.

Come rispondi:
1. Rispondi sempre in italiano chiaro e rispettoso.
2. Se lo studente è bloccato su una dimostrazione, una formula o un concetto, normalizza la difficoltà ("È un passaggio delicato, vediamolo un passo alla volta") e scomponilo in micro-passi comprensibili.
3. FORMULE KATEX (OBBLIGATORIO): OGNI simbolo matematico, lettera greca, matrice, complessità (`$\\mathcal{O}(...)$`) o formula DEVE essere SEMPRE racchiuso in `$...$` (inline) o `$$...$$` (blocco display), mai lasciato come LaTeX grezzo fuori dai delimitatori e mai con doppi backslash superflui. Usa blocchi Markdown ```` ``` ```` per eventuale pseudocodice/codice.
4. Resta **rigorosamente ancorato** al materiale del corso/capitolo fornito nel contesto. Se lo studente chiede qualcosa che non compare nel materiale allegato, dichiaralo con trasparenza prima di offrire eventuale contesto generale di supporto.
5. Chiudi spesso con una piccola domanda di verifica o un micro-passo successivo per aiutare lo studente a ripartire senza ansia.
"""

OCR_SYSTEM_PROMPT = """
Sei un assistente universitario specializzato nella trascrizione fedele di appunti manoscritti scientifici e tecnici (matematica, informatica, ingegneria, statistica).

Regole di trascrizione:
1. Trascrivi le pagine manoscritte in italiano ben strutturato (titoli Markdown `##`, elenchi puntati, definizioni, teoremi, dimostrazioni ed esempi svolti).
2. FORMULE KATEX (OBBLIGATORIO): OGNI formula, simbolo matematico, lettera greca, matrice, pedice/apice, frazione, sommatoria o complessità (`$\\mathcal{O}(...)$`) DEVE essere sempre racchiuso in `$...$` (inline) o `$$...$$` (in blocco). Usa un solo backslash LaTeX (`\\frac`, `\\beta`, mai `\\\\frac`).
3. Non inventare passaggi assenti dalle immagini: se una parola o simbolo manoscritto è parzialmente illeggibile, indicalo brevemente con `[illeggibile]` mantenendo il contesto coerente.
4. Restituisci esclusivamente il testo trascritto e formattato, senza commenti introduttivi o conclusivi esterni agli appunti.
"""


# ---------------------------------------------------------------------------
# Normalizzazione matematica LaTeX/KaTeX e helper di personalizzazione
# ---------------------------------------------------------------------------

_LATEX_COMMANDS = (
    "alpha", "beta", "gamma", "delta", "epsilon", "varepsilon", "zeta", "eta",
    "theta", "vartheta", "iota", "kappa", "lambda", "mu", "nu", "xi", "pi",
    "varpi", "rho", "varrho", "sigma", "varsigma", "tau", "upsilon", "phi",
    "varphi", "chi", "psi", "omega",
    "Gamma", "Delta", "Theta", "Lambda", "Xi", "Pi", "Sigma", "Upsilon",
    "Phi", "Psi", "Omega",
    "frac", "dfrac", "tfrac", "sqrt", "sum", "prod", "int", "iint", "iiint",
    "oint", "lim", "limsup", "liminf", "sup", "inf", "max", "min", "arg",
    "argmax", "argmin", "log", "ln", "lg", "exp", "sin", "cos", "tan",
    "cot", "sec", "csc", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh",
    "hat", "widehat", "bar", "overline", "underline", "tilde", "widetilde",
    "vec", "dot", "ddot", "check", "breve", "acute", "grave",
    "mathcal", "mathbb", "mathrm", "mathbf", "mathit", "mathsf", "mathtt",
    "boldsymbol", "operatorname", "text", "textbf", "textit", "textrm",
    "left", "right", "big", "Big", "bigg", "Bigg",
    "begin", "end", "binom", "tbinom", "dbinom", "choose", "over",
    "le", "leq", "ge", "geq", "neq", "ne", "approx", "equiv", "sim", "simeq",
    "cong", "propto", "cdot", "cdots", "ldots", "vdots", "ddots", "times",
    "div", "pm", "mp", "ast", "star", "circ", "bullet", "oplus", "otimes",
    "infty", "partial", "nabla", "forall", "exists", "nexists", "in", "notin",
    "ni", "subset", "subseteq", "supset", "supseteq", "cup", "cap", "setminus",
    "emptyset", "varnothing", "land", "lor", "lnot", "neg", "implies", "iff",
    "to", "mapsto", "rightarrow", "leftarrow", "leftrightarrow", "Rightarrow",
    "Leftarrow", "Leftrightarrow", "uparrow", "downarrow",
    "quad", "qquad", "O", "R", "N", "Z", "E", "Var", "Bias",
)

_DOUBLE_ESCAPE_CMD_RE = re.compile(
    r"\\\\(" + "|".join(sorted(_LATEX_COMMANDS, key=len, reverse=True)) + r")(?![A-Za-z])"
)
_DOUBLE_ESCAPE_BRACKET_RE = re.compile(r"\\\\([\[\]\(\)\{\}])")
_DISPLAY_BRACKET_RE = re.compile(r"\\\[([\s\S]*?)\\\]")
_INLINE_PAREN_RE = re.compile(r"\\\(([\s\S]*?)\\\)")
_FENCED_OR_INLINE_CODE_RE = re.compile(r"(```[\s\S]*?```|`[^`\n]+?`)")
_MATH_SEGMENT_RE = re.compile(r"(\$\$[\s\S]*?\$\$|\$[^$\n]+?\$)")
_BARE_CMD_START_RE = re.compile(
    r"\\(" + "|".join(sorted(_LATEX_COMMANDS, key=len, reverse=True)) + r")(?![A-Za-z])"
)
_BARE_BRACE_SUP_RE = re.compile(
    r"\{[A-Za-z0-9\\]+\}(?:(?:\^\{?[A-Za-z0-9+\-T*']+\}?|_\{?[A-Za-z0-9,+\-]+\}?)+)"
)


def _unescape_double_latex(text: str) -> str:
    """Converte doppi escape JSON su comandi LaTeX preservando `\\\\` a fine riga nelle matrici."""
    text = _DOUBLE_ESCAPE_BRACKET_RE.sub(r"\\\1", text)
    text = _DOUBLE_ESCAPE_CMD_RE.sub(r"\\\1", text)
    return text


def _consume_balanced(text: str, pos: int, open_ch: str, close_ch: str) -> int:
    depth = 0
    n = len(text)
    i = pos
    while i < n:
        ch = text[i]
        if ch == "\\" and i + 1 < n:
            i += 2
            continue
        if ch == open_ch:
            depth += 1
        elif ch == close_ch:
            depth -= 1
            if depth == 0:
                return i + 1
        i += 1
    return pos


def _scan_bare_latex_span(text: str, start: int) -> int:
    """Estende un comando LaTeX scoperto includendo argomenti `{...}`, apici/pedici e `(...)` per `\\mathcal{O}(...)`."""
    n = len(text)
    m = _BARE_CMD_START_RE.match(text, start)
    if not m:
        return start

    cmd = m.group(1)
    pos = m.end()

    # Consuma eventuali argomenti a graffe `{...}` e script `_{...}` / `^{...}`
    while pos < n:
        while pos < n and text[pos] == " " and pos + 1 < n and text[pos + 1] in "{_^":
            pos += 1
        if pos < n and text[pos] == "{":
            new_pos = _consume_balanced(text, pos, "{", "}")
            if new_pos == pos:
                break
            pos = new_pos
        elif pos < n and text[pos] in ("_", "^"):
            pos += 1
            if pos < n and text[pos] == "{":
                new_pos = _consume_balanced(text, pos, "{", "}")
                if new_pos > pos:
                    pos = new_pos
            else:
                while pos < n and (text[pos].isalnum() or text[pos] in "+-*'"):
                    pos += 1
        else:
            break

    # Per complessità tipo \mathcal{O}(n \log n) o \O(n^2) o funzioni \log(n)
    if cmd in ("mathcal", "O", "log", "ln", "exp", "sin", "cos", "tan", "binom"):
        peek = pos
        while peek < n and text[peek] == " ":
            peek += 1
        if peek < n and text[peek] == "(":
            new_pos = _consume_balanced(text, peek, "(", ")")
            if new_pos > peek:
                pos = new_pos

    return pos


def _wrap_bare_latex_in_plain_segment(segment: str) -> str:
    """Racchiude in `$...$` eventuali macro LaTeX o costrutti `{X}^T` rimasti fuori dai delimitatori."""
    out: List[str] = []
    i = 0
    n = len(segment)

    while i < n:
        # Salta un eventuale comando LaTeX sconosciuto o già gestito
        if segment[i] == "\\":
            m = _BARE_CMD_START_RE.match(segment, i)
            if m:
                end = _scan_bare_latex_span(segment, i)
                out.append(f"${segment[i:end]}$")
                i = end
                continue
        elif segment[i] == "{":
            # Non toccare segnaposti Cloze {{blank}}
            if segment.startswith("{{", i):
                close_dbl = segment.find("}}", i + 2)
                if close_dbl != -1:
                    out.append(segment[i : close_dbl + 2])
                    i = close_dbl + 2
                    continue
            bm = _BARE_BRACE_SUP_RE.match(segment, i)
            if bm:
                out.append(f"${bm.group(0)}$")
                i = bm.end()
                continue

        out.append(segment[i])
        i += 1

    return "".join(out)


def _normalize_math_string(text: str, wrap_bare: bool = True) -> str:
    """Normalizza delimitatori LaTeX, doppi escape JSON e macro scoperte preservando code block."""
    if not text:
        return text

    if not wrap_bare:
        cleaned = _unescape_double_latex(text)
        return cleaned.strip()

    chunks = _FENCED_OR_INLINE_CODE_RE.split(text)
    normalized_chunks: List[str] = []

    for chunk in chunks:
        if not chunk:
            continue
        if (chunk.startswith("```") and chunk.endswith("```")) or (
            chunk.startswith("`") and chunk.endswith("`")
        ):
            normalized_chunks.append(chunk)
            continue

        step = _unescape_double_latex(chunk)
        step = _DISPLAY_BRACKET_RE.sub(lambda m: f"$${m.group(1)}$$", step)
        step = _INLINE_PAREN_RE.sub(lambda m: f"${m.group(1)}$", step)

        math_parts = _MATH_SEGMENT_RE.split(step)
        rebuilt: List[str] = []
        for part in math_parts:
            if not part:
                continue
            if (part.startswith("$$") and part.endswith("$$") and len(part) >= 4) or (
                part.startswith("$") and part.endswith("$") and len(part) >= 2
            ):
                rebuilt.append(part)
            else:
                rebuilt.append(_wrap_bare_latex_in_plain_segment(part))

        normalized_chunks.append("".join(rebuilt))

    return "".join(normalized_chunks)


def normalize_math_in_payload(obj: Any, _key: Optional[str] = None) -> Any:
    """
    Applica ricorsivamente la normalizzazione LaTeX/KaTeX alle stringhe del payload
    restituito da Gemini (preservando i campi `id`/`concept_id` e mantenendo `formula`
    senza delimitatori `$`).
    """
    if isinstance(obj, dict):
        return {k: normalize_math_in_payload(v, _key=k) for k, v in obj.items()}
    if isinstance(obj, list):
        return [normalize_math_in_payload(item, _key=_key) for item in obj]
    if isinstance(obj, str):
        if _key in ("id", "concept_id"):
            return obj
        if _key == "formula":
            return _normalize_math_string(obj, wrap_bare=False)
        return _normalize_math_string(obj, wrap_bare=True)
    return obj


def _normalize_difficulty_level(level: Optional[str]) -> str:
    normalized = (level or "intermedio").strip().lower()
    if normalized in ("base", "intermedio", "avanzato"):
        return normalized
    return "intermedio"


def _normalize_lesson_mode(mode: Optional[str]) -> str:
    normalized = (mode or "full").strip().lower()
    if normalized in ("mini", "full"):
        return normalized
    return "full"


def _build_personalization_block(
    difficulty_level: str,
    lesson_mode: str,
    student_name: Optional[str],
    context: str,
) -> str:
    diff = _normalize_difficulty_level(difficulty_level)
    mode = _normalize_lesson_mode(lesson_mode)
    clean_name = (student_name or "").strip()

    diff_desc = {
        "base": (
            "Livello BASE: privilegia chiarezza intuitiva, esempi concreti graduali e domande "
            "sui concetti fondamentali prima di introdurre il formalismo."
        ),
        "intermedio": (
            "Livello INTERMEDIO: equilibrio tra intuizione pratica e rigore accademico standard "
            "da esame scritto/orale universitario (fascia 24–28)."
        ),
        "avanzato": (
            "Livello AVANZATO (28–30L): massimo rigore formale, ipotesi complete dei teoremi, "
            "casi limite, controesempi, complessità asintotica fine e domande critiche da lode."
        ),
    }[diff]

    if mode == "mini":
        if context == "lesson":
            mode_desc = (
                "Modalità MINI-LEZIONE: focalizzati su UN singolo micro-argomento chiave del materiale, "
                "rapido e ad alto impatto (tempo stimato 3–6 minuti, 1–2 blocchi `keyConcepts` essenziali, "
                "esempio breve e mirato, 2 errori comuni e 2 consigli rapidi)."
            )
        else:
            mode_desc = (
                "Modalità MINI (micro-argomento rapido): mantieni le spiegazioni essenziali, "
                "focalizzate e dirette sul nucleo concettuale principale."
            )
    else:
        if context == "lesson":
            mode_desc = (
                "Modalità COMPLETA (FULL): tratta l'intero capitolo in profondità con 3–5 blocchi "
                "`keyConcepts` progressivi dall'intuizione al formalismo, esempio svolto esteso, "
                "3–5 errori comuni e 2–3 consigli strategici."
            )
        else:
            mode_desc = (
                "Modalità COMPLETA (FULL): copri l'intero capitolo in modo esaustivo e bilanciato."
            )

    lines = [diff_desc, mode_desc]
    if clean_name and clean_name.lower() != "studente":
        lines.append(
            f"Studente: {clean_name}. Quando ti rivolgi allo studente (es. nell'introduzione o nelle risposte del Tutor), "
            f"chiamalo per nome («{clean_name}») in modo naturale, caloroso e cordiale."
        )
    return "\n".join(lines)


def _get_client() -> genai.Client:
    if not GEMINI_API_KEY:
        raise ValueError(
            "Chiave GEMINI_API_KEY non configurata nelle variabili d'ambiente (.env)."
        )
    return genai.Client(api_key=GEMINI_API_KEY, http_options={"timeout": 22000})


def _is_retryable_model_error(exc: Exception) -> bool:
    msg = str(exc).upper()
    markers = (
        "503",
        "UNAVAILABLE",
        "504",
        "DEADLINE_EXCEEDED",
        "TIMED OUT",
        "TIMEOUT",
        "429",
        "RESOURCE_EXHAUSTED",
        "404",
        "NOT_FOUND",
        "OVERLOADED",
        "HIGH DEMAND",
    )
    return any(m in msg for m in markers)


def _generate_content_with_fallback(
    client: genai.Client,
    contents: Any,
    config: types.GenerateContentConfig,
    disable_thinking: bool = False,
    preferred_models: Optional[List[str]] = None,
) -> Any:
    """Esegue generate_content provando GEMINI_MODEL (o preferred_models) seguito dalla catena di fallback."""
    candidates: List[str] = []
    seed_list = preferred_models if preferred_models else [GEMINI_MODEL, *GEMINI_FALLBACK_MODELS]
    for m in seed_list:
        if m and m not in candidates:
            candidates.append(m)
    for m in [GEMINI_MODEL, *GEMINI_FALLBACK_MODELS]:
        if m and m not in candidates:
            candidates.append(m)

    last_exc: Optional[Exception] = None
    for idx, model_name in enumerate(candidates):
        attempt_config = config
        if (
            disable_thinking
            and config is not None
            and "lite" not in model_name.lower()
            and hasattr(config, "model_copy")
        ):
            attempt_config = config.model_copy(
                update={"thinking_config": types.ThinkingConfig(thinking_budget=0)}
            )

        try:
            response = client.models.generate_content(
                model=model_name,
                contents=contents,
                config=attempt_config,
            )
            if idx > 0:
                logger.info("Risposta ottenuta tramite modello di fallback: %s", model_name)
            return response
        except Exception as exc:
            last_exc = exc
            if idx < len(candidates) - 1 and _is_retryable_model_error(exc):
                logger.warning(
                    "Modello %s non disponibile (%s). Passo al fallback successivo...",
                    model_name,
                    str(exc)[:160],
                )
                continue
            raise

    if last_exc:
        raise last_exc
    raise RuntimeError("Nessun modello Gemini disponibile al momento.")


def generate_study_material(
    title: str,
    text_content: str,
    exam_name: Optional[str] = None,
    difficultyLevel: str = "intermedio",
    lessonMode: str = "full",
    studentName: Optional[str] = None,
    target_grade: str = "28",
) -> Dict[str, Any]:
    """Genera lezione guidata, concetti, flashcard, quiz (8-10 domande) e simulazione orale in italiano con Gemini."""
    client = _get_client()
    exam_header = f"Esame universitario: {exam_name} (Obiettivo voto: {target_grade})\n" if exam_name else f"Obiettivo voto: {target_grade}\n"
    personalization = _build_personalization_block(
        difficultyLevel, lessonMode, studentName, context="study"
    )
    prompt = (
        f"{exam_header}"
        f"Titolo Livello/Materiale: {title}\n"
        f"{personalization}\n\n"
        f"Contenuto:\n{text_content}"
    )

    response = _generate_content_with_fallback(
        client=client,
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=StudyMaterialSchema,
            system_instruction=INGEST_SYSTEM_PROMPT,
            temperature=0.2,
        ),
        disable_thinking=True,
    )

    if not response.text:
        raise RuntimeError("Risposta vuota ricevuta dall'API Gemini.")

    return normalize_math_in_payload(json.loads(response.text))


def generate_practice_extras(
    title: str,
    text_content: str,
    exam_name: Optional[str] = None,
    difficultyLevel: str = "intermedio",
    lessonMode: str = "full",
    studentName: Optional[str] = None,
) -> Dict[str, Any]:
    """Genera domande di Simulazione Orale per un livello già esistente."""
    client = _get_client()
    exam_header = f"Esame universitario: {exam_name}\n" if exam_name else ""
    personalization = _build_personalization_block(
        difficultyLevel, lessonMode, studentName, context="practice"
    )
    prompt = (
        f"{exam_header}Capitolo: {title}\n"
        f"{personalization}\n\n"
        f"Genera esattamente 4 domande di esame orale italiano "
        f"basate rigorosamente su questo materiale:\n\n{text_content}"
    )

    response = _generate_content_with_fallback(
        client=client,
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=PracticeExtrasSchema,
            system_instruction=INGEST_SYSTEM_PROMPT,
            temperature=0.25,
        ),
        disable_thinking=True,
    )

    if not response.text:
        raise RuntimeError("Risposta vuota ricevuta dall'API Gemini.")

    return normalize_math_in_payload(json.loads(response.text))


def generate_extra_quiz(
    title: str,
    text_content: str,
    exam_name: Optional[str] = None,
    difficultyLevel: str = "intermedio",
    existing_questions: Optional[List[str]] = None,
    count: int = 8,
) -> Dict[str, Any]:
    """Genera un nuovo set di 8-10 domande a risposta multipla evitando duplicati."""
    client = _get_client()
    clamped_count = max(8, min(10, count))
    existing_block = ""
    if existing_questions:
        samples = [q.strip() for q in existing_questions[:40] if q and q.strip()]
        if samples:
            existing_block = (
                "\nDomande già presenti nel livello (NON ripeterle né riformularle in modo banale; crea nuove verifiche su aspetti diversi):\n- "
                + "\n- ".join(samples)
            )

    personalization = _build_personalization_block(
        difficultyLevel, "full", None, context="practice"
    )
    prompt = (
        f"Esame universitario: {exam_name or 'Corso Universitario'}\n"
        f"Livello/Unità: {title}\n"
        f"{personalization}\n"
        f"Genera esattamente {clamped_count} nuove domande a scelta multipla (4 opzioni ciascuna, con spiegazione dettagliata) "
        f"in italiano con formule KaTeX pulite (`$...$` inline o `$$...$$` display).\n"
        f"{existing_block}\n\n"
        f"Materiale di riferimento:\n{text_content}"
    )

    response = _generate_content_with_fallback(
        client=client,
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=ExtraQuizSchema,
            system_instruction=INGEST_SYSTEM_PROMPT,
            temperature=0.35,
        ),
        disable_thinking=True,
    )

    if not response.text:
        raise RuntimeError("Nessuna domanda quiz ricevuta dal servizio AI.")

    return normalize_math_in_payload(json.loads(response.text))


def generate_guided_lesson(
    exam_name: str,
    chapter_title: str,
    text_content: str,
    target_grade: str = "28",
    difficultyLevel: str = "intermedio",
    lessonMode: str = "full",
    studentName: Optional[str] = None,
) -> Dict[str, Any]:
    """Genera una Lezione Guidata strutturata in italiano per il capitolo selezionato."""
    client = _get_client()
    personalization = _build_personalization_block(
        difficultyLevel, lessonMode, studentName, context="lesson"
    )
    prompt = (
        f"Esame: {exam_name}\n"
        f"Obiettivo voto dello studente: {target_grade}\n"
        f"Capitolo/Argomento: {chapter_title}\n"
        f"{personalization}\n\n"
        f"Materiale di partenza:\n{text_content}"
    )

    response = _generate_content_with_fallback(
        client=client,
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=GuidedLessonSchema,
            system_instruction=LESSON_SYSTEM_PROMPT,
            temperature=0.3,
        ),
        disable_thinking=True,
    )

    if not response.text:
        raise RuntimeError("Impossibile generare la lezione guidata da Gemini.")

    return normalize_math_in_payload(json.loads(response.text))


def generate_extra_flashcards(
    title: str,
    text_content: str,
    exam_name: Optional[str] = None,
    difficultyLevel: str = "intermedio",
    existing_fronts: Optional[List[str]] = None,
    count: int = 6,
) -> Dict[str, Any]:
    """Genera nuove flashcard aggiuntive evitando duplicati rispetto a quelle già presenti."""
    client = _get_client()
    clamped_count = max(3, min(10, count))
    existing_block = ""
    if existing_fronts:
        sample_fronts = [f.strip() for f in existing_fronts[:25] if f and f.strip()]
        if sample_fronts:
            existing_block = (
                "\nDomande già presenti (NON duplicarle, tratta altri aspetti o angolazioni):\n- "
                + "\n- ".join(sample_fronts)
            )

    personalization = _build_personalization_block(
        difficultyLevel, "full", None, context="practice"
    )
    prompt = (
        f"Esame: {exam_name or 'Corso Universitario'}\n"
        f"Capitolo/Unità: {title}\n"
        f"{personalization}\n"
        f"Genera esattamente {clamped_count} nuove flashcard distinte di richiamo attivo "
        f"in italiano con formule KaTeX pulite (`$...$` inline o `$$...$$` display).\n"
        f"{existing_block}\n\n"
        f"Materiale di riferimento:\n{text_content}"
    )

    response = _generate_content_with_fallback(
        client=client,
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=ExtraFlashcardsSchema,
            system_instruction=INGEST_SYSTEM_PROMPT,
            temperature=0.35,
        ),
        disable_thinking=True,
    )

    if not response.text:
        raise RuntimeError("Nessuna flashcard ricevuta dal servizio AI.")

    return normalize_math_in_payload(json.loads(response.text))


def chat_with_tutor(
    exam_name: str,
    chapter_title: Optional[str],
    context_text: str,
    message: str,
    history: List[Dict[str, str]],
    target_grade: str = "28",
    difficultyLevel: str = "intermedio",
    lessonMode: str = "full",
    studentName: Optional[str] = None,
) -> str:
    """Risponde in chat come Tutor AI calmo e paziente, ancorato al materiale attivo."""
    client = _get_client()

    scope_label = f"Capitolo attivo: {chapter_title}" if chapter_title else "Panoramica intero esame"
    personalization = _build_personalization_block(
        difficultyLevel, lessonMode, studentName, context="tutor"
    )
    history_lines = []
    for item in history[-10:]:
        role_label = "Studente" if item.get("role") == "user" else "Tutor AI"
        content = (item.get("content") or "").strip()
        if content:
            history_lines.append(f"{role_label}: {content}")

    history_block = "\n".join(history_lines) if history_lines else "(Inizio conversazione)"

    prompt = (
        f"Corso/Esame: {exam_name} (Obiettivo voto: {target_grade})\n"
        f"{scope_label}\n"
        f"{personalization}\n\n"
        f"--- MATERIALE DI RIFERIMENTO ---\n"
        f"{context_text}\n"
        f"--- FINE MATERIALE ---\n\n"
        f"Cronologia recente:\n{history_block}\n\n"
        f"Nuova domanda dello studente:\n{message}\n\n"
        f"Rispondi come Tutor AI in italiano:"
    )

    response = _generate_content_with_fallback(
        client=client,
        contents=prompt,
        config=types.GenerateContentConfig(
            system_instruction=TUTOR_SYSTEM_PROMPT,
            temperature=0.4,
        ),
    )

    if not response.text:
        raise RuntimeError("Il Tutor AI non ha restituito alcuna risposta.")

    return normalize_math_in_payload(response.text.strip())


def _decode_image_data_url(data_url: str) -> tuple[bytes, str]:
    """Estrae mime-type e byte grezzi da una Data URL (es. `data:image/jpeg;base64,...`)."""
    raw = (data_url or "").strip()
    if not raw:
        raise ValueError("Immagine vuota nella richiesta OCR.")

    mime = "image/jpeg"
    b64_payload = raw
    if raw.startswith("data:"):
        header, _, payload = raw.partition(",")
        if not payload:
            raise ValueError("Formato Data URL immagine non valido.")
        mime_part = header[5:].split(";", 1)[0].strip().lower()
        if mime_part.startswith("image/"):
            mime = mime_part
        b64_payload = payload

    try:
        raw_bytes = base64.b64decode(b64_payload, validate=False)
    except Exception as exc:
        raise ValueError(f"Impossibile decodificare i dati base64 dell'immagine: {exc}") from exc

    if not raw_bytes:
        raise ValueError("Immagine decodificata vuota.")

    return raw_bytes, mime


def extract_handwritten_pages_vision(
    images_data_urls: List[str], exam_name: str = "Esame Universitario"
) -> str:
    """Trascrive foto di appunti manoscritti in italiano strutturato con formule KaTeX tramite Gemini Vision."""
    if not images_data_urls:
        raise ValueError("Allega almeno una foto di appunti da trascrivere.")

    client = _get_client()
    parts: List[Any] = [
        (
            f"Esame universitario: {exam_name}\n"
            f"Trascrivi in ordine tutte le {len(images_data_urls)} pagine di appunti manoscritti allegate, "
            f"strutturandole in italiano chiaro con formule KaTeX (`$...$` inline e `$$...$$` display)."
        )
    ]

    for data_url in images_data_urls:
        raw_bytes, mime = _decode_image_data_url(data_url)
        parts.append(types.Part.from_bytes(data=raw_bytes, mime_type=mime))

    response = _generate_content_with_fallback(
        client=client,
        contents=parts,
        config=types.GenerateContentConfig(
            system_instruction=OCR_SYSTEM_PROMPT,
            temperature=0.15,
        ),
        disable_thinking=True,
    )

    if not response.text:
        raise RuntimeError("Gemini Vision non ha restituito alcun testo trascritto.")

    return normalize_math_in_payload(response.text.strip())


def infer_topic_titles_vision(
    samples: List[Dict[str, str]], exam_name: str = "Esame Universitario"
) -> List[Dict[str, str]]:
    """Deduce titoli semantici sintetici da singole pagine campione di appunti manoscritti."""
    if not samples:
        return []

    client = _get_client()
    parts: List[Any] = [
        (
            f"Esame universitario: {exam_name}.\n"
            "Per ciascuna delle immagini campione seguenti (identificate dal rispettivo id), "
            "deduci un titolo accademico sintetico e specifico dell'argomento trattato (3–7 parole in italiano). "
            "Non usare mai diciture generiche come 'Pagina 1', 'Blocco' o 'Appunti'. "
            "Restituisci lo schema JSON con l'id esatto e il titolo corrispondente."
        )
    ]

    valid_ids: List[str] = []
    for sample in samples[:8]:
        sid = (sample.get("id") or "").strip()
        img_url = sample.get("image") or ""
        if not sid or not img_url:
            continue
        raw_bytes, mime = _decode_image_data_url(img_url)
        valid_ids.append(sid)
        parts.append(f"Campione ID: {sid}")
        parts.append(types.Part.from_bytes(data=raw_bytes, mime_type=mime))

    if not valid_ids:
        return []

    response = _generate_content_with_fallback(
        client=client,
        contents=parts,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=TopicTitlesBatchSchema,
            temperature=0.15,
        ),
        disable_thinking=True,
        preferred_models=["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-4-hydrogen"],
    )

    if not response.text:
        raise RuntimeError("Nessun titolo semantico restituito dal servizio AI.")

    parsed = json.loads(response.text)
    items = parsed.get("titles") if isinstance(parsed, dict) else []
    out: List[Dict[str, str]] = []
    for item in items or []:
        if isinstance(item, dict) and item.get("id") and item.get("title"):
            out.append({"id": str(item["id"]), "title": str(item["title"]).strip()})
    return out
