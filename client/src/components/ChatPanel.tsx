import { useEffect, useRef, useState, type FormEvent } from 'react';
import { GAME_CONFIG, type ChatMessage } from '@terivobatein/shared';

interface ChatPanelProps {
  messages: ChatMessage[];
  placeholder: string;
  privateMode?: boolean;
  onSend: (text: string) => void;
}

export function ChatPanel({ messages, placeholder, privateMode, onSend }: ChatPanelProps) {
  const [text, setText] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
  }, [messages.length]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    onSend(trimmed);
    setText('');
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

      <div className="chat-messages" data-testid="chat-messages">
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
        <div ref={endRef} />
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
        />
        <button type="submit" className="btn btn-secondary btn-sm" disabled={!text.trim()}>
          Send
        </button>
      </form>
    </section>
  );
}
