import { Controller, Get } from '@nestjs/common';
import { AppService } from './app.service';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  getHello(): string {
    return this.appService.getHello();
  }

  @Get('health')
  getHealth() {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
      service: 'whiteboard-api',
    };
  }

  @Get('whiteboard/info')
  getWhiteboardInfo() {
    return {
      message: 'Whiteboard WebSocket Gateway',
      websocketUrl: 'ws://localhost:3000/whiteboard',
      usage:
        'Connect using Socket.IO client with query parameter: { roomId: "your-room-id" }',
      testPage: 'http://localhost:3000/test-whiteboard.html',
      events: {
        clientToServer: ['update', 'awareness'],
        serverToClient: ['sync', 'update', 'awareness'],
      },
    };
  }
}
