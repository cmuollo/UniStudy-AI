import logging
from typing import Any, Dict, List, Optional
from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from app.config import (
    CRON_SECRET,
    GEMINI_API_KEY,
    GEMINI_MODEL,
    MAX_CONTENT_CHARS,
    VAPID_PUBLIC_KEY,
)
from app.services.gemini import (
    chat_with_tutor,
    extract_handwritten_pages_vision,
    generate_extra_flashcards,
    generate_guided_lesson,
    generate_practice_extras,
    generate_study_material,
    infer_topic_titles_vision,
)
from app.services.parser import extract_text_from_file, inspect_file
from app.services.push import (
    is_push_configured,
    list_subscriptions,
    remove_subscription,
    save_subscription,
    send_web_push,
)
from app.services.scraper import scrape_url_text
from app.services.sync import (
    extract_reminder_snapshot,
    is_sync_configured,
    load_sync_state,
    save_sync_state,
)

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("unistudy-backend")

app = FastAPI(
    title="UniStudy AI API",
    description="Backend FastAPI per UniStudy AI — PWA universitaria multi-esame",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ScrapeRequest(BaseModel):
    url: str


class LessonRequest(BaseModel):
    examName: str
    chapterTitle: str
    content: str
    targetGrade: str = "28"
    difficultyLevel: str = "intermedio"
    lessonMode: str = "full"
    studentName: Optional[str] = None


class TutorHistoryItem(BaseModel):
    role: str
    content: str


class TutorRequest(BaseModel):
    examName: str
    chapterTitle: Optional[str] = None
    contextText: str
    message: str
    history: List[TutorHistoryItem] = []
    targetGrade: str = "28"
    difficultyLevel: str = "intermedio"
    lessonMode: str = "full"
    studentName: Optional[str] = None


class PracticeExtrasRequest(BaseModel):
    title: str
    content: str
    examName: Optional[str] = None
    difficultyLevel: str = "intermedio"
    lessonMode: str = "full"
    studentName: Optional[str] = None


class ExtraFlashcardsRequest(BaseModel):
    title: str
    content: str
    examName: Optional[str] = None
    difficultyLevel: str = "intermedio"
    existingFronts: List[str] = []
    count: int = 6


class OcrPagesRequest(BaseModel):
    images: List[str]
    examName: str = "Esame Universitario"


class TopicTitleSampleRequest(BaseModel):
    id: str
    image: str


class InferTopicTitleRequest(BaseModel):
    samples: List[TopicTitleSampleRequest]
    examName: str = "Esame Universitario"


class PushSubscribeRequest(BaseModel):
    subscription: Dict[str, Any]
    username: Optional[str] = None
    examId: Optional[str] = None
    examName: Optional[str] = None
    materialId: Optional[str] = None
    todayChapter: Optional[str] = None
    todayPages: Optional[int] = None
    syncPin: Optional[str] = None


class SyncPushRequest(BaseModel):
    pin: str
    state: Dict[str, Any]
    updatedAt: int


class PushUnsubscribeRequest(BaseModel):
    endpoint: str


class PushTestRequest(BaseModel):
    endpoint: Optional[str] = None


def _smart_truncate(text: str) -> tuple[str, bool]:
    if len(text) <= MAX_CONTENT_CHARS:
        return text, False
    truncated = (
        text[:MAX_CONTENT_CHARS]
        + "\n\n[Contenuto ridotto automaticamente per mantenere alta la qualità di analisi di UniStudy AI]"
    )
    return truncated, True


@app.get("/api/health")
async def health_check():
    """Verifica stato backend e configurazione servizi."""
    return {
        "status": "ok",
        "geminiConfigured": bool(GEMINI_API_KEY),
        "geminiModel": GEMINI_MODEL,
        "pushConfigured": is_push_configured(),
        "syncConfigured": is_sync_configured(),
    }


@app.post("/api/scrape")
async def scrape_endpoint(request: ScrapeRequest):
    """Estrae testo pulito da un URL web."""
    try:
        logger.info("Richiesta scraping URL: %s", request.url)
        content = await scrape_url_text(request.url)
        return {"text": content}
    except Exception as exc:
        logger.error("Errore scraping URL: %s", exc)
        raise HTTPException(
            status_code=400,
            detail=f"Impossibile leggere la pagina web indicata: {exc}",
        )


@app.post("/api/inspect-file")
async def inspect_file_endpoint(file: UploadFile = File(...)):
    """Analizza la struttura di un documento (PDF grande, .tex, .md, .txt, .docx)."""
    try:
        file_bytes = await file.read()
        if not file_bytes:
            raise ValueError("Il file caricato è vuoto.")
        info = inspect_file(file_bytes, file.filename or "documento")
        return info
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as exc:
        logger.error("Errore analisi file: %s", exc)
        raise HTTPException(
            status_code=500,
            detail=f"Errore durante l'analisi della struttura del file: {exc}",
        )


@app.post("/api/ingest")
async def ingest_endpoint(
    title: str = Form(...),
    text: Optional[str] = Form(None),
    file: Optional[UploadFile] = File(None),
    examName: Optional[str] = Form(None),
    startPage: Optional[int] = Form(None),
    endPage: Optional[int] = Form(None),
    sectionId: Optional[str] = Form(None),
    pageCount: Optional[int] = Form(None),
    pageRange: Optional[str] = Form(None),
    difficultyLevel: str = Form("intermedio"),
    lessonMode: str = Form("full"),
    studentName: Optional[str] = Form(None),
):
    """Estrae il contenuto selezionato e genera il pacchetto di studio completo in italiano."""
    try:
        content_text = ""
        page_count: Optional[int] = pageCount
        page_range: Optional[str] = pageRange

        if file:
            logger.info("Ingestione file: %s (sezione=%s, pp=%s-%s)", file.filename, sectionId, startPage, endPage)
            file_bytes = await file.read()
            if not file_bytes:
                raise ValueError("Il file caricato è vuoto.")
            extracted = extract_text_from_file(
                file_bytes,
                file.filename or "documento.txt",
                start_page=startPage,
                end_page=endPage,
                section_id=sectionId,
            )
            content_text = extracted["text"]
            page_count = extracted.get("pageCount")
            page_range = extracted.get("pageRange")
        elif text:
            logger.info("Ingestione testo (%s caratteri, pageRange=%s)", len(text), page_range)
            content_text = text.strip()
            if content_text and page_count is None:
                page_count = max(1, (len(content_text) + 2499) // 2500)
        else:
            raise HTTPException(
                status_code=400,
                detail="Carica un file (PDF, .tex, .md, .txt, .docx) oppure incolla il testo degli appunti.",
            )

        content_text = content_text.strip()
        if not content_text:
            raise HTTPException(
                status_code=400,
                detail="Il contenuto estratto è vuoto. Seleziona un altro capitolo o verifica il file.",
            )

        content_for_ai, is_truncated = _smart_truncate(content_text)

        study_material = generate_study_material(
            title=title,
            text_content=content_for_ai,
            exam_name=examName,
            difficultyLevel=difficultyLevel,
            lessonMode=lessonMode,
            studentName=studentName,
        )

        study_material["isTruncated"] = is_truncated
        study_material["sourceText"] = content_for_ai
        if page_count is not None:
            study_material["pageCount"] = page_count
        if page_range:
            study_material["pageRange"] = page_range

        return study_material

    except ValueError as ve:
        logger.warning("Errore di validazione ingest: %s", ve)
        raise HTTPException(status_code=400, detail=str(ve))
    except HTTPException:
        raise
    except Exception as exc:
        logger.error("Errore generazione materiale: %s", exc)
        raise HTTPException(
            status_code=500,
            detail=f"Generazione AI non riuscita: {exc}",
        )


@app.post("/api/lesson")
async def lesson_endpoint(request: LessonRequest):
    """Genera una Lezione Guidata interattiva in italiano per il capitolo attivo."""
    try:
        content_trimmed = request.content.strip()
        if not content_trimmed:
            raise ValueError("Il testo del capitolo è vuoto: impossibile generare la lezione.")
        content_for_ai, _ = _smart_truncate(content_trimmed)
        lesson = generate_guided_lesson(
            exam_name=request.examName,
            chapter_title=request.chapterTitle,
            text_content=content_for_ai,
            target_grade=request.targetGrade,
            difficultyLevel=request.difficultyLevel,
            lessonMode=request.lessonMode,
            studentName=request.studentName,
        )
        return lesson
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as exc:
        logger.error("Errore generazione lezione: %s", exc)
        raise HTTPException(
            status_code=500,
            detail=f"Impossibile generare la Lezione Guidata: {exc}",
        )


@app.post("/api/tutor")
async def tutor_endpoint(request: TutorRequest):
    """Chat con il Tutor AI calmo e paziente, ancorato al materiale del corso/capitolo."""
    try:
        if not request.message.strip():
            raise ValueError("Scrivi una domanda per il Tutor AI.")
        context_for_ai, _ = _smart_truncate(request.contextText.strip())
        reply = chat_with_tutor(
            exam_name=request.examName,
            chapter_title=request.chapterTitle,
            context_text=context_for_ai,
            message=request.message.strip(),
            history=[item.model_dump() for item in request.history],
            target_grade=request.targetGrade,
            difficultyLevel=request.difficultyLevel,
            lessonMode=request.lessonMode,
            studentName=request.studentName,
        )
        return {"reply": reply}
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as exc:
        logger.error("Errore Tutor AI: %s", exc)
        raise HTTPException(
            status_code=500,
            detail=f"Il Tutor AI ha riscontrato un problema temporaneo: {exc}",
        )


@app.post("/api/generate-practice")
async def generate_practice_endpoint(request: PracticeExtrasRequest):
    """Genera on-demand esercizi Cloze e domande di Simulazione Orale per un capitolo."""
    try:
        content_trimmed = request.content.strip()
        if not content_trimmed:
            raise ValueError("Nessun testo disponibile per generare gli esercizi.")
        content_for_ai, _ = _smart_truncate(content_trimmed)
        extras = generate_practice_extras(
            title=request.title,
            text_content=content_for_ai,
            exam_name=request.examName,
            difficultyLevel=request.difficultyLevel,
            lessonMode=request.lessonMode,
            studentName=request.studentName,
        )
        return extras
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as exc:
        logger.error("Errore generazione pratica: %s", exc)
        raise HTTPException(
            status_code=500,
            detail=f"Generazione esercizi non riuscita: {exc}",
        )


@app.post("/api/generate-flashcards")
async def generate_flashcards_endpoint(request: ExtraFlashcardsRequest):
    """Genera flashcard aggiuntive on-demand evitando duplicati."""
    try:
        content_trimmed = request.content.strip()
        if not content_trimmed:
            raise ValueError("Nessun testo disponibile per generare nuove flashcard.")
        content_for_ai, _ = _smart_truncate(content_trimmed)
        res = generate_extra_flashcards(
            title=request.title,
            text_content=content_for_ai,
            exam_name=request.examName,
            difficultyLevel=request.difficultyLevel,
            existing_fronts=request.existingFronts,
            count=request.count,
        )
        return res
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as exc:
        logger.error("Errore generazione flashcard extra: %s", exc)
        raise HTTPException(
            status_code=500,
            detail=f"Impossibile generare altre flashcard: {exc}",
        )


@app.post("/api/ocr-pages")
async def ocr_pages_endpoint(request: OcrPagesRequest):
    """Trascrive fino a 5 immagini di appunti manoscritti in testo strutturato con formule KaTeX."""
    max_pages = 5
    max_total_bytes = int(3.5 * 1024 * 1024)

    if not request.images:
        raise HTTPException(
            status_code=400,
            detail="Carica almeno un'immagine di appunti da trascrivere.",
        )
    if len(request.images) > max_pages:
        raise HTTPException(
            status_code=400,
            detail=f"Puoi inviare al massimo {max_pages} pagine per richiesta OCR.",
        )

    total_payload_bytes = sum(len((img or "").encode("utf-8")) for img in request.images)
    if total_payload_bytes >= max_total_bytes:
        raise HTTPException(
            status_code=400,
            detail="La dimensione totale delle immagini supera il limite di 3.5 MB.",
        )

    try:
        extracted_text = extract_handwritten_pages_vision(
            images_data_urls=request.images,
            exam_name=request.examName,
        )
        return {"text": extracted_text}
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as exc:
        logger.error("Errore OCR Vision: %s", exc)
        raise HTTPException(
            status_code=500,
            detail=f"Trascrizione OCR non riuscita: {exc}",
        )


@app.post("/api/infer-topic-title")
async def infer_topic_title_endpoint(request: InferTopicTitleRequest):
    """Deduce titoli semantici per blocchi di appunti manoscritti da singole pagine campione leggere."""
    if not request.samples:
        raise HTTPException(
            status_code=400,
            detail="Nessuna pagina campione fornita.",
        )
    if len(request.samples) > 8:
        raise HTTPException(
            status_code=400,
            detail="Puoi inviare al massimo 8 campioni per richiesta.",
        )

    total_bytes = sum(len((s.image or "").encode("utf-8")) for s in request.samples)
    if total_bytes > int(2.5 * 1024 * 1024):
        raise HTTPException(
            status_code=400,
            detail="Campioni troppo pesanti: riduci la risoluzione delle anteprime.",
        )

    try:
        titles = infer_topic_titles_vision(
            samples=[s.model_dump() for s in request.samples],
            exam_name=request.examName,
        )
        return {"titles": titles}
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as exc:
        logger.error("Errore inferenza titolo semantico: %s", exc)
        raise HTTPException(
            status_code=500,
            detail=f"Impossibile dedurre i titoli degli argomenti: {exc}",
        )


# ---------------------------------------------------------------------------
# Web Push Notifications & Vercel Cron
# ---------------------------------------------------------------------------

@app.get("/api/push/vapid-public-key")
async def get_vapid_public_key():
    """Restituisce la chiave pubblica VAPID al browser/PWA."""
    return {
        "publicKey": VAPID_PUBLIC_KEY,
        "configured": is_push_configured(),
    }


@app.post("/api/push/subscribe")
async def push_subscribe_endpoint(request: PushSubscribeRequest):
    """Registra o aggiorna la sottoscrizione Web Push dello studente."""
    try:
        await save_subscription(request.model_dump())
        return {"ok": True, "message": "Notifiche giornaliere attivate con successo."}
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as exc:
        logger.error("Errore salvataggio push subscription: %s", exc)
        raise HTTPException(status_code=500, detail=f"Errore salvataggio notifica: {exc}")


@app.post("/api/push/unsubscribe")
async def push_unsubscribe_endpoint(request: PushUnsubscribeRequest):
    """Rimuove una sottoscrizione Web Push."""
    try:
        await remove_subscription(request.endpoint)
        return {"ok": True}
    except Exception as exc:
        logger.error("Errore rimozione push subscription: %s", exc)
        raise HTTPException(status_code=500, detail=f"Errore disattivazione notifica: {exc}")


@app.post("/api/push/test")
async def push_test_endpoint(request: PushTestRequest):
    """Invia subito una notifica Web Push di prova per verificare iOS/Desktop."""
    if not is_push_configured():
        raise HTTPException(
            status_code=400,
            detail="Chiavi VAPID non configurate sul backend (imposta VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY).",
        )

    subs = await list_subscriptions()
    if request.endpoint:
        subs = [s for s in subs if (s.get("subscription") or {}).get("endpoint") == request.endpoint]

    if not subs:
        raise HTTPException(
            status_code=404,
            detail="Nessuna iscrizione Web Push attiva trovata per questo dispositivo.",
        )

    sent = 0
    last_error = None
    for record in subs:
        exam_name = record.get("examName") or "il tuo prossimo esame"
        chapter = record.get("todayChapter") or "un capitolo rapido"
        pages = record.get("todayPages") or 12
        material_id = record.get("materialId")
        exam_id = record.get("examId")

        deep_link = "/?screen=planner"
        if material_id and exam_id:
            deep_link = f"/?screen=quiz&examId={exam_id}&materialId={material_id}"

        ok, status_code, err = send_web_push(
            record,
            title="UniStudy · Promemoria di prova",
            body=f"{exam_name}: oggi {pages} pagine su «{chapter}». Fai un quiz veloce da 3 minuti!",
            url=deep_link,
        )
        if ok:
            sent += 1
        else:
            last_error = err
            if status_code in (404, 410):
                endpoint = (record.get("subscription") or {}).get("endpoint")
                if endpoint:
                    await remove_subscription(endpoint)

    if sent == 0:
        raise HTTPException(
            status_code=502,
            detail=f"Invio notifica fallito: {last_error or 'errore sconosciuto'}",
        )

    return {"ok": True, "sent": sent}


@app.post("/api/sync/push")
async def sync_push_endpoint(request: SyncPushRequest):
    """Salva su Redis (o store locale di fallback) lo snapshot leggero sincronizzato tra dispositivi."""
    try:
        return await save_sync_state(request.pin, request.state, request.updatedAt)
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as exc:
        logger.error("Errore salvataggio sync: %s", exc)
        raise HTTPException(status_code=500, detail=f"Errore sincronizzazione: {exc}")


@app.get("/api/sync/pull/{pin}")
async def sync_pull_endpoint(pin: str):
    """Recupera l'ultimo snapshot sincronizzato per il PIN indicato."""
    try:
        return await load_sync_state(pin)
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as exc:
        logger.error("Errore lettura sync: %s", exc)
        raise HTTPException(status_code=500, detail=f"Errore lettura sincronizzazione: {exc}")


@app.api_route("/api/cron/daily-reminder", methods=["GET", "POST"])
async def daily_reminder_cron(authorization: Optional[str] = Header(default=None)):
    """
    Endpoint chiamato da Vercel Cron ogni giorno.
    Invia un promemoria amichevole con il capitolo del giorno e il link diretto al quiz,
    aggiornandolo automaticamente dallo stato sincronizzato se disponibile.
    """
    if CRON_SECRET:
        expected = f"Bearer {CRON_SECRET}"
        if authorization != expected:
            raise HTTPException(status_code=401, detail="Non autorizzato.")

    if not is_push_configured():
        return {"ok": False, "reason": "VAPID keys non configurate", "sent": 0}

    subs = await list_subscriptions()
    sent = 0
    failed = 0
    pruned = 0

    for record in subs:
        sync_pin = (record.get("syncPin") or "").strip()
        synced_meta: Optional[Dict[str, Any]] = None
        if sync_pin:
            try:
                loaded = await load_sync_state(sync_pin)
                if loaded.get("found") and isinstance(loaded.get("state"), dict):
                    synced_meta = extract_reminder_snapshot(loaded["state"])
            except Exception:
                synced_meta = None

        source = synced_meta or record
        username = (source.get("username") or "").strip()
        greeting = f"Ciao {username}! " if username and username.lower() != "studente" else ""
        exam_name = source.get("examName") or "Piano di Studio"
        chapter = source.get("todayChapter") or "il capitolo di oggi"
        pages = source.get("todayPages") or 10
        exam_id = source.get("examId")
        material_id = source.get("materialId")

        deep_link = "/?screen=planner"
        if material_id and exam_id:
            deep_link = f"/?screen=quiz&examId={exam_id}&materialId={material_id}"
        elif exam_id:
            deep_link = f"/?screen=planner&examId={exam_id}"

        title = f"UniStudy · {exam_name}"
        body = (
            f"{greeting}Oggi bastano 10 minuti: «{chapter}» (~{pages} pagine) "
            f"e un quiz rapido di ripasso."
        )

        ok, status_code, _ = send_web_push(record, title=title, body=body, url=deep_link)
        if ok:
            sent += 1
        else:
            failed += 1
            if status_code in (404, 410):
                endpoint = (record.get("subscription") or {}).get("endpoint")
                if endpoint:
                    await remove_subscription(endpoint)
                    pruned += 1

    return {
        "ok": True,
        "total": len(subs),
        "sent": sent,
        "failed": failed,
        "pruned": pruned,
    }
