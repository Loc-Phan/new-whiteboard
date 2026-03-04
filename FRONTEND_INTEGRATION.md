# Frontend Integration Guide

## Tóm tắt

Backend NestJS **ĐÃ ĐÁP ỨNG ĐẦY ĐỦ** các chức năng của frontend whiteboard của bạn. Bạn chỉ cần thay thế `WebrtcProvider` bằng Socket.IO provider.

## So sánh

| Tính năng | WebRTC (Cũ) | NestJS Backend (Mới) | Status |
|-----------|--------------|----------------------|--------|
| Real-time sync | ✅ P2P | ✅ Client-Server | ✅ Hoạt động |
| Y.js CRDT | ✅ | ✅ | ✅ Hoạt động |
| shapesMap | ✅ | ✅ | ✅ Hoạt động |
| Transaction origin | ✅ | ✅ | ✅ Hoạt động |
| Persistence | ❌ Không có | ✅ Redis | ✅ Tốt hơn |
| Room isolation | ✅ | ✅ | ✅ Hoạt động |
| Drawing state preservation | ✅ | ✅ | ✅ Hoạt động |

## Cách tích hợp

### Bước 1: Cài đặt dependencies

```bash
npm install socket.io-client
# yjs đã có rồi
```

### Bước 2: Thay thế WebRTC Provider

Trong component `NewWhiteBoard.tsx`, thay thế phần này:

**CŨ (WebRTC):**
```tsx
import { WebrtcProvider } from "y-webrtc";

useEffect(() => {
  const doc = new Y.Doc();
  const provider = new WebrtcProvider('ut-webinar-whiteboard-room-v3', doc, {
    signaling: ['ws://localhost:4444']
  });
  const ymap = doc.getMap<DrawingShape>('shapesMap');

  ydocRef.current = doc;
  providerRef.current = provider;
  yShapesMapRef.current = ymap;

  // ... rest of code
}, []);
```

**MỚI (Socket.IO + NestJS):**
```tsx
import { io, Socket } from 'socket.io-client';

useEffect(() => {
  const doc = new Y.Doc();
  const ymap = doc.getMap<DrawingShape>('shapesMap');

  // Kết nối tới NestJS backend
  const socket = io('http://localhost:3000/whiteboard', {
    query: { roomId: 'ut-webinar-whiteboard-room-v3' }, // hoặc roomId động
    transports: ['websocket', 'polling'],
    reconnection: true,
  });

  ydocRef.current = doc;
  socketRef.current = socket; // Thay vì providerRef
  yShapesMapRef.current = ymap;

  // Socket.IO event handlers
  socket.on('connect', () => {
    console.log('✅ Connected to whiteboard');
  });

  socket.on('disconnect', () => {
    console.log('❌ Disconnected');
  });

  // Nhận initial sync từ server
  socket.on('sync', (data: Uint8Array) => {
    Y.applyUpdate(doc, data, 'remote');
  });

  // Nhận updates từ clients khác
  socket.on('update', (update: Uint8Array) => {
    Y.applyUpdate(doc, update, 'remote');
  });

  // Gửi local updates lên server
  const updateHandler = (update: Uint8Array, origin: any) => {
    if (origin === 'local-update') {
      socket.emit('update', update);
    }
  };

  doc.on('update', updateHandler);

  // Observer Y.Map - GIỮ NGUYÊN CODE CŨ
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
          const others = arr.filter(s => s.id !== activeShape.id);
          setShapes([...others, activeShape]);
        } else {
          setShapes(arr);
        }
      } else {
        setShapes(arr);
        setHistory(prev => {
          if (prev.length === 0) return [arr];
          const newHistory = [...prev];
          newHistory[newHistory.length - 1] = arr;
          return newHistory;
        });
      }
    }
  });

  return () => {
    socket.disconnect();
    doc.destroy();
  };
}, []);
```

### Bước 3: Cập nhật type cho socketRef

```tsx
// Thay đổi từ:
const providerRef = useRef<WebrtcProvider | null>(null);

// Thành:
const socketRef = useRef<Socket | null>(null);
```

### Bước 4: Sử dụng roomId động (tùy chọn)

Nếu bạn muốn mỗi meeting room có whiteboard riêng:

```tsx
interface NewWhiteBoardProps {
  meetingRoomId: string; // Từ meeting room của bạn
}

const NewWhiteBoard = ({ meetingRoomId }: NewWhiteBoardProps) => {
  useEffect(() => {
    const doc = new Y.Doc();
    const ymap = doc.getMap<DrawingShape>('shapesMap');

    const socket = io('http://localhost:3000/whiteboard', {
      query: { roomId: meetingRoomId }, // Dùng roomId động
      transports: ['websocket', 'polling'],
    });

    // ... rest of code
  }, [meetingRoomId]);
};
```

## Các hàm broadcastShapes và broadcastShape

**GIỮ NGUYÊN** - Không cần thay đổi gì:

```tsx
const broadcastShapes = useCallback((newShapes: DrawingShape[]) => {
  if (yShapesMapRef.current && ydocRef.current) {
    ydocRef.current.transact(() => {
      const ymap = yShapesMapRef.current!;
      const newIds = new Set(newShapes.map(s => s.id));
      for (const key of ymap.keys()) {
        if (!newIds.has(key)) {
          ymap.delete(key);
        }
      }
      for (const shape of newShapes) {
        ymap.set(shape.id, shape);
      }
    }, 'local-update');
  }
}, []);

const broadcastShape = useCallback((shape: DrawingShape) => {
  if (yShapesMapRef.current && ydocRef.current) {
    ydocRef.current.transact(() => {
      yShapesMapRef.current!.set(shape.id, shape);
    }, 'local-update');
  }
}, []);
```

Các hàm này vẫn hoạt động vì:
- Y.js `transact` với origin `'local-update'` sẽ trigger `doc.on('update')` handler
- Handler sẽ emit update lên server qua Socket.IO
- Server broadcast tới các clients khác
- Clients khác nhận được và apply update

## Testing

### 1. Start Backend
```bash
cd /Users/user/projects/project-name
npm run start:dev
```

### 2. Start Frontend
```bash
cd your-frontend-project
npm run dev
```

### 3. Mở nhiều tabs
- Mở 2-3 tabs với cùng meeting room
- Vẽ trên tab 1 → Thấy ngay trên tab 2, 3
- Tất cả shapes sync real-time

### 4. Test Persistence
- Vẽ một số shapes
- Refresh page
- Shapes vẫn còn (load từ Redis)

## Environment Variables

Trong frontend, tạo `.env`:

```env
NEXT_PUBLIC_WHITEBOARD_WS_URL=http://localhost:3000
# hoặc production URL
```

Sử dụng:

```tsx
const socket = io(`${process.env.NEXT_PUBLIC_WHITEBOARD_WS_URL}/whiteboard`, {
  query: { roomId: meetingRoomId },
});
```

## Production Deployment

### Backend
```env
REDIS_HOST=your-redis-host.com
REDIS_PORT=6379
REDIS_PASSWORD=your-password
```

### Frontend
```env
NEXT_PUBLIC_WHITEBOARD_WS_URL=https://your-api.com
```

## Troubleshooting

### Không connect được
1. Check backend đang chạy: `curl http://localhost:3000/health`
2. Check Redis: `redis-cli ping`
3. Xem browser console có lỗi gì

### Shapes không sync
1. Mở browser DevTools → Network → WS
2. Xem có messages `update` không
3. Check console.log trong `socket.on('update')`

### Shapes mất sau khi refresh
1. Check Redis có data: `redis-cli KEYS "room:*"`
2. Check server logs có lỗi save không

## Kết luận

✅ **Backend ĐÃ SẴN SÀNG** - Hỗ trợ đầy đủ tất cả chức năng của frontend
✅ **Chỉ cần thay WebRTC → Socket.IO** - Thay 1 đoạn code duy nhất
✅ **Tất cả logic vẽ giữ nguyên** - Không cần sửa gì khác
✅ **Bonus: Redis persistence** - Shapes không mất khi refresh
✅ **Bonus: Scalable** - Có thể scale horizontal với Redis

## Code Changes Summary

**Xóa:**
```tsx
import { WebrtcProvider } from "y-webrtc";
const providerRef = useRef<WebrtcProvider | null>(null);
const provider = new WebrtcProvider('...', doc, { signaling: [...] });
providerRef.current = provider;
provider.destroy();
```

**Thêm:**
```tsx
import { io, Socket } from 'socket.io-client';
const socketRef = useRef<Socket | null>(null);
const socket = io('http://localhost:3000/whiteboard', { query: { roomId } });
socketRef.current = socket;

socket.on('sync', (data) => Y.applyUpdate(doc, data, 'remote'));
socket.on('update', (update) => Y.applyUpdate(doc, update, 'remote'));
doc.on('update', (update, origin) => {
  if (origin === 'local-update') socket.emit('update', update);
});

socket.disconnect();
```

**Giữ nguyên 100%:**
- Tất cả logic vẽ (handleMouseDown, handleMouseMove, handleMouseUp)
- Tất cả shape rendering
- broadcastShapes, broadcastShape
- ymap.observe logic
- isDrawingRef, isTextDraggingRef preservation logic
