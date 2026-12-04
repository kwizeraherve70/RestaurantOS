import type { RealtimeEvent } from '@resto/shared';

/**
 * How services emit realtime events. Services depend on this interface only, so they stay
 * testable and unaware of Socket.IO. `rooms` omitted = broadcast to every connected client.
 */
export interface RealtimePublisher {
  publish(event: RealtimeEvent, payload: unknown, rooms?: readonly string[]): void;
}

export interface PublishedEvent {
  event: RealtimeEvent;
  payload: unknown;
  rooms?: readonly string[];
}

/** Drops events. Used by the server until the Socket.IO publisher is wired in. */
export const noopPublisher: RealtimePublisher = {
  publish() {
    // Intentionally empty.
  },
};

export interface RecordingPublisher extends RealtimePublisher {
  events: PublishedEvent[];
  /** Also hand every event to this publisher (e.g. a real Socket.IO server in tests). */
  forwardTo: RealtimePublisher | null;
}

/** Records events in memory, for tests. */
export function createRecordingPublisher(): RecordingPublisher {
  const recorder: RecordingPublisher = {
    events: [],
    forwardTo: null,
    publish(event, payload, rooms) {
      recorder.events.push({ event, payload, rooms });
      recorder.forwardTo?.publish(event, payload, rooms);
    },
  };
  return recorder;
}
