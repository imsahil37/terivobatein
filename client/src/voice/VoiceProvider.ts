export type VoiceConnectionState = 'idle' | 'connecting' | 'connected' | 'error';

export interface VoiceParticipantState {
  identity: string;
  name: string;
  isSpeaking: boolean;
  isMuted: boolean;
  isLocal: boolean;
  volume: number;
}

export type Unsubscribe = () => void;

/**
 * Abstraction for audio-only room voice chat.
 * Implementations can be swapped (e.g. LiveKit Cloud, WebRTC mesh) without
 * touching game UI or state code.
 */
export interface VoiceProvider {
  join(roomCode: string, sessionToken: string): Promise<void>;
  leave(): Promise<void>;
  setMuted(muted: boolean): Promise<void>;
  setParticipantVolume(identity: string, volume: number): void;
  getState(): VoiceConnectionState;
  isMuted(): boolean;
  onStateChanged(listener: (state: VoiceConnectionState) => void): Unsubscribe;
  onSpeakingChanged(listener: (speakingIdentities: ReadonlySet<string>) => void): Unsubscribe;
  onParticipantsChanged(listener: (participants: VoiceParticipantState[]) => void): Unsubscribe;
  onError(listener: (message: string | null) => void): Unsubscribe;
}
