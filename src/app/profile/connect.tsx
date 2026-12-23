"use client";

import { useState } from "react";
import { Button, FormError } from "@/components/ui";
import { send } from "@/components/use-submit";

export function ConnectAssistant({ origin }: { origin: string }) {
  const [token, setToken] = useState<string>();
  const [error, setError] = useState<string>();
  const [copied, setCopied] = useState(false);
  const command = `claude mcp add --transport http twiggy ${origin}/mcp --header "Authorization: Bearer ${token}"`;

  async function create() {
    const { data, failure } = await send("/api/assistant-token");
    setToken(data?.token);
    setError(failure?.message);
    setCopied(false);
  }

  return (
    <section className="mt-12 border-t border-line pt-8">
      <h2 className="font-display text-2xl font-bold">Order from your own AI assistant</h2>
      <p className="mt-1 text-muted">
        Connect Claude, Cursor or any MCP app to <code className="text-ink">{origin}/mcp</code> with a personal token. A new
        token switches off the old one.
      </p>
      <div className="mt-4 space-y-4">
        <FormError>{error}</FormError>
        {token && (
          <div className="rounded-md bg-leaf-tint p-4">
            <p className="font-semibold">Copy this now. We can&apos;t show the token again.</p>
            <p className="mt-2 text-sm text-muted">Token</p>
            <code className="block text-sm break-all">{token}</code>
            <p className="mt-3 text-sm text-muted">Command for Claude Code</p>
            <code className="block text-sm break-all">{command}</code>
            <Button
              look="quiet"
              className="mt-4 bg-white"
              onClick={() => navigator.clipboard.writeText(command).then(() => setCopied(true))}
            >
              {copied ? "Copied" : "Copy command"}
            </Button>
          </div>
        )}
        <Button look="quiet" onClick={create}>
          {token ? "Create another token" : "Create token"}
        </Button>
      </div>
    </section>
  );
}
