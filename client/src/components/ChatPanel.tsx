import { useEffect, useRef, useState, type FormEvent } from 'react';
import { GAME_CONFIG, type ChatMessage } from '@terivobatein/shared';

interface ChatPanelProps {
  messages: ChatMessage[];
  placeholder: string;
  privateMode?: boolean;
  onSend: (text: string) => void;
  onInputFocus?: () => void;
  onInputBlur?: () => void;
}

const AUTO_SCROLL_THRESHOLD_PX = 60;

export function ChatPanel({
  messages,
  placeholder,
  privateMode,
  onSend,
  onInputFocus,
  onInputBlur,
}: ChatPanelProps) {
  const [text, setText] = useState('');
  const listRef = useRef<HTMLDivElement | null>(null);
  const stickToBottomRef = useRef(true);
  const forceScrollNextRef = useRef(false);

  function handleListScroll() {
    const el = listRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickToBottomRef.current = distanceFromBottom <= AUTO_SCROLL_THRESHOLD_PX;
  }

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    // Scroll ONLY the internal chat box container — never use scrollIntoView(),
    // which scrolls outer ancestors and pulls the drawer away from the canvas.
    if (forceScrollNextRef.current || stickToBottomRef.current) {
      el.scrollTop = el.scrollHeight;
      stickToBottomRef.current = true;
    }
    forceScrollNextRef.current = false;
  }, [messages.length]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    forceScrollNextRef.current = true;
    onSend(trimmed);
    setText('');
  }

  function handleInputFocus() {
    onInputFocus?.();
    // Prevent mobile browsers from scrolling the whole page away from the word bar & canvas
    // as soon as the chat cursor focuses and starts blinking.
    if (window.matchMedia('(max-width: 960px)').matches) {
      window.scrollTo(0, 0);
      window.requestAnimationFrame(() => window.scrollTo(0, 0));
      window.setTimeout(() => window.scrollTo(0, 0), 80);
    }
  }

  return (
    <section className="card chat-panel" data-testid="chat-panel">
      <div className="panel-header chat-header">
        <h2>Chat</h2>
        {privateMode && (
          <span className="private-pill" title="Only drawer and players who guessed see these messages">
            Private
          </span>
        )}
      </div>

      <div
        ref={listRef}
        className="chat-messages"
        data-testid="chat-messages"
        onScroll={handleListScroll}
      >
        {messages.map((msg) => (
          <div key={msg.id} className={`chat-line kind-${msg.kind}`}>
            {msg.kind === 'private_chat' && <span className="chat-priv-tag">[G] </span>}
            {(msg.kind === 'chat' || msg.kind === 'private_chat') && msg.senderName ? (
              <>
                <strong className="chat-sender">{msg.senderName}: </strong>
                <span className="chat-text">{msg.text}</span>
              </>
            ) : (
              <span className="chat-text">{msg.text}</span>
            )}
          </div>
        ))}
      </div>

      <form className="chat-form" onSubmit={handleSubmit}>
        <input
          type="text"
          className="text-input chat-input"
          data-testid="chat-input"
          placeholder={placeholder}
          maxLength={GAME_CONFIG.CHAT_MAX_LENGTH}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onFocus={handleInputFocus}
          onBlur={onInputBlur}
        />
        <button
          type="submit"
          className="btn btn-secondary btn-sm"
          disabled={!text.trim()}
          onMouseDown={(e) => e.preventDefault()}
        >
          Send
        </button>
      </form>
    </section>
  );
}
