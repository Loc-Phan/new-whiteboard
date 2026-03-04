import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  ConnectedSocket,
  MessageBody,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import * as Y from 'yjs';
import { WhiteboardService } from './whiteboard.service';

@WebSocketGateway({
  cors: {
    origin: '*',
  },
  namespace: '/whiteboard',
})
export class WhiteboardGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server: Server;

  constructor(private readonly whiteboardService: WhiteboardService) {}

  async handleConnection(client: Socket) {
    const roomId = client.handshake.query.roomId as string;

    if (!roomId) {
      client.disconnect();
      return;
    }

    await client.join(roomId);
    client.data.roomId = roomId;

    const doc = await this.whiteboardService.getOrCreateRoom(roomId);
    this.whiteboardService.addConnection(roomId, client.id);

    const stateUpdate = Y.encodeStateAsUpdate(doc);
    console.log(
      `📤 Sending initial sync to ${client.id} for room ${roomId}:`,
      stateUpdate.length,
      'bytes',
    );

    client.emit('sync', stateUpdate);

    console.log(
      `✅ Client ${client.id} connected to room ${roomId}. Total connections: ${this.whiteboardService.getConnectionCount(roomId)}`,
    );
  }

  handleDisconnect(client: Socket) {
    const roomId = client.data.roomId as string | undefined;

    if (roomId) {
      this.whiteboardService.removeConnection(roomId, client.id);
      console.log(
        `Client ${client.id} disconnected from room ${roomId}. Remaining connections: ${this.whiteboardService.getConnectionCount(roomId)}`,
      );
    }
  }

  @SubscribeMessage('update')
  async handleUpdate(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: ArrayBuffer,
  ) {
    const roomId = client.data.roomId as string | undefined;

    if (!roomId) {
      return;
    }

    const doc = await this.whiteboardService.getOrCreateRoom(roomId);
    const update = new Uint8Array(data);

    console.log(
      `📥 Received update from ${client.id} for room ${roomId}:`,
      update.length,
      'bytes',
    );

    Y.applyUpdate(doc, update);

    void client.to(roomId).emit('update', update);
  }

  @SubscribeMessage('awareness')
  handleAwareness(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: ArrayBuffer,
  ) {
    const roomId = client.data.roomId as string | undefined;

    if (!roomId) {
      return;
    }

    void client.to(roomId).emit('awareness', data);
  }
}
