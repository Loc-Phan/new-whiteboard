import { Injectable } from '@nestjs/common';
import * as Y from 'yjs';
import { RedisService } from '../redis/redis.service';

interface RoomState {
  doc: Y.Doc;
  connections: Set<string>;
  lastActivity: number;
}

@Injectable()
export class WhiteboardService {
  private rooms: Map<string, RoomState> = new Map();
  private saveInterval: NodeJS.Timeout;

  constructor(private readonly redisService: RedisService) {
    this.startPeriodicSave();
  }

  async getOrCreateRoom(roomId: string): Promise<Y.Doc> {
    let room = this.rooms.get(roomId);

    if (!room) {
      const doc = new Y.Doc();

      const savedState = await this.redisService.loadYDoc(roomId);
      if (savedState) {
        console.log(
          `💾 Loading saved state for room ${roomId}:`,
          savedState.length,
          'bytes',
        );
        Y.applyUpdate(doc, savedState);
      } else {
        console.log(`🆕 Creating new room ${roomId} (no saved state)`);
      }

      room = {
        doc,
        connections: new Set(),
        lastActivity: Date.now(),
      };

      this.rooms.set(roomId, room);

      doc.on('update', () => {
        const currentRoom = this.rooms.get(roomId);
        if (currentRoom) {
          currentRoom.lastActivity = Date.now();
        }
      });
    }

    return room.doc;
  }

  addConnection(roomId: string, clientId: string): void {
    const room = this.rooms.get(roomId);
    if (room) {
      room.connections.add(clientId);
      room.lastActivity = Date.now();
    }
  }

  removeConnection(roomId: string, clientId: string): void {
    const room = this.rooms.get(roomId);
    if (room) {
      room.connections.delete(clientId);
      room.lastActivity = Date.now();

      if (room.connections.size === 0) {
        this.scheduleRoomCleanup(roomId);
      }
    }
  }

  getConnectionCount(roomId: string): number {
    const room = this.rooms.get(roomId);
    return room ? room.connections.size : 0;
  }

  private scheduleRoomCleanup(roomId: string): void {
    setTimeout(() => {
      const room = this.rooms.get(roomId);
      if (room && room.connections.size === 0) {
        this.redisService.saveYDoc(roomId, room.doc).catch((err) => {
          console.error(`Error saving room ${roomId}:`, err);
        });
        room.doc.destroy();
        this.rooms.delete(roomId);
        console.log(`Room ${roomId} cleaned up`);
      }
    }, 60000);
  }

  private startPeriodicSave(): void {
    this.saveInterval = setInterval(() => {
      for (const [roomId, room] of this.rooms.entries()) {
        if (room.connections.size > 0) {
          const stateSize = Y.encodeStateAsUpdate(room.doc).length;
          console.log(
            `💾 Auto-saving room ${roomId}: ${stateSize} bytes, ${room.connections.size} connections`,
          );
          Promise.all([
            this.redisService.saveYDoc(roomId, room.doc),
            this.redisService.extendRoomTTL(roomId),
          ])
            .then(() => {
              console.log(`✅ Room ${roomId} saved successfully`);
            })
            .catch((err) => {
              console.error(`❌ Error saving room ${roomId}:`, err);
            });
        }
      }
    }, 30000);
  }

  async onModuleDestroy(): Promise<void> {
    if (this.saveInterval) {
      clearInterval(this.saveInterval);
    }

    for (const [roomId, room] of this.rooms.entries()) {
      await this.redisService.saveYDoc(roomId, room.doc);
      room.doc.destroy();
    }

    this.rooms.clear();
  }
}
