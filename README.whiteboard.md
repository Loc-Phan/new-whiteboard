# Whiteboard WebSocket Synchronization

## Backend Architecture

```
NestJS (WebSocket Gateway)
   │
   ├── Y.Doc (in memory)
   │
   └── Redis
        └── room:{roomId} → yjs binary state
```

## Features

- **Real-time synchronization** using Y.js CRDT
- **Redis persistence** with automatic save every 30 seconds
- **Room-based isolation** using roomId
- **Automatic cleanup** when all users leave a room (after 60 seconds)
- **TTL management** - rooms expire after 24 hours of inactivity

## Setup

### 1. Install Redis

```bash
# macOS
brew install redis
brew services start redis

# Or use Docker
docker run -d -p 6379:6379 redis:alpine
```

### 2. Configure Environment

Create a `.env` file:

```env
REDIS_HOST=localhost
REDIS_PORT=6379
REDIS_PASSWORD=
REDIS_DB=0
```

### 3. Start the Server

```bash
npm run start:dev
```

The WebSocket server will be available at `ws://localhost:3000/whiteboard`

## Frontend Integration

### Install Dependencies

```bash
npm install yjs y-websocket socket.io-client
```

### React Hook Example

```tsx
import { useEffect, useRef, useState } from 'react';
import * as Y from 'yjs';
import { io, Socket } from 'socket.io-client';

interface DrawingShape {
  id: string;
  type: 'line' | 'rectangle' | 'circle' | 'text';
  // ... other shape properties
}

export function useWhiteboardSync(roomId: string) {
  const [shapes, setShapes] = useState<DrawingShape[]>([]);
  const ydocRef = useRef<Y.Doc | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const yShapesMapRef = useRef<Y.Map<DrawingShape> | null>(null);
  const isDrawingRef = useRef(false);
  const isTextDraggingRef = useRef(false);
  const shapesRef = useRef<DrawingShape[]>([]);

  useEffect(() => {
    shapesRef.current = shapes;
  }, [shapes]);

  useEffect(() => {
    const doc = new Y.Doc();
    const ymap = doc.getMap<DrawingShape>('shapesMap');

    // Connect to NestJS WebSocket server
    const socket = io('ws://localhost:3000/whiteboard', {
      query: { roomId },
      transports: ['websocket'],
    });

    ydocRef.current = doc;
    socketRef.current = socket;
    yShapesMapRef.current = ymap;

    // Handle initial sync
    socket.on('sync', (data: Uint8Array) => {
      Y.applyUpdate(doc, data);
    });

    // Handle updates from other clients
    socket.on('update', (update: Uint8Array) => {
      Y.applyUpdate(doc, update);
    });

    // Send local updates to server
    const updateHandler = (update: Uint8Array, origin: any) => {
      if (origin !== 'remote') {
        socket.emit('update', update);
      }
    };

    doc.on('update', updateHandler);

    // Observe Y.Map changes
    ymap.observe((_event, transaction) => {
      if (transaction.origin !== 'local-update') {
        const getTs = (id: string) => {
          const match = id.match(/(\d{13})/);
          return match ? parseInt(match[1], 10) : 0;
        };
        const arr = Array.from(ymap.values());
        arr.sort((a, b) => getTs(a.id) - getTs(b.id));

        if (isDrawingRef.current || isTextDraggingRef.current) {
          const currentShapes = shapesRef.current;
          const activeShape = currentShapes[currentShapes.length - 1];
          if (activeShape) {
            const others = arr.filter((s) => s.id !== activeShape.id);
            setShapes([...others, activeShape]);
          } else {
            setShapes(arr);
          }
        } else {
          setShapes(arr);
        }
      }
    });

    socket.on('connect', () => {
      console.log('Connected to whiteboard room:', roomId);
    });

    socket.on('disconnect', () => {
      console.log('Disconnected from whiteboard room');
    });

    return () => {
      socket.disconnect();
      doc.destroy();
    };
  }, [roomId]);

  // Function to add/update shapes
  const updateShape = (shape: DrawingShape) => {
    if (yShapesMapRef.current) {
      yShapesMapRef.current.set(shape.id, shape);
    }
  };

  // Function to delete a shape
  const deleteShape = (shapeId: string) => {
    if (yShapesMapRef.current) {
      yShapesMapRef.current.delete(shapeId);
    }
  };

  // Function to clear all shapes
  const clearAll = () => {
    if (yShapesMapRef.current) {
      yShapesMapRef.current.clear();
    }
  };

  return {
    shapes,
    setShapes,
    updateShape,
    deleteShape,
    clearAll,
    yShapesMap: yShapesMapRef.current,
    isDrawingRef,
    isTextDraggingRef,
    shapesRef,
  };
}
```

### Usage in Component

```tsx
function WhiteboardComponent({ meetingRoomId }: { meetingRoomId: string }) {
  const {
    shapes,
    updateShape,
    deleteShape,
    clearAll,
    isDrawingRef,
    isTextDraggingRef,
  } = useWhiteboardSync(meetingRoomId);

  const handleDrawShape = (shape: DrawingShape) => {
    updateShape(shape);
  };

  return (
    <div>
      {/* Your whiteboard canvas here */}
      <Canvas shapes={shapes} onDraw={handleDrawShape} />
    </div>
  );
}
```

## API Reference

### WebSocket Events

#### Client → Server

- **`update`**: Send Y.js update to sync changes
  ```ts
  socket.emit('update', update: Uint8Array)
  ```

- **`awareness`**: Send awareness information (cursor position, user info)
  ```ts
  socket.emit('awareness', data: ArrayBuffer)
  ```

#### Server → Client

- **`sync`**: Initial state synchronization
  ```ts
  socket.on('sync', (data: Uint8Array) => { ... })
  ```

- **`update`**: Receive updates from other clients
  ```ts
  socket.on('update', (update: Uint8Array) => { ... })
  ```

- **`awareness`**: Receive awareness updates from other clients
  ```ts
  socket.on('awareness', (data: ArrayBuffer) => { ... })
  ```

## Key Differences from WebRTC

| Feature | WebRTC (Old) | WebSocket (New) |
|---------|-------------|-----------------|
| Connection | P2P | Client-Server |
| Signaling | External server | Built-in |
| Persistence | None | Redis |
| Scalability | Limited | Better |
| NAT/Firewall | Issues | No issues |
| Server control | None | Full control |

## Performance Considerations

- Updates are batched automatically by Y.js
- Redis saves occur every 30 seconds for active rooms
- Rooms auto-cleanup 60 seconds after last user leaves
- 24-hour TTL on Redis keys for inactive rooms

## Troubleshooting

### Connection Issues

Check if Redis is running:
```bash
redis-cli ping
# Should return: PONG
```

### Check Active Rooms

```bash
redis-cli KEYS "room:*"
```

### View Room Data

```bash
redis-cli GET "room:your-room-id"
```
