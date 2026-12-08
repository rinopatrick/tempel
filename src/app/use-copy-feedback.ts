"use client";

import { useState } from "react";

export function useCopyFeedback() {
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);

  async function copy(text: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setCopyFailed(false);
      return true;
    } catch {
      setCopied(false);
      setCopyFailed(true);
      return false;
    }
  }

  function reset() {
    setCopied(false);
    setCopyFailed(false);
  }

  return { copied, copyFailed, copy, reset };
}
