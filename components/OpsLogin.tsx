"use client";

import { useState } from "react";

export function OpsLogin() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const r = await fetch("/api/ops/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (!r.ok) {
        const j = (await r.json().catch(() => null)) as { error?: string } | null;
        throw new Error(j?.error ?? "ログインできませんでした");
      }
      location.reload();
    } catch (e) {
      setError(e instanceof TypeError ? "ログインできませんでした" : (e as Error).message);
      setBusy(false);
    }
  }

  return (
    <form className="ops-login" onSubmit={submit}>
      <h1>運営ダッシュボード</h1>
      <div className="field">
        <label className="label" htmlFor="ops-password">
          パスワード
        </label>
        <input
          id="ops-password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-invalid={error ? true : undefined}
          required
        />
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit" className="primary" disabled={busy || !password}>
        ログイン
      </button>
    </form>
  );
}
