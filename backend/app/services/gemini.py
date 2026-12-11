import json
import logging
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


class ClozeItemSchema(BaseModel):
    id: str = Field(description="Identificativo univoco: 'cl_1', 'cl_2', ecc.")
    statement: str = Field(
        description="Affermazione tecnica in italiano contenente esattamente un segnaposto {{blank}} su complessità, teoremi, invarianti o formule."
    )
    answer: str = Field(description="Risposta esatta attesa al posto di {{blank}} (concisa, es. '2\\log_2(n+1)' o 'O(n \\log n)').")
    acceptedAnswers: List[str] = Field(description="Varianti equivalenti accettate (es. senza spazi o in forma alternativa).")
    hint: str = Field(description="Piccolo suggerimento in italiano senza svelare direttamente la risposta.")
    explanation: str = Field(description="Spiegazione chiara in italiano con formule KaTeX.")
    concept_id: str = Field(description="ID del concetto associato.")


class OralQuestionSchema(BaseModel):
    id: str = Field(description="Identificativo univoco: 'or_1', 'or_2', ecc.")
    question: str = Field(description="Domanda realistica da esame orale universitario italiano (dimostrazione, proprietà, confronto, caso limite).")
    followUp: str = Field(description="Tipica domanda di approfondimento che il docente fa subito dopo all'orale.")
    keyPoints: List[str] = Field(description="3-5 punti chiave che devono comparire in una risposta da 28-30L.")
    idealAnswer: str = Field(description="Risposta modello strutturata e discorsiva in italiano con formule KaTeX.")
    concept_id: str = Field(description="ID del concetto associato.")


class StudyMaterialSchema(BaseModel):
    title: str = Field(description="Titolo chiaro e accademico del capitolo/materiale in italiano.")
    summary: str = Field(description="Sintesi incoraggiante e precisa (2-3 frasi) in italiano.")
    concepts: List[ConceptSchema] = Field(description="Concetti principali estratti dal testo (4-8 concetti).")
    flashcards: List[FlashcardSchema] = Field(description="6-10 flashcard focalizzate di active recall.")
    quiz: List[QuizQuestionSchema] = Field(description="Esattamente 5 domande a risposta multipla per verificare la padronanza.")
    clozeItems: List[ClozeItemSchema] = Field(description="Esattamente 5 esercizi di completamento (Cloze Deletion).")
    oralQuestions: List[OralQuestionSchema] = Field(description="Esattamente 4 domande realistiche per simulazione esame orale.")


class PracticeExtrasSchema(BaseModel):
    clozeItems: List[ClozeItemSchema] = Field(description="Esattamente 5 esercizi di completamento (Cloze Deletion).")
    oralQuestions: List[OralQuestionSchema] = Field(description="Esattamente 4 domande realistiche per simulazione esame orale.")


class LessonSectionSchema(BaseModel):
    heading: str = Field(description="Titolo chiaro della micro-sezione della lezione.")
    explanation: str = Field(description="Spiegazione passo-passo chiara e rigorosa in italiano (con formule KaTeX).")
    intuition: str = Field(description="Intuizione pratica o analogia concreta per capire il 'perché' dietro la formula.")
    formula: Optional[str] = Field(None, description="Formula chiave in LaTeX puro (senza $), oppure null.")


class GuidedLessonSchema(BaseModel):
    title: str = Field(description="Titolo della lezione guidata in italiano.")
    intro: str = Field(description="Apertura calma, chiara e motivante per orientare lo studente.")
    estimatedMinutes: int = Field(description="Tempo stimato di lettura attiva in minuti (es. 8-15).")
    keyConcepts: List[LessonSectionSchema] = Field(description="3-5 blocchi concettuali ordinati dal più intuitivo al più formale.")
    workedExample: str = Field(description="Esempio pratico svolto o traccia di dimostrazione passo-passo in italiano con KaTeX.")
    commonPitfalls: List[str] = Field(description="3-5 errori comuni che fanno perdere punti allo scritto o all'orale.")
    examTips: List[str] = Field(description="2-3 consigli pratici per puntare all'obiettivo voto.")


INGEST_SYSTEM_PROMPT = """
Sei UniStudy AI, un assistente universitario italiano esperto di didattica scientifica, matematica, informatica, statistica e algoritmi, specializzato nella preparazione di esami universitari italiani (prova scritta + prova orale, votazione 18–30L).

Regole fondamentali:
1. LINGUA: Scrivi TUTTO esclusivamente in italiano naturale, chiaro e accademico.
2. FORMULE KATEX: Usa sempre delimitatori LaTeX compatibili con KaTeX nei campi testuali: `$...$` per formule inline e `$$...$$` per formule in blocco. Nel campo `formula` di `concepts` inserisci SOLO la stringa LaTeX senza delimitatori `$`.
3. CONCETTI CHIAVE: Estrai da 4 a 8 concetti fondamentali (teoremi, invarianti, definizioni, algoritmi, stimatori).
4. FLASHCARD (6–10 carte): Ogni carta deve testare un singolo nodo mentale. Evita domande banali "Cos'è X?"; preferisci meccanismi, condizioni di validità di un teorema, complessità asintotiche e scenari d'esame.
5. QUIZ (esattamente 5 domande, 4 opzioni ciascuna): Stile esame scritto universitario, con spiegazione dettagliata che chiarisce perché la risposta giusta è corretta e perché i distrattori sono sbagliati.
6. COMPLETAMENTO / CLOZE (esattamente 5 esercizi): Frasi concise con esattamente un `{{blank}}` mirato a formule chiave, limiti di complessità, invarianti di struttura dati o ipotesi di teoremi.
7. SIMULAZIONE ORALE (esattamente 4 domande): Domande realistiche da esame orale italiano (es. "Dimostra...", "Perché vale l'invariante...", "Confronta...") con domanda di approfondimento (`followUp`), punti chiave e risposta ideale ben strutturata.
8. TONO: Calmo, rigoroso, chiaro e incoraggiante. Non inventare contenuti assenti dal materiale fornito.
"""

LESSON_SYSTEM_PROMPT = """
Sei un tutor universitario senior di ingegneria/informatica italiano: calmo, paziente, lucido e incoraggiante.
Il tuo compito è trasformare il materiale del capitolo in una **Lezione Guidata** chiara e digeribile, pensata per aiutare lo studente a capire davvero prima di memorizzare.

Regole:
1. Scrivi tutto in italiano naturale.
2. Usa KaTeX (`$...$` inline e `$$...$$` display) per tutte le formule e notazioni matematiche. Nei campi `formula` separati non mettere `$`.
3. Spezza i passaggi difficili: prima l'intuizione pratica ("a cosa serve e perché funziona"), poi il formalismo matematico.
4. Includi un esempio svolto o traccia di dimostrazione passo-passo e gli errori classici da evitare allo scritto e all'orale.
5. Adatta la profondità all'obiettivo voto indicato dallo studente (es. per 28–30L enfatizza ipotesi formali, casi limite e collegamenti).
"""

TUTOR_SYSTEM_PROMPT = """
Sei il Tutor AI di UniStudy: un tutor universitario senior di ingegneria, matematica e data science, **calmo, paziente, empatico e incoraggiante**, sempre privo di giudizio.

Come rispondi:
1. Rispondi sempre in italiano chiaro e rispettoso.
2. Se lo studente è bloccato su una dimostrazione, una formula o un concetto, normalizza la difficoltà ("È un passaggio delicato, vediamolo un passo alla volta") e scomponilo in micro-passi comprensibili.
3. Usa KaTeX (`$...$` inline, `$$...$$` in blocco) per matematica/statistica/complessità e blocchi Markdown ```` ``` ```` per eventuale pseudocodice/codice.
4. Resta **rigorosamente ancorato** al materiale del corso/capitolo fornito nel contesto. Se lo studente chiede qualcosa che non compare nel materiale allegato, dichiaralo con trasparenza prima di offrire eventuale contesto generale di supporto.
5. Chiudi spesso con una piccola domanda di verifica o un micro-passo successivo per aiutare lo studente a ripartire senza ansia.
"""


def _get_client() -> genai.Client:
    if not GEMINI_API_KEY:
        raise ValueError(
            "Chiave GEMINI_API_KEY non configurata nelle variabili d'ambiente (.env)."
        )
    return genai.Client(api_key=GEMINI_API_KEY, http_options={"timeout": 32000})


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
    contents: str,
    config: types.GenerateContentConfig,
    disable_thinking: bool = False,
) -> Any:
    """Esegue generate_content provando GEMINI_MODEL seguito dalla catena di fallback."""
    candidates: List[str] = []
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
    title: str, text_content: str, exam_name: Optional[str] = None
) -> Dict[str, Any]:
    """Genera concetti, flashcard, quiz, esercizi cloze e simulazione orale in italiano con Gemini."""
    client = _get_client()
    exam_header = f"Esame universitario: {exam_name}\n" if exam_name else ""
    prompt = f"{exam_header}Titolo Capitolo/Materiale: {title}\n\nContenuto:\n{text_content}"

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

    return json.loads(response.text)


def generate_practice_extras(
    title: str, text_content: str, exam_name: Optional[str] = None
) -> Dict[str, Any]:
    """Genera esercizi Cloze e domande di Simulazione Orale per un materiale già esistente."""
    client = _get_client()
    exam_header = f"Esame universitario: {exam_name}\n" if exam_name else ""
    prompt = (
        f"{exam_header}Capitolo: {title}\n\n"
        f"Genera esattamente 5 esercizi di completamento ({{{{blank}}}}) e 4 domande di esame orale italiano "
        f"basati rigorosamente su questo materiale:\n\n{text_content}"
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

    return json.loads(response.text)


def generate_guided_lesson(
    exam_name: str,
    chapter_title: str,
    text_content: str,
    target_grade: str = "28",
) -> Dict[str, Any]:
    """Genera una Lezione Guidata strutturata in italiano per il capitolo selezionato."""
    client = _get_client()
    prompt = (
        f"Esame: {exam_name}\n"
        f"Obiettivo voto dello studente: {target_grade}\n"
        f"Capitolo/Argomento: {chapter_title}\n\n"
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

    return json.loads(response.text)


def chat_with_tutor(
    exam_name: str,
    chapter_title: Optional[str],
    context_text: str,
    message: str,
    history: List[Dict[str, str]],
    target_grade: str = "28",
) -> str:
    """Risponde in chat come Tutor AI calmo e paziente, ancorato al materiale attivo."""
    client = _get_client()

    scope_label = f"Capitolo attivo: {chapter_title}" if chapter_title else "Panoramica intero esame"
    history_lines = []
    for item in history[-10:]:
        role_label = "Studente" if item.get("role") == "user" else "Tutor AI"
        content = (item.get("content") or "").strip()
        if content:
            history_lines.append(f"{role_label}: {content}")

    history_block = "\n".join(history_lines) if history_lines else "(Inizio conversazione)"

    prompt = (
        f"Corso/Esame: {exam_name} (Obiettivo voto: {target_grade})\n"
        f"{scope_label}\n\n"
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

    return response.text.strip()
