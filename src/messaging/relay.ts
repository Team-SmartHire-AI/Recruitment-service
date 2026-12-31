import { DashboardMessage } from '../messages/dashboard.messages';
import { connect, type ChannelModel, type ConfirmChannel } from 'amqplib';

export interface Change {
  eventId: string;
  version: number;
  data: { candidateId?: string };
}
export type Publish = (key: string, event: Change) => Promise<void>;

export function relay(url: string, exchange: string, drain: (publish: Publish) => Promise<void>) {
  let connection: ChannelModel | undefined;
  let channel: ConfirmChannel | undefined;
  let stopped = false;
  let retry = 1000;
  let timer: ReturnType<typeof setTimeout>;
  async function publish(key: string, event: Change) {
    if (!channel) {
      const conn = await connect(url, { timeout: 3000 });
      connection = conn;
      conn.on('error', () => {});
      conn.on('close', () => {
        if (connection === conn) {
          connection = undefined;
          channel = undefined;
        }
      });
      const ch = await conn.createConfirmChannel();
      ch.on('error', () => {});
      ch.on('close', () => {
        if (channel === ch) channel = undefined;
      });
      await ch.assertExchange(exchange, 'topic', { durable: true });
      channel = ch;
    }
    const ch = channel;
    let returned = false;
    const onReturn = () => {
      returned = true;
    };
    ch.once('return', onReturn);
    try {
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error(DashboardMessage.BROKER_TIMEOUT)), 5000);
        ch.publish(
          exchange,
          key,
          Buffer.from(JSON.stringify(event)),
          {
            mandatory: true,
            persistent: true,
            messageId: event.eventId,
            contentType: 'application/json',
          },
          (error) => {
            clearTimeout(timeout);
            if (error || returned) reject(new Error(DashboardMessage.NOT_CONFIRMED));
            else resolve();
          },
        );
      });
    } finally {
      ch.off('return', onReturn);
    }
  }
  async function cycle() {
    try {
      await drain(publish);
      retry = 3000;
    } catch {
      console.warn(DashboardMessage.RETRY);
      const conn = connection;
      connection = undefined;
      channel = undefined;
      await conn?.close().catch(() => {});
      retry = Math.min(30000, retry * 2);
    }
    if (!stopped) timer = setTimeout(cycle, retry);
  }
  void cycle();
  return async () => {
    stopped = true;
    clearTimeout(timer);
    await connection?.close().catch(() => {});
  };
}
