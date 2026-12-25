import { isToolUIPart, type UIMessage } from "ai";
import { db } from "@/lib/db";
import type { User } from "@/services/users";

export type ReplyInfo = { model?: string; input_tokens?: number; output_tokens?: number; ms?: number };
export type GenieMessage = UIMessage<ReplyInfo>;

const KEEP = 20;
const KEEP_DETAILS = 2;
const BIG = 4000; // letters, about 1,000 tokens
const FORGOTTEN = { content: [{ type: "text", text: "Too long to keep. Search again if you need it." }] };

/** The latest messages, oldest first, always starting with one from the user. */
export async function loadMessages(user: User): Promise<GenieMessage[]> {
  const { rows } = await db.query(
    "select id, role, parts, metadata from messages where user_id = $1 order by seq desc limit $2",
    [user.id, KEEP],
  );
  const messages = rows.reverse().map(({ metadata, ...message }) => ({ ...message, metadata: metadata ?? undefined }));
  return messages.slice(Math.max(0, messages.findIndex((message) => message.role === "user")));
}

/**
 * What the model needs to read. Only the last two replies keep their tool results (dish ids for "make it two");
 * older ones keep just their words, and a whole menu is never sent twice. The backup models take 8,000 tokens at most,
 * and after "show me the menu" every message was over that.
 */
export function forModel(messages: GenieMessage[]): GenieMessage[] {
  const replies = messages.filter((message) => message.role === "assistant");
  const detailed = new Set(replies.slice(-KEEP_DETAILS));
  return messages
    .map((message) =>
      message.role === "user"
        ? message
        : detailed.has(message)
          ? { ...message, parts: message.parts.map(withoutBigResult) }
          : { ...message, parts: message.parts.filter((part) => part.type === "text") },
    )
    .filter((message) => message.parts.length > 0);
}

function withoutBigResult(part: GenieMessage["parts"][number]): typeof part {
  if (!isToolUIPart(part) || part.state !== "output-available" || JSON.stringify(part.output).length < BIG) return part;
  return { ...part, output: FORGOTTEN };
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
