import type { Snapshot } from "./contracts";
import type { WardrobeSnapshot } from "../demo-assets";
import { MEDIA_SIZES } from "./media-contracts";

/** Pure logical-coordinate plan, independent of viewport and editing controls. */
export function artworkPlan(snapshot: Snapshot, wardrobe: WardrobeSnapshot) {
    if (wardrobe.mode !== "demo") throw Error("真实衣橱素材尚未接入导出，请等待接口确认。");
    return snapshot.items.filter(item => item.visible).map((item, order) => {
        const asset = wardrobe.assets.find(a => a.itemId === item.itemId), visual = item.resourceId ? wardrobe.visuals[item.resourceId] : undefined;
        if (!asset || asset.status !== "active" || asset.resourceId !== item.resourceId || !visual || !visual.src.startsWith("/mock/d02/"))
            throw Error("有素材缺失或失效，无法导出完整图片。请移除该素材或恢复后再保存。");
        return { ...item, order, visual, drawWidth: item.width * item.scale, drawHeight: item.height * item.scale };
    }).sort((a, b) => a.zIndex - b.zIndex || a.order - b.order);
}
function cancelled(signal?: AbortSignal) { signal?.throwIfAborted(); }
async function waitForAsset<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
    cancelled(signal);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let abort: () => void = () => {};
    try {
        return await Promise.race([promise, new Promise<never>((_, reject) => {
            abort = () => reject(Error("导出已取消，未上传图片。"));
            signal?.addEventListener("abort", abort, { once: true });
            timer = setTimeout(() => reject(Error("图片或字体加载超时，未上传图片。")), 30000);
        })]);
    } finally { clearTimeout(timer); signal?.removeEventListener("abort", abort); }
}
function canvasBlob(canvas: HTMLCanvasElement) {
    return new Promise<Blob>((resolve, reject) => {
        try { canvas.toBlob(blob => blob ? resolve(blob) : reject(Error("PNG导出失败，未上传图片。")), "image/png"); }
        catch { reject(Error("图片跨域或画布导出受限，未上传不完整图片。")); }
    });
}
export async function renderCompositionImages(snapshot: Snapshot, wardrobe: WardrobeSnapshot, signal?: AbortSignal) {
    const plan = artworkPlan(snapshot, wardrobe);
    cancelled(signal);
    // Native Canvas2D avoids DOM controls/CSS capture and keeps fixed logical coordinates.
    if (!document.fonts) throw Error("浏览器不支持字体就绪检查，无法确认完整导出。");
    await waitForAsset(document.fonts.ready, signal);
    await waitForAsset(document.fonts.load("24px sans-serif", "未拥有 拥有状态待确认"), signal);
    if (!document.fonts.check("24px sans-serif", "未拥有 拥有状态待确认")) throw Error("字体加载失败，未上传图片。");
    cancelled(signal);
    const urls: string[] = [];
    try {
        const images = new Map<string, HTMLImageElement>();
        for (const item of plan) {
            cancelled(signal);
            const url = new URL(item.visual.src, location.origin);
            if (url.origin !== location.origin || !url.pathname.startsWith("/mock/d02/")) throw Error("素材跨域访问尚未获准，无法导出。");
            const response = await fetch(url, { signal, cache: "no-store", redirect: "error" });
            if (!response.ok) throw Error("素材加载失败，未上传不完整图片。");
            const objectUrl = URL.createObjectURL(await response.blob()); urls.push(objectUrl);
            const image = new Image(); image.src = objectUrl;
            try { await waitForAsset(image.decode(), signal); } catch { throw Error("素材解码失败或导出已取消，未上传图片。"); }
            if (!image.naturalWidth || !image.naturalHeight) throw Error("素材尺寸无效，未上传图片。");
            images.set(item.itemId, image);
        }
        cancelled(signal);
        const canvas = document.createElement("canvas"); canvas.width = 1080; canvas.height = 1350;
        const ctx = canvas.getContext("2d"); if (!ctx) throw Error("无法创建PNG画布。");
        ctx.fillStyle = snapshot.backgroundColor; ctx.fillRect(0, 0, canvas.width, canvas.height);
        for (const item of plan) {
            const image = images.get(item.itemId)!;
            ctx.save(); ctx.translate(item.x, item.y); ctx.rotate(item.rotation * Math.PI / 180);
            const w = item.drawWidth, h = item.drawHeight, padding = item.visual.transparent ? 0 : 16;
            if (!item.visual.transparent) { ctx.fillStyle = "#edf5fe"; ctx.fillRect(-w / 2, -h / 2, w, h); }
            const ratio = Math.min((w - padding * 2) / image.naturalWidth, (h - padding * 2) / image.naturalHeight);
            if (ratio <= 0) throw Error("素材显示尺寸无效，无法导出。");
            ctx.drawImage(image, -image.naturalWidth * ratio / 2, -image.naturalHeight * ratio / 2, image.naturalWidth * ratio, image.naturalHeight * ratio);
            if (item.ownership !== "owned") {
                const label = item.ownership === "unknown" ? "拥有状态待确认" : "未拥有";
                ctx.font = "24px sans-serif"; const width = ctx.measureText(label).width + 24;
                ctx.fillStyle = "rgba(255,255,255,.95)"; ctx.fillRect(w / 2 - width, h / 2 - 38, width, 38);
                ctx.fillStyle = "#426dab"; ctx.textBaseline = "middle"; ctx.fillText(label, w / 2 - width + 12, h / 2 - 19);
            }
            ctx.restore();
        }
        const coverCanvas = document.createElement("canvas"); Object.assign(coverCanvas, MEDIA_SIZES.cover);
        const coverContext = coverCanvas.getContext("2d"); if (!coverContext) throw Error("无法创建封面画布。");
        coverContext.drawImage(canvas, 0, 0, coverCanvas.width, coverCanvas.height);
        const preview = await canvasBlob(canvas), cover = await canvasBlob(coverCanvas);
        if ([preview, cover].some(blob => blob.size === 0 || blob.size > 8388608)) throw Error("导出图片超过8MiB，请减少素材后重试。");
        cancelled(signal);
        return { cover, preview };
    } finally { urls.forEach(url => URL.revokeObjectURL(url)); }
}
