"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { patchMyProfile } from "@/lib/client/member-c";

export function SkipOnboardingButton() {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  async function handleSkip() {
    setSubmitting(true);
    setError("");
    try {
      await patchMyProfile({ personaSkipped: true });
      router.push("/community");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "跳过失败，请稍后重试。");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={handleSkip}
        disabled={submitting}
        className="rounded-xl border border-[#81bfe9]/34 bg-white/80 px-4 py-2.5 text-sm font-semibold text-[#181698] shadow-sm transition hover:bg-[#eef6ff] disabled:opacity-60"
      >
        {submitting ? "正在跳转..." : "暂不填写，跳过并逛社区"}
      </button>
      <span className="text-xs text-slate-500">跳过后仍可自由浏览社区与发布作品，随时可在个人中心补充人设。</span>
      {error && <p className="w-full text-xs text-rose-600">{error}</p>}
    </div>
  );
}
