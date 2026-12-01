"use client";

import { useEffect, useRef, useState } from "react";
import { clampCropSelection, type ImageCropSelection } from "@/lib/client/uploaded-image";

export type CropSelection = ImageCropSelection;

interface FaceCropSelectorProps {
  src: string;
  value: CropSelection;
  onChange: (selection: CropSelection) => void;
  disabled?: boolean;
}

interface FaceDetection {
  boundingBox: { x: number; y: number; width: number; height: number };
}

interface FaceDetectorLike {
  new (options?: { fastMode?: boolean; maxDetectedFaces?: number }): {
    detect(image: HTMLImageElement): Promise<FaceDetection[]>;
  };
}

export function FaceCropSelector({ src, value, onChange, disabled = false }: FaceCropSelectorProps) {
  const imageRef = useRef<HTMLImageElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [aspectRatio, setAspectRatio] = useState("4 / 3");
  const interactionRef = useRef<{
    mode: "move" | "resize";
    pointerId: number;
    startX: number;
    startY: number;
    selection: CropSelection;
  } | null>(null);

  useEffect(() => {
    const image = imageRef.current;
    if (!image) return;

    let cancelled = false;
    const detectFace = async () => {
      const detectorConstructor = (window as Window & { FaceDetector?: FaceDetectorLike }).FaceDetector;
      if (!detectorConstructor) return;

      try {
        const detections = await new detectorConstructor({ fastMode: true, maxDetectedFaces: 1 }).detect(image);
        const face = detections[0]?.boundingBox;
        if (!cancelled && face && image.naturalWidth && image.naturalHeight) {
          const sidePixels = Math.min(
            Math.min(image.naturalWidth, image.naturalHeight),
            Math.max(face.width, face.height) * 1.65,
          );
          const size = Math.min(
            82,
            Math.max(24, (sidePixels / image.naturalWidth) * 100),
          );
          const centerX = face.x + face.width / 2;
          const centerY = face.y + face.height / 2;
          onChange(
            clampCropSelection({
              size,
              x: ((centerX - sidePixels / 2) / image.naturalWidth) * 100,
              y: ((centerY - sidePixels / 2) / image.naturalHeight) * 100,
            }, image.naturalWidth, image.naturalHeight),
          );
        }
      } catch {
        // FaceDetector is an optional browser capability. The manual selector remains available.
      }
    };

    if (image.complete) {
      void detectFace();
    } else {
      image.addEventListener("load", detectFace, { once: true });
      return () => {
        cancelled = true;
        image.removeEventListener("load", detectFace);
      };
    }

    return () => {
      cancelled = true;
    };
  }, [src, onChange]);

  function updateSelection(event: React.PointerEvent, mode: "move" | "resize") {
    if (disabled || !containerRef.current) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    interactionRef.current = {
      mode,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      selection: value,
    };
  }

  function handlePointerMove(event: React.PointerEvent) {
    const interaction = interactionRef.current;
    const container = containerRef.current;
    if (!interaction || !container) return;

    const rect = container.getBoundingClientRect();
    const deltaX = ((event.clientX - interaction.startX) / rect.width) * 100;
    const deltaY = ((event.clientY - interaction.startY) / rect.height) * 100;
    // `size` is measured against the image width. Convert vertical movement
    // into the same unit before choosing the dominant drag direction.
    const verticalDeltaAsWidth = deltaY * (rect.height / rect.width);
    const delta = Math.abs(deltaX) >= Math.abs(verticalDeltaAsWidth) ? deltaX : verticalDeltaAsWidth;
    const next = interaction.mode === "resize"
      ? { ...interaction.selection, size: interaction.selection.size + delta }
      : { ...interaction.selection, x: interaction.selection.x + deltaX, y: interaction.selection.y + deltaY };
    const image = imageRef.current;
    onChange(clampCropSelection(next, image?.naturalWidth, image?.naturalHeight));
  }

  function endPointer(event: React.PointerEvent) {
    if (interactionRef.current?.pointerId === event.pointerId) {
      interactionRef.current = null;
    }
  }

  return (
    <div className="w-full space-y-3">
      <div
        ref={containerRef}
        className="relative mx-auto w-full max-w-xl overflow-hidden rounded-2xl bg-slate-100"
        style={{ aspectRatio }}
        onPointerMove={handlePointerMove}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          ref={imageRef}
          src={src}
          alt="待调整的人脸照片"
          className="h-full w-full object-contain"
          onLoad={(event) => {
            const image = event.currentTarget;
            setAspectRatio(`${image.naturalWidth} / ${image.naturalHeight}`);
            onChange(clampCropSelection(value, image.naturalWidth, image.naturalHeight));
          }}
        />
        <div
          className="absolute rounded-full border-2 border-white bg-white/10 shadow-[0_0_0_2px_rgba(79,70,229,0.9),0_8px_24px_rgba(15,23,42,0.25)]"
          style={{ left: `${value.x}%`, top: `${value.y}%`, width: `${value.size}%`, aspectRatio: "1", touchAction: "none" }}
          onPointerDown={(event) => updateSelection(event, "move")}
        >
          <span className="absolute left-1/2 top-2 -translate-x-1/2 rounded-full bg-indigo-600/90 px-2 py-1 text-[10px] font-semibold text-white">
            人脸区域
          </span>
          <button
            type="button"
            aria-label="调整人脸区域大小"
            disabled={disabled}
            className="absolute bottom-1 right-1 h-6 w-6 cursor-nwse-resize rounded-full border-2 border-white bg-indigo-600 shadow"
            onPointerDown={(event) => {
              event.stopPropagation();
              updateSelection(event, "resize");
            }}
          />
        </div>
      </div>
      <p className="text-center text-xs text-slate-500">拖动圈选区域调整位置，拖动右下角调整大小</p>
    </div>
  );
}
