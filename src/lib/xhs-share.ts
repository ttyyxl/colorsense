/**
 * 小红书辅助发布适配器（P0 + 预留 P1/P2）。
 *
 * 现实约束：
 * - 官方账号开放平台目前只开放 basic_info，write_notes 尚未开放；
 * - 官方网页分享 SDK 已停止自动填充标题、正文和话题，只保留媒体分享能力；
 * - 因此本阶段不承诺自动发布，也不伪造绑定或发布成功。
 *
 * ManualXhsShareAdapter 只提供真实可用的辅助能力：复制文案、下载图片、打开官方创作入口。
 * 后续取得应用资质后新增 OfficialXhsShareAdapter，并通过 getXhsShareAdapter 切换。
 */

export const XHS_PUBLISH_EDITOR_URL = "https://creator.xiaohongshu.com/publish/publish";

/** 预留功能开关，默认关闭；即使打开，也必须由 Official 适配器真正实现后才生效。 */
export const XHS_FEATURE_FLAGS = {
  oauthEnabled: process.env.NEXT_PUBLIC_XHS_OAUTH_ENABLED === "true",
  shareSdkEnabled: process.env.NEXT_PUBLIC_XHS_SHARE_SDK_ENABLED === "true",
  publishVerifyEnabled: process.env.NEXT_PUBLIC_XHS_PUBLISH_VERIFY_ENABLED === "true",
} as const;

export type XhsBindingState =
  | "unavailable"
  | "unbound"
  | "authorizing"
  | "pending_confirmation"
  | "bound"
  | "expired"
  | "revoked";

export interface XhsBindingStatus {
  state: XhsBindingState;
  label: string;
  detail: string;
  nickname?: string;
}

export interface XhsShareCapabilities {
  mode: "manual" | "official";
  canCopyText: boolean;
  canDownloadImages: boolean;
  canOpenPublishEditor: boolean;
  canAuthorize: boolean;
  canShareImages: boolean;
  canVerifyPublish: boolean;
}

export interface XhsActionResult {
  ok: boolean;
  supported: boolean;
  reason?: string;
  url?: string;
}

export interface XhsPublishStatus {
  verified: boolean;
  state: "unknown" | "pending" | "published";
  reason: string;
}

export interface XhsShareAdapter {
  getCapabilities(): XhsShareCapabilities;
  getBindingStatus(): Promise<XhsBindingStatus>;
  authorize(): Promise<XhsActionResult>;
  shareImages(prepared: { imageUrls: string[] }): Promise<XhsActionResult>;
  openPublishEditor(): Promise<XhsActionResult>;
  getPublishStatus(): Promise<XhsPublishStatus>;
}

function openInNewTab(url: string): void {
  if (typeof window === "undefined") return;
  window.open(url, "_blank", "noopener,noreferrer");
}

/**
 * 当前阶段的真实实现：只做辅助发布，不接入 OAuth 和官方分享 SDK。
 * 所有未实现能力都明确返回 supported=false，不会产生模拟绑定或模拟发布成功。
 */
export class ManualXhsShareAdapter implements XhsShareAdapter {
  constructor(private readonly openUrl: (url: string) => void = openInNewTab) {}

  getCapabilities(): XhsShareCapabilities {
    return {
      mode: "manual",
      canCopyText: true,
      canDownloadImages: true,
      canOpenPublishEditor: true,
      canAuthorize: false,
      canShareImages: false,
      canVerifyPublish: false,
    };
  }

  async getBindingStatus(): Promise<XhsBindingStatus> {
    return {
      state: "unavailable",
      label: "账号绑定暂未开放",
      detail: "当前版本不接入真实小红书 OAuth，无法查询或控制小红书 App 的登录账号。",
    };
  }

  async authorize(): Promise<XhsActionResult> {
    return {
      ok: false,
      supported: false,
      reason: "当前版本未开放真实账号授权，不会创建模拟绑定。",
    };
  }

  async shareImages(prepared: { imageUrls: string[] }): Promise<XhsActionResult> {
    return {
      ok: false,
      supported: false,
      reason: `官方图片分享 SDK 尚未接入（本次 ${prepared.imageUrls.length} 张图片），请下载图片后在小红书 App 内手动上传。`,
    };
  }

  async openPublishEditor(): Promise<XhsActionResult> {
    this.openUrl(XHS_PUBLISH_EDITOR_URL);
    return { ok: true, supported: true, url: XHS_PUBLISH_EDITOR_URL };
  }

  async getPublishStatus(): Promise<XhsPublishStatus> {
    return {
      verified: false,
      state: "unknown",
      reason: "官方未提供可验证的发布回执，本阶段只能由用户手动标记已发布。",
    };
  }
}

/**
 * 适配器工厂：当前始终返回 Manual。
 * 取得账号/分享应用资质后，在这里根据服务端下发的配置切换为 OfficialXhsShareAdapter。
 */
export function getXhsShareAdapter(): XhsShareAdapter {
  return new ManualXhsShareAdapter();
}
