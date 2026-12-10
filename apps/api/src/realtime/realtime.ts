import { Global, Inject, Injectable, Logger, Module } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { OnGatewayConnection, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { APP_CONFIG, AppConfig } from '../config';

/**
 * Live updates over Socket.IO (path /rt). Clients connect with
 * `auth: { token: <accessToken> }` and are joined to `user:<id>`.
 * Apps also poll, so a dropped socket never loses state.
 */
@WebSocketGateway({ path: '/rt', cors: { origin: true } })
export class RealtimeGateway implements OnGatewayConnection {
  @WebSocketServer() server!: Server;
  private readonly log = new Logger('Realtime');

  constructor(
    private readonly jwt: JwtService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  handleConnection(client: Socket) {
    try {
      const token = (client.handshake.auth?.token as string) ?? '';
      const payload = this.jwt.verify<{ sub: string; role: string }>(token, { secret: this.config.jwtSecret });
      client.join(`user:${payload.sub}`);
      if (payload.role === 'ADMIN') client.join('ops');
    } catch {
      this.log.debug('Rejected socket without a valid token');
      client.disconnect(true);
    }
  }
}

@Injectable()
export class RealtimeService {
  constructor(private readonly gateway: RealtimeGateway) {}

  toUser(userId: string, event: string, data: unknown) {
    this.gateway.server?.to(`user:${userId}`).emit(event, data);
  }

  toOps(event: string, data: unknown) {
    this.gateway.server?.to('ops').emit(event, data);
  }
}

@Global()
@Module({ providers: [RealtimeGateway, RealtimeService], exports: [RealtimeService] })
export class RealtimeModule {}
