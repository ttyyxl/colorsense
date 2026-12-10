"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Bookmark, FileText, HelpCircle, Images, LayoutDashboard, PenLine, Repeat2, Save, Share2, Sparkles } from "lucide-react";
import { ManualComposer } from "./ManualComposer";
import { AiComposer } from "./AiComposer";
import { PlatformCopyPanel } from "./PlatformCopyPanel";
import { DraftsPanel } from "./DraftsPanel";
import { DistributionDialog } from "./DistributionDialog";
import { XhsPublishDialog } from "./XhsPublishDialog";
import { WorkbenchTour } from "./WorkbenchTour";
import {
  parseCreateQuery,
  SOURCE_LABELS,
  sourceReturnHref,
  type CreateMode,
} from "@/lib/create-workbench";
import type { CreateMaterial } from "@/lib/create-material";
import { draftToMaterial, materialToDraft } from "@/lib/create-material";
import {
  DEFAULT_CREATION_PARAMS,
  normalizeCreationParams,
  type CreationParams,
} from "@/lib/create-parameters";
import { writeCommunityHandoff } from "@/lib/client/community-handoff";
import { deleteDraft, getDraft, listDrafts, saveDraft } from "@/lib/client/creation-drafts";
import { readCachedStyleImageUrl } from "@/components/StyleImageCard";
import type { DraftSaveInput, DraftSummary } from "@/lib/creation-draft-schema";
import type { PlatformCopy } from "@/lib/platform-copy";

function deriveDraftTitle(content: string, mode: CreateMode): string {
  const firstLine = content.trim().split("\n")[0]?.trim() ?? "";
  if (firstLine) return firstLine.slice(0, 40);
  return mode === "ai" ? "AI 形象图卡草稿" : "图文草稿";
}

const HANDOFF_IMAGE_MIME = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const HANDOFF_IMAGE_MAX_BYTES = 8 * 1024 * 1024;

/** 当前素材对应的图片地址（最多 9 张）。 */
function materialImageSources(material: CreateMaterial): { url: string; name: string }[] {
  if (material.kind === "upload") {
    return material.files.filter((file) => file.url).map((file) => ({ url: file.url, name: file.name }));
  }
  if (material.kind === "wardrobe") {
    return material.items.filter((item) => item.imageUrl).map((item) => ({ url: item.imageUrl, name: item.name }));
  }
  if (material.kind === "outfit") {
    return material.record.imageUrl ? [{ url: material.record.imageUrl, name: "历史穿搭" }] : [];
  }
  return [];
}

/** 把当前素材转成可交给社区发布页上传的图片文件；无法获取的会被跳过。 */
async function materialToHandoffFiles(material: CreateMaterial): Promise<File[]> {
  const sources = materialImageSources(material).slice(0, 9);
  const results = await Promise.allSettled(
    sources.map(async (source) => {
      const response = await fetch(source.url);
      if (!response.ok) throw new Error("图片读取失败");
      const blob = await response.blob();
      const mime = (blob.type || response.headers.get("content-type") || "").split(";")[0]?.trim().toLowerCase() ?? "";
      if (!HANDOFF_IMAGE_MIME.has(mime) || blob.size > HANDOFF_IMAGE_MAX_BYTES) throw new Error("图片不可用");
      const ext = mime.split("/")[1] || "jpg";
      const name = /\.[a-z0-9]+$/i.test(source.name) ? source.name : `${source.name}.${ext}`;
      return new File([blob], name, { type: mime });
    }),
  );
  return results
    .filter((result): result is PromiseFulfilledResult<File> => result.status === "fulfilled")
    .map((result) => result.value);
}

/**
 * 创作工作台编排层：解析入口 query、切换模式、保存普通模式输入。
 * 两个模式组件保持挂载（仅隐藏），切换标签不会清空文案、素材或对象 URL。
 */
export function CreationWorkbench() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const query = useMemo(() => parseCreateQuery(searchParams), [searchParams]);

  const [mode, setMode] = useState<CreateMode>(query.mode);
  const [content, setContent] = useState("");
  const [material, setMaterial] = useState<CreateMaterial>({ kind: "none" });
  const [notice, setNotice] = useState("");
  // 当前正在编辑的草稿 id：null 表示尚未落库（保存即新建），非空则后续保存走更新。
  const [currentDraftId, setCurrentDraftId] = useState<string | null>(null);
  // AI 模式选中的诊断，提升到父级以便保存/载入草稿。
  const [selectedDiagnosisId, setSelectedDiagnosisId] = useState<string | null>(query.diagnosisId ?? null);
  const [params, setParams] = useState<CreationParams>(DEFAULT_CREATION_PARAMS);

  const [drafts, setDrafts] = useState<DraftSummary[]>([]);
  const [draftsLoading, setDraftsLoading] = useState(false);
  const [draftsError, setDraftsError] = useState(false);
  const [draftsOpen, setDraftsOpen] = useState(false);
  const [distributionOpen, setDistributionOpen] = useState(false);
  const [xhsDialogOpen, setXhsDialogOpen] = useState(false);
  const [xhsCopy, setXhsCopy] = useState<PlatformCopy | null>(null);
  const [saving, setSaving] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);

  // 一键分发使用的图片：普通模式取当前多选素材，AI 模式取已生成图卡缓存。
  const distributionImageUrls = useMemo(() => {
    if (mode === "ai") {
      const cached = readCachedStyleImageUrl(selectedDiagnosisId);
      return cached ? [cached] : [];
    }
    return materialImageSources(material).map((source) => source.url).slice(0, 9);
  }, [mode, material, selectedDiagnosisId]);

  async function refreshDrafts() {
    setDraftsLoading(true);
    try {
      const list = await listDrafts();
      setDrafts(list);
      setDraftsError(false);
    } catch {
      // 草稿服务不可用（如表未建）时降级为空列表，不让页面抛未捕获异常。
      setDrafts([]);
      setDraftsError(true);
    } finally {
      setDraftsLoading(false);
    }
  }

  // 初次加载 + 切回标签页/窗口时刷新草稿列表（跨标签页编辑能及时看到）。
  useEffect(() => {
    void refreshDrafts();
  }, []);

  useEffect(() => {
    function onVisible() {
      if (document.visibilityState === "visible") void refreshDrafts();
    }
    function onShow() {
      void refreshDrafts();
    }
    window.addEventListener("focus", onShow);
    window.addEventListener("pageshow", onShow);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", onShow);
      window.removeEventListener("pageshow", onShow);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  function handleOpenXhsPublish(copy: PlatformCopy) {
    setXhsCopy(copy);
    setXhsDialogOpen(true);
    setDistributionOpen(false);
  }

  async function handleHandoff(meta: { title: string; tags: string[] }) {
    setNotice("");
    if (!content.trim()) {
      setNotice("请先填写文案，再带到社区发布。");
      return;
    }
    const images = await materialToHandoffFiles(material);
    if (writeCommunityHandoff(content, images, meta)) {
      router.push("/community/publish");
      return;
    }
    setNotice("无法自动带入文案（浏览器存储不可用），请手动复制后到社区发布。");
  }

  async function handleSaveDraft() {
    setSaving(true);
    setNotice("");
    const imageUrl = readCachedStyleImageUrl(selectedDiagnosisId);
    const input: DraftSaveInput = {
      id: currentDraftId ?? undefined,
      title: deriveDraftTitle(content, mode),
      content,
      mode,
      payload: {
        material: materialToDraft(material),
        diagnosisId: selectedDiagnosisId ?? undefined,
        params,
        ...(imageUrl ? { imageUrls: [imageUrl] } : {}),
      },
    };
    try {
      const saved = await saveDraft(input);
      if (saved) {
        setCurrentDraftId(saved.id);
        await refreshDrafts();
        setNotice("草稿已保存，可随时从「我的草稿」继续编辑。");
      } else {
        setNotice("草稿保存失败，请稍后重试。");
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleLoadDraft(id: string) {
    setDraftsOpen(false);
    const draft = await getDraft(id);
    if (!draft) {
      setNotice("草稿读取失败，可能已被删除。");
      await refreshDrafts();
      return;
    }
    setMode(draft.mode);
    setContent(draft.content);
    setMaterial(draftToMaterial(draft.payload.material));
    setSelectedDiagnosisId(draft.payload.diagnosisId ?? null);
    setParams(normalizeCreationParams(draft.payload.params));
    setCurrentDraftId(draft.id);
    setNotice("已载入草稿，可继续编辑。");
  }

  async function handleDeleteDraft(id: string) {
    if (!window.confirm("确定删除这条草稿吗？删除后无法恢复。")) return;
    const ok = await deleteDraft(id);
    if (!ok) {
      setNotice("草稿删除失败，请稍后重试。");
    }
    if (currentDraftId === id) {
      setCurrentDraftId(null);
    }
    await refreshDrafts();
  }

  function handleNewDraft() {
    setDraftsOpen(false);
    setMode("manual");
    setContent("");
    setMaterial({ kind: "none" });
    setSelectedDiagnosisId(null);
    setParams(DEFAULT_CREATION_PARAMS);
    setCurrentDraftId(null);
    setNotice("");
  }

  return (
    <div className="space-y-6">
      <section className="glass-card-strong rounded-[28px] px-5 py-6 sm:px-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#181698]">创作工作台</h1>
            <p className="mt-2 text-sm text-slate-500">
              普通图文与 AI 形象图卡随时切换；未做季型诊断、衣橱为空也可以自由创作。
            </p>
            {query.source !== "direct" && (
              <p className="mt-2 inline-flex items-center gap-2 rounded-full bg-[#eef6ff] px-3 py-1 text-xs font-semibold text-[#181698]">
                {SOURCE_LABELS[query.source]}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setDistributionOpen(true)}
              data-tour-step="distribute"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#81bfe9]/35 bg-[#eef6ff] px-4 py-2 text-sm font-semibold text-[#181698] transition hover:bg-white"
            >
              <Share2 className="h-4 w-4" />一键分发
            </button>
            <button
              type="button"
              onClick={handleSaveDraft}
              disabled={saving}
              data-tour-step="save-draft"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#181698] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#2320b8] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Save className="h-4 w-4" />{saving ? "保存中..." : "保存草稿"}
            </button>
            <button
              type="button"
              onClick={() => setDraftsOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#81bfe9]/30 bg-white px-4 py-2 text-sm font-semibold text-[#181698] transition hover:bg-[#eef6ff]"
            >
              <FileText className="h-4 w-4" />我的草稿（{drafts.length}）
            </button>
            <button
              type="button"
              onClick={() => setTourOpen(true)}
              title="查看使用引导"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#81bfe9]/30 bg-white px-3 py-2 text-sm font-semibold text-[#181698] transition hover:bg-[#eef6ff]"
            >
              <HelpCircle className="h-4 w-4" />帮助
            </button>
            {query.source !== "direct" && (
              <Link href={sourceReturnHref(query)} className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#181698] hover:underline">
                <ArrowLeft className="h-4 w-4" />返回来源
              </Link>
            )}
          </div>
        </div>

        <div className="mt-5 flex gap-2" data-tour-step="mode-tabs">
          <ModeTab active={mode === "manual"} onClick={() => setMode("manual")} icon={<PenLine className="h-4 w-4" />} label="普通图文" />
          <ModeTab active={mode === "ai"} onClick={() => setMode("ai")} icon={<Sparkles className="h-4 w-4" />} label="AI 形象图卡" />
        </div>
      </section>

      {notice && (
        <p className="rounded-2xl bg-amber-50 px-5 py-3 text-sm text-amber-700">{notice}</p>
      )}

      <section className="glass-card-strong rounded-[28px] px-5 py-6 sm:px-8">
        <div className={mode === "manual" ? undefined : "hidden"}>
          <ManualComposer
            material={material}
            onMaterialChange={setMaterial}
            initialItemId={query.itemId}
            initialOutfitId={query.outfitId}
            initialLookIndex={query.lookIndex}
          />
        </div>
        <div className={mode === "ai" ? undefined : "hidden"}>
          <AiComposer
            active={mode === "ai"}
            preferredDiagnosisId={query.diagnosisId}
            selectedId={selectedDiagnosisId}
            onSelectedIdChange={setSelectedDiagnosisId}
            params={params}
            onParamsChange={setParams}
            onSwitchToManual={() => setMode("manual")}
          />
        </div>

        <PlatformCopyPanel
          content={content}
          params={params}
          onContentChange={setContent}
          onHandoff={handleHandoff}
          onOpenXhsPublish={handleOpenXhsPublish}
        />
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        <PendingIntegration icon={<Bookmark className="h-5 w-5" />} title="收藏" description="待收藏模块提供真实数据后接入。" />
        <PendingIntegration icon={<Repeat2 className="h-5 w-5" />} title="复刻" description="待复刻模块定义原作品与权限契约后接入。" />
        <PendingIntegration icon={<LayoutDashboard className="h-5 w-5" />} title="2D 画布" description="待拼接画布模块提供路由与方案契约后接入。" />
      </section>

      <section className="rounded-2xl border border-[#81bfe9]/20 bg-white/50 px-5 py-4 text-xs text-slate-400">
        <p className="flex items-center gap-2"><Images className="h-4 w-4" />AI 生成图片会明确标识；平台文案可直接输入或生成。</p>
      </section>

      <DraftsPanel
        open={draftsOpen}
        loading={draftsLoading}
        error={draftsError}
        drafts={drafts}
        onClose={() => setDraftsOpen(false)}
        onLoad={handleLoadDraft}
        onDelete={handleDeleteDraft}
        onNew={handleNewDraft}
      />

      <DistributionDialog
        open={distributionOpen}
        onClose={() => setDistributionOpen(false)}
        content={content}
        params={params}
        imageUrls={distributionImageUrls}
        mode={mode}
        onOpenXhsPublish={handleOpenXhsPublish}
      />

      <XhsPublishDialog
        open={xhsDialogOpen}
        onClose={() => setXhsDialogOpen(false)}
        copy={xhsCopy}
        imageUrls={distributionImageUrls}
      />

      <WorkbenchTour open={tourOpen} onOpenChange={setTourOpen} />
    </div>
  );
}

function ModeTab({ active, onClick, icon, label }: { active: boolean; onClick: () => void; icon: ReactNode; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${active ? "bg-[#181698] text-white" : "border border-[#81bfe9]/25 bg-white/60 text-slate-600 hover:text-[#181698]"}`}
    >
      {icon}{label}
    </button>
  );
}

function PendingIntegration({ icon, title, description }: { icon: ReactNode; title: string; description: string }) {
  return (
    <div aria-disabled="true" className="cursor-not-allowed rounded-2xl border border-dashed border-[#81bfe9]/30 bg-white/40 p-4 opacity-70">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-2 text-sm font-semibold text-slate-600">{icon}{title}</span>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-400">待接入</span>
      </div>
      <p className="mt-2 text-xs text-slate-400">{description}</p>
    </div>
  );
}
