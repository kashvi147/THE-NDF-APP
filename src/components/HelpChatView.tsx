import {
  ArrowLeft,
  Bot,
  MessageCircle,
  Send,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  X,
} from 'lucide-react';
import {useEffect, useRef, useState, type FormEvent} from 'react';
import {auth} from '../lib/firebase';

interface HelpChatViewProps {
  ownerWhatsApp?: string;
  onBack?: () => void;
  variant?: 'page' | 'drawer';
  onClose?: () => void;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'bot';
  text: string;
  questionForOwner?: string;
  cantAnswer?: boolean;
  isError?: boolean;
  feedback?: 'helpful' | 'not_helpful';
}

const SUGGESTED_QUESTIONS = [
  'When is my next class?',
  'What is my fee status?',
  'Which batches am I in?',
  'Any upcoming holidays or extra classes?',
  'When is the late fee charged?',
  'How do I pay my fee?',
];

const INITIAL_MESSAGE: ChatMessage = {
  id: 'welcome',
  role: 'bot',
  text: "Hi! I'm your handy NDF Assistant. Ask me about your next class, fee status, enrolled batches, upcoming holidays, extra classes, or studio rules — and I can link you straight to the owner on WhatsApp too!",
};

function isValidWhatsAppNumber(num: string | undefined): num is string {
  return typeof num === 'string' && /^91\d{10}$/.test(num.trim());
}

export function HelpChatView({
  ownerWhatsApp,
  onBack,
  variant = 'page',
  onClose,
}: HelpChatViewProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([INITIAL_MESSAGE]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [waDraft, setWaDraft] = useState('');
  const [waHighlighted, setWaHighlighted] = useState(false);
  const [showNoWaNote, setShowNoWaNote] = useState(false);
  const [cooldownLeft, setCooldownLeft] = useState(0);

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const waBoxRef = useRef<HTMLDivElement | null>(null);

  const cleanWa = (ownerWhatsApp || '').trim();
  const hasValidWa = isValidWhatsAppNumber(cleanWa);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({behavior: 'smooth', block: 'end'});
  }, [messages, busy]);

  useEffect(() => {
    if (cooldownLeft <= 0) return;
    const id = window.setTimeout(() => setCooldownLeft((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(id);
  }, [cooldownLeft]);

  const escalateToWhatsApp = (questionText: string) => {
    if (questionText.trim()) {
      setWaDraft(questionText.trim().slice(0, 400));
    }
    setWaHighlighted(true);
    window.setTimeout(() => {
      waBoxRef.current?.scrollIntoView({behavior: 'smooth', block: 'nearest'});
    }, 60);
  };

  const askQuestion = async (raw: string) => {
    const question = raw.trim();
    if (!question || busy || cooldownLeft > 0) return;
    if (question.length > 400) return;

    setInput('');
    setWaDraft(question);
    const userMsgId = `u_${Date.now()}`;
    setMessages((prev) => [...prev, {id: userMsgId, role: 'user', text: question}]);
    setBusy(true);

    try {
      const currentUser = auth.currentUser;
      if (!currentUser) {
        setMessages((prev) => [
          ...prev,
          {
            id: `b_${Date.now()}`,
            role: 'bot',
            text: 'Please sign in again to use Help chat.',
            questionForOwner: question,
            isError: true,
          },
        ]);
        escalateToWhatsApp(question);
        return;
      }

      const token = await currentUser.getIdToken();
      const res = await fetch('/api/help/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({question}),
      });

      const data = (await res.json().catch(() => ({}))) as {
        answer?: string;
        cantAnswer?: boolean;
        error?: string;
        code?: string;
        retryAfterSeconds?: number;
      };

      if (!res.ok) {
        if (data.code === 'RATE_LIMITED') {
          const wait =
            typeof data.retryAfterSeconds === 'number' && data.retryAfterSeconds > 0
              ? data.retryAfterSeconds
              : 3;
          setCooldownLeft(wait);
          setMessages((prev) => [
            ...prev,
            {
              id: `b_${Date.now()}`,
              role: 'bot',
              text: data.error || `Please wait ${wait}s before sending another question.`,
              questionForOwner: question,
              isError: true,
            },
          ]);
          return;
        }

        const fallbackMsg =
          data.error ||
          'The Help assistant is unavailable right now. Please ask the owner on WhatsApp below.';
        setMessages((prev) => [
          ...prev,
          {
            id: `b_${Date.now()}`,
            role: 'bot',
            text: fallbackMsg,
            questionForOwner: question,
            cantAnswer: true,
            isError: true,
          },
        ]);
        escalateToWhatsApp(question);
        return;
      }

      const answerText = (data.answer || '').trim();
      const cantAnswer = data.cantAnswer === true;
      setMessages((prev) => [
        ...prev,
        {
          id: `b_${Date.now()}`,
          role: 'bot',
          text:
            answerText ||
            "I'm not sure about that. Please ask the owner on WhatsApp below.",
          questionForOwner: question,
          cantAnswer,
        },
      ]);

      if (cantAnswer) {
        escalateToWhatsApp(question);
      } else {
        setWaHighlighted(false);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `b_${Date.now()}`,
          role: 'bot',
          text: 'Could not reach the Help assistant right now. You can ask the owner on WhatsApp below.',
          questionForOwner: question,
          cantAnswer: true,
          isError: true,
        },
      ]);
      escalateToWhatsApp(question);
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void askQuestion(input);
  };

  const handleFeedback = (msgId: string, vote: 'helpful' | 'not_helpful', questionText?: string) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === msgId ? {...m, feedback: vote} : m)),
    );
    if (vote === 'not_helpful') {
      escalateToWhatsApp(questionText || waDraft);
    } else {
      setWaHighlighted(false);
    }
  };

  const prefilledText = waDraft.trim() || input.trim() || 'Hi, I have a question about NDF.';
  const whatsAppUrl = hasValidWa
    ? `https://wa.me/${cleanWa}?text=${encodeURIComponent(prefilledText)}`
    : null;

  const isDrawer = variant === 'drawer';

  return (
    <div className={isDrawer ? 'flex h-full min-h-0 flex-col bg-surface' : 'space-y-4'}>
      {isDrawer ? (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line bg-plum px-4 py-3 text-white rounded-t-[22px]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15">
              <Bot className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-[15px] font-bold leading-tight">NDF Assistant</div>
              <div className="truncate text-[11px] text-white/80">
                Your fees, classes, calendar &amp; help
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close assistant"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/90 transition hover:bg-white/15"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to More"
              className="flex min-h-[44px] min-w-[44px] -ml-2 items-center justify-center rounded-full text-muted hover:bg-plum-soft hover:text-ink lg:hidden"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
          )}
          <div>
            <h1 className="text-[24px] font-bold tracking-tight text-ink">Help</h1>
            <p className="text-[13px] text-muted">
              Ask about your fees, classes, calendar, or studio rules
            </p>
          </div>
        </div>
      )}

      {/* Suggested questions */}
      <div
        className={
          isDrawer
            ? 'flex shrink-0 gap-1.5 overflow-x-auto border-b border-line bg-canvas/70 px-3 py-2'
            : 'flex flex-wrap gap-2'
        }
      >
        {SUGGESTED_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={busy || cooldownLeft > 0}
            onClick={() => void askQuestion(q)}
            className={
              isDrawer
                ? 'shrink-0 whitespace-nowrap rounded-[10px] border border-plum/20 bg-plum-soft/65 px-2.5 py-1.5 text-[12px] font-medium text-plum transition hover:bg-plum-soft disabled:opacity-50'
                : 'min-h-[38px] rounded-[12px] border border-plum/20 bg-plum-soft/55 px-3 py-1.5 text-left text-[13px] font-medium text-plum transition hover:bg-plum-soft disabled:opacity-50'
            }
          >
            {q}
          </button>
        ))}
      </div>

      {/* Chat thread */}
      <div
        className={
          isDrawer
            ? 'flex min-h-0 flex-1 flex-col overflow-hidden'
            : 'ndf-card flex flex-col overflow-hidden'
        }
      >
        <div
          className={
            isDrawer
              ? 'min-h-0 flex-1 space-y-2.5 overflow-y-auto bg-canvas/50 p-3.5'
              : 'max-h-[420px] min-h-[240px] space-y-3 overflow-y-auto bg-canvas/50 p-4'
          }
        >
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[88%] rounded-[16px] ${isDrawer ? 'px-3.5 py-2.5 text-[13px]' : 'px-4 py-3 text-[14px]'} leading-relaxed whitespace-pre-line ${
                  msg.role === 'user'
                    ? 'rounded-br-[6px] bg-plum text-white'
                    : msg.isError
                      ? 'rounded-bl-[6px] border border-pending-fg/30 bg-pending-bg text-ink'
                      : 'rounded-bl-[6px] border border-line bg-surface text-ink'
                }`}
              >
                {msg.role === 'bot' && msg.id === 'welcome' && (
                  <div className="mb-1 flex items-center gap-1.5 text-[12px] font-bold text-plum">
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>NDF Assistant</span>
                  </div>
                )}
                {msg.text}
              </div>

              {msg.role === 'bot' && msg.id !== 'welcome' && !msg.isError && (
                <div className="mt-1 flex items-center gap-2 pl-1">
                  <button
                    type="button"
                    onClick={() => handleFeedback(msg.id, 'helpful', msg.questionForOwner)}
                    className={`inline-flex min-h-[28px] items-center gap-1 rounded-[9px] px-2 text-[11px] font-medium transition ${
                      msg.feedback === 'helpful'
                        ? 'bg-paid-bg text-paid-fg'
                        : 'text-muted hover:bg-plum-soft/60 hover:text-ink'
                    }`}
                  >
                    <ThumbsUp className="h-3 w-3" aria-hidden="true" />
                    <span>Helpful</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleFeedback(msg.id, 'not_helpful', msg.questionForOwner)}
                    className={`inline-flex min-h-[28px] items-center gap-1 rounded-[9px] px-2 text-[11px] font-medium transition ${
                      msg.feedback === 'not_helpful'
                        ? 'bg-late-bg text-late-fg'
                        : 'text-muted hover:bg-plum-soft/60 hover:text-ink'
                    }`}
                  >
                    <ThumbsDown className="h-3 w-3" aria-hidden="true" />
                    <span>Didn&apos;t help</span>
                  </button>
                </div>
              )}
            </div>
          ))}

          {busy && (
            <div className="flex items-start">
              <div className="rounded-[16px] rounded-bl-[6px] border border-line bg-surface px-3.5 py-2.5 text-[13px] text-muted">
                Checking your details...
              </div>
            </div>
          )}
          <div ref={listEndRef} />
        </div>

        {/* Ask input */}
        <form onSubmit={handleSubmit} className="shrink-0 border-t border-line bg-surface p-2.5 sm:p-3">
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={input}
              maxLength={400}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                cooldownLeft > 0
                  ? `Wait ${cooldownLeft}s...`
                  : 'Ask about fees, classes, calendar...'
              }
              disabled={busy}
              aria-label="Ask NDF Assistant a question"
              className="ndf-input min-h-[44px] flex-1 text-[14px]"
            />
            <button
              type="submit"
              disabled={busy || cooldownLeft > 0 || !input.trim()}
              aria-label="Send question"
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-[14px] bg-plum px-3.5 text-[14px] font-semibold text-white transition hover:bg-plum/90 disabled:opacity-50"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              {!isDrawer && <span className="hidden sm:inline">Send</span>}
            </button>
          </div>
          {!isDrawer && (
            <p className="mt-1.5 px-1 text-[11px] text-muted">
              Please don&apos;t share passwords, OTPs, or payment card details here.
            </p>
          )}
        </form>
      </div>

      {/* WhatsApp escalation */}
      <div
        ref={waBoxRef}
        className={
          isDrawer
            ? `shrink-0 border-t border-line px-3 py-2.5 rounded-b-[22px] transition ${
                waHighlighted ? 'bg-paid-bg' : 'bg-surface'
              }`
            : `rounded-[18px] border p-4 transition ${
                waHighlighted
                  ? 'border-paid-fg/50 bg-paid-bg ring-2 ring-paid-fg/20'
                  : 'border-line bg-surface'
              }`
        }
      >
        {isDrawer ? (
          <div className="space-y-2">
            {waHighlighted && (
              <textarea
                rows={2}
                maxLength={400}
                value={waDraft}
                onChange={(e) => setWaDraft(e.target.value)}
                placeholder="Your message for the owner..."
                aria-label="WhatsApp message to studio owner"
                className="ndf-input min-h-[56px] resize-none bg-surface text-[13px]"
              />
            )}
            {hasValidWa && whatsAppUrl ? (
              <a
                href={whatsAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-[12px] px-3 text-[13px] font-semibold transition ${
                  waHighlighted
                    ? 'bg-paid-fg text-white hover:opacity-90'
                    : 'bg-paid-bg text-paid-fg hover:opacity-90'
                }`}
              >
                <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Ask the owner on WhatsApp</span>
              </a>
            ) : (
              <div className="space-y-1">
                <button
                  type="button"
                  onClick={() => setShowNoWaNote(true)}
                  className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-[12px] bg-paid-bg px-3 text-[13px] font-semibold text-paid-fg transition hover:opacity-90"
                >
                  <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Ask the owner on WhatsApp</span>
                </button>
                {showNoWaNote && (
                  <p className="text-[11px] text-muted text-center">
                    Owner hasn&apos;t added a WhatsApp number in Settings yet.
                  </p>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-2.5">
            <div>
              <div className="text-[14px] font-bold text-ink">
                {waHighlighted ? 'Ask the owner directly on WhatsApp' : 'Need more help?'}
              </div>
              <p className="mt-0.5 text-[13px] leading-snug text-muted">
                {waHighlighted
                  ? 'Edit your message below if you like, then open WhatsApp and tap Send.'
                  : 'You can message the studio owner on WhatsApp anytime.'}
              </p>
            </div>

            <textarea
              rows={2}
              maxLength={400}
              value={waDraft}
              onChange={(e) => setWaDraft(e.target.value)}
              placeholder="Your message for the owner (editable)..."
              aria-label="WhatsApp message to studio owner"
              className="ndf-input min-h-[68px] resize-none bg-surface text-[14px]"
            />

            {hasValidWa && whatsAppUrl ? (
              <a
                href={whatsAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-[14px] px-4 text-[14px] font-semibold transition ${
                  waHighlighted
                    ? 'bg-paid-fg text-white hover:opacity-90'
                    : 'bg-paid-bg text-paid-fg hover:opacity-90'
                }`}
              >
                <MessageCircle className="h-4.5 w-4.5 shrink-0" aria-hidden="true" />
                <span>Ask the owner on WhatsApp</span>
              </a>
            ) : (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setShowNoWaNote(true)}
                  className={`inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-[14px] px-4 text-[14px] font-semibold transition ${
                    waHighlighted
                      ? 'bg-paid-fg text-white hover:opacity-90'
                      : 'bg-paid-bg text-paid-fg hover:opacity-90'
                  }`}
                >
                  <MessageCircle className="h-4.5 w-4.5 shrink-0" aria-hidden="true" />
                  <span>Ask the owner on WhatsApp</span>
                </button>
                {showNoWaNote && (
                  <p className="text-[12px] text-muted">
                    The studio owner hasn&apos;t added their WhatsApp number in Settings yet.
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

interface FloatingHelpBotProps {
  ownerWhatsApp?: string;
  hidden?: boolean;
}

export function FloatingHelpBot({ownerWhatsApp, hidden = false}: FloatingHelpBotProps) {
  const [open, setOpen] = useState(false);

  if (hidden) return null;

  return (
    <>
      {/* Subtle tap-outside backdrop on mobile when drawer is open */}
      {open && (
        <div
          className="fixed inset-0 z-[50] bg-black/25 lg:hidden"
          onClick={() => setOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Keep mounted so conversation history persists across opens */}
      <div
        role="dialog"
        aria-modal="false"
        aria-label="NDF Assistant chat"
        className={`fixed z-[55] flex flex-col overflow-hidden rounded-[22px] border border-plum/25 bg-surface shadow-[0_20px_50px_rgba(38,35,43,0.28)] inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] h-[min(560px,70dvh)] lg:inset-x-auto lg:bottom-6 lg:right-6 lg:w-[390px] lg:h-[min(590px,calc(100dvh-48px))] ${
          open ? 'flex' : 'hidden'
        }`}
      >
        <HelpChatView
          ownerWhatsApp={ownerWhatsApp}
          variant="drawer"
          onClose={() => setOpen(false)}
        />
      </div>

      {/* Handy corner floating bot button */}
      {!open && (
        <button
          type="button"
          data-tour="client-bot-fab"
          onClick={() => setOpen(true)}
          aria-label="Open NDF Assistant"
          className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] right-4 z-[45] flex h-14 items-center gap-2 rounded-full bg-plum px-4 text-white leading-none whitespace-nowrap shadow-[0_10px_28px_rgba(75,58,90,0.4)] ring-2 ring-white transition hover:scale-[1.03] hover:bg-plum/95 active:scale-95 lg:bottom-6 lg:right-6"
        >
          <Bot className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span className="text-[14px] font-semibold">Ask NDF</span>
        </button>
      )}
    </>
  );
}
