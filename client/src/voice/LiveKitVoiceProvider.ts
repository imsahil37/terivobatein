import {
  AudioPresets,
  Room,
  RoomEvent,
  Track,
  type AudioCaptureOptions,
  type Participant,
  type RemoteTrack,
  type RemoteTrackPublication,
} from 'livekit-client';
import type { VoiceTokenResponse } from '@terivobatein/shared';
import type {
  Unsubscribe,
  VoiceConnectionState,
  VoiceParticipantState,
  VoiceProvider,
} from './VoiceProvider';

const SPEECH_CAPTURE_OPTIONS: AudioCaptureOptions = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  channelCount: 1,
  voiceIsolation: true,
};

function stopAndRemoveAudioElement(el: HTMLAudioElement): void {
  try {
    el.pause();
    el.srcObject = null;
  } catch {
    // ignore
  }
  el.remove();
}

export class LiveKitVoiceProvider implements VoiceProvider {
  private room: Room | null = null;
  private state: VoiceConnectionState = 'idle';
  private muted = false;
  private speakingIds = new Set<string>();
  private volumes = new Map<string, number>();
  private audioElements = new Map<string, HTMLAudioElement>();
  private audioContainer: HTMLDivElement | null = null;

  private stateListeners = new Set<(state: VoiceConnectionState) => void>();
  private speakingListeners = new Set<(ids: ReadonlySet<string>) => void>();
  private participantListeners = new Set<(participants: VoiceParticipantState[]) => void>();
  private errorListeners = new Set<(message: string | null) => void>();

  getState(): VoiceConnectionState {
    return this.state;
  }

  isMuted(): boolean {
    return this.muted;
  }

  async join(roomCode: string, sessionToken: string): Promise<void> {
    if (this.state === 'connecting' || this.state === 'connected') return;

    this.setError(null);
    this.setState('connecting');

    try {
      // Remove any orphaned audio containers left over from prior sessions
      document.querySelectorAll('[data-voice-audio-container="true"]').forEach((node) => {
        node.querySelectorAll('audio').forEach((el) => stopAndRemoveAudioElement(el));
        node.remove();
      });

      const response = await fetch('/api/voice-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomCode, sessionToken }),
      });

      const body = (await response.json().catch(() => ({}))) as Partial<VoiceTokenResponse> & {
        error?: string;
      };
      if (!response.ok || !body.token || !body.url) {
        throw new Error(body.error ?? 'Could not join voice chat.');
      }

      const room = new Room({
        adaptiveStream: false,
        dynacast: false,
        // Use speech preset + DTX instead of LiveKit's default music preset
        // to cut silence/speaker bleed and reduce acoustic echo on laptops.
        publishDefaults: {
          audioPreset: AudioPresets.speech,
          dtx: true,
          red: true,
        },
        audioCaptureDefaults: SPEECH_CAPTURE_OPTIONS,
      });
      this.room = room;
      this.bindRoomEvents(room);

      await room.connect(body.url, body.token, { autoSubscribe: true });

      // Trigger mic prompt directly inside user gesture (important for iOS Safari)
      try {
        await room.localParticipant.setMicrophoneEnabled(true, SPEECH_CAPTURE_OPTIONS);
      } catch {
        // Fallback without experimental voiceIsolation if a browser rejects it
        await room.localParticipant.setMicrophoneEnabled(true, {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        });
      }

      // Ensure remote audio playback starts cleanly on mobile browsers
      await room.startAudio().catch(() => {});

      this.muted = false;
      this.setState('connected');
      this.emitParticipants();
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Microphone access or voice connection failed.';
      await this.cleanupRoom();
      this.setState('error');
      this.setError(message);
    }
  }

  async leave(): Promise<void> {
    await this.cleanupRoom();
    this.setError(null);
    this.setState('idle');
  }

  async setMuted(muted: boolean): Promise<void> {
    this.muted = muted;
    if (this.room && this.state === 'connected') {
      try {
        await this.room.localParticipant.setMicrophoneEnabled(!muted);
      } catch {
        this.setError('Could not update microphone state.');
      }
      this.emitParticipants();
    }
  }

  setParticipantVolume(identity: string, volume: number): void {
    const clamped = Math.min(1, Math.max(0, volume));
    this.volumes.set(identity, clamped);
    const el = this.audioElements.get(identity);
    if (el) {
      el.volume = clamped;
    }
    this.emitParticipants();
  }

  onStateChanged(listener: (state: VoiceConnectionState) => void): Unsubscribe {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  onSpeakingChanged(listener: (speakingIdentities: ReadonlySet<string>) => void): Unsubscribe {
    this.speakingListeners.add(listener);
    return () => this.speakingListeners.delete(listener);
  }

  onParticipantsChanged(listener: (participants: VoiceParticipantState[]) => void): Unsubscribe {
    this.participantListeners.add(listener);
    return () => this.participantListeners.delete(listener);
  }

  onError(listener: (message: string | null) => void): Unsubscribe {
    this.errorListeners.add(listener);
    return () => this.errorListeners.delete(listener);
  }

  private bindRoomEvents(room: Room): void {
    room.on(RoomEvent.ActiveSpeakersChanged, (speakers: Participant[]) => {
      const next = new Set(speakers.map((p) => p.identity));
      this.speakingIds = next;
      for (const listener of this.speakingListeners) {
        listener(next);
      }
      this.emitParticipants();
    });

    room.on(
      RoomEvent.TrackSubscribed,
      (track: RemoteTrack, _pub: RemoteTrackPublication, participant) => {
        if (track.kind !== Track.Kind.Audio) return;
        // Never attach or play back our own local audio track (prevents self-echo)
        if (participant.isLocal || participant.identity === room.localParticipant.identity) {
          return;
        }
        const container = this.ensureAudioContainer();
        const existing = this.audioElements.get(participant.identity);
        if (existing) {
          track.detach(existing);
          stopAndRemoveAudioElement(existing);
        }
        // Also ensure no duplicate element exists in the container for this participant
        container
          .querySelectorAll(`audio[data-identity="${CSS.escape(participant.identity)}"]`)
          .forEach((dup) => stopAndRemoveAudioElement(dup as HTMLAudioElement));

        const el = track.attach() as HTMLAudioElement;
        el.autoplay = true;
        el.setAttribute('playsinline', 'true');
        el.dataset.identity = participant.identity;
        el.volume = this.volumes.get(participant.identity) ?? 1;
        container.appendChild(el);
        this.audioElements.set(participant.identity, el);
        void el.play().catch(() => {});
        this.emitParticipants();
      },
    );

    room.on(RoomEvent.TrackUnsubscribed, (track, _pub, participant) => {
      if (track.kind !== Track.Kind.Audio) return;
      track.detach().forEach((el) => stopAndRemoveAudioElement(el as HTMLAudioElement));
      const existing = this.audioElements.get(participant.identity);
      if (existing) {
        stopAndRemoveAudioElement(existing);
        this.audioElements.delete(participant.identity);
      }
      this.emitParticipants();
    });

    room.on(RoomEvent.ParticipantConnected, () => this.emitParticipants());
    room.on(RoomEvent.ParticipantDisconnected, (participant) => {
      const el = this.audioElements.get(participant.identity);
      if (el) {
        stopAndRemoveAudioElement(el);
        this.audioElements.delete(participant.identity);
      }
      this.speakingIds.delete(participant.identity);
      this.emitSpeaking();
      this.emitParticipants();
    });
    room.on(RoomEvent.TrackMuted, () => this.emitParticipants());
    room.on(RoomEvent.TrackUnmuted, () => this.emitParticipants());
    room.on(RoomEvent.Disconnected, () => {
      if (this.room === room) {
        void this.cleanupRoom().then(() => {
          this.setState('idle');
        });
      }
    });
  }

  private ensureAudioContainer(): HTMLDivElement {
    if (!this.audioContainer) {
      const div = document.createElement('div');
      div.style.display = 'none';
      div.dataset.voiceAudioContainer = 'true';
      document.body.appendChild(div);
      this.audioContainer = div;
    }
    return this.audioContainer;
  }

  private async cleanupRoom(): Promise<void> {
    const room = this.room;
    this.room = null;
    if (room) {
      room.removeAllListeners();
      await room.disconnect().catch(() => {});
    }
    for (const el of this.audioElements.values()) {
      stopAndRemoveAudioElement(el);
    }
    this.audioElements.clear();
    if (this.audioContainer) {
      this.audioContainer.querySelectorAll('audio').forEach((el) => stopAndRemoveAudioElement(el));
      this.audioContainer.remove();
      this.audioContainer = null;
    }
    this.speakingIds = new Set();
    this.muted = false;
    this.emitSpeaking();
    this.emitParticipants();
  }

  private setState(next: VoiceConnectionState): void {
    this.state = next;
    for (const listener of this.stateListeners) {
      listener(next);
    }
  }

  private setError(message: string | null): void {
    for (const listener of this.errorListeners) {
      listener(message);
    }
  }

  private emitSpeaking(): void {
    for (const listener of this.speakingListeners) {
      listener(this.speakingIds);
    }
  }

  private emitParticipants(): void {
    const room = this.room;
    if (!room) {
      for (const listener of this.participantListeners) listener([]);
      return;
    }

    const list: VoiceParticipantState[] = [];
    const local = room.localParticipant;
    list.push({
      identity: local.identity,
      name: local.name || 'You',
      isSpeaking: this.speakingIds.has(local.identity),
      isMuted: this.muted || !local.isMicrophoneEnabled,
      isLocal: true,
      volume: 1,
    });

    for (const remote of room.remoteParticipants.values()) {
      list.push({
        identity: remote.identity,
        name: remote.name || 'Player',
        isSpeaking: this.speakingIds.has(remote.identity),
        isMuted: !remote.isMicrophoneEnabled,
        isLocal: false,
        volume: this.volumes.get(remote.identity) ?? 1,
      });
    }

    for (const listener of this.participantListeners) {
      listener(list);
    }
  }
}
