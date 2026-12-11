import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../../../context/AppContext';
import { addChatMessage, clearChatMessages, getChatMessages } from '../../../db/db';
import { sendTutorMessage } from '../../../services/api';
import { ChatMessage, Material } from '../../../types';
import { RichStudyRenderer } from '../../ui/MathRenderer';
import {
  SparklesIcon,
  ArrowRight01Icon,
  Trash01Icon,
  Help02Icon,
} from '@/components/ui/icons';

function buildExamContextText(
  examMaterials: Material[],
  selectedMaterial: Material | null
): string {
  const list = selectedMaterial ? [selectedMaterial] : examMaterials;
  if (list.length === 0) {
    return 'Nessun capitolo caricato finora per questo esame.';
  }
  return list
    .map((m) => {
      const base = m.sourceText?.trim()
        ? m.sourceText
        : `${m.summary}\n${m.concepts
            .map((c) => `- ${c.term}: ${c.definition}${c.formula ? ` ($${c.formula}$)` : ''}`)
            .join('\n')}`;
      return `=== ${m.title} ===\n${base}`;
    })
    .join('\n\n');
}

const SUGGESTED_PROMPTS = [
  'Spiegami questo concetto da zero con parole semplici',
  'Scomponi la dimostrazione passo per passo',
  'Quali domande fa di solito il prof all’orale su questo?',
  'Fammi un esempio numerico pratico',
];

export const TutorView: React.FC = () => {
  const { activeExam, examMaterials, activeMaterial, setActiveMaterial, studentName } = useApp();
  const [scopeMaterialId, setScopeMaterialId] = useState<string>(
    activeMaterial?.id || examMaterials[0]?.id || 'ALL'
  );
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const selectedMaterial =
    scopeMaterialId === 'ALL'
      ? null
      : examMaterials.find((m) => m.id === scopeMaterialId) || null;

  useEffect(() => {
    if (!activeExam) return;
    const matKey = selectedMaterial ? selectedMaterial.id : null;
    getChatMessages(activeExam.id, matKey).then(setMessages).catch(console.error);
  }, [activeExam, selectedMaterial?.id]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, sending]);

  if (!activeExam) {
    return (
      <div className="flex-1 flex items-center justify-center p-6 text-center text-sm text-muted-foreground">
        Seleziona o crea prima un esame.
      </div>
    );
  }

  const handleSend = async (customText?: string) => {
    const textToSend = (customText ?? input).trim();
    if (!textToSend || sending) return;

    setError(null);
    const matKey = selectedMaterial ? selectedMaterial.id : null;

    const userMsg: ChatMessage = {
      id: `msg_${Date.now()}_u`,
      examId: activeExam.id,
      materialId: matKey,
      role: 'user',
      content: textToSend,
      createdAt: Date.now(),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    if (!customText) setInput('');
    await addChatMessage(userMsg);

    setSending(true);
    try {
      const replyText = await sendTutorMessage({
        examName: activeExam.name,
        chapterTitle: selectedMaterial ? selectedMaterial.title : null,
        contextText: buildExamContextText(examMaterials, selectedMaterial),
        message: textToSend,
        history: messages.map((m) => ({ role: m.role, content: m.content })),
        targetGrade: activeExam.targetGrade,
        studentName: studentName || undefined,
      });

      const assistantMsg: ChatMessage = {
        id: `msg_${Date.now()}_a`,
        examId: activeExam.id,
        materialId: matKey,
        role: 'assistant',
        content: replyText,
        createdAt: Date.now(),
      };
      await addChatMessage(assistantMsg);
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Il Tutor AI non risponde al momento. Riprova tra poco.'
      );
    } finally {
      setSending(false);
    }
  };

  const handleClearChat = async () => {
    if (messages.length === 0) return;
    if (window.confirm('Vuoi iniziare una nuova conversazione pulita?')) {
      await clearChatMessages(activeExam.id, selectedMaterial ? selectedMaterial.id : null);
      setMessages([]);
    }
  };

  return (
    <div className="flex-1 flex flex-col h-full min-h-0 max-w-md md:max-w-2xl mx-auto w-full font-sans bg-background">
      {/* BARRA CONTESTO CAPITOLO */}
      <div className="px-4 py-2.5 border-b border-border/40 bg-card/60 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <Help02Icon size={16} className="text-primary shrink-0" />
          <select
            value={scopeMaterialId}
            onChange={(e) => {
              const val = e.target.value;
              setScopeMaterialId(val);
              const found = examMaterials.find((m) => m.id === val) || null;
              setActiveMaterial(found);
            }}
            className="w-full text-xs font-bold bg-transparent text-foreground focus:outline-none truncate cursor-pointer"
          >
            {examMaterials.map((m) => (
              <option key={m.id} value={m.id}>
                Contesto: {m.title}
              </option>
            ))}
            <option value="ALL">Intero esame ({activeExam.name})</option>
          </select>
        </div>

        <button
          onClick={handleClearChat}
          className="p-1.5 rounded-xl text-muted-foreground hover:text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
          title="Nuova chat"
          aria-label="Pulisci chat"
        >
          <Trash01Icon size={15} />
        </button>
      </div>

      {/* MESSAGGI */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {messages.length === 0 ? (
          <div className="py-6 space-y-5">
            <div className="p-5 rounded-3xl bg-card border border-border/50 shadow-sm space-y-2">
              <div className="flex items-center gap-2 text-xs font-extrabold text-primary">
                <SparklesIcon size={14} />
                <span>
                  {studentName ? `Ciao ${studentName}!` : 'Ciao!'} Sono il tuo Tutor per {activeExam.name}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                Prendiamoci il tempo che serve, senza fretta e senza giudizi. Chiedimi qualsiasi passaggio oscuro di{' '}
                <strong className="text-foreground">
                  {selectedMaterial ? selectedMaterial.title : 'questo esame'}
                </strong>{' '}
                e lo spezziamo insieme passo-passo.
              </p>
            </div>

            <div className="space-y-2">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground px-1">
                Spunti rapidi per sbloccarti
              </span>
              <div className="grid gap-2">
                {SUGGESTED_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    onClick={() => handleSend(prompt)}
                    className="text-left px-4 py-3 rounded-2xl bg-card border border-border/50 hover:border-primary/40 text-xs font-semibold text-foreground transition-all cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const isUser = msg.role === 'user';
            return (
              <div
                key={msg.id}
                className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[88%] rounded-3xl px-4 py-3 text-sm shadow-sm ${
                    isUser
                      ? 'bg-primary text-primary-foreground rounded-br-md'
                      : 'bg-card border border-border/50 text-foreground rounded-bl-md'
                  }`}
                >
                  {isUser ? (
                    <p className="whitespace-pre-line text-sm leading-relaxed">{msg.content}</p>
                  ) : (
                    <RichStudyRenderer text={msg.content} />
                  )}
                </div>
              </div>
            );
          })
        )}

        {sending && (
          <div className="flex justify-start">
            <div className="px-4 py-3 rounded-3xl rounded-bl-md bg-card border border-border/50 text-xs text-muted-foreground animate-pulse">
              Il Tutor sta scrivendo passo-passo...
            </div>
          </div>
        )}

        {error && (
          <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-300">
            {error}
          </div>
        )}
      </div>

      {/* INPUT BAR */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSend();
        }}
        className="p-3 border-t border-border/40 bg-background/95 backdrop-blur-md flex items-end gap-2 shrink-0 safe-bottom-nav"
      >
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleSend();
            }
          }}
          placeholder="Chiedi un chiarimento o dove ti sei bloccato..."
          rows={1}
          className="flex-1 px-4 py-3 rounded-2xl border border-border bg-card text-sm focus:outline-none focus:border-primary resize-none max-h-32"
        />
        <button
          type="submit"
          disabled={!input.trim() || sending}
          className="p-3 rounded-2xl bg-primary text-primary-foreground disabled:opacity-40 cursor-pointer transition-all hover:scale-105 active:scale-95 shrink-0"
          aria-label="Invia messaggio"
        >
          <ArrowRight01Icon size={18} strokeWidth={2.2} />
        </button>
      </form>
    </div>
  );
};
