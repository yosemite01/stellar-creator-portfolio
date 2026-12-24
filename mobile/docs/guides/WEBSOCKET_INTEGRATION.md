# WebSocket Integration

Real-time building blocks in the mobile app (issues #559, #597, #794). They are library code: no screen currently opens a WebSocket through them (`BountyListScreen` lists real-time updates as future work).

## Modules

| File | What it provides |
|---|---|
| [`src/services/WebSocketService.ts`](../../src/services/WebSocketService.ts) | `WebSocketService`: one connection with automatic reconnect (3 s base interval, up to 10 attempts), heartbeat (30 s), an outgoing queue while disconnected (100 messages), typed `send(type, payload)` / `on(type, handler)`, `onStateChange`, `onError`, `destroy()` |
| [`src/hooks/useWebSocketConnection.ts`](../../src/hooks/useWebSocketConnection.ts) | React bindings for a `WebSocketService`: `useWebSocketConnection(service, { autoConnect, onMessage, onError })`, `useWebSocketSubscription(service, type, handler)`, `useWebSocketSender(service)` |
| [`src/services/WebSocketConnectionManager.ts`](../../src/services/WebSocketConnectionManager.ts) | Pooled connections per room: `getWebSocketConnectionManager()`, `destroyWebSocketConnectionManager()`, `RoomConnectionHelper` |
| [`src/services/ConcurrentWebSocketDataBus.ts`](../../src/services/ConcurrentWebSocketDataBus.ts) | High-volume message bus: ring buffer (512), bounded queue (100) that drops the oldest message under back-pressure, three priority levels, UI commits batched per 16 ms frame (`UICommitBatcher`), backoff 1 s to 30 s |
| [`src/components/WebSocketCanvas.tsx`](../../src/components/WebSocketCanvas.tsx) | Collaborative drawing canvas: `WebSocketCanvas`, `OptimizedCanvas`, `useStrokeHistory`, `useFrameRateMonitor` |
| [`src/services/SignalingClient.ts`](../../src/services/SignalingClient.ts) | WebRTC signaling client and `fetchSignalingConfig()` (ICE servers) |

## Usage

```typescript
import { WebSocketService } from '../services/WebSocketService';
import {
  useWebSocketConnection,
  useWebSocketSubscription,
} from '../hooks/useWebSocketConnection';

const service = new WebSocketService({ url: 'wss://example.com/ws' });

function LiveStatus() {
  const { isConnected, send } = useWebSocketConnection(service);
  useWebSocketSubscription(service, 'bounty:updated', (msg) => {
    console.log(msg.payload);
  });
  return null;
}
```

Messages are `{ type, payload, timestamp, id? }` objects (`WebSocketMessage<T>`).

## Known issue

`WebSocketConnectionManager.ts` imports types from `../types/websocket-interaction`, which does not exist in `src/types/`. Type-checking that module fails until the types are restored or the import is removed.
