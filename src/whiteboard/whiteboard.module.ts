import { Module } from '@nestjs/common';
import { WhiteboardGateway } from './whiteboard.gateway';
import { WhiteboardService } from './whiteboard.service';
import { RedisService } from '../redis/redis.service';

@Module({
  providers: [WhiteboardGateway, WhiteboardService, RedisService],
  exports: [WhiteboardService],
})
export class WhiteboardModule {}
