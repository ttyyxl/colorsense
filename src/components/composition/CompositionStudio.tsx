"use client";

import Link from "next/link";
import { useEffect, useReducer, useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, Info, Loader2, Sparkles, Undo2, Redo2, RotateCcw, Trash2 } from "lucide-react";
import { Navbar } from "@/components/Navbar";
import { demoWardrobeProvider, type WardrobeProvider, type WardrobeSnapshot } from "@/lib/composition/demo-assets";
import { CATEGORY_LABELS } from "@/lib/composition/selection";
import { CollagePreview } from "./CollagePreview";
import { WardrobePicker } from "./WardrobePicker";
import { CompositionPersistence } from "./CompositionPersistence";
import { hydrateComposition } from "@/lib/composition/persistence/mapping";
import type { SavedComposition } from "@/lib/composition/persistence/contracts";
import { LayerStrip } from "./LayerStrip";
import { createEditorState, currentCanvas, editorReducer, isEditorDirty, selectionForCanvas } from "@/lib/composition/editor";
import styles from "./StudioTools.module.css";
import { RotationControls } from "./RotationControls";
import { BackgroundSettings } from "./BackgroundSettings";
import { useUnsavedChanges } from "./useUnsavedChanges";

export function CompositionStudio({ provider = demoWardrobeProvider }: { provider?: WardrobeProvider }) {
  const [wardrobe, setWardrobe] = useState<WardrobeSnapshot | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setWardrobe(null);
    setError(false);
    provider.load(controller.signal).then((snapshot) => {
      if (!controller.signal.aborted) setWardrobe(snapshot);
    }).catch(() => {
      if (!controller.signal.aborted) setError(true);
    });
    return () => controller.abort();
  }, [provider, attempt]);

  return (
    <main className="home-dashboard-shell min-h-screen text-[var(--color-primary-deep)]">
      <Navbar />
      <div className="mx-auto max-w-[1360px] px-4 pb-10 pt-6 sm:px-6 sm:pb-14 sm:pt-8">
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <Link href="/wardrobe" className="inline-flex items-center gap-2 text-[#8290a2] hover:text-[#25395a]"><ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />返回我的衣橱</Link>
          <span className="text-[#9ca6b1]">个人创作空间 <span className="mx-2">/</span> 搭配创作</span>
        </div>
        <header className="mb-5 mt-7 flex flex-wrap items-end justify-between gap-4 sm:mb-6">
          <div>
            <p className="text-[10px] font-semibold tracking-[.24em] text-[#8fa3bb]">THE OUTFIT STUDIO</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-[var(--color-primary-deep)] sm:text-4xl">把喜欢，搭在一起。</h1>
            <p className="mt-3 text-sm leading-6 text-[#8b97a7]">滑动选衣，发现属于你的组合。这里不需要人台，也不需要全身照片。</p>
          </div>
          <p className="inline-flex items-center gap-1.5 text-[11px] text-[#a0aab5]"><Sparkles className="h-3 w-3" aria-hidden="true" /> 双搭配对比与 Moodboard · 后续支持</p>
        </header>
        {wardrobe ? (
          <ReadyStudio key={wardrobe.ownerUserId + ":" + attempt} wardrobe={wardrobe} />
        ) : error ? (
          <section role="alert" className="rounded-3xl bg-white px-6 py-16 text-center shadow-sm">
            <h2 className="font-semibold">暂时无法读取衣橱素材</h2>
            <p className="mt-3 text-sm text-slate-500">可以重试读取，当前页面不会写入或修改你的衣橱。</p>
            <button type="button" onClick={() => setAttempt((value) => value + 1)} className="mt-5 rounded-full bg-[#578af4] px-5 py-2 text-sm text-white">重新读取</button>
          </section>
        ) : (
          <div role="status" className="flex min-h-[420px] items-center justify-center gap-3 rounded-3xl bg-[#edf6ff] text-sm text-slate-500"><Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />正在准备衣橱素材…</div>
        )}
      </div>
    </main>
  );
}

function ReadyStudio({ wardrobe: providerWardrobe }: { wardrobe: WardrobeSnapshot }) {
  const [wardrobe, setEditingWardrobe] = useState(providerWardrobe);
  const [compositionTitle, setCompositionTitle] = useState("今日搭配");
  const [resourceNotice, setResourceNotice] = useState("");
  const [state, dispatch] = useReducer(editorReducer, wardrobe, (data) => createEditorState(data.ownerUserId, data.assets));
  const [rotationPreview, setRotationPreview] = useState<{ itemId: string; rotation: number } | null>(null);
  function loadComposition(record:SavedComposition) {
    const restored=hydrateComposition(record,providerWardrobe);
    setEditingWardrobe(restored.wardrobe);
    const reasons={not_found:"单品不存在或已删除",forbidden:"无权访问",expired:"素材过期",integration_unavailable:"素材接口尚未联调",available:"",network_error:"素材网络访问异常，请重试"};
    setResourceNotice(restored.issues.map(issue=>issue.itemId+"："+reasons[issue.status]).join("；"));
    dispatch({type:"load",document:restored.document,assets:restored.wardrobe.assets});
  }
  const canvas = currentCanvas(state);
  const selection = selectionForCanvas(state);
  const activeItem = canvas.items.find((item) => item.itemId === state.selectedItemId);
  const dirty = isEditorDirty(state);
  useUnsavedChanges(dirty);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (state.pending && !dialog.current?.open) dialog.current?.showModal();
    if (!state.pending && dialog.current?.open) dialog.current.close();
  }, [state.pending]);

  return (
    <>
      {wardrobe.mode === "demo" && (
        <div role="note" className="mb-5 flex items-start gap-2.5 rounded-2xl bg-[#edf3f9] px-4 py-3 text-xs leading-5 text-[#70839c]">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div><strong className="font-medium">当前为演示衣橱，尚未连接真实衣橱数据</strong><span className="ml-1.5">示例素材不代表你的真实资产；心愿单品会标记「未拥有」。</span></div>
        </div>
      )}
      <div className={styles.workspace + " glass-card-strong rounded-[28px] p-3 sm:p-5"}>
        <div className={styles.toolbar + " glass-card mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl p-3"}>
          <div className="min-w-0 max-w-full"><h2 className="break-words text-sm font-semibold">{compositionTitle} · LOOK 01</h2><p role="status" className="mt-1 text-xs text-slate-500">{dirty ? "当前作品尚未保存" : state.saved ? "当前布局已保存，图片请查看最近保存版本" : "从衣橱选一件，开始本次创作"}</p></div>
          <div className="flex max-w-full flex-wrap gap-2 text-xs">
            <button type="button" disabled={!state.past.length} onClick={() => dispatch({ type: "undo" })} className="inline-flex rounded-full bg-slate-100 px-4 py-2 disabled:opacity-30"><Undo2 className="h-3.5 w-3.5" />撤销</button>
            <button type="button" disabled={!state.future.length} onClick={() => dispatch({ type: "redo" })} className="inline-flex rounded-full bg-slate-100 px-4 py-2 disabled:opacity-30"><Redo2 className="h-3.5 w-3.5" />重做</button>
            <button type="button" disabled={!dirty} onClick={() => { if (window.confirm("恢复本次创作初始状态？此操作可以撤销。")) dispatch({ type: "reset" }); }} className="inline-flex rounded-full bg-slate-100 px-4 py-2 disabled:opacity-30"><RotateCcw className="h-3.5 w-3.5" />重置</button>
            <CompositionPersistence state={state} wardrobe={wardrobe} dirty={dirty} dispatch={dispatch} onLoad={loadComposition} onTitle={setCompositionTitle} onNew={()=>{setEditingWardrobe(providerWardrobe);setResourceNotice("");dispatch({type:"load",document:createEditorState(providerWardrobe.ownerUserId,providerWardrobe.assets).document,assets:providerWardrobe.assets});}} />
          </div>
        </div>
        {resourceNotice && <p role="alert" className="mb-3 px-2 text-xs leading-5 text-amber-800">资源不可用，布局已保留：{resourceNotice}</p>}
        {state.notice && <p role="alert" className="mb-3 px-2 text-xs text-amber-700">{state.notice}</p>}
        <div className={styles.layout}>
          <div className="min-w-0">
          <CollagePreview selection={selection} visuals={wardrobe.visuals} canvasId={state.activeCanvasId} canvas={canvas} selectedItemId={state.selectedItemId} dispatch={dispatch} rotationPreview={rotationPreview} />
          <LayerStrip items={canvas.items} wardrobe={wardrobe} selectedItemId={state.selectedItemId} onSelect={(itemId) => dispatch({ type: "focus", itemId })} />
          </div>
          <aside aria-label="当前素材编辑与背景" className={styles.tools + " glass-card rounded-2xl p-3 sm:p-4"}>
            <h2 className={styles.panelHeading + " text-sm font-semibold"}>当前素材编辑</h2>
            <p className="mt-2 text-[11px] text-slate-500">从画布或下方图层卡片选择素材。</p>
            {activeItem && <div className="mt-4 rounded-2xl border border-[#e5edf4] bg-white/60 p-3 text-xs">
              <p className="font-medium">{selection[activeItem.category]?.name} · {CATEGORY_LABELS[activeItem.category]}{activeItem.locked ? " · 已锁定" : ""}</p>
              <p className="mt-3 text-[11px] text-[#6d8199]">位置与等比缩放 · 在画布拖动</p>
              <div className="mt-2 flex items-center justify-between gap-2">
                <button type="button" aria-label="缩小服装" disabled={activeItem.locked || activeItem.scale <= 0.35} onClick={() => dispatch({ type: "transform", itemId: activeItem.itemId, scale: activeItem.scale - 0.1 })} className="h-10 w-10 rounded-xl bg-white text-lg disabled:opacity-30">−</button>
                <span>{Math.round(activeItem.scale * 100)}%</span>
                <button type="button" aria-label="放大服装" disabled={activeItem.locked || activeItem.scale >= 2.25} onClick={() => dispatch({ type: "transform", itemId: activeItem.itemId, scale: activeItem.scale + 0.1 })} className="h-10 w-10 rounded-xl bg-white text-lg disabled:opacity-30">+</button>
              </div>
              <RotationControls key={activeItem.itemId} item={activeItem} dispatch={dispatch} onPreview={setRotationPreview} />
              <p className="mb-2 mt-3 text-[11px] text-[#6d8199]">图层顺序</p>
              <div className="mt-2 grid grid-cols-2 gap-2">{([['top', '置于顶层'], ['bottom', '置于底层'], ['up', '上移一层'], ['down', '下移一层']] as const).map(([direction, label]) => <button type="button" key={direction} disabled={activeItem.locked} onClick={() => dispatch({ type: "layer", itemId: activeItem.itemId, direction })} className="min-h-10 rounded-lg bg-white disabled:opacity-30">{label}</button>)}</div>
              <div className="mt-2 flex justify-between gap-2"><button type="button" onClick={() => dispatch({ type: "lock", itemId: activeItem.itemId })} className="min-h-10">{activeItem.locked ? "解锁素材" : "锁定素材"}</button><button type="button" disabled={activeItem.locked} onClick={() => dispatch({ type: "remove", itemId: activeItem.itemId })} className="inline-flex min-h-10 items-center gap-1 text-rose-600 disabled:opacity-30"><Trash2 className="h-3.5 w-3.5" />移除素材</button></div>
            </div>}
            {!activeItem && <p className="mt-4 rounded-xl bg-blue-50/70 p-4 text-xs leading-6 text-slate-500">尚未选中素材。点击画布中的服装或左侧下方的图层卡片，开始调整；也可以直接设置画布背景。</p>}
            <BackgroundSettings canvas={canvas} dispatch={dispatch} />
            <p className="mt-5 text-[11px] leading-5 text-slate-400">布局与私人封面、预览可保存至云端；本地背景图片暂不持久化。离开前请留意未保存提醒。</p>
          </aside>
        </div>
        <div className="mx-2 mb-1 mt-6 border-t border-[#edf0f3] pt-6 sm:mx-3">
          <WardrobePicker wardrobe={wardrobe} category={state.category} filter={state.filter} selection={selection}
            onCategory={(category) => dispatch({ type: "category", category })}
            onFilter={(filter) => dispatch({ type: "filter", filter })}
            onSelect={(asset) => dispatch({ type: "select", asset })} />
        </div>
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2 px-2 text-[11px] text-[#9aa6b4]">
        <span>切换分类或筛选保留当前搭配；已保存布局可从“我的搭配”打开，本地背景图片暂不能持久化。</span>
        <Link href="/wardrobe" className="inline-flex items-center gap-1 hover:text-[#578af4]">回到衣橱管理单品 <ArrowUpRight className="h-3 w-3" aria-hidden="true" /></Link>
      </div>
      <dialog ref={dialog} aria-labelledby="replace-outfit-title"
        onCancel={(event) => { event.preventDefault(); dispatch({ type: "cancel" }); }}
        className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-3xl bg-white p-6 text-[#32435d] shadow-xl backdrop:bg-slate-900/25">
        <h2 id="replace-outfit-title" className="text-lg font-semibold">调整这套搭配？</h2>
        <p className="mt-3 text-sm leading-6 text-slate-500">{state.pending?.category === "dress" ? "选择连衣裙将替换已选的上装和下装，外套与其他配件会保留。" : "选择这件单品将替换已选连衣裙，其他配件会保留。"}</p>
        <div className="mt-6 flex justify-end gap-3">
          <button type="button" onClick={() => dispatch({ type: "cancel" })} className="rounded-full px-4 py-2 text-sm text-slate-500">保留原搭配</button>
          <button type="button" onClick={() => dispatch({ type: "confirm" })} className="rounded-full bg-[var(--color-primary)] px-4 py-2 text-sm text-white">确认替换</button>
        </div>
      </dialog>
    </>
  );
}
