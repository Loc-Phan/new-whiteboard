# Debug Guide - Whiteboard Persistence Issue

## Vấn đề
Data sync giữa 2 users OK, nhưng sau khi reload không thấy data cũ.

## Đã thêm logging

Backend giờ sẽ log chi tiết:
- 💾 Loading saved state
- 🆕 Creating new room
- 📤 Sending initial sync
- 📥 Received update
- ✅ Room saved successfully

## Cách debug

### 1. Kiểm tra Backend Logs

Restart server và xem logs:

```bash
npm run start:dev
```

Khi user connect, bạn sẽ thấy:
```
💾 Loading saved state for room xxx: 12345 bytes
📤 Sending initial sync to client_id for room xxx: 12345 bytes
✅ Client client_id connected to room xxx. Total connections: 1
```

Hoặc nếu room mới:
```
🆕 Creating new room xxx (no saved state)
📤 Sending initial sync to client_id for room xxx: 0 bytes
```

### 2. Kiểm tra Redis

```bash
# Xem các room đang có
redis-cli KEYS "room:*"

# Xem size của data
redis-cli GET "room:your-room-id" | wc -c

# Xem TTL
redis-cli TTL "room:your-room-id"
```

### 3. Kiểm tra Frontend

Thêm logging vào frontend để xem có nhận được sync không:

```tsx
socket.on('sync', (data: Uint8Array) => {
  console.log('📥 Frontend received sync:', data.length, 'bytes');
  Y.applyUpdate(doc, data, 'remote');
  
  // Debug: Xem có bao nhiêu shapes
  const ymap = doc.getMap('shapesMap');
  console.log('📊 Total shapes after sync:', ymap.size);
});

socket.on('update', (update: Uint8Array) => {
  console.log('📥 Frontend received update:', update.length, 'bytes');
  Y.applyUpdate(doc, update, 'remote');
});

// Khi gửi update
doc.on('update', (update: Uint8Array, origin: any) => {
  if (origin === 'local-update') {
    console.log('📤 Frontend sending update:', update.length, 'bytes');
    socket.emit('update', update);
  }
});
```

### 4. Test Flow Hoàn Chỉnh

**Bước 1: Vẽ shapes**
- Mở tab 1
- Vẽ vài shapes
- Xem backend log: `📥 Received update from ...`

**Bước 2: Đợi auto-save (30s)**
- Đợi 30 giây
- Xem log: `💾 Auto-saving room ... ✅ Room saved successfully`

**Bước 3: Reload page**
- Reload tab 1
- Xem backend log: `💾 Loading saved state for room ...`
- Xem frontend console: `📥 Frontend received sync: XXX bytes`
- Shapes phải hiện lại!

## Các vấn đề có thể gặp

### A. Frontend không apply sync đúng

**Triệu chứng:**
- Backend log: `📤 Sending initial sync ... 12345 bytes`
- Frontend console: KHÔNG có log `📥 Frontend received sync`

**Nguyên nhân:**
Frontend chưa listen event `'sync'` đúng cách.

**Fix:**
```tsx
// ĐẢM BẢO có dòng này
socket.on('sync', (data: Uint8Array) => {
  console.log('📥 Received sync:', data.length, 'bytes');
  Y.applyUpdate(doc, data, 'remote'); // ← QUAN TRỌNG: phải có 'remote' origin
});
```

### B. Frontend apply sync nhưng không render

**Triệu chứng:**
- Frontend log: `📥 Received sync: 12345 bytes`
- Frontend log: `📊 Total shapes after sync: 5`
- Nhưng canvas vẫn trống

**Nguyên nhân:**
`ymap.observe()` không trigger hoặc `setShapes()` không được gọi.

**Fix:**
```tsx
ymap.observe((_event, transaction) => {
  // ĐẢM BẢO logic này chạy khi nhận sync
  if (transaction.origin !== 'local-update') {
    const arr = Array.from(ymap.values());
    console.log('🔄 Updating shapes from ymap:', arr.length);
    setShapes(arr);
  }
});
```

### C. Data không được save vào Redis

**Triệu chứng:**
- Vẽ shapes
- Đợi 30s
- KHÔNG thấy log `💾 Auto-saving room`

**Nguyên nhân:**
Room bị cleanup hoặc không có connections.

**Fix:**
Đảm bảo có ít nhất 1 user trong room khi auto-save chạy.

### D. Redis data bị xóa

**Triệu chứng:**
- `redis-cli KEYS "room:*"` → empty
- Hoặc TTL hết hạn

**Fix:**
```bash
# Check TTL
redis-cli TTL "room:your-room-id"

# Nếu -2 (expired) hoặc -1 (no expiry)
# Backend auto extend TTL mỗi 30s nếu có users
```

## Frontend Code Đúng

```tsx
useEffect(() => {
  const doc = new Y.Doc();
  const ymap = doc.getMap<DrawingShape>('shapesMap');

  const socket = io('http://localhost:3000/whiteboard', {
    query: { roomId: 'your-room-id' },
    transports: ['websocket', 'polling'],
  });

  ydocRef.current = doc;
  socketRef.current = socket;
  yShapesMapRef.current = ymap;

  // 1. Nhận initial sync (QUAN TRỌNG!)
  socket.on('sync', (data: Uint8Array) => {
    console.log('📥 Received sync:', data.length, 'bytes');
    Y.applyUpdate(doc, data, 'remote'); // ← Phải có 'remote'
  });

  // 2. Nhận realtime updates
  socket.on('update', (update: Uint8Array) => {
    console.log('📥 Received update:', update.length, 'bytes');
    Y.applyUpdate(doc, update, 'remote'); // ← Phải có 'remote'
  });

  // 3. Gửi local updates
  doc.on('update', (update: Uint8Array, origin: any) => {
    if (origin === 'local-update') {
      console.log('📤 Sending update:', update.length, 'bytes');
      socket.emit('update', update);
    }
  });

  // 4. Observe ymap changes
  ymap.observe((_event, transaction) => {
    if (transaction.origin !== 'local-update') {
      const arr = Array.from(ymap.values());
      console.log('🔄 Updating shapes:', arr.length);
      
      // Preserve drawing state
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
      }
    }
  });

  socket.on('connect', () => console.log('✅ Connected'));
  socket.on('disconnect', () => console.log('❌ Disconnected'));

  return () => {
    socket.disconnect();
    doc.destroy();
  };
}, []);
```

## Checklist

- [ ] Backend logs show `💾 Loading saved state` khi reconnect
- [ ] Backend logs show `📤 Sending initial sync` với size > 0
- [ ] Frontend console show `📥 Received sync` với size > 0
- [ ] Frontend console show `📊 Total shapes after sync` > 0
- [ ] Frontend console show `🔄 Updating shapes` được gọi
- [ ] Shapes render trên canvas
- [ ] Redis có data: `redis-cli GET "room:xxx"`
- [ ] Auto-save chạy mỗi 30s: `💾 Auto-saving room`

## Quick Test

```bash
# Terminal 1: Start backend
npm run start:dev

# Terminal 2: Monitor Redis
watch -n 1 'redis-cli KEYS "room:*" | xargs -I {} redis-cli GET {} | wc -c'

# Browser: Mở http://localhost:3000/test-whiteboard.html
# Vẽ shapes → đợi 30s → reload → shapes phải còn!
```

## Nếu vẫn không work

Gửi cho tôi:
1. Backend logs (từ lúc start đến lúc reload)
2. Frontend console logs
3. Output của: `redis-cli GET "room:your-room-id" | wc -c`
