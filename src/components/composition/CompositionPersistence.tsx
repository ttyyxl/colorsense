"use client";
import { useEffect, useRef, useState, type Dispatch } from "react";
import { Save, FolderOpen } from "lucide-react";
import type { EditorState, EditorAction, EditorDocument } from "@/lib/composition/editor";
import type { WardrobeSnapshot } from "@/lib/composition/demo-assets";
import { SnapshotSchema, SavedCompositionSchema, type Snapshot, type SavedComposition } from "@/lib/composition/persistence/contracts";
import { compositionRequest, getSaved, submitSavedComposition, refreshSavedCompositionPublication } from "@/lib/composition/persistence/client";
import { compositionPublicationKey, type CommunitySubmissionResult, type PublicationAttempt } from "@/lib/composition/persistence/community";
import { validatePublicationImage } from "@/lib/composition/persistence/community-upload";
import { snapshotForSave, savedBaseline } from "@/lib/composition/persistence/mapping";
import { GarmentImage } from "./GarmentImage";
import { useCanvasBackground } from "./useCanvasBackground";
import { renderCompositionImages } from "@/lib/composition/persistence/render-image";
import { saveCompositionImages, checkMediaSave } from "@/lib/composition/persistence/media-client";
import type { MediaSaveInput } from "@/lib/composition/persistence/media-contracts";
import { SavedCompositionImages } from "./SavedCompositionImages";
export function SnapshotPreview({ snapshot, wardrobe, file }: {
    snapshot: Snapshot;
    wardrobe: WardrobeSnapshot;
    file?: File | null;
}) {
    const background = useCanvasBackground(file ?? null);
    return <div aria-label="搭配布局预览" className="relative isolate mx-auto w-full max-w-[200px] overflow-hidden rounded-xl" style={{ aspectRatio: '4/5', backgroundColor: snapshot.backgroundColor }}>
    {/* 本地预览不传入图片优化服务。 */}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {background && <img src={background} alt="本地背景预览" className="absolute inset-0 h-full w-full object-cover"/>}
    {snapshot.items.filter(i => i.visible).map(i => <div key={i.itemId} className="absolute" style={{ left: i.x / 1080 * 100 + '%', top: i.y / 1350 * 100 + '%', width: i.width * i.scale / 1080 * 100 + '%', height: i.height * i.scale / 1350 * 100 + '%', transform: `translate(-50%,-50%) rotate(${i.rotation}deg)`, zIndex: i.zIndex }}><GarmentImage compact name={i.name} visual={i.source === "demo" && wardrobe.assets.some(a => a.itemId === i.itemId && a.resourceId === i.resourceId && a.status === "active") && i.resourceId ? wardrobe.visuals[i.resourceId] : undefined}/></div>)}
  </div>;
}
interface Props {
    state: EditorState;
    wardrobe: WardrobeSnapshot;
    dirty: boolean;
    dispatch: Dispatch<EditorAction>;
    onLoad: (record: SavedComposition) => void;
    onNew: () => void;
    onTitle: (title: string) => void;
}
export function CompositionPersistence({ state, wardrobe, dirty, dispatch, onLoad, onNew, onTitle }: Props) {
    const [ready, setReady] = useState(false), [checked, setChecked] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
    const [databaseMessage, setDatabaseMessage] = useState('');
    const [databaseReadable, setDatabaseReadable] = useState(false);
    const [record, setRecord] = useState<SavedComposition | null>(null), [records, setRecords] = useState<SavedComposition[] | null>(null);
    const [name, setName] = useState(''), [busy, setBusy] = useState(false), [saveOpen, setSaveOpen] = useState(false), [listOpen, setListOpen] = useState(false), [omitBackground, setOmitBackground] = useState(false), [exportText, setExportText] = useState('');
    const saveDialog = useRef<HTMLDialogElement>(null), listDialog = useRef<HTMLDialogElement>(null), createKey = useRef<string | null>(null), busyRef = useRef(false);
    const pendingMedia = useRef<{ input: MediaSaveInput; images: { cover: Blob; preview: Blob }; document: EditorDocument } | null>(null);
    const saveController = useRef<AbortController | null>(null);
    const [unconfirmed, setUnconfirmed] = useState(false);
    const publicationDialog = useRef<HTMLDialogElement>(null);
    const publicationAttempt = useRef<{ id: string; revision: number; key: string; upload: PublicationAttempt } | null>(null);
    const [publicationRecord, setPublicationRecord] = useState<SavedComposition | null>(null);
    const [publicationOpen, setPublicationOpen] = useState(false), [caption, setCaption] = useState(''), [confirmed, setConfirmed] = useState(false);
    const [publicationResult, setPublicationResult] = useState<CommunitySubmissionResult | null>(null);
    const [publicationImage, setPublicationImage] = useState<File | null>(null), [imageReady, setImageReady] = useState(false), [imageError, setImageError] = useState('');
    const publicationImageUrl = useCanvasBackground(publicationOpen ? publicationImage : null);
    const canvas = state.document.canvases[state.activeCanvasId];
    let preview: Snapshot | null = null;
    try {
        preview = snapshotForSave(state.document, wardrobe);
    }
    catch { /* 展示明确错误，不能以无效快照请求保存。 */ }
    async function check() { try {
        const data = await compositionRequest<{
            databaseReady: boolean;
            databaseMessage?: string;
            storageConfigured?: boolean;
        }>('/capabilities');
        const usable = data.databaseReady && data.storageConfigured === true;
        setReady(usable); setDatabaseReadable(data.databaseReady);
        setDatabaseMessage(data.storageConfigured === true ? data.databaseMessage ?? '' : '私人图片服务尚未配置就绪，未启用图片保存。');
        return data.databaseReady;
    }
    catch (e) {
        setReady(false); setDatabaseReadable(false);
        setDatabaseMessage('无法核实搭配库状态，请检查登录和服务连接；未启用保存。');
        setError(e instanceof Error ? e.message : '无法检查服务配置');
        return false;
    }
    finally {
        setChecked(true);
    } }
    useEffect(() => { void check(); }, []);
    useEffect(() => { if (saveOpen)
        saveDialog.current?.showModal();
    else
        saveDialog.current?.close(); }, [saveOpen]);
    useEffect(() => { if (listOpen)
        listDialog.current?.showModal();
    else
        listDialog.current?.close(); }, [listOpen]);
    useEffect(() => { if (publicationOpen)
        publicationDialog.current?.showModal();
    else
        publicationDialog.current?.close(); }, [publicationOpen]);
    async function refresh() { setError(''); setRecords(null); if (!await check())
        return; try {
        const data = await compositionRequest<unknown[]>('');
        setRecords(data.map(v => SavedCompositionSchema.parse(v)));
    }
    catch (e) {
        setError(e instanceof Error ? e.message : '读取失败');
    } }
    function openSave() { setError(''); setName(pendingMedia.current?.input.name ?? record?.name ?? '未命名搭配'); setOmitBackground(false); setSaveOpen(true); }
    async function save() {
        if (busyRef.current || !ready || !preview)
            return;
        if (!pendingMedia.current && canvas.backgroundImagePreview && !omitBackground) {
            setError('本地背景尚不能上传，请先确认仅保存布局或取消保存。');
            return;
        }
        busyRef.current = true;
        setBusy(true);
        setError('');
        const document: EditorDocument = structuredClone(state.document), snapshot = SnapshotSchema.parse(preview);
        createKey.current ??= crypto.randomUUID();
        const controller = new AbortController(); saveController.current = controller;
        const timer = setTimeout(() => controller.abort(), 120000);
        try {
            if (!pendingMedia.current) {
                const images = await renderCompositionImages(snapshot, wardrobe, controller.signal);
                pendingMedia.current = { document, images, input: { name: name.trim(), snapshot,
                    operationId: crypto.randomUUID(), clientRequestId: createKey.current,
                    compositionId: record?.compositionId ?? null, revision: record?.revision ?? null } };
            }
            const attempt = pendingMedia.current;
            setUnconfirmed(true);
            const saved = await saveCompositionImages(attempt.input, attempt.images, controller.signal);
            setRecord(saved);
            onTitle(saved.name);
            dispatch({ type: 'persisted', baseline: savedBaseline(attempt.document, saved.compositionId) });
            setNotice(attempt.input.snapshot.backgroundPersistence === 'unavailable' ? '私人布局、纯色封面与预览已保存；本地背景图片未保存。未投稿社区。' : '私人布局、封面与预览已保存，未投稿社区。');
            pendingMedia.current = null; setUnconfirmed(false);
            setSaveOpen(false);
            setRecords(null);
        }
        catch (e) {
            setError(e instanceof Error ? e.message : '保存失败，未标记成功');
        }
        finally {
            clearTimeout(timer); saveController.current = null;
            busyRef.current = false;
            setBusy(false);
        }
    }
    async function recoverMediaSave() {
        const attempt = pendingMedia.current;
        if (!attempt || busyRef.current) return;
        busyRef.current = true; setBusy(true); setError('');
        try {
            const saved = await checkMediaSave({ operationId: attempt.input.operationId, clientRequestId: attempt.input.clientRequestId, compositionId: attempt.input.compositionId });
            if (!saved) { setError('尚未确认提交。可重试同一操作；若发生版本竞争，请核实作品后处理，候选资源暂不删除。'); return; }
            setRecord(saved); onTitle(saved.name);
            dispatch({ type: 'persisted', baseline: savedBaseline(attempt.document, saved.compositionId) });
            pendingMedia.current = null; setUnconfirmed(false); setSaveOpen(false); setRecords(null);
            setNotice('回查确认私人作品及图片已保存，未投稿社区。');
        } catch (e) { setError(e instanceof Error ? e.message : '回查尚未完成'); }
        finally { busyRef.current = false; setBusy(false); }
    }
    async function open(id: string) {
        if (pendingMedia.current) { setError('请先回查本次保存，或核实后结束等待，再打开作品。'); return; }
        if (busyRef.current)
            return;
        if (dirty && !window.confirm('当前作品尚未保存，切换会丢失修改。继续打开？'))
            return;
        busyRef.current = true;
        setBusy(true);
        setError('');
        try {
            const saved = await getSaved(id);
            onLoad(saved);
            setRecord(saved);
            onTitle(saved.name);
            createKey.current = null;
            setListOpen(false);
            setExportText('');
            setNotice(saved.snapshot.backgroundPersistence === 'unavailable' ? '已恢复布局；本地背景未持久化，已使用保存的纯色背景。' : saved.snapshot.media ? '已恢复布局；正在鉴权读取已保存图片。' : '已恢复旧作品布局；该版本尚无封面和预览。');
        }
        catch (e) {
            setError(e instanceof Error ? e.message : '读取失败；原画布已保留。');
        }
        finally {
            busyRef.current = false;
            setBusy(false);
        }
    }
    async function showExport(target: 'B' | 'C') {
        if (!record)
            return;
        setError('');
        try {
            setExportText(JSON.stringify(await compositionRequest('/' + record.compositionId + '/export?target=' + target), null, 2));
        }
        catch (e) {
            setError(e instanceof Error ? e.message : '导出失败');
        }
    }
    function openPublication() {
        if (!record || busyRef.current) return;
        setListOpen(false);
        setPublicationRecord(record);
        setConfirmed(false);
        setImageReady(false);
        // 同一作品版本复用提交键；关闭对话框或网络未知结果不产生新键。
        if (publicationAttempt.current?.id !== record.compositionId || publicationAttempt.current.revision !== record.revision) {
            publicationAttempt.current = { id: record.compositionId, revision: record.revision, key: compositionPublicationKey(record), upload: {} };
            setCaption(''); setPublicationImage(null); setImageError('');
            setPublicationResult(null);
        }
        setPublicationOpen(true);
    }
    async function publish() {
        if (!publicationRecord || !confirmed || !imageReady || dirty || busyRef.current || !publicationAttempt.current) return;
        busyRef.current = true;
        setBusy(true);
        try {
            setPublicationResult(await submitSavedComposition(publicationRecord, {
                compositionVersion: publicationRecord.revision, caption, tags: [], userConfirmed: confirmed,
                idempotencyKey: publicationAttempt.current.key,
            }, publicationImage, publicationAttempt.current.upload));
        } finally {
            busyRef.current = false;
            setBusy(false);
        }
    }
    async function readPublicationStatus() {
        if (!publicationRecord || busyRef.current) return;
        busyRef.current = true; setBusy(true);
        try { setPublicationResult(await refreshSavedCompositionPublication(publicationRecord, publicationResult?.state === 'submitted' ? publicationResult.postId : undefined)); }
        finally { busyRef.current = false; setBusy(false); }
    }
    return <>
    <button type="button" onClick={openSave} disabled={busy} style={{ backgroundColor: 'var(--color-primary)', color: 'white' }} className="inline-flex px-3"><Save className="h-3.5 w-3.5"/>保存搭配</button>
    <button type="button" disabled={busy} onClick={() => { setListOpen(true); void refresh(); }} className="inline-flex px-3"><FolderOpen className="h-3.5 w-3.5"/>我的搭配</button>
    <button type="button" disabled={!record || busy} onClick={openPublication} title={record ? '预览最近保存的作品并确认投稿' : '请先保存私人搭配'} className="inline-flex px-3">投稿社区</button>
    <span className="w-full text-[10px] text-slate-500" role="status">{record ? `最近保存：${new Date(record.updatedAt).toLocaleString()} · 版本${record.revision}` : checked && !ready ? '保存服务尚未就绪，请查看配置检查' : '首次保存由服务端创建作品ID'}{notice && ' · ' + notice}</span>
    {record && <details className="w-full rounded-xl border border-blue-100 bg-white/60 p-3"><summary className="cursor-pointer text-xs">最近保存版本的私人封面与预览</summary><div className="max-w-md"><SavedCompositionImages saved={record}/></div></details>}
    <dialog ref={saveDialog} aria-labelledby="save-composition-title" onCancel={e => { e.preventDefault(); if (!busy)
        setSaveOpen(false); }} className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-3xl bg-[#f7fbff] p-5 text-[var(--color-primary-deep)] shadow-xl backdrop:bg-slate-900/20">
      <h2 id="save-composition-title" className="text-lg font-semibold">{record ? '更新搭配' : '保存搭配'}</h2>
      {saveOpen && preview && <div className="my-4"><SnapshotPreview snapshot={pendingMedia.current?.input.snapshot ?? preview} wardrobe={wardrobe} file={pendingMedia.current || omitBackground ? null : canvas.backgroundImagePreview}/></div>}
      <label className="block text-sm">搭配名称<input autoComplete="off" aria-label="搭配名称" value={name} maxLength={80} disabled={busy || unconfirmed} onChange={e => setName(e.target.value)} className="mt-2 w-full rounded-xl border border-blue-100 bg-white p-3 text-slate-700"/></label>
      <p className="mt-3 text-xs leading-5 text-slate-500">保存私人布局、540×675封面和1080×1350预览，不投稿、不送审、不公开。本轮仅支持演示素材与纯色背景。</p>
      {unconfirmed && <p role="alert" className="mt-3 text-xs text-amber-800">当前有待确认的固定快照。重试不会改用之后的编辑内容；请先回查原操作，候选图片不会自动删除。</p>}
      {unconfirmed && <button type="button" disabled={busy} onClick={() => void recoverMediaSave()} className="mt-2 rounded-xl bg-white px-4 py-2">回查本次保存</button>}
      {unconfirmed && <button type="button" disabled={busy} onClick={() => {
          if (!window.confirm('服务器可能仍在处理，图片暂不删除。请先在“我的搭配”核实原作品。结束等待后不会自动重传，继续？')) return;
          pendingMedia.current = null; setUnconfirmed(false); setSaveOpen(false); createKey.current = null;
          setNotice('已停止重试，请在作品列表核实原操作结果。未删除图片，未标记保存成功。');
      }} className="ml-2 mt-2 rounded-xl bg-white px-4 py-2">核实后结束等待</button>}
      {busy && <button type="button" onClick={() => saveController.current?.abort()} className="mt-2 rounded-xl bg-white px-4 py-2">停止等待并回查</button>}
      {canvas.backgroundImagePreview && <label className="mt-3 flex items-start gap-2 text-xs leading-5"><input type="checkbox" checked={omitBackground} disabled={busy} onChange={e => setOmitBackground(e.target.checked)}/>我确认仅保存布局和纯色背景，本地背景图片不会保存，重新打开后无法恢复。</label>}
      {!ready && <p role="note" className="mt-3 text-xs leading-5 text-amber-800">{databaseMessage || '云端保存尚未启用。请先核实实际REST角色和迁移创建者，由维护者审核并执行D04修订SQL后再启用。本页不自动迁移。'}</p>}
      {!preview && <p role="alert">画布数据无效，无法保存。</p>}
      {error && <p role="alert" className="mt-3 text-xs text-rose-700">{error}</p>}
      <div className="mt-5 flex flex-wrap justify-end gap-2"><button type="button" disabled={busy} onClick={() => setSaveOpen(false)} className="rounded-xl bg-white px-4 py-2">取消</button><button type="button" onClick={() => void check()} disabled={busy} className="rounded-xl bg-white px-4 py-2">检查配置</button><button type="button" disabled={busy || !ready || !name.trim() || !preview || !!canvas.backgroundImagePreview && !omitBackground} onClick={() => void save()} className="rounded-xl bg-blue-500 px-4 py-2 text-white disabled:opacity-40">{busy ? '保存中…' : record ? '更新原搭配' : '确认保存'}</button></div>
    </dialog>
    <dialog ref={listDialog} aria-labelledby="my-compositions-title" onCancel={e => { e.preventDefault(); if (!busy)
        setListOpen(false); }} className="m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-3xl overflow-y-auto rounded-3xl bg-[#f7fbff] p-5 text-[var(--color-primary-deep)] shadow-xl backdrop:bg-slate-900/20">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 id="my-compositions-title" className="text-lg font-semibold">我的搭配</h2><button type="button" disabled={busy} onClick={() => setListOpen(false)} className="rounded-xl bg-white px-4 py-2">关闭</button></div>
      <div className="my-4 flex flex-wrap gap-2 text-xs"><button type="button" disabled={busy} onClick={() => void refresh()} className="rounded-xl bg-white px-4 py-2">刷新列表</button><button type="button" disabled={busy || unconfirmed} onClick={() => { if ((dirty || !record && createKey.current) && !window.confirm('开始新搭配会清空当前未保存内容。若上次保存结果未知，请先刷新列表核实。继续？'))
        return; onNew(); setRecord(null); onTitle('今日搭配'); createKey.current = null; setNotice(''); setListOpen(false); }} className="rounded-xl bg-white px-4 py-2">新建空白搭配</button></div>
      {!ready && <p role="note" className="text-sm leading-6 text-slate-600">{databaseMessage || '云端布局库尚未启用：等待SQL迁移确认和服务端配置。没有使用浏览器存储或Mock作品列表代替数据库。'}</p>}
      {error && <p role="alert" className="my-3 text-xs text-rose-700">{error}</p>}
      {databaseReadable && records && <><p className="mb-3 text-xs text-slate-500">最近100项；列表为布局示意，打开作品可查看私人封面和预览。</p><div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{records.map(saved => <button key={saved.compositionId} type="button" disabled={busy} onClick={() => void open(saved.compositionId)} className="rounded-2xl border border-blue-100 bg-white p-3 text-left"><SnapshotPreview snapshot={SnapshotSchema.parse(saved.snapshot)} wardrobe={wardrobe}/><p className="mt-2 truncate text-sm">{saved.name}</p><p className="mt-1 text-[10px] text-slate-500">{saved.snapshot.items.length}件 · 已保存布局 · v{saved.revision}<br />{new Date(saved.updatedAt).toLocaleString()}<br />{saved.snapshot.media ? '封面和预览已保存' : '旧作品尚无封面'}</p></button>)}</div>{!records.length && <p className="py-8 text-center text-sm text-slate-500">暂无已保存搭配</p>}</>}
      <div className="mt-5 border-t border-blue-100 pt-4 text-xs"><p>AI创作工作台：待B模块联调。社区投稿已接入独立成品图确认流程；C跨用户媒体归属校验仍待修复与验证。私人保存不会创建社区帖子。</p><div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={!record || busy} onClick={() => void showExport('B')} className="rounded-xl bg-white px-3 py-2">查看B联调布局</button><button type="button" disabled={!record || busy} onClick={() => void showExport('C')} className="rounded-xl bg-white px-3 py-2">查看C投稿草案</button></div>{exportText && <textarea aria-label="联调导出快照" readOnly value={exportText} className="mt-3 h-60 w-full rounded-xl border border-blue-100 bg-white p-3 font-mono text-[10px] text-slate-600"/>}</div>
    </dialog>
    <dialog ref={publicationDialog} aria-labelledby="composition-publication-title" onCancel={e => { e.preventDefault(); if (!busy) setPublicationOpen(false); }} className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-3xl bg-[#f7fbff] p-5 text-[var(--color-primary-deep)] shadow-xl backdrop:bg-slate-900/20">
      <h2 id="composition-publication-title" className="text-lg font-semibold">投稿社区 · 独立确认</h2>
      {publicationOpen && publicationRecord && <><p className="my-3 text-sm">{publicationRecord.name} · 已保存版本 {publicationRecord.revision}</p><SnapshotPreview snapshot={publicationRecord.snapshot} wardrobe={wardrobe}/></>}
      <p className="mt-3 text-xs leading-5 text-slate-600">以上是已保存的布局示意。请另选该搭配的成品图，预览并确认后才上传至社区；不会公开D的私人资源或自动上传画布背景。演示单品不作为真实衣橱资产申报。</p>
      <label className="mt-4 block text-sm">选择搭配成品图<input aria-label="选择搭配成品图" type="file" accept="image/jpeg,image/png,image/webp,image/gif" disabled={busy || !!publicationAttempt.current?.upload.sent} onChange={e => {
          const file = e.target.files?.[0] ?? null, message = file ? validatePublicationImage(file) : null;
          setPublicationImage(message ? null : file); setImageReady(false); setConfirmed(false); setImageError(message ?? '');
      }} className="mt-2 block w-full text-xs"/></label>
      {publicationImageUrl && <div className="mt-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={publicationImageUrl} alt="待确认的搭配成品图" onLoad={() => setImageReady(true)} onError={() => { setImageReady(false); setConfirmed(false); setImageError('成品图无法加载，请重新选择有效图片。'); }} className="mx-auto max-h-64 max-w-full rounded-xl object-contain"/>
      </div>}
      {imageError && <p role="alert" className="mt-2 text-xs text-rose-700">{imageError}</p>}
      <p className="mt-2 text-xs text-slate-500">JPG/PNG/WebP/GIF，最大8MiB。C负责媒体存储、审核及公开；跨用户媒体引用校验仍待C修复和联调验证。</p>
      {dirty && <p role="alert" className="mt-3 text-xs text-amber-800">当前画布有未保存修改，请先保存后重新打开投稿预览。</p>}
      <label className="mt-4 block text-sm">投稿正文<textarea aria-label="投稿正文" value={caption} maxLength={5000} disabled={busy} onChange={e => { setCaption(e.target.value); setConfirmed(false); }} className="mt-2 min-h-24 w-full rounded-xl border border-blue-100 bg-white p-3 text-slate-700"/></label>
      <label className="mt-3 flex items-start gap-2 text-xs leading-5"><input type="checkbox" checked={confirmed} disabled={busy || !imageReady} onChange={e => setConfirmed(e.target.checked)}/>我确认所选图片是该搭配的成品图，拥有图片及其内容的发布权，并确认正文、主动授权上传和提交社区审核。私人保存不代表此授权。</label>
      {publicationResult && <p role={publicationResult.state === 'failed' ? 'alert' : 'status'} className="mt-3 text-xs leading-5 text-slate-600">{publicationResult.state === 'submitted' ? `社区投稿：${publicationResult.label} · 帖子ID ${publicationResult.postId}${publicationResult.deduplicated ? ' · 已返回原投稿，未重复创建' : ''}` : publicationResult.message}</p>}
      <div className="mt-5 flex flex-wrap justify-end gap-2"><button type="button" disabled={busy} onClick={() => setPublicationOpen(false)} className="rounded-xl bg-white px-4 py-2">关闭</button><button type="button" disabled={busy} onClick={() => void readPublicationStatus()} className="rounded-xl bg-white px-4 py-2">回查投稿状态</button><button type="button" disabled={busy || dirty || !imageReady || !confirmed || !caption.trim() || publicationResult?.state === 'submitted' || publicationResult?.state === 'failed' && publicationResult.outcomeUnknown} onClick={() => void publish()} className="rounded-xl bg-blue-500 px-4 py-2 text-white disabled:opacity-40">{busy ? '处理中…' : '确认上传并投稿'}</button></div>
    </dialog>
  </>;
}
