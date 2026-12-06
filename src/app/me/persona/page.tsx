"use client";

import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Lock,
  Plus,
  Save,
  SkipForward,
  Sparkles,
  Star,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { FooterGradient } from "@/components/home/FooterGradient";
import { Navbar } from "@/components/Navbar";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { formatSeasonLabel } from "@/components/community/SeasonLabels";
import {
  createMyPersona,
  deleteMyPersona,
  fetchMyPersonas,
  saveMyPersona,
  selectMyPersona,
  setDefaultMyPersona,
  updateMyPersona,
  type MyPersonasOverview,
} from "@/lib/client/member-c";
import {
  DEFAULT_CREATOR_PERSONA,
  DEFAULT_PRIVACY_SETTINGS,
  type CreatorPersona,
  type CreatorPersonaItemDTO,
  type PrivacySettings,
  type PublicProfileField,
} from "@/lib/member-c/types";

const POSITIONING_OPTIONS = ["校园", "职场", "极简", "复古", "生活方式", "色彩科普"];
const AUDIENCE_GOAL_OPTIONS = ["日常记录", "穿搭分享", "知识科普", "好物种草"];
const VISUAL_OPTIONS = ["自然纪实", "杂志", "胶片", "清新", "简约"];
const PLATFORM_OPTIONS = ["小红书", "微博", "Instagram", "站内社区"];
const PUBLIC_FIELD_OPTIONS: Array<{ id: PublicProfileField; label: string }> = [
  { id: "bio", label: "公开个人简介" },
  { id: "seasonType", label: "公开有效诊断季型" },
  { id: "colorPalette", label: "公开个人推荐色盘" },
  { id: "positioning", label: "公开创作人设定位" },
  { id: "visualPreferences", label: "公开视觉审美偏好" },
  { id: "stats", label: "公开作品/粉丝统计" },
];

function normalizePersonaForm(raw: Partial<CreatorPersona> | null | undefined): CreatorPersona {
  return {
    ...DEFAULT_CREATOR_PERSONA,
    ...(raw ?? {}),
    positioning: Array.isArray(raw?.positioning) ? raw.positioning : [],
    audienceGoals: Array.isArray(raw?.audienceGoals) ? raw.audienceGoals : [],
    visualPreferences: Array.isArray(raw?.visualPreferences) ? raw.visualPreferences : [],
    commonWords: Array.isArray(raw?.commonWords) ? raw.commonWords : [],
    forbiddenWords: Array.isArray(raw?.forbiddenWords) ? raw.forbiddenWords : [],
    publishPlatforms: Array.isArray(raw?.publishPlatforms) ? raw.publishPlatforms : [],
  };
}

export default function PersonaSettingsPage() {
  return (
    <ProtectedRoute>
      <PersonaContent />
    </ProtectedRoute>
  );
}

function PersonaContent() {
  const [overview, setOverview] = useState<MyPersonasOverview | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isCreateMode, setIsCreateMode] = useState(false);

  const [personaName, setPersonaName] = useState("");
  const [personaDescription, setPersonaDescription] = useState("");
  const [setDefaultOnCreate, setSetDefaultOnCreate] = useState(false);
  const [setActiveOnCreate, setSetActiveOnCreate] = useState(true);
  const [persona, setPersona] = useState<CreatorPersona>(DEFAULT_CREATOR_PERSONA);
  const [commonWordsText, setCommonWordsText] = useState("");
  const [forbiddenWordsText, setForbiddenWordsText] = useState("");

  const [privacy, setPrivacy] = useState<PrivacySettings>(DEFAULT_PRIVACY_SETTINGS);

  const [loading, setLoading] = useState(true);
  const [savingPersona, setSavingPersona] = useState(false);
  const [savingPrivacy, setSavingPrivacy] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadIntoForm = useCallback((item: CreatorPersonaItemDTO | null) => {
    if (!item) {
      setSelectedId(null);
      setIsCreateMode(true);
      setPersonaName("");
      setPersonaDescription("");
      setSetDefaultOnCreate(false);
      setSetActiveOnCreate(true);
      setPersona(DEFAULT_CREATOR_PERSONA);
      setCommonWordsText("");
      setForbiddenWordsText("");
      return;
    }
    const normalized = normalizePersonaForm(item.persona);
    setSelectedId(item.id);
    setIsCreateMode(false);
    setPersonaName(item.name);
    setPersonaDescription(item.description || "");
    setPersona(normalized);
    setCommonWordsText(normalized.commonWords.join(", "));
    setForbiddenWordsText(normalized.forbiddenWords.join(", "));
  }, []);

  const refreshAll = useCallback(
    async (preferredId?: string | null) => {
      setLoading(true);
      setError("");
      try {
        const res = await fetchMyPersonas();
        setOverview(res);

        const rawPrivacy = res.privacySettings ?? DEFAULT_PRIVACY_SETTINGS;
        setPrivacy({
          ...DEFAULT_PRIVACY_SETTINGS,
          ...rawPrivacy,
          publicFields: Array.isArray(rawPrivacy.publicFields)
            ? rawPrivacy.publicFields
            : [...DEFAULT_PRIVACY_SETTINGS.publicFields],
        });

        const target =
          (preferredId ? res.personas.find((p) => p.id === preferredId) : null) ??
          res.personas.find((p) => p.id === res.activePersonaId) ??
          res.personas.find((p) => p.isDefault) ??
          res.personas[0] ??
          null;

        if (target) {
          loadIntoForm(target);
        } else {
          loadIntoForm(null);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "加载人设档案失败");
      } finally {
        setLoading(false);
      }
    },
    [loadIntoForm],
  );

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const storageReady = overview?.multiPersonaStorageReady ?? true;
  const personasList = useMemo(() => overview?.personas ?? [], [overview?.personas]);
  const maxPersonas = overview?.maxPersonas ?? 10;

  function toggleArray(list: string[], value: string): string[] {
    return list.includes(value) ? list.filter((i) => i !== value) : [...list, value];
  }

  function togglePublicField(field: PublicProfileField) {
    setPrivacy((prev) => ({
      ...prev,
      publicFields: prev.publicFields.includes(field)
        ? prev.publicFields.filter((f) => f !== field)
        : [...prev.publicFields, field],
    }));
  }

  function buildPersonaPayload(): CreatorPersona {
    return {
      ...persona,
      commonWords: commonWordsText
        .split(/[,，\n]+/)
        .map((s) => s.trim())
        .filter(Boolean),
      forbiddenWords: forbiddenWordsText
        .split(/[,，\n]+/)
        .map((s) => s.trim())
        .filter(Boolean),
    };
  }

  function startCreateNew() {
    setError("");
    setNotice("");
    setSelectedId(null);
    setIsCreateMode(true);
    setPersonaName("");
    setPersonaDescription("");
    setSetDefaultOnCreate(personasList.length === 0);
    setSetActiveOnCreate(true);
    setPersona(DEFAULT_CREATOR_PERSONA);
    setCommonWordsText("");
    setForbiddenWordsText("");
  }

  async function handleSavePersona(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingPersona(true);
    setError("");
    setNotice("");

    try {
      const nextPersona = buildPersonaPayload();

      if (!storageReady) {
        await saveMyPersona({
          personaSkipped: false,
          persona: nextPersona,
          privacySettings: privacy,
        });
        setNotice("兼容模式下已保存默认创作人设与隐私配置；执行 C10 数据库迁移后可管理多套人设。");
        await refreshAll();
        return;
      }

      const trimmedName = personaName.trim();
      if (!trimmedName) {
        setError("请填写人设名称（1–40 个字符）。");
        setSavingPersona(false);
        return;
      }

      if (isCreateMode || !selectedId) {
        const res = await createMyPersona({
          name: trimmedName,
          description: personaDescription.trim(),
          persona: nextPersona,
          isDefault: setDefaultOnCreate,
          setActive: setActiveOnCreate,
        });
        setNotice(`已创建新创作人设「${res.persona.name}」！修改或新增人设不会改写历史已发布作品。`);
        await refreshAll(res.persona.id);
      } else {
        const res = await updateMyPersona(selectedId, {
          name: trimmedName,
          description: personaDescription.trim(),
          persona: nextPersona,
        });
        setNotice(`已更新创作人设「${res.persona.name}」！不会影响历史已发布作品。`);
        await refreshAll(res.persona.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSavingPersona(false);
    }
  }

  async function handleSelectActive(id: string) {
    setBusyId(id);
    setError("");
    setNotice("");
    try {
      const res = await selectMyPersona(id);
      setNotice(`已切换当前使用人设为「${res.persona.name}」。`);
      await refreshAll(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "切换失败");
    } finally {
      setBusyId(null);
    }
  }

  async function handleSetDefault(id: string) {
    setBusyId(id);
    setError("");
    setNotice("");
    try {
      const res = await setDefaultMyPersona(id);
      setNotice(`已将「${res.persona.name}」设为默认人设。`);
      await refreshAll(selectedId ?? id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "设置默认失败");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(item: CreatorPersonaItemDTO) {
    if (!window.confirm(`确认删除人设「${item.name}」吗？删除不会改写历史已发布作品。`)) return;
    setBusyId(item.id);
    setError("");
    setNotice("");
    try {
      const res = await deleteMyPersona(item.id);
      setNotice(
        res.remainingCount === 0
          ? `已删除人设「${item.name}」，当前暂无创作人设，可随时新建。`
          : `已删除人设「${item.name}」，当前使用人设已自动同步。`,
      );
      await refreshAll(res.activePersonaId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "删除失败");
    } finally {
      setBusyId(null);
    }
  }

  async function handleSavePrivacyOnly() {
    setSavingPrivacy(true);
    setError("");
    setNotice("");
    try {
      await saveMyPersona({ privacySettings: privacy });
      setNotice("账号级 AI 隐私底线与公开主页字段授权已保存（对全部人设生效）。");
    } catch (err) {
      setError(err instanceof Error ? err.message : "隐私配置保存失败");
    } finally {
      setSavingPrivacy(false);
    }
  }

  async function handleSkip() {
    setSavingPersona(true);
    setError("");
    setNotice("");
    try {
      await saveMyPersona({ personaSkipped: true, privacySettings: privacy });
      setNotice("已标记暂不填写人设，你仍可自由浏览社区与发布创作。");
      await refreshAll(selectedId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "跳过失败");
    } finally {
      setSavingPersona(false);
    }
  }

  return (
    <main className="home-dashboard-shell min-h-screen text-[#181698]">
      <Navbar />
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 pb-16 pt-6 sm:px-6 lg:pt-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/me"
            className="inline-flex items-center gap-2 rounded-2xl border border-[#81bfe9]/28 bg-white/75 px-4 py-2 text-sm font-semibold text-[#181698] hover:bg-white"
          >
            <ArrowLeft className="h-4 w-4" />
            返回个人中心
          </Link>
          <span className="rounded-full bg-[#eef6ff] px-3.5 py-1 text-xs font-semibold text-[#181698] ring-1 ring-[#81bfe9]/30">
            多套创作人设管理（{personasList.length}/{maxPersonas}）
          </span>
        </div>

        {loading ? (
          <div className="glass-card h-72 animate-pulse rounded-[28px]" />
        ) : (
          <>
            {!storageReady && (
              <div className="glass-card flex items-start gap-3 rounded-[20px] border-amber-200 bg-amber-50/90 p-4 text-xs text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <div>
                  <p className="font-bold">当前处于只读兼容模式（C10 多套人设表尚未迁移）</p>
                  <p className="mt-1 text-amber-800">
                    系统已自动降级展示旧单套默认人设。若需启用新建/切换/删除多套人设，请先在 CloudBase SQL 编辑器执行{" "}
                    <code className="rounded bg-white/80 px-1.5 py-0.5">db/migrations/20261206_member_c_c10_up.sql</code>。
                  </p>
                </div>
              </div>
            )}

            {/* 1. Read-only Aesthetic Archive */}
            <section className="glass-card-strong rounded-[28px] p-6 sm:p-8">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase text-[#578af4]">个人美学档案（只读 · 来自诊断与形象问卷）</p>
                  <h1 className="mt-1 text-2xl font-bold text-[#181698]">双画像与多套创作人设</h1>
                  <p className="mt-2 text-sm text-[#667694]">{overview?.aestheticArchive.seasonNotice}</p>
                </div>
                <Link
                  href="/onboarding/style-profile?mode=edit"
                  className="rounded-2xl border border-[#81bfe9]/34 bg-white px-4 py-2 text-xs font-semibold text-[#181698] hover:bg-[#eef6ff]"
                >
                  编辑基础形象问卷
                </Link>
              </div>

              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <div className="rounded-2xl bg-white/75 p-4 ring-1 ring-[#81bfe9]/20">
                  <p className="text-xs font-semibold text-[#667694]">当前有效季型（不可由人设篡改）</p>
                  <p className="mt-1 text-lg font-bold text-[#181698]">
                    {overview?.aestheticArchive.seasonType
                      ? formatSeasonLabel(overview.aestheticArchive.seasonType)
                      : "未知（未诊断不虚构）"}
                  </p>
                  {overview?.aestheticArchive.seasonUncertain && (
                    <p className="mt-1 text-xs text-amber-700">提示：若暂无确定诊断，社区与 AI 创作仍完全可用。</p>
                  )}
                </div>
                <div className="rounded-2xl bg-white/75 p-4 ring-1 ring-[#81bfe9]/20">
                  <p className="text-xs font-semibold text-[#667694]">个人推荐色盘</p>
                  {overview?.aestheticArchive.colorPalette.length ? (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {overview.aestheticArchive.colorPalette.map((hex) => (
                        <span key={hex} className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs ring-1 ring-slate-200">
                          <span className="h-3 w-3 rounded-full" style={{ backgroundColor: hex }} />
                          {hex}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-1 text-xs text-[#8f9bb2]">暂无色盘记录</p>
                  )}
                </div>
              </div>
            </section>

            {/* 2. Multi-Persona List */}
            <section className="glass-card-strong rounded-[28px] p-6 sm:p-8">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-[#181698]">我的创作人设列表</h2>
                  <p className="mt-0.5 text-xs text-[#667694]">
                    可为不同场景（如通勤、学院、胶片日常）配置多套创作人设；修改或删除人设不会改写历史已发布作品。
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSkip()}
                    disabled={savingPersona}
                    className="inline-flex items-center gap-1.5 rounded-2xl border border-[#81bfe9]/34 bg-white px-3.5 py-2 text-xs font-semibold text-[#667694] hover:text-[#181698]"
                  >
                    <SkipForward className="h-3.5 w-3.5" />
                    暂不填写
                  </button>
                  <button
                    type="button"
                    disabled={!storageReady || personasList.length >= maxPersonas}
                    onClick={startCreateNew}
                    className="inline-flex items-center gap-1.5 rounded-2xl bg-[#578af4] px-4 py-2 text-xs font-semibold text-white shadow-[0_10px_24px_rgba(87,138,244,0.24)] hover:bg-[#181698] disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    新建人设
                  </button>
                </div>
              </div>

              {personasList.length === 0 ? (
                <div className="mt-4 rounded-2xl border border-dashed border-[#81bfe9]/45 bg-[#eef6ff]/50 p-6 text-center">
                  <p className="text-sm font-semibold text-[#181698]">还没有保存的创作人设</p>
                  <p className="mt-1 text-xs text-[#667694]">
                    可以在下方直接填写并创建第一套人设，首套人设将自动设为默认并启用；也可以继续跳过，不影响浏览与发帖。
                  </p>
                </div>
              ) : (
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {personasList.map((item) => {
                    const isSelected = !isCreateMode && selectedId === item.id;
                    return (
                      <div
                        key={item.id}
                        className={`flex flex-col justify-between rounded-2xl border p-4 transition ${
                          isSelected
                            ? "border-[#578af4] bg-white shadow-[0_12px_28px_rgba(87,138,244,0.14)]"
                            : "border-[#81bfe9]/28 bg-white/75 hover:bg-white"
                        }`}
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <h3 className="text-sm font-bold text-[#181698]">{item.name}</h3>
                            {item.isActive && (
                              <span className="rounded-full bg-[#181698] px-2 py-0.5 text-[10px] font-semibold text-white">
                                当前使用
                              </span>
                            )}
                            {item.isDefault && (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-[#eef6ff] px-2 py-0.5 text-[10px] font-semibold text-[#578af4] ring-1 ring-[#81bfe9]/40">
                                <Star className="h-2.5 w-2.5" />
                                默认
                              </span>
                            )}
                          </div>
                          {item.description && (
                            <p className="mt-1 line-clamp-2 text-xs text-[#667694]">{item.description}</p>
                          )}
                          <p className="mt-2 text-[11px] text-[#8f9bb2]">
                            定位：{item.persona.positioning.length ? item.persona.positioning.join(" / ") : "未设置"} · 语气：
                            {item.persona.copyTone || "自然真诚"}
                          </p>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[#81bfe9]/18 pt-2.5 text-[11px]">
                          <button
                            type="button"
                            onClick={() => loadIntoForm(item)}
                            className="rounded-full border border-[#81bfe9]/34 bg-white px-3 py-1 font-semibold text-[#181698] hover:bg-[#eef6ff]"
                          >
                            {isSelected ? "正在编辑" : "编辑"}
                          </button>
                          {storageReady && !item.isActive && (
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() => void handleSelectActive(item.id)}
                              className="rounded-full bg-[#eef6ff] px-3 py-1 font-semibold text-[#578af4] hover:bg-[#578af4] hover:text-white"
                            >
                              设为当前使用
                            </button>
                          )}
                          {storageReady && !item.isDefault && (
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() => void handleSetDefault(item.id)}
                              className="rounded-full border border-[#81bfe9]/28 bg-white px-3 py-1 font-medium text-[#667694] hover:text-[#181698]"
                            >
                              设为默认
                            </button>
                          )}
                          {storageReady && (
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() => void handleDelete(item)}
                              aria-label={`删除人设 ${item.name}`}
                              className="ml-auto inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-rose-500 hover:bg-rose-50"
                            >
                              <Trash2 className="h-3 w-3" />
                              删除
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* 3. Persona Editor Form */}
            <form onSubmit={handleSavePersona} className="glass-card-strong space-y-6 rounded-[28px] p-6 sm:p-8">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="flex items-center gap-2 text-xl font-bold text-[#181698]">
                    <Sparkles className="h-5 w-5 text-[#578af4]" />
                    {isCreateMode || !selectedId ? "新建创作人设" : `编辑人设：${personaName || "未命名"}`}
                  </h2>
                  <p className="mt-1 text-xs text-[#667694]">
                    仅本人与经授权的成员 B 创作工作台读取（支持按 personaId 指定或使用当前活跃人设）。
                  </p>
                </div>
              </div>

              {storageReady && (
                <div className="grid gap-4 rounded-2xl border border-[#81bfe9]/24 bg-[#eef6ff]/60 p-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#181698]">人设名称（必填，1–40 字）</label>
                    <input
                      type="text"
                      maxLength={40}
                      value={personaName}
                      onChange={(e) => setPersonaName(e.target.value)}
                      placeholder="例如：职场松弛感博主 / 胶片日常号"
                      className="w-full rounded-xl border border-[#81bfe9]/34 bg-white px-3 py-2 text-xs text-[#181698]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#181698]">人设适用场景说明（可选）</label>
                    <input
                      type="text"
                      maxLength={200}
                      value={personaDescription}
                      onChange={(e) => setPersonaDescription(e.target.value)}
                      placeholder="例如：工作日通勤与冷色调极简穿搭输出"
                      className="w-full rounded-xl border border-[#81bfe9]/34 bg-white px-3 py-2 text-xs text-[#181698]"
                    />
                  </div>
                  {(isCreateMode || !selectedId) && personasList.length > 0 && (
                    <div className="flex flex-wrap gap-4 sm:col-span-2">
                      <label className="flex items-center gap-2 text-xs font-medium text-[#181698]">
                        <input
                          type="checkbox"
                          checked={setActiveOnCreate}
                          onChange={(e) => setSetActiveOnCreate(e.target.checked)}
                        />
                        创建后立即设为当前使用人设
                      </label>
                      <label className="flex items-center gap-2 text-xs font-medium text-[#181698]">
                        <input
                          type="checkbox"
                          checked={setDefaultOnCreate}
                          onChange={(e) => setSetDefaultOnCreate(e.target.checked)}
                        />
                        同时设为默认兜底人设
                      </label>
                    </div>
                  )}
                </div>
              )}

              <div>
                <p className="mb-2 text-sm font-semibold">人设定位</p>
                <div className="flex flex-wrap gap-2">
                  {POSITIONING_OPTIONS.map((item) => (
                    <ChipButton
                      key={item}
                      active={persona.positioning.includes(item)}
                      onClick={() => setPersona({ ...persona, positioning: toggleArray(persona.positioning, item) })}
                      label={item}
                    />
                  ))}
                </div>
                <input
                  value={persona.customPositioning ?? ""}
                  onChange={(e) => setPersona({ ...persona, customPositioning: e.target.value })}
                  placeholder="自定义定位（可选）"
                  className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                />
              </div>

              <div>
                <p className="mb-2 text-sm font-semibold">受众与内容目标</p>
                <div className="flex flex-wrap gap-2">
                  {AUDIENCE_GOAL_OPTIONS.map((item) => (
                    <ChipButton
                      key={item}
                      active={persona.audienceGoals.includes(item)}
                      onClick={() => setPersona({ ...persona, audienceGoals: toggleArray(persona.audienceGoals, item) })}
                      label={item}
                    />
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-2 text-sm font-semibold">视觉偏好与常用构图</p>
                <div className="flex flex-wrap gap-2">
                  {VISUAL_OPTIONS.map((item) => (
                    <ChipButton
                      key={item}
                      active={persona.visualPreferences.includes(item)}
                      onClick={() =>
                        setPersona({ ...persona, visualPreferences: toggleArray(persona.visualPreferences, item) })
                      }
                      label={item}
                    />
                  ))}
                </div>
                <input
                  value={persona.compositionPreference ?? ""}
                  onChange={(e) => setPersona({ ...persona, compositionPreference: e.target.value })}
                  placeholder="常用构图（如：全身对镜、三分法街拍）"
                  className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#667694]">文案语气</label>
                  <input
                    value={persona.copyTone ?? ""}
                    onChange={(e) => setPersona({ ...persona, copyTone: e.target.value })}
                    placeholder="如：温和克制 / 干货利落"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#667694]">语言</label>
                  <input
                    value={persona.copyLanguage ?? "zh-CN"}
                    onChange={(e) => setPersona({ ...persona, copyLanguage: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#667694]">默认文案长度</label>
                  <select
                    value={persona.copyLength ?? "medium"}
                    onChange={(e) =>
                      setPersona({ ...persona, copyLength: e.target.value as "short" | "medium" | "long" })
                    }
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                  >
                    <option value="short">短文案</option>
                    <option value="medium">适中</option>
                    <option value="long">详尽长文</option>
                  </select>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#667694]">常用词（逗号分隔）</label>
                  <input
                    value={commonWordsText}
                    onChange={(e) => setCommonWordsText(e.target.value)}
                    placeholder="如：氛围感, 显白, 通勤"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#667694]">禁用词（逗号分隔）</label>
                  <input
                    value={forbiddenWordsText}
                    onChange={(e) => setForbiddenWordsText(e.target.value)}
                    placeholder="如：绝绝子, 必买"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div>
                <p className="mb-2 text-sm font-semibold">默认发布偏好（单次创作可随时覆盖）</p>
                <div className="flex flex-wrap gap-2">
                  {PLATFORM_OPTIONS.map((item) => (
                    <ChipButton
                      key={item}
                      active={persona.publishPlatforms.includes(item)}
                      onClick={() =>
                        setPersona({ ...persona, publishPlatforms: toggleArray(persona.publishPlatforms, item) })
                      }
                      label={item}
                    />
                  ))}
                </div>
              </div>

              {error && <p className="rounded-xl bg-rose-50 px-4 py-2 text-sm text-rose-600">{error}</p>}
              {notice && (
                <p className="flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" />
                  {notice}
                </p>
              )}

              <button
                type="submit"
                disabled={savingPersona}
                className="inline-flex items-center gap-2 rounded-2xl bg-[#181698] px-6 py-3 text-sm font-semibold text-white shadow-md hover:bg-[#578af4] disabled:opacity-60"
              >
                <Save className="h-4 w-4" />
                {savingPersona
                  ? "保存中..."
                  : isCreateMode || !selectedId
                    ? "创建并保存人设"
                    : "保存当前人设修改"}
              </button>
            </form>

            {/* 4. Account-Level Privacy Locks (Independent from individual personas) */}
            <section className="glass-card-strong space-y-4 rounded-[28px] p-6 sm:p-8">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="flex items-center gap-1.5 text-base font-bold text-[#181698]">
                    <Lock className="h-4 w-4 text-[#578af4]" />
                    账号级 AI 生成隐私底线与公开主页字段授权
                  </h2>
                  <p className="mt-1 text-xs text-[#667694]">
                    以下安全底线绑定于账号本身，切换或新建多套人设均不可绕过或放宽。
                  </p>
                </div>
                <button
                  type="button"
                  disabled={savingPrivacy}
                  onClick={() => void handleSavePrivacyOnly()}
                  className="inline-flex items-center gap-1.5 rounded-2xl bg-[#578af4] px-4 py-2 text-xs font-semibold text-white hover:bg-[#181698] disabled:opacity-60"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingPrivacy ? "保存中..." : "保存隐私设置"}
                </button>
              </div>

              <div className="grid gap-2 rounded-2xl border border-[#81bfe9]/28 bg-white/75 p-4 sm:grid-cols-3">
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={privacy.noFace}
                    onChange={(e) => setPrivacy({ ...privacy, noFace: e.target.checked })}
                  />
                  生成时不露脸（不可被普通参数绕过）
                </label>
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={privacy.preserveSkinTone}
                    onChange={(e) => setPrivacy({ ...privacy, preserveSkinTone: e.target.checked })}
                  />
                  保持真实肤色不被改写
                </label>
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={privacy.noUnauthorizedPortrait}
                    onChange={(e) => setPrivacy({ ...privacy, noUnauthorizedPortrait: e.target.checked })}
                  />
                  禁止使用未经授权人像
                </label>
              </div>

              <div className="rounded-2xl border border-[#81bfe9]/22 bg-white/75 p-4">
                <p className="mb-2 text-xs font-semibold text-[#667694]">公开用户主页允许展示的字段（未勾选则对他人隐藏）：</p>
                <div className="grid gap-2 sm:grid-cols-3">
                  {PUBLIC_FIELD_OPTIONS.map((opt) => (
                    <label key={opt.id} className="flex items-center gap-2 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        checked={privacy.publicFields.includes(opt.id)}
                        onChange={() => togglePublicField(opt.id)}
                      />
                      {opt.label}
                    </label>
                  ))}
                </div>
              </div>
            </section>
          </>
        )}
      </div>
      <FooterGradient />
    </main>
  );
}

function ChipButton({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
        active ? "border-[#578af4] bg-[#181698] text-white" : "border-[#81bfe9]/28 bg-white text-[#667694]"
      }`}
    >
      {label}
    </button>
  );
}
