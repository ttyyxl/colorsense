"use client";

import Link from "next/link";
import { ArrowLeft, CheckCircle2, Lock, Save, SkipForward, Sparkles } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { FooterGradient } from "@/components/home/FooterGradient";
import { Navbar } from "@/components/Navbar";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { formatSeasonLabel } from "@/components/community/SeasonLabels";
import { fetchMyPersona, saveMyPersona, type PersonaPayload } from "@/lib/client/member-c";
import {
  DEFAULT_CREATOR_PERSONA,
  DEFAULT_PRIVACY_SETTINGS,
  type CreatorPersona,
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

export default function PersonaSettingsPage() {
  return (
    <ProtectedRoute>
      <PersonaContent />
    </ProtectedRoute>
  );
}

function PersonaContent() {
  const [data, setData] = useState<PersonaPayload | null>(null);
  const [persona, setPersona] = useState<CreatorPersona>(DEFAULT_CREATOR_PERSONA);
  const [privacy, setPrivacy] = useState<PrivacySettings>(DEFAULT_PRIVACY_SETTINGS);
  const [commonWordsText, setCommonWordsText] = useState("");
  const [forbiddenWordsText, setForbiddenWordsText] = useState("");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    void fetchMyPersona()
      .then((res) => {
        setData(res);
        const rawPersona = res.persona ?? DEFAULT_CREATOR_PERSONA;
        const normalizedPersona: CreatorPersona = {
          ...DEFAULT_CREATOR_PERSONA,
          ...rawPersona,
          positioning: Array.isArray(rawPersona.positioning) ? rawPersona.positioning : [],
          audienceGoals: Array.isArray(rawPersona.audienceGoals) ? rawPersona.audienceGoals : [],
          visualPreferences: Array.isArray(rawPersona.visualPreferences) ? rawPersona.visualPreferences : [],
          commonWords: Array.isArray(rawPersona.commonWords) ? rawPersona.commonWords : [],
          forbiddenWords: Array.isArray(rawPersona.forbiddenWords) ? rawPersona.forbiddenWords : [],
          publishPlatforms: Array.isArray(rawPersona.publishPlatforms) ? rawPersona.publishPlatforms : [],
        };
        const rawPrivacy = res.privacySettings ?? DEFAULT_PRIVACY_SETTINGS;
        const normalizedPrivacy: PrivacySettings = {
          ...DEFAULT_PRIVACY_SETTINGS,
          ...rawPrivacy,
          publicFields: Array.isArray(rawPrivacy.publicFields)
            ? rawPrivacy.publicFields
            : [...DEFAULT_PRIVACY_SETTINGS.publicFields],
        };
        setPersona(normalizedPersona);
        setPrivacy(normalizedPrivacy);
        setCommonWordsText(normalizedPersona.commonWords.join(", "));
        setForbiddenWordsText(normalizedPersona.forbiddenWords.join(", "));
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "加载人设档案失败");
      })
      .finally(() => setLoading(false));
  }, []);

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

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const nextPersona: CreatorPersona = {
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
      await saveMyPersona({
        personaSkipped: false,
        persona: nextPersona,
        privacySettings: privacy,
      });
      setNotice("长期创作人设与隐私配置已保存！修改长期人设不会自动改写历史已发布作品。");
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  async function handleSkip() {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await saveMyPersona({ personaSkipped: true, privacySettings: privacy });
      setNotice("已标记跳过人设填写，你仍可自由浏览社区与发布创作。");
    } catch (err) {
      setError(err instanceof Error ? err.message : "跳过失败");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="home-dashboard-shell min-h-screen text-[#181698]">
      <Navbar />
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 pb-16 pt-6 sm:px-6 lg:pt-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/me"
            className="inline-flex items-center gap-2 rounded-2xl border border-[#81bfe9]/28 bg-white/70 px-4 py-2 text-sm font-semibold text-[#181698]"
          >
            <ArrowLeft className="h-4 w-4" />
            返回个人中心
          </Link>
          <span className="rounded-full bg-white/80 px-3 py-1 text-xs font-semibold text-[#667694]">
            P0 单套人设 · 多套人设（C10）待排期
          </span>
        </div>

        {loading ? (
          <div className="glass-card h-72 animate-pulse rounded-[28px]" />
        ) : (
          <>
            {/* Aesthetic Archive Summary */}
            <section className="glass-card-strong rounded-[28px] p-6 sm:p-8">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase text-[#578af4]">个人美学档案（来自诊断与形象问卷）</p>
                  <h1 className="mt-1 text-2xl font-bold text-[#181698]">双画像与隐私边界设置</h1>
                  <p className="mt-2 text-sm text-[#667694]">{data?.aestheticArchive.seasonNotice}</p>
                </div>
                <Link
                  href="/onboarding/style-profile?mode=edit"
                  className="rounded-2xl border border-[#81bfe9]/34 bg-white px-4 py-2 text-xs font-semibold text-[#181698]"
                >
                  编辑基础形象问卷
                </Link>
              </div>

              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <div className="rounded-2xl bg-white/70 p-4">
                  <p className="text-xs font-semibold text-[#667694]">当前有效季型</p>
                  <p className="mt-1 text-lg font-bold text-[#181698]">
                    {data?.aestheticArchive.seasonType
                      ? formatSeasonLabel(data.aestheticArchive.seasonType)
                      : "未知（未诊断不虚构）"}
                  </p>
                  {data?.aestheticArchive.seasonUncertain && (
                    <p className="mt-1 text-xs text-amber-700">提示：若暂无确定诊断，社区与 AI 创作仍完全可用。</p>
                  )}
                </div>
                <div className="rounded-2xl bg-white/70 p-4">
                  <p className="text-xs font-semibold text-[#667694]">个人色盘</p>
                  {data?.aestheticArchive.colorPalette.length ? (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {data.aestheticArchive.colorPalette.map((hex) => (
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

            {/* Creator Persona & Privacy Form */}
            <form onSubmit={handleSave} className="glass-card-strong space-y-6 rounded-[28px] p-6 sm:p-8">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="flex items-center gap-2 text-xl font-bold text-[#181698]">
                    <Sparkles className="h-5 w-5 text-[#578af4]" />
                    创作人设配置（长期默认，不锁定单次创作）
                  </h2>
                  <p className="mt-1 text-xs text-[#667694]">
                    仅本人与经授权的成员 B 创作工作台读取；他人无法读取你的私有人设。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSkip()}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-2xl border border-[#81bfe9]/34 bg-white px-4 py-2 text-xs font-semibold text-[#181698]"
                >
                  <SkipForward className="h-3.5 w-3.5" />
                  暂不填写，跳过
                </button>
              </div>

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

              {/* Hard Privacy Locks & Public Projection */}
              <div className="space-y-4 rounded-2xl border border-[#81bfe9]/28 bg-white/70 p-4">
                <h3 className="flex items-center gap-1.5 text-sm font-bold text-[#181698]">
                  <Lock className="h-4 w-4 text-[#578af4]" />
                  AI 生成隐私底线与公开主页字段授权
                </h3>
                <div className="grid gap-2 sm:grid-cols-3">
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

                <div className="border-t border-slate-200 pt-3">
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
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-2xl bg-[#181698] px-6 py-3 text-sm font-semibold text-white shadow-md hover:bg-[#578af4] disabled:opacity-60"
              >
                <Save className="h-4 w-4" />
                {saving ? "保存中..." : "保存人设与隐私配置"}
              </button>
            </form>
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
