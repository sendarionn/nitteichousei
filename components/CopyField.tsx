"use client";

import { useEffect, useRef, useState } from "react";
import { CheckIcon, CopyIcon } from "./icons.tsx";

export function CopyField({ label, value, note, hideLabel }: { label: string; value: string; note?: string; hideLabel?: boolean }) {
  const [result, setResult] = useState<"copied" | "failed" | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copied = result === "copied";
  return (
    <div className="field">
      <span className={hideLabel ? "visually-hidden" : "label"}>{label}</span>
      <div className="copy">
        <input readOnly value={value} onFocus={(e) => e.currentTarget.select()} aria-label={label} />
        <button
          type="button"
          className="secondary icon-button"
          data-copy={result}
          aria-label={`${label}をコピー`}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              setResult("copied");
            } catch {
              setResult("failed");
            }
            window.clearTimeout(timer.current);
            timer.current = window.setTimeout(() => setResult(null), 1500);
          }}
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
        </button>
        <span className="visually-hidden" role="status">
          {copied ? "コピーしました" : result === "failed" ? "コピーできませんでした" : ""}
        </span>
      </div>
      {note && <p className="hint">{note}</p>}
    </div>
  );
}
