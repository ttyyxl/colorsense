"use client";

import { useState } from "react";
import { Shirt } from "lucide-react";
import type { GarmentVisual } from "@/lib/composition/demo-assets";

export function GarmentImage({ visual, name, eager = false, compact = false }: {
  visual?: GarmentVisual; name: string; eager?: boolean; compact?: boolean;
}) {
  return <GarmentImageContent key={visual?.src ?? "missing"} visual={visual} name={name} eager={eager} compact={compact} />;
}

function GarmentImageContent({ visual, name, eager, compact }: { visual?: GarmentVisual; name: string; eager: boolean; compact: boolean }) {
  const [failed, setFailed] = useState(false);
  if (!visual || failed) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 rounded-xl bg-[#e6f1fc] px-2 text-center text-[#737b7e]" role="img" aria-label={name + "：素材暂不可用"}>
        <Shirt className={compact ? "h-5 w-5" : "h-8 w-8"} aria-hidden="true" />
        <span className={compact ? "sr-only" : "text-[11px] leading-4"}>素材暂不可用</span>
      </div>
    );
  }
  return (
    <div className={"h-full w-full " + (visual.transparent ? "" : "rounded-xl bg-[#edf5fe] p-2")}>
      {/* 本地演示SVG及未来Provider素材，容错与透明度表现由本组件统一负责。 */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={visual.src} alt={name} loading={eager ? "eager" : "lazy"} decoding="async"
        draggable={false} onError={() => setFailed(true)} className="h-full w-full object-contain" />
    </div>
  );
}
