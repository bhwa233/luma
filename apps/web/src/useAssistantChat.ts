import { assistantPlan } from "@luma/contracts";
import { Chat, useChat } from "@ai-sdk/react";
import type { UIMessageChunk, UIMessage } from "ai";
import { useState } from "react";
import { unfence, stream, type Intent, type Settings } from "./ai-client";

export function requestedEdit(question: string, intent: Intent) {
  if (
    intent.readonly ||
    (intent.mode && intent.mode !== "chat") ||
    /[?？]|不要|不用|是否|有没有|能否|已经|如何|怎么|\b(?:don't|already|how|whether)\b/i.test(
      question,
    )
  )
    return;
  if (
    !intent.selection &&
    /全文改写|重写全文|润色全文|全文润色|纠错|修正错别字|改写.{0,4}笔记|重写.{0,4}笔记|proofread|rewrite the note/i.test(
      question,
    )
  )
    return "replace";
  if (
    intent.selection &&
    /改写|替换|润色|\b(rewrite|replace|polish)\b/i.test(question)
  )
    return "replace";
  if (/(生成|更改|修改|重写).{0,6}标题|\b(rename|retitle)\b/i.test(question))
    return "title";
  if (
    /追加|再加一条|添加到|加到|写入|记到|\bappend\b|\badd .+ to (this|the) note/i.test(
      question,
    )
  )
    return "append";
}
export function readPreview(text: string) {
  try {
    const value = JSON.parse(unfence(text));
    if (
      typeof value?.change === "string" &&
      value.change.trim() &&
      value.change.length <= 18000 &&
      Object.keys(value).length === 1
    )
      return { answer: value.change as string, preview: true };
    if (typeof value?.reply === "string")
      return { answer: value.reply as string, preview: false };
  } catch {
    /* Models without tool support can return a normal reply. */
  }
  return { answer: text, preview: false };
}

type Request = {
  config: Settings;
  prompt: string;
  system: string;
  proposal?: Intent["mode"] | "workspace";
  roundId?: string;
  agent?: import("./ai-client").Context;
};
function content(message?: UIMessage) {
  return message?.role === "assistant"
    ? message.parts.map((p) => (p.type === "text" ? p.text : "")).join("")
    : "";
}

// Normalize compatible tool calls and Workers AI JSON into the same SDK parts.
// IndexedDB remains the source of approved history, including revisions.
export function useAssistantChat() {
  const [chat] = useState(
    () =>
      new Chat({
        transport: {
          async reconnectToStream() {
            return null;
          },
          async sendMessages({ body, abortSignal }) {
            const req = body as Request;
            return new ReadableStream<UIMessageChunk>({
              async start(c) {
                const id = crypto.randomUUID();
                let buffer = "",
                  structured = req.proposal === "workspace";
                c.enqueue({ type: "text-start", id });
                await stream(
                  req.config,
                  req.prompt,
                  req.system,
                  abortSignal ?? new AbortController().signal,
                  (delta) => {
                    if (structured) {
                      buffer += delta;
                      if (!buffer.trim() || /^\s*(?:\{|\x60)/.test(buffer))
                        return;
                      structured = false;
                      delta = buffer;
                    }
                    c.enqueue({ type: "text-delta", id, delta });
                  },
                  req.proposal,
                  req.agent,
                );
                if (structured && /^\{\s*"steps"/.test(unfence(buffer))) {
                  let input;
                  try {
                    input = assistantPlan.parse(JSON.parse(unfence(buffer)));
                  } catch {
                    throw Error("format");
                  }
                  c.enqueue({ type: "text-end", id });
                  c.enqueue({
                    type: "tool-input-available",
                    toolName: "workspace",
                    toolCallId: id,
                    input,
                  });
                  if (
                    input.steps.some(
                      (s) => s.op !== "search" && s.op !== "read",
                    )
                  )
                    c.enqueue({
                      type: "tool-approval-request",
                      toolCallId: id,
                      approvalId: req.roundId ?? id,
                    });
                } else {
                  if (structured && buffer)
                    c.enqueue({ type: "text-delta", id, delta: buffer });
                  c.enqueue({ type: "text-end", id });
                }
                c.close();
              },
            });
          },
        },
      }),
  );
  const session = useChat({ chat });
  async function run(
    question: string,
    request: Request,
    signal: AbortSignal,
    onStop: (partial: string) => void,
  ) {
    signal.throwIfAborted();
    session.setMessages([]);
    session.clearError();
    const stop = () => void chat.stop();
    signal.addEventListener("abort", stop, { once: true });
    try {
      await session.sendMessage({ text: question }, { body: request });
      signal.throwIfAborted();
      if (chat.error) throw chat.error;
      const call = chat.lastMessage?.parts.find(
        (p) => p.type === "tool-workspace",
      );
      const result =
        call && "input" in call
          ? JSON.stringify(call.input)
          : content(chat.lastMessage);
      if (!result.trim()) throw Error("empty");
      return result;
    } finally {
      if (signal.aborted) onStop(content(chat.lastMessage));
      signal.removeEventListener("abort", stop);
      session.setMessages([]);
    }
  }
  return { run, live: content(session.messages.at(-1)) };
}
