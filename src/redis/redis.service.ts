import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import Redis from 'ioredis';
import * as Y from 'yjs';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private client: Redis;

  onModuleInit() {
    this.client = new Redis({
      host: process.env.REDIS_HOST || 'localhost',
      port: parseInt(process.env.REDIS_PORT || '6379', 10),
      password: process.env.REDIS_PASSWORD,
      db: parseInt(process.env.REDIS_DB || '0', 10),
    });

    this.client.on('error', (err) => {
      console.error('Redis Client Error:', err);
    });

    this.client.on('connect', () => {
      console.log('Redis connected successfully');
    });
  }

  async onModuleDestroy() {
    await this.client.quit();
  }

  async saveYDoc(roomId: string, doc: Y.Doc): Promise<void> {
    const state = Y.encodeStateAsUpdate(doc);
    const key = `room:${roomId}`;
    await this.client.setex(key, 86400, Buffer.from(state));
  }

  async loadYDoc(roomId: string): Promise<Uint8Array | null> {
    const key = `room:${roomId}`;
    const data = await this.client.getBuffer(key);

    if (!data) {
      return null;
    }

    return new Uint8Array(data);
  }

  async deleteRoom(roomId: string): Promise<void> {
    const key = `room:${roomId}`;
    await this.client.del(key);
  }

  async extendRoomTTL(roomId: string, ttl: number = 86400): Promise<void> {
    const key = `room:${roomId}`;
    await this.client.expire(key, ttl);
  }

  async getRoomExists(roomId: string): Promise<boolean> {
    const key = `room:${roomId}`;
    const exists = await this.client.exists(key);
    return exists === 1;
  }
}
