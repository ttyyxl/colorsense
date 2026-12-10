import { test } from "node:test";
import assert from "node:assert/strict";
import { ManualXhsShareAdapter, XHS_PUBLISH_EDITOR_URL, getXhsShareAdapter } from "../src/lib/xhs-share";

test("ManualXhsShareAdapter: 只开放复制、下载和官方入口", () => {
  const adapter = new ManualXhsShareAdapter();
  const capabilities = adapter.getCapabilities();
  assert.equal(capabilities.mode, "manual");
  assert.equal(capabilities.canCopyText, true);
  assert.equal(capabilities.canDownloadImages, true);
  assert.equal(capabilities.canOpenPublishEditor, true);
  assert.equal(capabilities.canAuthorize, false);
  assert.equal(capabilities.canShareImages, false);
  assert.equal(capabilities.canVerifyPublish, false);
});

test("绑定状态明确为未开放，不伪造已绑定", async () => {
  const adapter = new ManualXhsShareAdapter();
  const status = await adapter.getBindingStatus();
  assert.equal(status.state, "unavailable");
  assert.match(status.label, /暂未开放/);
});

test("authorize / shareImages 未实现时返回不支持", async () => {
  const adapter = new ManualXhsShareAdapter();
  const authorize = await adapter.authorize();
  assert.equal(authorize.ok, false);
  assert.equal(authorize.supported, false);
  assert.ok(authorize.reason);

  const share = await adapter.shareImages({ imageUrls: ["https://example.com/a.jpg"] });
  assert.equal(share.ok, false);
  assert.equal(share.supported, false);
  assert.ok(share.reason);

  const status = await adapter.getBindingStatus();
  assert.equal(status.state, "unavailable");
});

test("openPublishEditor 打开官方创作入口，不标记发布成功", async () => {
  const opened: string[] = [];
  const adapter = new ManualXhsShareAdapter((url: string) => opened.push(url));
  const result = await adapter.openPublishEditor();
  assert.equal(result.ok, true);
  assert.equal(result.url, XHS_PUBLISH_EDITOR_URL);
  assert.deepEqual(opened, [XHS_PUBLISH_EDITOR_URL]);

  const publishStatus = await adapter.getPublishStatus();
  assert.equal(publishStatus.verified, false);
  assert.equal(publishStatus.state, "unknown");
});

test("工厂默认返回 Manual 适配器", () => {
  assert.ok(getXhsShareAdapter() instanceof ManualXhsShareAdapter);
});
