/**
 * The few Telegram Bot API calls the community bot uses (D249). Long polling, so there is no public web route.
 * Messages are sent as plain text (no parse_mode): nothing a member writes, and nothing the model writes, is
 * read as markup.
 */
export interface TgUser {
  id: number;
  is_bot: boolean;
  first_name: string;
  username?: string;
}

export interface TgMessage {
  message_id: number;
  chat: { id: number; type: "private" | "group" | "supergroup" | "channel"; title?: string };
  from?: TgUser;
  date: number;
  text?: string;
  caption?: string;
  reply_to_message?: TgMessage;
  new_chat_members?: TgUser[];
  entities?: Array<{ type: string; offset: number; length: number; user?: TgUser }>;
}

export interface TgUpdate {
  update_id: number;
  message?: TgMessage;
}

export type Button = { text: string; url: string };

export class Telegram {
  constructor(
    private token: string,
    private fetcher: typeof fetch = fetch,
  ) {}

  private async call<T>(method: string, body: Record<string, unknown>, timeoutMs = 15_000): Promise<T> {
    const res = await this.fetcher(`https://api.telegram.org/bot${this.token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: T; description?: string };
    // The token is in the URL: never include the URL in an error.
    if (!json.ok) throw new Error(`Telegram ${method} failed: ${json.description ?? res.status}`);
    return json.result as T;
  }

  getMe() {
    return this.call<TgUser>("getMe", {});
  }

  getUpdates(offset: number) {
    return this.call<TgUpdate[]>("getUpdates", { offset, timeout: 30, allowed_updates: ["message"] }, 40_000);
  }

  send(chatId: number, text: string, opts: { replyTo?: number; buttons?: Button[][] } = {}) {
    return this.call<TgMessage>("sendMessage", {
      chat_id: chatId,
      text: text.slice(0, 4000),
      disable_web_page_preview: true,
      ...(opts.replyTo ? { reply_parameters: { message_id: opts.replyTo, allow_sending_without_reply: true } } : {}),
      ...(opts.buttons ? { reply_markup: { inline_keyboard: opts.buttons } } : {}),
    });
  }

  typing(chatId: number) {
    return this.call<boolean>("sendChatAction", { chat_id: chatId, action: "typing" }).catch(() => false);
  }

  /** A small thumbs-up on a message, for a thank-you that needs no words. Fails quietly if the group forbids it. */
  react(chatId: number, messageId: number, emoji = "👍") {
    return this.call<boolean>("setMessageReaction", { chat_id: chatId, message_id: messageId, reaction: [{ type: "emoji", emoji }] }).catch(() => false);
  }

  delete(chatId: number, messageId: number) {
    return this.call<boolean>("deleteMessage", { chat_id: chatId, message_id: messageId }).catch(() => false);
  }

  setCommands() {
    return this.call<boolean>("setMyCommands", {
      commands: [
        { command: "ask", description: "Ask a question about GoodBuildIt" },
        { command: "fees", description: "Are free network fees on right now?" },
        { command: "help", description: "What I can help with" },
      ],
    });
  }
}
