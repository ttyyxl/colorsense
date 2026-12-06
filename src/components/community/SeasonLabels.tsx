export const SEASON_LABEL_MAP: Record<string, string> = {
  spring: "春型",
  summer: "夏型",
  autumn: "秋型",
  winter: "冬型",
};

export function formatSeasonLabel(value: string | null | undefined): string {
  if (!value) return "未知";
  const key = value.trim().toLowerCase();
  return SEASON_LABEL_MAP[key] ?? value;
}

export const POST_STATUS_META: Record<string, { label: string; tone: string }> = {
  pending_review: { label: "待审核", tone: "bg-amber-50 text-amber-700 border-amber-200" },
  published: { label: "已公开", tone: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  rejected: { label: "已驳回", tone: "bg-rose-50 text-rose-700 border-rose-200" },
  hidden: { label: "已隐藏", tone: "bg-slate-100 text-slate-600 border-slate-200" },
  removed: { label: "已下架", tone: "bg-rose-100 text-rose-800 border-rose-300" },
  deleted: { label: "已删除", tone: "bg-slate-100 text-slate-400 border-slate-200" },
};

export const SCENE_OPTIONS = ["通勤", "校园", "约会", "旅行", "日常", "聚会"];
export const STYLE_OPTIONS = ["简约", "韩系", "法式", "日系", "复古", "运动", "极简", "职场"];
export const COLOR_OPTIONS = [
  { label: "蓝色系", value: "蓝" },
  { label: "粉色系", value: "粉" },
  { label: "绿色系", value: "绿" },
  { label: "大地/驼色", value: "驼" },
  { label: "白色系", value: "白" },
  { label: "黑灰色", value: "黑" },
];

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "刚刚";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "刚刚";
  return d.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}
