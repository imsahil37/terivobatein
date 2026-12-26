import { useEffect, useRef, type FormEvent } from 'react';
import { GAME_CONFIG, type ChatMessage } from '@terivobatein/shared';

interface ChatInputFormProps {
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
}

export function ChatInputForm({ value, placeholder, onChange, onSubmit }: ChatInputFormProps) {
  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!value.trim()) return;
    onSubmit();
  }

  return (
    <form className="chat-form" onSubmit={handleSubmit}>
      <input
        type="text"
        className="text-input chat-input"
        data-testid="chat-input"
        placeholder={placeholder}
        maxLength={GAME_CONFIG.CHAT_MAX_LENGTH}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <button
        type="submit"
        className="btn btn-secondary btn-sm"
        disabled={!value.trim()}
        onMouseDown={(e) => e.preventDefault()}
      >
        Send
      </button>
    </form>
  );
}

interface ChatPanelProps {
  messages: ChatMessage[];
  placeholder: string;
  privateMode?: boolean;
  hideInput?: boolean;
  draft: string;
  ownSendTick: number;
  onDraftChange: (value: string) => void;
  onSend: () => void;
}

const AUTO_SCROLL_THRESHOLD_PX = 60;

export function ChatPanel({
  messages,
  placeholder,
  privateMode,
  hideInput = false,
  draft,
  ownSendTick,
  onDraftChange,
  onSend,
}: ChatPanelProps) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const stickToBottomRef = useRef(true);
  const lastOwnTickRef = useRef(ownSendTick);

  function handleListScroll() {
    const el = listRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickToBottomRef.current = distanceFromBottom <= AUTO_SCROLL_THRESHOLD_PX;
  }

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const isOwnSend = ownSendTick !== lastOwnTickRef.current;
    lastOwnTickRef.current = ownSendTick;

    // Scroll ONLY the internal chat box container — never use scrollIntoView(),
    // which scrolls outer ancestors and pulls the drawer away from the canvas.
    if (isOwnSend || stickToBottomRef.current) {
      el.scrollTop = el.scrollHeight;
      stickToBottomRef.current = true;
    }
  }, [messages.length, ownSendTick]);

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

      {!hideInput && (
        <ChatInputForm
          value={draft}
          placeholder={placeholder}
          onChange={onDraftChange}
          onSubmit={onSend}
        />
      )}
    </section>
  );
}
