"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/client/api";

interface CommunityMediaImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  /** True when the post/avatar is publicly accessible (`status === "published"` or static asset). */
  isPublic?: boolean;
  /** True inside admin/moderation consoles or `?adminPreview=1` using HttpOnly admin session. */
  adminPreview?: boolean;
  fallbackText?: string;
  loading?: "lazy" | "eager";
  onClick?: () => void;
}

export function CommunityMediaImage({
  src,
  alt,
  className = "h-full w-full object-cover",
  isPublic = false,
  adminPreview = false,
  fallbackText = "暂无图片",
  loading: imgLoading = "eager",
  onClick,
}: CommunityMediaImageProps) {
  const normalizedSrc = (src ?? "").trim();
  const isProtectedCommunityMedia = normalizedSrc.startsWith("/api/community/media/");
  const shouldUseDirectImg = Boolean(
    normalizedSrc && (!isProtectedCommunityMedia || isPublic || adminPreview),
  );

  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [failed, setFailed] = useState<boolean>(false);

  useEffect(() => {
    setFailed(false);
    if (!normalizedSrc || shouldUseDirectImg) {
      setObjectUrl(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    let activeObjectUrl: string | null = null;
    setLoading(true);
    setObjectUrl(null);

    apiFetch(normalizedSrc, { method: "GET" })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`HTTP_${response.status}`);
        }
        return response.blob();
      })
      .then((blob) => {
        if (cancelled) {
          return;
        }
        activeObjectUrl = URL.createObjectURL(blob);
        setObjectUrl(activeObjectUrl);
      })
      .catch(() => {
        if (!cancelled) {
          setFailed(true);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
      if (activeObjectUrl) {
        URL.revokeObjectURL(activeObjectUrl);
      }
    };
  }, [normalizedSrc, shouldUseDirectImg]);

  if (!normalizedSrc || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#eef6ff]/80 px-3 text-center text-xs text-[#8f9bb2] ${className}`}
      >
        <span className="font-medium text-[#667694]">{fallbackText}</span>
      </div>
    );
  }

  if (shouldUseDirectImg) {
    return (
      <img
        src={normalizedSrc}
        alt={alt}
        className={className}
        loading={imgLoading}
        onClick={onClick}
        onError={() => setFailed(true)}
      />
    );
  }

  if (loading || !objectUrl) {
    return <div className={`animate-pulse bg-[#eef6ff]/80 ${className}`} aria-label={alt} />;
  }

  return (
    <img
      src={objectUrl}
      alt={alt}
      className={className}
      loading={imgLoading}
      onClick={onClick}
      onError={() => setFailed(true)}
    />
  );
}
