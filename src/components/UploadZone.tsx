"use client";

import { Camera, Loader2, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/useAuth";
import { getAuthToken } from "@/lib/client/api";
import { cropImageToSelection, fileToCircularDataUrl, fileToCompressedDataUrl, saveUploadedImage } from "@/lib/client/uploaded-image";
import { FaceCropSelector, type CropSelection } from "@/components/FaceCropSelector";
import type { ApiResponse, NewDiagnosis } from "@/lib/types";

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]);
const NO_CLEAR_FACE_MESSAGE = "未检测到清晰人脸，请在自然光下重新上传或拍摄正面人像照片。";
const MODEL_UNAVAILABLE_MESSAGE = "模型服务暂时不可用，请稍后重试。";
const DEFAULT_RETAKE_RECOMMENDATIONS = [
  "请上传真人正脸照片，保持脸部正对镜头",
  "避免遮挡、墨镜、口罩",
  "避免强逆光或过暗环境",
  "尽量使用自然光",
  "请勿上传动物、卡通、风景、物体或多人合照",
];

export function UploadZone() {
  const router = useRouter();
  const { currentUser } = useAuth();
  const inputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [noClearFace, setNoClearFace] = useState(false);
  const [recommendations, setRecommendations] = useState<string[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [isCameraStarting, setIsCameraStarting] = useState(false);
  const [cropSelection, setCropSelection] = useState<CropSelection>({ x: 31, y: 22, size: 38 });

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  function stopCamera() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsCameraOpen(false);
    setIsCameraStarting(false);
  }

  function resetSelectedImage() {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }

    setFile(null);
    setPreviewUrl("");
    setCropSelection({ x: 31, y: 22, size: 38 });

    if (inputRef.current) {
      inputRef.current.value = "";
    }
  }

  function selectFile(nextFile?: File) {
    if (isSubmitting) {
      return;
    }

    setError("");
    setNoClearFace(false);

    if (!nextFile) {
      return;
    }

    stopCamera();

    if (!ALLOWED_TYPES.has(nextFile.type)) {
      setError("仅支持 JPG、PNG、HEIC 或 WebP 图片。");
      return;
    }

    if (nextFile.size > MAX_FILE_SIZE) {
      setError("图片不能超过 10MB，请压缩后重试。");
      return;
    }

    setFile(nextFile);
    setCropSelection({ x: 31, y: 22, size: 38 });

    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }

    setPreviewUrl(URL.createObjectURL(nextFile));
  }

  async function startCamera() {
    if (isSubmitting || isCameraStarting) {
      return;
    }

    setError("");
    setNoClearFace(false);

    if (!navigator.mediaDevices?.getUserMedia) {
      setError("当前设备不支持拍照，请改为上传图片。");
      return;
    }

    setIsCameraStarting(true);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user" },
        audio: false,
      });
      streamRef.current = stream;
      setIsCameraOpen(true);

      window.requestAnimationFrame(() => {
        if (videoRef.current && streamRef.current) {
          videoRef.current.srcObject = streamRef.current;
          void videoRef.current.play();
        }
      });
    } catch (err) {
      stopCamera();
      const name = err instanceof DOMException ? err.name : "";
      setError(
        name === "NotAllowedError" || name === "PermissionDeniedError"
          ? "无法访问摄像头，请检查浏览器权限或改为上传照片。"
          : "摄像头打开失败，请改为上传照片。",
      );
    } finally {
      setIsCameraStarting(false);
    }
  }

  async function capturePhoto() {
    const video = videoRef.current;
    if (!video || !streamRef.current) {
      setError("摄像头尚未准备好，请稍后再试。");
      return;
    }

    const width = video.videoWidth;
    const height = video.videoHeight;

    if (!width || !height) {
      setError("摄像头画面尚未加载完成，请稍后再拍摄。");
      return;
    }

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");

    if (!context) {
      setError("拍照失败，请改为上传照片。");
      return;
    }

    context.drawImage(video, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, "image/jpeg", 0.92);
    });

    if (!blob) {
      setError("拍照失败，请改为上传照片。");
      return;
    }

    selectFile(new File([blob], `camera-${Date.now()}.jpg`, { type: "image/jpeg" }));
  }

  async function submitDiagnosis() {
    if (!file) {
      setError("请先上传一张清晰正面照。");
      return;
    }

    setIsSubmitting(true);
    setError("");
    setNoClearFace(false);
    setRecommendations([]);

    try {
      const formData = new FormData();
      const analysisFile = await cropImageToSelection(file, cropSelection);
      formData.append("image", analysisFile);

      if (!currentUser) {
        throw new Error("登录已过期，请重新登录。");
      }

      const idToken = await getAuthToken();

      const response = await fetch("/api/diagnose", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
        body: formData,
      });

      const payload = (await response.json()) as ApiResponse<NewDiagnosis>;
      console.info("[diagnose-debug] API response", {
        status: response.status,
        ok: response.ok,
        keys: Object.keys(payload),
        diagnosisIdPresent: payload.success && Boolean(payload.diagnosisId),
      });

      if (!response.ok || !payload.success) {
        if (!payload.success && payload.error === "NO_CLEAR_FACE") {
          resetSelectedImage();
          setNoClearFace(true);
          setError(NO_CLEAR_FACE_MESSAGE);
          return;
        }
        if (!payload.success && payload.error === "MODEL_UNAVAILABLE") {
          throw new Error(payload.message ?? MODEL_UNAVAILABLE_MESSAGE);
        }
        if (!payload.success && payload.error === "DIAGNOSIS_FAILED") {
          setNoClearFace(true);
          setRecommendations(payload.recommendations ?? []);
          throw new Error(payload.message ?? "暂时无法完成诊断，请按照建议调整后重试。");
        }
        throw new Error(payload.success ? "诊断失败，请稍后重试。" : payload.error);
      }

      if ("blocked" in payload && payload.blocked) {
        resetSelectedImage();
        setNoClearFace(true);
        setRecommendations(payload.recommendations ?? []);
        setError(
          payload.diagnosisStatus === "FAILED"
            ? "暂时无法完成诊断，请按照建议调整后重试。"
            : NO_CLEAR_FACE_MESSAGE,
        );
        return;
      }

      if (!payload.diagnosisId) {
        throw new Error("Diagnosis completed, but no result ID was returned. Please try again.");
      }

      // 暂存（压缩后的）原图，供结果页图生图使用；失败时自动回退为纯文生图。
      const referenceImage = await fileToCircularDataUrl(analysisFile) ?? await fileToCompressedDataUrl(analysisFile);
      if (referenceImage) {
        saveUploadedImage(payload.diagnosisId, referenceImage);
      }

      console.info("[diagnose-debug] Router navigation", {
        routerPushExecuted: true,
        diagnosisIdPresent: true,
      });
      router.push(`/result/${payload.diagnosisId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "诊断失败，请稍后重试。");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div
        className={`glass-card gpu-safe grid min-h-80 gap-6 rounded-[20px] border-2 border-dashed p-6 transition md:grid-cols-[0.9fr_1.1fr] ${
          isDragging ? "border-indigo-500 bg-indigo-50" : "border-[var(--glass-border)]"
        }`}
        onDragEnter={(event) => {
          event.preventDefault();
          if (!isSubmitting) {
            setIsDragging(true);
          }
        }}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setIsDragging(false);
          if (!isSubmitting) {
            selectFile(event.dataTransfer.files[0]);
          }
        }}
      >
        <div className="flex min-h-56 flex-col items-center justify-center glass-card rounded-[20px] px-6 py-6 text-center">
          <input
            ref={inputRef}
            className="sr-only"
            type="file"
            accept="image/png,image/jpeg,image/webp,image/heic,image/heif"
            disabled={isSubmitting}
            onChange={(event) => selectFile(event.target.files?.[0])}
          />
          <Upload className="h-10 w-10 text-[#578af4]" aria-hidden="true" /> {/* Change icon color */}
          <span className="mt-4 text-lg font-semibold text-[#181698]">拖拽或点击上传照片</span> {/* Change text color */}
          <span className="mt-2 max-w-md text-sm leading-6 text-[#667694]"> {/* Change text color */}
            建议使用正面、自然光、无遮挡照片。支持 JPG、PNG、HEIC、WebP，最大 10MB。
          </span>
          <div className="mt-5 grid w-full gap-3 sm:grid-cols-2">
            <button
              type="button"
              className="group inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold transition hover:-translate-y-0.5 bg-[#578af4] text-white disabled:cursor-not-allowed disabled:bg-slate-300"
              onClick={() => inputRef.current?.click()}
              disabled={isSubmitting}
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              上传照片
            </button>
            <button
              type="button"
              className="group inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl glass-card px-5 text-sm font-semibold transition hover:-translate-y-0.5 text-[#181698] disabled:cursor-not-allowed disabled:opacity-60"
              onClick={startCamera}
              disabled={isSubmitting || isCameraStarting}
            >
              {isCameraStarting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Camera className="h-4 w-4" aria-hidden="true" />}
              拍照
            </button>
          </div>
        </div>

        <div className="flex min-h-56 items-center justify-center overflow-hidden glass-card rounded-[20px]">
          {isCameraOpen ? (
            <div className="flex h-full w-full flex-col gap-3 p-3">
              <video ref={videoRef} className="min-h-52 w-full rounded-xl bg-slate-900 object-contain" playsInline muted />
              <div className="grid gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={capturePhoto}
                  disabled={isSubmitting}
                  className="group inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold transition hover:-translate-y-0.5 bg-[#578af4] text-white disabled:bg-slate-300"
                >
                  拍摄
                </button>
                <button
                  type="button"
                  onClick={stopCamera}
                  disabled={isSubmitting}
                  className="group inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl glass-card px-5 text-sm font-semibold transition hover:-translate-y-0.5 text-[#181698] disabled:opacity-60"
                >
                  取消
                </button>
              </div>
            </div>
          ) : previewUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <FaceCropSelector src={previewUrl} value={cropSelection} onChange={setCropSelection} disabled={isSubmitting} />
          ) : (
            <div className="flex flex-col items-center px-6 text-center text-[#667694]"> {/* Change text color */}
              <Camera className="h-10 w-10" aria-hidden="true" />
              <p className="mt-3 text-sm leading-6">照片预览会显示在这里，确认清晰后再开始诊断。</p>
            </div>
          )}
        </div>
      </div>

      {file && (
        <div className="glass-card rounded-[20px] px-4 py-3 text-sm text-[#667694]"> {/* Apply glass-card and text color */}
          已选择：<span className="font-semibold text-[#181698]">{file.name}</span> {/* Change text color */}
        </div>
      )}

      {error && <p className="glass-card rounded-[20px] px-4 py-3 text-sm font-medium text-rose-600 border border-rose-300">{error}</p>} {/* Apply glass-card and red color scheme */}
      {noClearFace && (
        <div className="glass-card rounded-[20px] px-4 py-3 text-sm text-amber-800 border border-amber-300"> {/* Apply glass-card and amber color scheme */}
          <p className="font-semibold">重新拍摄建议</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-[#667694]"> {/* Change text color */}
            {(recommendations.length > 0 ? recommendations : DEFAULT_RETAKE_RECOMMENDATIONS).map((recommendation) => (
              <li key={recommendation}>{recommendation}</li>
            ))}
          </ul>
        </div>
      )}

      <button
        type="button"
        className="group inline-flex w-full items-center justify-center gap-2 rounded-xl px-6 py-3 font-semibold text-white transition hover:-translate-y-0.5 bg-[#578af4] disabled:cursor-not-allowed disabled:bg-slate-300 md:w-auto"
        disabled={isSubmitting}
        onClick={submitDiagnosis}
      >
        {isSubmitting && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />}
        {isSubmitting ? "正在诊断..." : "开始诊断"}
      </button>
    </div>
  );
}
