"use client";

import { useEffect, useState } from "react";
import { createBackgroundPreview } from "@/lib/composition/background";

export function useCanvasBackground(file: File | null): string | null {
  const [preview, setPreview] = useState<{ file: File; url: string } | null>(null);
  useEffect(() => {
    if (!file) { setPreview(null); return; }
    const handle = createBackgroundPreview(file);
    setPreview({ file, url: handle.url });
    return () => handle.dispose();
  }, [file]);
  return preview?.file === file ? preview.url : null;
}
