import type { UIMessage } from "ai";
import { db } from "@/lib/db";
import type { User } from "@/services/users";

export type ReplyInfo = { model?: string; input_tokens?: number; output_tokens?: number; ms?: number };
export type GenieMessage = UIMessage<ReplyInfo>;

const KEEP = 20;

/** The latest messages, oldest first, always starting with one from the user. */
export async function loadMessages(user: User): Promise<GenieMessage[]> {
  const { rows } = await db.query(
    "select id, role, parts, metadata from messages where user_id = $1 order by seq desc limit $2",
    [user.id, KEEP],
  );
  const messages = rows.reverse().map(({ metadata, ...message }) => ({ ...message, metadata: metadata ?? undefined }));
  return messages.slice(Math.max(0, messages.findIndex((message) => message.role === "user")));
}

export async function saveMessage(user: User, { id, role, parts, metadata }: GenieMessage) {
  await db.query(
    `insert into messages (id, user_id, role, parts, metadata) values ($1, $2, $3, $4, $5)
     on conflict (id) do nothing`,
    [id, user.id, role, JSON.stringify(parts), metadata ? JSON.stringify(metadata) : null],
  );
}

export async function clearMessages(user: User) {
  await db.query("delete from messages where user_id = $1", [user.id]);
}
