"use client";

import { useState } from "react";
import { Button, FormError } from "@/components/ui";
import { send } from "@/components/use-submit";

export function ConnectAssistant({ origin }: { origin: string }) {
  const [token, setToken] = useState<string>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function connect() {
    setBusy(true);
    const { data, failure } = await send("/api/assistant-token");
    setBusy(false);
    setToken(data?.token);
    setError(failure?.message);
  }

  return (
    <section className="mt-12 border-t border-line pt-8">
      <h2 className="font-display text-2xl font-bold">Order without opening Twiggy</h2>
      <p className="mt-1">
        Already use Claude or Cursor? Link your Twiggy account once, then ask there: “Order me something spicy under ₹300
        from Twiggy.”
      </p>
      <p className="mt-2 text-muted">
        It follows the diet, allergies and budget you saved above. If you only use the chat on this site, skip this.
      </p>
      <div className="mt-4 space-y-4">
        <FormError>{error}</FormError>
        {token && (
          // A new key starts again with nothing marked as copied.
          <div key={token} className="space-y-5 rounded-md bg-leaf-tint p-4">
            <p>
              <strong>Copy what you need now.</strong> The key is shown only once. Keep it private: anyone who has it can
              order as you.
            </p>
            <Copyable
              label="Claude Code: paste this in your terminal"
              value={`claude mcp add --transport http twiggy ${origin}/mcp --header "Authorization: Bearer ${token}"`}
            />
            <Copyable label="Other apps: server address" value={`${origin}/mcp`} />
            <Copyable label="Other apps: your key (bearer token)" value={token} />
          </div>
        )}
        <Button look="quiet" onClick={connect} disabled={busy}>
          {busy ? "Creating your key…" : token ? "Make a new key" : "Link an app"}
        </Button>
        {token && <p className="text-sm text-muted">Making a new key unlinks the apps that use the old one.</p>}
      </div>
    </section>
  );
}

function Copyable({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <p className="font-semibold">{label}</p>
      <div className="mt-1 flex items-start gap-2">
        <code className="min-w-0 flex-1 rounded-md bg-white p-2 text-sm break-all">{value}</code>
        <Button
          look="quiet"
          aria-label={`Copy: ${label}`}
          className="bg-white px-3 py-1.5"
          onClick={() => navigator.clipboard.writeText(value).then(() => setCopied(true))}
        >
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
    </div>
  );
}
