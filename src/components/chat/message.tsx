"use client";

import { getToolName, isToolUIPart } from "ai";
import type { GenieMessage } from "@/genie/history";
import { Button } from "../ui";
import { MenuCard, type MenuEntry } from "./menu-card";
import { OrderTracker } from "./order-tracker";
import { Ticket, Warnings } from "./ticket";
import { ToolStep } from "./tool-step";
import { rupees, type Order, type Preview, type ToolError } from "./types";

type McpResult = { isError?: boolean; structuredContent?: Record<string, unknown>; content?: { text?: string }[] };

/** `onYes` and `onPick` are passed only for the newest message, so old tickets and menus have no live buttons. */
export function Message({
  message,
  newest,
  working,
  onYes,
  onPick,
}: {
  message: GenieMessage;
  newest: boolean;
  working: boolean; // Genie is still writing this reply
  onYes?: () => void;
  onPick?: (dish: string) => void;
}) {
  if (message.role === "user") {
    return (
      <p className="ml-auto w-fit max-w-[85%] rounded-lg bg-leaf px-4 py-2 whitespace-pre-wrap text-white">
        {message.parts.map((part) => (part.type === "text" ? part.text : "")).join("")}
      </p>
    );
  }

  const tools = message.parts.filter(isToolUIPart).map((part) => {
    const output = part.state === "output-available" ? (part.output as McpResult) : undefined;
    const failed: ToolError | undefined = part.state === "output-error" ? { code: "INTERNAL", message: "Something went wrong." } : undefined;
    return {
      id: part.toolCallId,
      name: getToolName(part),
      input: part.input as Record<string, unknown> | undefined,
      result: output?.isError ? undefined : output?.structuredContent,
      error: output?.isError ? readError(output) : failed,
      done: Boolean(output ?? failed),
    };
  });
  const text = message.parts.flatMap((part) => (part.type === "text" ? part.text.replaceAll("**", "") : [])).join("\n").trim();

  // Only the newest ticket of each reply matters: a changed order replaces the earlier one.
  const last = tools.findLast((tool) => ["preview_order", "place_order", "track_order", "cancel_order"].includes(tool.name) && tool.done);
  const preview = last?.name === "preview_order" ? (last.result as Preview | undefined) : undefined;
  const order = last && last.name !== "preview_order" ? (last.result as Order | undefined) : undefined;
  const secondYes = last?.error?.code === "HIGH_VALUE_CONFIRMATION_REQUIRED" ? last.error : undefined;

  // Looking, not ordering: show everything the last search or menu found. Wait until Genie has finished, because it may
  // still pick one. A list that appears and then vanishes looks like a choice that was taken away.
  const looked = tools.findLast((tool) => tool.result)?.result;
  const menu = (last || working ? undefined : looked?.different_dishes) as MenuEntry[] | undefined;

  // Genie picked one dish: keep the others it found, so the user can still choose.
  const found = tools.findLast((tool) => tool.name === "search_restaurants" && tool.result)?.result?.different_dishes as MenuEntry[] | undefined;
  const picked = preview?.items.length === 1 ? preview.items[0].name : undefined;
  const others = picked && onPick ? (found ?? []).filter((dish) => picked !== dish.name && !picked.startsWith(`${dish.name} (`)) : [];

  return (
    <div className="max-w-[95%] space-y-3">
      {tools.length > 0 && (
        <div className="space-y-1">
          {tools.map(({ id, ...tool }) => (
            <ToolStep key={id} {...tool} />
          ))}
        </div>
      )}
      {preview && (
        <div className="max-w-md bg-leaf-tint p-4">
          <Ticket
            title={preview.restaurant?.name ?? ""}
            status={newest && <p className="mb-3 rounded-md bg-turmeric/25 px-3 py-1.5 font-semibold">Not ordered yet. Please check it.</p>}
            items={preview.items}
            total={preview.total}
          >
            <p className="mt-3">Arrives in about {preview.eta_minutes} minutes</p>
            <p className="text-sm text-muted">{preview.address}</p>
            <Warnings>{preview.warnings}</Warnings>
          </Ticket>
        </div>
      )}
      {order && (
        <div className="max-w-md bg-leaf-tint p-4">
          <OrderTracker key={order.order_id + order.status} order={order} />
        </div>
      )}
      {menu && menu.length > 0 && <MenuCard entries={menu} onPick={onPick} />}
      {text && <p className="text-lg whitespace-pre-wrap">{text}</p>}
      {onYes && preview && <Button onClick={onYes}>Place order for {rupees(preview.total)}</Button>}
      {others.length > 0 && (
        <MenuCard title="Or choose another one" entries={others.slice(0, 6)} onPick={(dish) => onPick?.(`${dish} instead`)} />
      )}
      {onYes && secondYes && <Button onClick={onYes}>Yes, order for {rupees(secondYes.total ?? 0)}</Button>}
    </div>
  );
}

function readError(output: McpResult): ToolError {
  try {
    return JSON.parse(output.content?.[0]?.text ?? "").error;
  } catch {
    return { code: "INVALID", message: output.content?.[0]?.text ?? "Something went wrong." };
  }
}
