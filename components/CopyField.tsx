"use client";

import { useState } from "react";
import { CheckIcon, CopyIcon } from "./icons.tsx";

export function CopyField({ label, value, note, hideLabel }: { label: string; value: string; note?: string; hideLabel?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="field">
      <span className={hideLabel ? "visually-hidden" : "label"}>{label}</span>
      <div className="copy">
        <input readOnly value={value} onFocus={(e) => e.currentTarget.select()} aria-label={label} />
        <button
          type="button"
          className="secondary icon-button"
          aria-label={`${label}をコピー`}
          onClick={async () => {
            await navigator.clipboard?.writeText(value).catch(() => undefined);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
        </button>
        <span className="visually-hidden" role="status">
          {copied ? "コピーしました" : ""}
        </span>
      </div>
      {note && <p className="hint">{note}</p>}
    </div>
  );
}
