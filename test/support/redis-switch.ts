import { once } from 'node:events';
import net, { type AddressInfo, type Socket } from 'node:net';

/** A connection to the real Redis that a test can cut and restore. */
export class RedisSwitch {
  private readonly sockets = new Set<Socket>();
  private server: net.Server;
  private port = 0;

  constructor(private readonly target: URL) {}

  get url(): string {
    return `redis://127.0.0.1:${this.port}${this.target.pathname}`;
  }

  async on(): Promise<void> {
    this.server = net.createServer((client) => {
      const redis = net.connect(Number(this.target.port), this.target.hostname);
      for (const [socket, other] of [
        [client, redis],
        [redis, client],
      ] as const) {
        this.sockets.add(socket);
        socket.pipe(other);
        socket.on('error', () => other.destroy());
        socket.on('close', () => other.destroy());
      }
    });
    this.server.listen(this.port, '127.0.0.1');
    await once(this.server, 'listening');
    this.port = (this.server.address() as AddressInfo).port;
  }

  async off(): Promise<void> {
    const closed = once(this.server, 'close');
    this.server.close();
    for (const socket of this.sockets) socket.destroy();
    this.sockets.clear();
    await closed;
  }
}
