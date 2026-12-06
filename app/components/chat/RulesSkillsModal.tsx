import { useStore } from '@nanostores/react';
import * as RadixDialog from '@radix-ui/react-dialog';
import { BookOpen, Globe, FolderGit2, Plus, Sparkles, Trash2, Wand2, X } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import {
  BUILTIN_RULE_SKILL_TEMPLATES,
  toRuleSkillSlug,
  type RuleSkillItem,
  type RuleSkillKind,
  type RuleSkillScope,
} from '~/lib/rules-skills/types';
import {
  addBuiltinRuleOrSkillTemplate,
  deleteRuleOrSkill,
  fetchRulesAndSkills,
  generateRuleOrSkillDraftWithAI,
  moveRuleOrSkillScope,
  rulesSkillsStore,
  saveRuleOrSkill,
  toggleRuleOrSkill,
} from '~/lib/stores/rulesSkills';

interface RulesSkillsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeProvider?: string;
  activeModel?: string;
  projectId?: string;
  onInsertSkillCommand?: (slug: string) => void;
}

export const RulesSkillsModal: React.FC<RulesSkillsModalProps> = ({
  open,
  onOpenChange,
  activeProvider = 'OpenAI',
  activeModel = 'gpt-4o',
  projectId = 'default',
  onInsertSkillCommand,
}) => {
  const store = useStore(rulesSkillsStore);
  const [activeTab, setActiveTab] = useState<RuleSkillKind>('rule');
  const [scopeFilter, setScopeFilter] = useState<'all' | RuleSkillScope>('all');

  // AI Draft Generator
  const [aiGoal, setAiGoal] = useState('');
  const [aiScope, setAiScope] = useState<RuleSkillScope>('project');

  // Editor form
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [formOpen, setFormOpen] = useState(false);
  const [formScope, setFormScope] = useState<RuleSkillScope>('project');
  const [formName, setFormName] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formContent, setFormContent] = useState('');
  const [formAlwaysApply, setFormAlwaysApply] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      void fetchRulesAndSkills(projectId);
    }
  }, [open, projectId]);

  const filteredItems = useMemo(() => {
    return store.items.filter((item) => {
      if (item.kind !== activeTab) {
        return false;
      }

      if (scopeFilter !== 'all' && item.scope !== scopeFilter) {
        return false;
      }

      if (item.scope === 'project' && (item.projectId || 'default') !== (projectId || 'default')) {
        return false;
      }

      return true;
    });
  }, [store.items, activeTab, scopeFilter, projectId]);

  const templatesForTab = useMemo(() => BUILTIN_RULE_SKILL_TEMPLATES.filter((t) => t.kind === activeTab), [activeTab]);

  const openNewForm = () => {
    setEditingId(undefined);
    setFormScope(scopeFilter === 'account' ? 'account' : 'project');
    setFormName('');
    setFormDescription('');
    setFormContent('');
    setFormAlwaysApply(activeTab === 'rule');
    setFormOpen(true);
  };

  const openEditForm = (item: RuleSkillItem) => {
    setEditingId(item.id);
    setFormScope(item.scope);
    setFormName(item.name);
    setFormDescription(item.description);
    setFormContent(item.content);
    setFormAlwaysApply(item.alwaysApply);
    setFormOpen(true);
  };

  const handleAiGenerate = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!aiGoal.trim()) {
      return;
    }

    try {
      const draft = await generateRuleOrSkillDraftWithAI({
        kind: activeTab,
        scope: aiScope,
        goal: aiGoal.trim(),
        provider: activeProvider,
        model: activeModel,
      });

      setEditingId(undefined);
      setFormScope(aiScope);
      setFormName(draft.name);
      setFormDescription(draft.description);
      setFormContent(draft.content);
      setFormAlwaysApply(draft.alwaysApply);
      setFormOpen(true);
      setAiGoal('');
      toast.success('پیش‌نویس با هوش مصنوعی آماده شد؛ بررسی و ذخیره کنید.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'خطا در تولید با هوش مصنوعی');
    }
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!formName.trim() || !formContent.trim()) {
      toast.warning('نام و متن دستورالعمل الزامی است.');
      return;
    }

    setSaving(true);

    try {
      await saveRuleOrSkill({
        id: editingId,
        kind: activeTab,
        scope: formScope,
        projectId: formScope === 'account' ? null : projectId,
        name: formName.trim(),
        slug: toRuleSkillSlug(formName),
        description: formDescription.trim(),
        content: formContent.trim(),
        enabled: true,
        alwaysApply: formAlwaysApply,
      });

      setFormOpen(false);
      setEditingId(undefined);
      toast.success(
        `${activeTab === 'rule' ? 'قانون' : 'مهارت'} با موفقیت در سطح ${formScope === 'account' ? 'اکانت (همه پروژه‌ها)' : 'این پروژه'} ذخیره شد.`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'ذخیره‌سازی ناموفق بود.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 bg-black/60 backdrop-blur-xs z-[260]" />
        <RadixDialog.Content
          dir="rtl"
          className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[265] w-[95vw] max-w-3xl max-h-[88vh] flex flex-col rounded-2xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 text-bolt-elements-textPrimary shadow-2xl overflow-hidden"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-bolt-elements-borderColor bg-bolt-elements-background-depth-2">
            <div className="flex items-center gap-2.5">
              <BookOpen className="w-5 h-5 text-purple-500" />
              <div>
                <RadixDialog.Title className="text-sm font-semibold">
                  قوانین (Rules) و مهارت‌ها (Skills) — مشابه Lovable
                </RadixDialog.Title>
                <p className="text-xs text-bolt-elements-textSecondary">
                  تنظیم دستورالعمل‌های دائمی برای همین پروژه یا کل اکانت (همه پروژه‌های شما)
                </p>
              </div>
            </div>
            <RadixDialog.Close asChild>
              <button
                type="button"
                aria-label="بستن"
                className="p-1.5 rounded-lg text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary hover:bg-bolt-elements-background-depth-3"
              >
                <X className="w-4 h-4" />
              </button>
            </RadixDialog.Close>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
            {/* Tabs + Scope Filter + New Button */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('rule');
                    setFormOpen(false);
                  }}
                  className={`px-3.5 py-1.5 rounded-md font-medium transition-colors ${
                    activeTab === 'rule'
                      ? 'bg-purple-600 text-white'
                      : 'text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary'
                  }`}
                >
                  قوانین (Rules)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('skill');
                    setFormOpen(false);
                  }}
                  className={`px-3.5 py-1.5 rounded-md font-medium transition-colors ${
                    activeTab === 'skill'
                      ? 'bg-purple-600 text-white'
                      : 'text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary'
                  }`}
                >
                  مهارت‌ها (Skills)
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={scopeFilter}
                  onChange={(e) => setScopeFilter(e.target.value as 'all' | RuleSkillScope)}
                  className="px-2.5 py-1.5 rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 text-bolt-elements-textPrimary"
                >
                  <option value="all">همه (اکانت + این پروژه)</option>
                  <option value="account">🌐 فقط اکانت (همه پروژه‌ها)</option>
                  <option value="project">📁 فقط این پروژه</option>
                </select>

                <button
                  type="button"
                  onClick={openNewForm}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white font-medium"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{activeTab === 'rule' ? 'افزودن Rule دستی' : 'افزودن Skill دستی'}</span>
                </button>
              </div>
            </div>

            {/* AI Generator Box */}
            <form
              onSubmit={handleAiGenerate}
              className="p-3.5 rounded-xl border border-purple-500/30 bg-purple-500/10 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold text-purple-300">
                  <Wand2 className="w-4 h-4" />
                  <span>ساخت خودکار با هوش مصنوعی (مدل فعال: {activeModel})</span>
                </div>
                <span className="text-[11px] text-bolt-elements-textSecondary">پرووایدر: {activeProvider}</span>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={aiGoal}
                  onChange={(e) => setAiGoal(e.target.value)}
                  placeholder={
                    activeTab === 'rule'
                      ? 'مثلاً: همه کدها باید با Tailwind تم تیره، ریسپانسیو و تست واحد نوشته شوند...'
                      : 'مثلاً: مهارت ساخت داشبورد سیگنال ترید رمزارز با مدیریت ریسک و نمودار...'
                  }
                  className="flex-1 px-3 py-2 rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 text-bolt-elements-textPrimary"
                />
                <select
                  value={aiScope}
                  onChange={(e) => setAiScope(e.target.value as RuleSkillScope)}
                  className="px-2.5 py-2 rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 text-bolt-elements-textPrimary"
                >
                  <option value="project">📁 این پروژه</option>
                  <option value="account">🌐 کل اکانت (همه پروژه‌ها)</option>
                </select>
                <button
                  type="submit"
                  disabled={store.generating || !aiGoal.trim()}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-purple-600 hover:bg-purple-700 text-white font-medium disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{store.generating ? 'در حال نگارش...' : 'بساز با مدل فعال'}</span>
                </button>
              </div>
            </form>

            {/* Manual / AI Draft Form */}
            {formOpen && (
              <form
                onSubmit={handleSaveForm}
                className="p-4 rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm">
                    {editingId ? 'ویرایش' : 'ایجاد'} {activeTab === 'rule' ? 'قانون (Rule)' : 'مهارت (Skill)'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setFormOpen(false)}
                    className="text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary"
                  >
                    انصراف
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="عنوان کوتاه (مثلاً: استاندارد کدنویسی فارسی)"
                    className="px-3 py-2 rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 text-bolt-elements-textPrimary"
                  />
                  <select
                    value={formScope}
                    onChange={(e) => setFormScope(e.target.value as RuleSkillScope)}
                    className="px-3 py-2 rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 text-bolt-elements-textPrimary"
                  >
                    <option value="project">📁 اختصاصی همین پروژه</option>
                    <option value="account">🌐 ذخیره در اکانت (استفاده در همه پروژه‌ها)</option>
                  </select>
                </div>

                {activeTab === 'skill' && (
                  <input
                    type="text"
                    value={formDescription}
                    onChange={(e) => setFormDescription(e.target.value)}
                    placeholder="توضیح کاربرد (هوش مصنوعی چه زمانی از این Skill استفاده کند؟)"
                    className="w-full px-3 py-2 rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 text-bolt-elements-textPrimary"
                  />
                )}

                <textarea
                  rows={5}
                  value={formContent}
                  onChange={(e) => setFormContent(e.target.value)}
                  placeholder="متن دقیق دستورالعمل‌ها (Markdown)..."
                  className="w-full px-3 py-2 rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 text-bolt-elements-textPrimary font-sans leading-relaxed"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 cursor-pointer text-bolt-elements-textSecondary">
                    <input
                      type="checkbox"
                      checked={formAlwaysApply}
                      onChange={(e) => setFormAlwaysApply(e.target.checked)}
                    />
                    <span>
                      {activeTab === 'rule'
                        ? 'اعمال خودکار در تمام پیام‌ها'
                        : 'اعمال همیشه (اگر تیک نزنید با /اسلاگ یا نیاز پروژه فراخوانی می‌شود)'}
                    </span>
                  </label>

                  <button
                    type="submit"
                    disabled={saving}
                    className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium disabled:opacity-50"
                  >
                    {saving ? 'در حال ذخیره...' : 'ذخیره'}
                  </button>
                </div>
              </form>
            )}

            {/* Existing Items */}
            <div className="space-y-2.5">
              <div className="font-semibold text-bolt-elements-textSecondary">
                موارد ثبت‌شده ({filteredItems.length.toLocaleString('fa-IR')})
              </div>

              {filteredItems.length === 0 ? (
                <div className="p-4 rounded-xl border border-dashed border-bolt-elements-borderColor text-center text-bolt-elements-textSecondary">
                  هنوز {activeTab === 'rule' ? 'قانونی' : 'مهارتی'} ثبت نشده است. از بخش ساخت با هوش مصنوعی یا قالب‌های
                  آماده زیر استفاده کنید.
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredItems.map((item) => (
                    <div
                      key={item.id}
                      className={`p-3.5 rounded-xl border transition-colors space-y-2 ${
                        item.enabled
                          ? 'border-bolt-elements-borderColor bg-bolt-elements-background-depth-2'
                          : 'border-bolt-elements-borderColor/60 bg-bolt-elements-background-depth-1 opacity-65'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="checkbox"
                            checked={item.enabled}
                            onChange={() => void toggleRuleOrSkill(item)}
                            title={item.enabled ? 'غیرفعال کردن' : 'فعال کردن'}
                          />
                          <span className="font-semibold text-sm text-bolt-elements-textPrimary">{item.name}</span>
                          {item.scope === 'account' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                              <Globe className="w-3 h-3" />
                              کل اکانت (همه پروژه‌ها)
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] bg-blue-500/15 text-blue-400 border border-blue-500/30">
                              <FolderGit2 className="w-3 h-3" />
                              همین پروژه
                            </span>
                          )}
                          {item.kind === 'skill' && (
                            <button
                              type="button"
                              dir="ltr"
                              title="درج دستور /skill در کادر پیام"
                              onClick={() => {
                                onInsertSkillCommand?.(item.slug);
                                onOpenChange(false);
                              }}
                              className="px-2 py-0.5 rounded bg-purple-500/15 text-purple-300 border border-purple-500/30 font-mono text-[10px] hover:bg-purple-500/25"
                            >
                              /{item.slug}
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              void moveRuleOrSkillScope(item, item.scope === 'account' ? 'project' : 'account').then(
                                () =>
                                  toast.info(
                                    item.scope === 'account'
                                      ? 'به سطح همین پروژه منتقل شد.'
                                      : 'به سطح کل اکانت (همه پروژه‌ها) منتقل شد.',
                                  ),
                              )
                            }
                            className="px-2 py-1 rounded border border-bolt-elements-borderColor hover:bg-bolt-elements-background-depth-3 text-[11px]"
                          >
                            {item.scope === 'account' ? 'محدود به این پروژه' : 'تعمیم به کل اکانت'}
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditForm(item)}
                            className="px-2 py-1 rounded border border-bolt-elements-borderColor hover:bg-bolt-elements-background-depth-3 text-[11px]"
                          >
                            ویرایش
                          </button>
                          <button
                            type="button"
                            onClick={() => void deleteRuleOrSkill(item.id).then(() => toast.info('حذف شد.'))}
                            className="p-1.5 rounded text-red-400 hover:bg-red-500/10"
                            title="حذف"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {item.description && <p className="text-[11px] text-purple-300/90">{item.description}</p>}
                      <pre className="whitespace-pre-wrap text-[11px] text-bolt-elements-textSecondary bg-bolt-elements-background-depth-1 p-2.5 rounded-lg border border-bolt-elements-borderColor/60 max-h-28 overflow-y-auto font-sans">
                        {item.content}
                      </pre>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Starter Library */}
            <div className="pt-2 border-t border-bolt-elements-borderColor space-y-2.5">
              <div className="font-semibold text-bolt-elements-textSecondary">قالب‌های آماده (افزودن با یک کلیک)</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {templatesForTab.map((tpl) => (
                  <div
                    key={tpl.key}
                    className="p-3 rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 space-y-2"
                  >
                    <div className="font-medium text-bolt-elements-textPrimary">{tpl.name}</div>
                    <p className="text-[11px] text-bolt-elements-textSecondary leading-relaxed">{tpl.description}</p>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          void addBuiltinRuleOrSkillTemplate(tpl, 'project').then(() =>
                            toast.success('به این پروژه اضافه شد.'),
                          )
                        }
                        className="px-2.5 py-1 rounded bg-bolt-elements-background-depth-3 hover:bg-purple-600 hover:text-white transition-colors text-[11px]"
                      >
                        + همین پروژه
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void addBuiltinRuleOrSkillTemplate(tpl, 'account').then(() =>
                            toast.success('در اکانت شما (همه پروژه‌ها) ذخیره شد.'),
                          )
                        }
                        className="px-2.5 py-1 rounded bg-emerald-600/20 text-emerald-400 border border-emerald-500/30 hover:bg-emerald-600 hover:text-white transition-colors text-[11px]"
                      >
                        + کل اکانت
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
};
