import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import path from "node:path";
import os from "node:os";

function findChromeExecutable() {
    const candidates = [];
    if (process.env.CHROME_EXECUTABLE_PATH?.trim()) {
        candidates.push(process.env.CHROME_EXECUTABLE_PATH.trim());
    }
    try {
        const localConfigPath = path.join(process.cwd(), ".tools", "chrome-local.json");
        if (existsSync(localConfigPath)) {
            const parsed = JSON.parse(readFileSync(localConfigPath, "utf8"));
            if (typeof parsed?.chromeExecutablePath === "string" && parsed.chromeExecutablePath.trim()) {
                candidates.push(parsed.chromeExecutablePath.trim());
            }
        }
    } catch {
        // Optional local Chrome config may be absent or unreadable.
    }
    if (process.env.LOCALAPPDATA) {
        candidates.push(path.join(process.env.LOCALAPPDATA, "Google", "Chrome", "Application", "chrome.exe"));
    }
    for (const root of [process.env.ProgramFiles, process.env["ProgramFiles(x86)"]]) {
        if (root) {
            candidates.push(path.join(root, "Google", "Chrome", "Application", "chrome.exe"));
        }
    }
    candidates.push("C:/Program Files/Google/Chrome/Application/chrome.exe");
    for (const candidate of candidates) {
        try {
            if (existsSync(candidate)) return candidate;
        } catch {
            // Sandbox may deny probing user-local AppData paths.
        }
    }
    return null;
}

const chrome = findChromeExecutable();
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
test("D04-01 actual browser PNG dimensions, layer pixels, rotation, missing assets, font failure and cancellation (offline fixtures only)",
    { skip: !chrome, timeout: 45000 }, async () => {
    const source = `
import { renderCompositionImages } from './src/lib/composition/persistence/render-image.ts';
window.__d04result = (async () => {
 const liveUrls=new Set(),createUrl=URL.createObjectURL.bind(URL),revokeUrl=URL.revokeObjectURL.bind(URL);
 URL.createObjectURL=(blob)=>{const url=createUrl(blob);liveUrls.add(url);return url;};URL.revokeObjectURL=(url)=>{liveUrls.delete(url);revokeUrl(url);};
 const item = (id, category, zIndex) => ({itemId:id,category,resourceId:id,x:540,y:675,width:200,height:100,scale:1.5,rotation:0,zIndex,visible:true,locked:false,ownership:'owned',slot:category,name:id,source:'demo',sourceOwnerUserId:'offline'});
 const items=[item('red','top',2),item('blue','bottom',1)];
 const snapshot={canvasWidth:1080,canvasHeight:1350,canvasSchemaVersion:1,backgroundColor:'#ffffff',backgroundResourceId:null,backgroundPersistence:'none',canvasConfig:{coordinateSystem:'logical-center',activeCanvasId:'canvas-1'},items,cover:{resourceId:null,mediaType:null,width:1080,height:1350,status:'unavailable'}};
 const wardrobe={mode:'demo',ownerUserId:'offline',assets:items.map(i=>({itemId:i.itemId,ownerUserId:'offline',name:i.name,category:i.category,resourceId:i.resourceId,ownership:'owned',status:'active'})),visuals:{red:{src:'/mock/d02/red.svg',transparent:true},blue:{src:'/mock/d02/blue.svg',transparent:true}}};
 const pair=await renderCompositionImages(snapshot,wardrobe);
 const pixels=async(blob)=>{const image=await createImageBitmap(blob);const c=document.createElement('canvas');c.width=image.width;c.height=image.height;const ctx=c.getContext('2d');ctx.drawImage(image,0,0);const p=(x,y)=>Array.from(ctx.getImageData(x,y,1,1).data);const out={width:c.width,height:c.height,center:p(c.width/2,c.height/2),vertical:p(540,795),horizontal:p(660,675)};image.close();return out;};
 const preview=await pixels(pair.preview),cover=await pixels(pair.cover);
 const rotated=await renderCompositionImages({...snapshot,items:[{...items[0],rotation:90}]},wardrobe);
 let missing=false,cors=false,font=false,cancelled=false;
 try{await renderCompositionImages(snapshot,{...wardrobe,visuals:{...wardrobe.visuals,red:{src:'/mock/d02/missing.svg',transparent:true}}});}catch{missing=true;}
 try{await renderCompositionImages(snapshot,{...wardrobe,visuals:{...wardrobe.visuals,red:{src:'https://forbidden.invalid/image.png',transparent:true}}});}catch{cors=true;}
 const check=document.fonts.check;document.fonts.check=()=>false;
 try{await renderCompositionImages(snapshot,wardrobe);}catch{font=true;}finally{document.fonts.check=check;}
 const ctrl=new AbortController();ctrl.abort();try{await renderCompositionImages(snapshot,wardrobe,ctrl.signal);}catch{cancelled=true;}
 return {preview,cover,rotated:await pixels(rotated.preview),missing,cors,font,cancelled,liveObjectUrls:liveUrls.size};
})();`;
    const bundle = await build({ stdin: { contents: source, resolveDir: process.cwd(), loader: "ts" }, bundle: true, write: false, platform: "browser", format: "iife" });
    const requests = [];
    const server = createServer((req, res) => {
        requests.push(req.url);
        if (req.url === "/") { res.setHeader("Content-Type", "text/html"); res.end("<!doctype html><html><body><script>" + bundle.outputFiles[0].text + "</script></body></html>"); }
        else if (["/mock/d02/red.svg", "/mock/d02/blue.svg"].includes(req.url)) {
            res.setHeader("Content-Type", "image/svg+xml");
            res.end(`<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"><rect width="100" height="50" fill="${req.url.includes("red") ? "red" : "blue"}"/></svg>`);
        } else { res.statusCode = 404; res.end(); }
    });
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const profile = await mkdtemp(path.join(os.tmpdir(), "colorsense-d0401-"));
    const child = spawn(chrome, ["--headless=new", "--disable-gpu", "--disable-background-networking", "--disable-component-update", "--disable-sync", "--no-first-run", "--no-default-browser-check",
        "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1", "--proxy-server=direct://", "--proxy-bypass-list=*",
        "--remote-debugging-port=0", "--user-data-dir=" + profile, "about:blank"], { stdio: "ignore", windowsHide: true });
    let socket;
    try {
        let port;
        for (let i = 0; i < 100 && !port; i++) { await sleep(100); port = await readFile(path.join(profile, "DevToolsActivePort"), "utf8").then(s => Number(s.split("\n")[0])).catch(() => null); }
        assert.ok(port, "headless browser must expose local debugging transport");
        const tabs = await fetch(`http://127.0.0.1:${port}/json/list`).then(r => r.json());
        socket = new WebSocket(tabs.find(t => t.type === "page").webSocketDebuggerUrl);
        await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
        let nextId = 0; const pending = new Map();
        const exceptions = [];
        socket.onmessage = event => { const m = JSON.parse(event.data); if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.text + ": " + m.params.exceptionDetails.exception?.description); if (pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
        const command = (method, params = {}) => new Promise(resolve => { const id = ++nextId; pending.set(id, resolve); socket.send(JSON.stringify({ id, method, params })); });
        await command("Runtime.enable");
        const navigation = await command("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/` });
        assert.equal(navigation.result?.errorText, undefined, "local fixture navigation failed");
        await sleep(200);
        const result = await command("Runtime.evaluate", { expression: "new Promise((resolve,reject)=>{let n=0;const t=setInterval(()=>{if(window.__d04result){clearInterval(t);window.__d04result.then(resolve,reject);}else if(++n>100){clearInterval(t);reject(Error('fixture not ready'));}},50);})", awaitPromise: true, returnByValue: true });
        assert.equal(result.result?.exceptionDetails, undefined, JSON.stringify({ errors: result.result?.exceptionDetails, exceptions, requests }));
        const data = result.result.result.value;
        assert.deepEqual([data.cover.width, data.cover.height], [540, 675]);
        assert.deepEqual([data.preview.width, data.preview.height], [1080, 1350]);
        assert.deepEqual(data.preview.center, [255, 0, 0, 255], "red higher layer must cover blue");
        assert.deepEqual(data.rotated.vertical, [255, 0, 0, 255], "rotation and scale must preserve vertical extent");
        assert.deepEqual(data.rotated.horizontal, [255, 255, 255, 255], "rotated narrow extent must remain white");
        assert.ok(data.missing && data.cors && data.font && data.cancelled);
        assert.equal(data.liveObjectUrls, 0, "success and error paths must release temporary image URLs");
        socket.send(JSON.stringify({ id: ++nextId, method: "Browser.close" }));
    } finally {
        socket?.close();
        for (let i = 0; i < 20 && child.exitCode === null; i++) await sleep(100);
        if (child.exitCode === null) child.kill();
        await new Promise(resolve => server.close(resolve));
        // Remove only the unique profile created by this test, never a user/browser profile.
        if (path.dirname(path.resolve(profile)) === path.resolve(os.tmpdir()) && path.basename(profile).startsWith("colorsense-d0401-"))
            await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
});
