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

/** Records events in memory, for tests. */
export function createRecordingPublisher(): RealtimePublisher & { events: PublishedEvent[] } {
  const events: PublishedEvent[] = [];
  return {
    events,
    publish(event, payload, rooms) {
      events.push({ event, payload, rooms });
    },
  };
}
