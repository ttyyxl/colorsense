"use client";
import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/client/api";
import type { SavedComposition } from "@/lib/composition/persistence/contracts";

export function SavedCompositionImages({ saved }: { saved: SavedComposition }) {
    const [images, setImages] = useState<Partial<Record<"cover" | "preview", string>>>({});
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        const controller = new AbortController(), urls: string[] = [];
        setImages({}); setFailed(false);
        if (saved.snapshot.media) for (const role of ["cover", "preview"] as const) {
            void (async () => {
                try {
                    const response = await apiFetch(`/api/compositions/${saved.compositionId}/media/${role}?revision=${saved.revision}`,
                        { cache: "no-store", signal: controller.signal });
                    if (!response.ok || !response.headers.get("content-type")?.startsWith("image/png")) throw Error();
                    const url = URL.createObjectURL(await response.blob());
                    if (controller.signal.aborted) { URL.revokeObjectURL(url); return; }
                    urls.push(url); setImages(old => ({ ...old, [role]: url }));
                } catch { if (!controller.signal.aborted) setFailed(true); }
            })();
        }
        return () => { controller.abort(); urls.forEach(url => URL.revokeObjectURL(url)); };
    }, [saved.compositionId, saved.revision, saved.snapshot.media]);
    if (!saved.snapshot.media) return <p className="mt-3 text-xs text-slate-500">旧作品尚无封面和预览，布局仍可打开。</p>;
    return <div className="mt-3 grid grid-cols-2 gap-3" aria-label="已保存的私人作品图片">
        {(["cover", "preview"] as const).map(role => <figure key={role}>
            <figcaption className="mb-1 text-xs">{role === "cover" ? "封面" : "完整预览"} · 已保存版本 {saved.revision}</figcaption>
            {images[role] ? /* eslint-disable-next-line @next/next/no-img-element */
                <img src={images[role]} alt={role === "cover" ? "私人搭配封面" : "私人搭配完整预览"} onError={() => { setFailed(true); setImages(old => { const next = { ...old }; delete next[role]; return next; }); }} className="w-full rounded-xl" />
                : <div className="rounded-xl bg-blue-50 p-4 text-xs">{failed ? "图片不可用，原布局已保留" : "正在读取私人图片…"}</div>}
        </figure>)}
        {failed && <p role="alert" className="col-span-2 text-xs text-amber-800">部分图片无法读取或已失效；不会替换图片，原布局仍可编辑。</p>}
    </div>;
}
