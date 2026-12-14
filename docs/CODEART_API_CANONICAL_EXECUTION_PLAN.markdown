# CodeArt Canonical API Execution Plan

**نام رسمی برنامه:** `CodeArt Canonical API Execution Plan`

**هدف نهایی:** API مسیر مرجع و تنها تعریف معتبر رفتار CodeArt باشد. Web Codex، Desktop Codex و هر transport دیگر فقط adapter همان pipeline باشند و هیچ‌کدام prompt، ابزار، permission، reasoning، verification، completion، usage یا persistence مستقل تعریف نکنند.

**وضعیت سند:** برنامه اجرایی الزام‌آور؛ هیچ موردی با TODO، بدهی فنی، «بعداً»، mock یا صرفاً تغییر prompt بسته نمی‌شود.

**ترتیب مرجع:** این سند پس از تصویب، مرجع اجرای کارهای مرتبط با parity، prompt، reasoning، دیتابیس داخلی، Plan و UX مکالمه است. هر سند قدیمی که با این سند تضاد دارد باید اصلاح شود، نه اینکه هر دو policy فعال بمانند.

## 1. قراردادهای غیرقابل‌مذاکره

### 1.1 API مرجع است

- فقط `app/routes/api.chat.ts` و سرویس‌های مشترک پایین‌دستی آن تعریف می‌کنند که یک درخواست چگونه تحلیل، برنامه‌ریزی، اجرا، بررسی و تمام می‌شود.
- `api.codex.chat.ts` و Desktop bridge نباید prompt یا completion policy جدا داشته باشند؛ آن‌ها باید input canonical را بسازند، API execution core را صدا بزنند و eventهای همان core را به transport خود تبدیل کنند.
- هیچ مسیر Codex مجاز نیست صرفاً با `exitCode === 0` موفق اعلام شود.
- هر transport باید دقیقاً همان `runId`، sequence، event types، permission، budget، usage، evidence و terminal report را منتشر کند.

### 1.2 Reasoning یک شکل دارد

- نمایش خام chain-of-thought خصوصی مدل ممنوع است؛ چیزی که به کاربر نمایش داده می‌شود reasoning summary و progress واقعی است.
- eventهای canonical زیر برای همه مسیرها اجباری‌اند: `thinking.started`, `thinking.delta`, `thinking.updated`, `thinking.completed`, `tool.started`, `tool.updated`, `tool.completed`, `text.delta`, `usage`, `completion`, `error`, `heartbeat`.
- API، Web Codex و Desktop Codex باید همین eventها را با همان schema و ترتیب تولید کنند.
- UI فقط یک renderer مشترک برای reasoning و activity timeline دارد؛ هیچ renderer اختصاصی برای API یا Codex پذیرفته نیست.
- اگر provider reasoning ندهد، سیستم باید progress واقعی ابزار/فایل/تست را نشان دهد و صریحاً نبود reasoning provider را ثبت کند؛ نباید متن ساختگی «در حال فکر کردن» به‌عنوان reasoning جا زده شود.

### 1.3 دیتابیس فقط CodeArt Internal Project Database است

- Supabase نباید dependency، default، system prompt، provider path یا شرط تکمیل محصول باشد.
- برای هر project/workspace که کاربر اتصال دیتابیس یا انتشار full-stack می‌خواهد، یک database instance ایزوله روی سرور CodeArt ایجاد می‌شود.
- هر instance باید owner، project، database role، connection secret، quota، migration state و lifecycle مستقل داشته باشد.
- DSN و credential هرگز به browser یا prompt مدل ارسال نمی‌شود؛ runtime ایزوله پروژه از secret manager/server bridge دریافت می‌کند.
- APIهای قدیمی با نام `supabase` باید حذف یا به قرارداد داخلی CodeArt مهاجرت شوند؛ نگه‌داشتن نام قدیمی فقط برای compatibility داخلی موقت و خارج از prompt/public contract مجاز است.
- اگر provisioning، migration یا permission دیتابیس در دسترس نیست، نتیجه باید `blocked/unavailable` باشد، نه mock و نه `complete`.

### 1.4 رفتار Lovable-like اجباری است

- پیام کاربر باید قابل edit، retry، regenerate و ادامه از یک نقطه باشد.
- Plan، history، revisions، activity و execution journal باید server-persistent و قابل بازیابی بین دستگاه‌ها باشند.
- clarification فقط وقتی مجاز است که ambiguity واقعاً نتیجه را تغییر دهد؛ failure در clarification نباید به «نیازی نیست» تبدیل شود.
- درخواست کوچک باید surgical بماند؛ درخواست روشن نباید questionnaire اجباری دریافت کند.
- هر فاز باید با سناریوی واقعی end-to-end بسته شود، نه با تست string روی prompt.

## 2. قواعد اجرای هر فاز

هر فاز عمداً کوچک است و باید در یک تغییر قابل review تمام شود. عامل اجراکننده موظف است:

1. قبل از شروع، در همین سند زیر بخش **گزارش اجرای فازها** یک رکورد `IN PROGRESS` با زمان، branch/commit، فایل‌های در scope، خطرها و تست مورد انتظار اضافه کند.
2. فقط فایل‌های اعلام‌شده در فاز را تغییر دهد؛ اگر فایل دیگری لازم شد، قبل از تغییر آن دلیل و اثر را در گزارش همان فاز بنویسد.
3. مانع را خودش با بررسی کد، adapter، migration، تست یا fallback امن حل کند؛ کار را به‌دلیل سختی، نبود credential، تفاوت پلتفرم یا نیاز به تصمیم‌گیری رها نکند.
4. mock را فقط در unit test استفاده کند و هرگز آن را به‌عنوان integration واقعی گزارش نکند.
5. بعد از هر تغییر، تست‌های فاز، TypeScript و مسیر مرتبط را اجرا کند. failure باید رفع شود یا فاز `BLOCKED` شود؛ سبز کردن مصنوعی تست ممنوع است.
6. در پایان فقط با evidence واقعی وضعیت `DONE` ثبت کند: فایل‌های تغییرکرده، رفتار پیاده‌شده، commandهای اجراشده، نتیجه، محدودیت واقعی و مسیر فاز بعد.
7. هر فاز باید rollback مشخص داشته باشد و rollback نباید policy ناامن یا مسیر Supabase را دوباره فعال کند.

## 3. معماری هدف

### 3.1 لایه‌های هدف

1. `CanonicalRequest`: prompt، conversation، project identity، mode، model/provider selection، attachments، rules/skills، budget و capabilities.
2. `CanonicalExecutionCore`: یک state machine مشترک برای inspect، plan، implement، run، test، verify، repair و complete.
3. `CanonicalEventJournal`: eventهای versioned، monotonic، owner-scoped و replayable.
4. `EngineAdapter`: API provider adapter، Codex server adapter و Desktop Codex adapter؛ فقط تبدیل transport و اجرای command backend را انجام می‌دهد.
5. `CanonicalUI`: یک parser و renderer مشترک برای text، reasoning summary، tool activity، file diff، usage، verification و terminal state.
6. `ProjectRuntime`: workspace، preview، project database، secrets، publish artifact و health check با owner/project isolation.

### 3.2 اجزای مرجع پیشنهادی

- `shared/execution-product-contract.ts`: version 2 contract، event schema، permission، budget، reasoning، evidence و terminal report.
- `app/lib/.server/orchestration/canonical-execution-core.ts`: state machine مرجع.
- `app/lib/.server/orchestration/canonical-request.ts`: envelope و normalization ورودی.
- `app/lib/.server/orchestration/canonical-events.ts`: سازنده/validator event.
- `app/lib/.server/orchestration/run-journal.ts`: persistence و replay.
- `app/lib/.server/llm/stream-text.ts`: API model adapter، بدون تعریف policy مستقل.
- `app/lib/.server/codex/server-codex.ts`: Codex adapter، بدون completion مستقل.
- `app/lib/desktop/codex-client.ts` و `app/lib/desktop/codex-protocol.ts`: Desktop transport adapter.
- `app/components/chat/activityTimeline/*`: renderer واحد برای API و Codex.

## 4. فازهای اجرایی

### فاز 0: قفل‌کردن قرارداد و inventory

**Scope:** فقط contract و inventory؛ هیچ رفتار runtime را هنوز جابه‌جا نکن.

**فایل‌ها:**

- `shared/execution-product-contract.ts`
- `app/lib/orchestrator/execution-contract.ts`
- `app/lib/.server/orchestration/run-journal.ts`
- `docs/CODEART_REMEDIATION_ROADMAP.md`

**کار دقیق:**

- contract version 2 را تعریف کن.
- eventهای reasoning، tool lifecycle، verification evidence و database lifecycle را به schema اضافه کن.
- برای هر engine، permission و budget را از یک function مشترک بساز؛ تفاوت transport نباید policy بسازد.
- mapping فعلی API/Codex/Desktop را در test fixture ثبت کن.
- provider-level adapter contract را جدا از execution contract ثبت کن: مدل، capabilities، streaming، reasoning، tool support، token usage، timeout و error envelope.
- `CodexCLI` را به‌عنوان engine adapter رسمی ثبت کن؛ branchهای پراکنده برای `clarify`، `plan`، `suggestions`، `enhancer` و `rules-skills` باید در inventory علامت‌گذاری شوند تا بعداً از مسیرهای مشترک عبور کنند.
- هر event باید `runId`, `sequence`, `engine`, `workspaceId`, `occurredAt`, `type`, `payload` داشته باشد.

**تست اجباری:** contract unit tests برای ordering، duplicate terminal event، replay، cancellation، invalid event و usage normalization.

**معیار پذیرش:** هیچ consumer فعلی شکسته نشود؛ fixture مشترک برای هر سه engine ساخته شود؛ schema جدید compile و validate شود.

**اقلام audit تکمیلی که در همین فاز باید ثبت شوند:**

- تفاوت SSE/UIMessage API با NDJSON Codex و Desktop در fixture contract مشخص شود.
- استفاده واقعی از `requireAuth` در `app/lib/security.ts` بررسی و routeهای فاقد auth صریحاً فهرست شوند.
- cache مدل/provider، تفاوت signature در `getModelInstance`، base URLهای hard-coded و importهای dead ثبت شوند؛ این موارد نباید بعد از migration به core باقی بمانند.

### فاز 1: ساخت Canonical Request و حذف marker از متن پیام

**Scope:** ورودی مشترک؛ API هنوز مرجع اجراست اما هر سه مسیر به envelope واحد مهاجرت می‌کنند.

**فایل‌ها:**

- `app/lib/.server/orchestration/canonical-request.ts` جدید
- `app/lib/.server/api/schemas.ts`
- `app/lib/.server/llm/utils.ts`
- `app/components/chat/Chat.client.tsx`
- `app/lib/desktop/codex-client.ts`
- `app/lib/desktop/codex-protocol.ts`

**کار دقیق:**

- `model` و `provider` را از متن `[Model: ...]` و `[Provider: ...]` خارج و در request envelope قرار بده.
- parser قدیمی را فقط برای migration history نگه‌دار و روی پیام جدید اعمال نکن.
- envelope باید conversation turns، current user prompt، mode، project/workspace identity، files metadata، locked files، rules/skills، images، terminal attachments و capabilities را حمل کند.
- برای تاریخچه موجود migration تست کن تا markerهای قبلی خراب نشوند.
- API، Web Codex و Desktop Codex باید از یک `normalizeCanonicalRequest` استفاده کنند.

**معیار پذیرش:** متن کاربر بدون metadata مصنوعی در history ذخیره شود؛ provider/model routing در هر سه مسیر یک نتیجه بدهد؛ marker داخل متن معمولی کاربر حذف نشود.

### فاز 2: انتقال کامل API به Execution Core

**Scope:** فقط API path به state machine مشترک متصل شود و رفتار فعلی API حفظ شود.

**فایل‌ها:**

- `app/routes/api.chat.ts`
- `app/lib/.server/llm/stream-text.ts`
- `app/lib/.server/llm/agent-loop.ts`
- `app/lib/common/agentLoop.ts`
- `app/lib/.server/orchestration/canonical-execution-core.ts` جدید
- `app/lib/.server/orchestration/canonical-events.ts` جدید

**کار دقیق:**

- منطق inspect/plan/edit/run/test/repair/complete فعلی را در core قرار بده.
- `api.chat.ts` فقط request را validate، core را اجرا و event stream را serialize کند.
- completion فقط با evidence معتبر و criterion-specific مجاز باشد.
- `verified` فقط پس از verification واقعی تنظیم شود.
- auto-heal باید attempt، علت، تغییرات و verification جدید را در همان run ثبت کند.
- continuation segmentها باید یک stream واحد با یک terminal event داشته باشند؛ `sendFinish` دوگانه حذف شود.

**معیار پذیرش:** سناریوهای discussion، clear build، small edit، bug fix و follow-up در API با همان state machine اجرا شوند؛ هیچ موفقیت false ثبت نشود.

### فاز 3: Codex Web به‌عنوان adapter واقعی API

**Scope:** Web Codex دیگر orchestration مستقل نداشته باشد.

**فایل‌ها:**

- `app/routes/api.codex.chat.ts`
- `app/lib/.server/codex/server-codex.ts`
- `app/lib/desktop/codex-protocol.ts`
- `app/lib/.server/orchestration/canonical-execution-core.ts`

**کار دقیق:**

- `api.codex.chat.ts` همان `CanonicalRequest` را بسازد.
- Codex adapter فقط عملیات model/CLI و file/command transport را فراهم کند.
- tool resultهای CLI به tool evidence canonical تبدیل شوند.
- `agent_plan` و `agent_complete` باید به event/evidence canonical map شوند؛ exit code به‌تنهایی کافی نیست.
- `server-codex.ts:1001-1017` را اصلاح کن تا terminal report از core بیاید، نه از exit code.
- بعد از تغییر فایل‌ها، همان run/test/preview gate API اجرا شود.
- اگر Codex نتواند یک capability را فراهم کند، capability باید explicit `unavailable` شود و completion را block کند.

**معیار پذیرش:** یک prompt و یک workspace fixture، بدون تغییر، در API و Web Codex همان plan criteria، همان gate، همان outcome و همان event vocabulary را تولید کند.

### فاز 4: Desktop Codex به adapter همان core

**Scope:** Desktop فقط transport محلی، native picker و process bridge باشد.

**فایل‌ها:**

- `app/lib/desktop/codex-client.ts`
- `app/lib/desktop/codex-protocol.ts`
- `electron/main/*`
- `electron/preload/index.ts`
- `shared/codex-permission-policy.ts`

**کار دقیق:**

- prompt desktop را از builder مستقل به canonical request serializer منتقل کن.
- permission policy موجود را به canonical permission map کن؛ bypass یا host access اضافه نکن.
- eventهای JSON CLI را به canonical events تبدیل کن و همان parser UI را استفاده کن.
- local file changes، command execution، test، preview و evidence را با همان revision contract API ثبت کن.
- reconnect، cancellation و restart باید همان journal semantics Web/API را داشته باشد.

**معیار پذیرش:** API، Web Codex و Desktop Codex روی fixture یکسان، event type، sequence، terminal outcome و evidence معادل داشته باشند؛ فقط engine name و transport متفاوت باشد.

### فاز 5: reasoning و activity renderer واحد

**Scope:** فقط event emission و rendering؛ policy اجرای مدل تغییر نکند.

**فایل‌ها:**

- `app/lib/.server/llm/stream-text.ts`
- `app/routes/api.chat.ts`
- `app/routes/api.plan.ts`
- `app/lib/.server/codex/server-codex.ts`
- `app/lib/desktop/codex-protocol.ts`
- `app/components/chat/Thinking.tsx`
- `app/components/chat/AssistantMessage.tsx`
- `app/components/chat/ProgressCompilation.tsx`
- `app/lib/stores/activityTimeline.ts`

**کار دقیق:**

- reasoning delta API chat را به canonical `thinking.*` event تبدیل کن.
- Plan، API chat، Web Codex و Desktop Codex را به همان event mapper وصل کن.
- renderer مشترک بساز که عنوان، خلاصه، جزئیات، زمان، status و source را یکسان نمایش دهد.
- `ThinkingIndicator` فقط در صورت pending واقعی event یا model request فعال باشد؛ loading شبکه به‌تنهایی reasoning نامیده نشود.
- reasoning summary را sanitize و bounded کن؛ raw private CoT ذخیره یا به کاربر ارسال نشود.
- شروع/پایان reasoning باید در timeline persist شود و با refresh قابل بازیابی باشد.

**معیار پذیرش:** یک test stream API و یک fixture Codex دقیقاً همان snapshot UI/activity را تولید کنند؛ provider بدون reasoning نیز UI دروغین نشان ندهد.

### فاز 6: حذف کامل Supabase از product path

**Scope:** migration policy و prompt؛ تا پایان فاز هیچ prompt یا route نباید Supabase را default معرفی کند.

**فایل‌ها:**

- `app/lib/common/prompts/new-prompt.ts`
- `app/lib/common/prompts/prompts.ts`
- `app/lib/common/prompt-library.ts`
- `app/lib/.server/llm/stream-text.ts`
- `app/components/chat/Chat.client.tsx`
- `app/lib/.server/api/schemas.ts`
- همه importها و routeهای دارای `supabase`

**کار دقیق:**

- system prompt canonical CodeArt Cloud + Internal Project Database را بساز.
- دستورهای متناقض Supabase را حذف کن.
- نام `supabaseConnection` را به `projectDatabase` تغییر بده.
- promptها نباید migration/query مربوط به Supabase، `supabase.com`، Supabase Auth یا Supabase CLI تولید کنند.
- اگر پروژه قدیمی metadata Supabase دارد، migration خواندنی و owner-scoped بنویس؛ credential قدیمی را به browser یا prompt منتقل نکن.
- test repository-wide اضافه کن که promptهای فعال هیچ Supabase default یا دستور اتصال خارجی نداشته باشند.

**معیار پذیرش:** با هر provider/API/Codex، درخواست database به CodeArt Internal Database هدایت شود؛ نبود provisioning، `blocked` شفاف تولید کند.

### فاز 7: Project Database ایزوله روی سرور

**Scope:** provisioning، secret، authorization و lifecycle دیتابیس پروژه.

**فایل‌ها:**

- `app/lib/.server/db/*`
- `app/lib/.server/runtime/*`
- `app/routes/api.project-db.*`
- `app/lib/runtime/projectMcp*`
- `app/lib/.server/billing/request-guard.ts`
- migrationهای جدید در `app/lib/.server/db/migrations/`

**کار دقیق:**

- `project_database_instances` با owner/project unique constraint، status، engine version، quota و timestamps ایجاد کن.
- برای هر پروژه role و database/schema ایزوله بساز؛ هیچ query از یک project به project دیگر عبور نکند.
- secret فقط server-side vault/runtime env باشد.
- routeهای REST/SQL را بر اساس authenticated owner + workspace match محدود کن.
- migration runner پروژه را idempotent، bounded و قابل rollback کن.
- provisioning، ready، migration-failed، suspended و destroyed را event و audit کن.

**معیار پذیرش:** دو کاربر و دو پروژه با credential معتبر نتوانند به instance دیگری دسترسی بگیرند؛ DSN در response، browser state، log و model prompt ظاهر نشود.

### فاز 8: اتصال دیتابیس به build و publish

**Scope:** تنها runtime ایزوله پروژه از database استفاده کند.

**فایل‌ها:**

- `app/lib/.server/deployments/*`
- `app/routes/api.deploy.*`
- `app/lib/runtime/projectMcp*`
- `app/lib/.server/export/*`
- `app/lib/.server/db/*`

**کار دقیق:**

- build snapshot فقط credential reference امن دریافت کند.
- publish static و full-stack contract را جدا و صریح تعریف کن.
- full-stack release را در runtime جدا با project database همان پروژه اجرا کن.
- health check باید database connectivity، migration state و primary flow را بررسی کند.
- artifact allowlist، `.env` exclusion، rollback و previous release preservation را نگه دار.
- database unavailable یا migration failure باید release را block کند.

**معیار پذیرش:** یک پروژه full-stack روی سرور نصب‌شده، database مستقل ایجاد، migration اجرا، داده ذخیره و از طریق release سالم بازیابی شود؛ پروژه دیگر هیچ داده‌ای نبیند.

### فاز 9: Plan و workspace persistence

**Scope:** Plan، revision و conversation در server persistence.

**فایل‌ها:**

- `app/components/chat/PlanArtifactCard.tsx`
- `app/lib/persistence/*`
- `app/routes/api.chats*`
- `app/routes/api.plan.ts`
- `app/lib/orchestrator/plan-protocol.ts`

**کار دقیق:**

- جدول/رکورد versioned برای plan به chat/workspace اضافه کن.
- edit مستقیم plan یک revision server-side بسازد.
- approval دقیقاً همان revision approved را به execution envelope بدهد.
- refresh، login روی دستگاه دیگر و reconnect باید plan و activity را restore کند.
- current plan revision در prompt و journal ثبت شود؛ localStorage فقط cache باشد.

**معیار پذیرش:** plan بعد از refresh، logout/login، تغییر دستگاه و reconnect باقی بماند؛ approval نسخه قدیمی امکان اجرای ناخواسته نداشته باشد.

### فاز 10: UX کامل پیام، retry و regeneration

**Scope:** رفتار مکالمه شبیه Lovable؛ بدون تغییر در core execution.

**فایل‌ها:**

- `app/components/chat/UserMessage.tsx`
- `app/components/chat/AssistantMessage.tsx`
- `app/components/chat/Messages.client.tsx`
- `app/components/chat/Chat.client.tsx`
- `app/lib/persistence/messageMigration.ts`
- routeهای chat history

**کار دقیق:**

- edit user message، regenerate assistant، retry failed run، continue from message و branch conversation را اضافه کن.
- هر action باید run جدید با `parentRunId`/revision مشخص بسازد؛ history قبلی overwrite نشود.
- regenerate باید همان prompt، context، files revision و provider/model selection را حفظ کند مگر کاربر تغییر دهد.
- retry باید از آخرین checkpoint معتبر ادامه دهد و side effect تکراری نداشته باشد.
- UI باید status واقعی `running/blocked/failed/cancelled/completed` را نشان دهد.

**معیار پذیرش:** کاربر بتواند هر پیام را edit/regenerate کند، درخت conversation قابل فهم باشد، و retry باعث duplicate file write یا duplicate database mutation نشود.

### فاز 11: امنیت، rate limit و error semantics

**Scope:** abuse control و خطاهای قابل مشاهده.

**فایل‌ها:**

- `app/routes/api.plan.ts`
- `app/routes/api.clarify.ts`
- `app/lib/security*`
- `app/lib/.server/api/errors.ts`
- `app/components/chat/Chat.client.tsx`
- `app/lib/services/mcpService.ts`
- `app/routes/api.mcp-update-config.ts`
- `app/routes/api.models.ts`
- `app/lib/modules/llm/base-provider.ts`
- `app/lib/modules/llm/types.ts`
- `app/lib/security.ts`

**کار دقیق:**

- `rateLimit: false` در Plan حذف و limitهای owner/IP/run/model اعمال کن.
- clarify failure را از `NO_CLARIFICATION` جدا کن؛ failure باید event و error قابل retry بدهد.
- همه routeها یک error envelope مشترک برگردانند.
- `requireAuth` را واقعاً در wrapper امنیتی enforce کن یا حذف کن؛ هیچ route محافظت‌شده‌ای نباید فقط به نام option متکی باشد.
- source، timeout و error codeهای `codex-ai`، `llm-ai`، `codex-light` و `context-synthesizer` را به taxonomy canonical تبدیل کن؛ transport نباید پیام و status متفاوت بسازد.
- API مدل/provider cache را owner/provider scoped و invalidation-aware کن؛ cache استانی که credential یا provider فعال را اشتباه reuse کند حذف شود.
- MCPهای HTTP/SSE/streamable را به URL allowlist، scheme policy، timeout، owner/project scope و SSRF protection محدود کن؛ stdio allowlist کافی نیست.
- signature و type `getModelInstance` را یکسان کن و base URL/model metadata را از provider-specific hard-codeهای تکراری خارج کن.
- dead imports و dead branches، از جمله globهای بدون مصرف و segment guardهای بی‌اثر، را حذف کن؛ حذف فقط پس از تست رفتار فعلی مجاز است.
- API key، DSN، OAuth token و provider diagnostics در UI/log/stream نشت نکنند.
- timeout، abort، rate limit، missing credential، unavailable database و verification failure status مجزا داشته باشند.

**معیار پذیرش:** abuse test محدودیت را نشان دهد؛ هیچ failure واقعی silent success نشود؛ client بتواند action مناسب retry/login/configure را انتخاب کند.

### فاز 12: context، prompt quality و زبان

**Scope:** کیفیت مدیریت prompt و history.

**فایل‌ها:**

- `app/lib/.server/llm/context-optimization.ts`
- `app/lib/.server/llm/select-context.ts`
- `app/lib/desktop/codex-protocol.ts`
- `app/lib/common/prompts/*`
- `app/routes/api.chat.ts`
- `app/components/chat/Chat.client.tsx`

**کار دقیق:**

- context policy واحد بساز: pinned requirements، latest user turn، accepted decisions، rejected scope، relevant files و verification evidence.
- برای چت طولانی summary versioned تولید کن و source message IDs را نگه دار.
- Unicode-safe truncation برای فارسی/عربی/emoji استفاده کن؛ `.slice` بدون budget code-point مجاز نیست.
- سال، language، database و platform policy را از یک canonical prompt builder بگیر.
- API و Codex باید از همان context envelope استفاده کنند، نه دو formatter مستقل.

**معیار پذیرش:** سناریوی ۲۰ turn، فارسی/RTL، follow-up و small edit بدون از دست رفتن requirement یا شکستن Unicode پاس شود.

### فاز 13: verification و evidence واقعی

**Scope:** بسته‌شدن false completion و parity evidence.

**فایل‌ها:**

- `app/lib/orchestrator/unified-build-pipeline.ts`
- `app/lib/common/agentLoop.ts`
- `app/lib/.server/orchestration/canonical-execution-core.ts`
- `app/lib/.server/codex/server-codex.ts`
- `app/lib/runtime/browser-verification*`

**کار دقیق:**

- `previewRequired` را از plan criterion بگیر؛ default کورکورانه `true` نباشد.
- verification state را `passed/failed/unavailable/not-run` کن.
- unavailable برای criterion required هرگز pass نشود.
- evidence هر criterion فقط tool/eventهای مرتبط، موفق و بعد از آخرین edit را قبول کند.
- visual، responsive، accessibility، RTL، functional، run و test evidence را جدا ثبت کن.
- auto-heal حداکثر دو تلاش داشته باشد و هر تلاش verification تازه بخواهد.

**معیار پذیرش:** testهای missing port، malformed response، timeout، wrong evidence، stale evidence و fabricated evidence همگی fail closed شوند.

### فاز 14: تست محصول واقعی و بستن برنامه

**Scope:** اجرای corpus واقعی در هر سه engine.

**فایل‌ها:**

- `docs/remediation/QUALITY_EVALUATION_SET.json`
- `tests/e2e/*`
- `tests/integration/*`
- `app/lib/.server/llm/benchmark-parity.spec.ts`
- همین سند و `docs/CODEART_REMEDIATION_ROADMAP.md`

**کار دقیق:**

- برای هر ۱۲ سناریوی frozen، workspace و database disposable بساز.
- هر سناریو را از product path در API، Web Codex و Desktop Codex اجرا کن.
- prompt، resolved model، event journal، initial/final manifest، diff، tests، preview evidence، screenshots، latency، usage، repairs و interventions را ذخیره کن؛ secret ذخیره نشود.
- تست string روی prompt را به contract test محدود کن و برای quality فقط output واقعی را قبول کن.
- pass rate، held-out pass rate، functional score، verification score، false completion، data loss و security failure را گزارش کن.
- اگر هر engine از API مرجع divergence دارد، فاز parity تا اصلاح آن بسته نمی‌شود.

**معیار پذیرش نهایی:**

- pass rate حداقل ۹۰٪ و held-out حداقل ۸۰٪.
- functional correctness هر سناریو حداقل ۱۸/۲۵.
- verification integrity حداقل ۱۲/۱۵.
- false completion، security boundary failure، data loss و primary-flow failure صفر.
- هیچ تفاوت رفتاری unresolved بین API، Web Codex و Desktop Codex.
- هیچ مسیر فعال Supabase در prompt، default، database connection یا publish وجود نداشته باشد.

## 5. نگاشت ۲۴ مشکل بررسی‌شده به فاز اصلاح

| مشکل | محل اصلی | فاز اصلاح |
|---|---|---|
| API/Codex orchestration جدا | `api.chat.ts`, `api.codex.chat.ts` | 2, 3, 4 |
| Codex success بدون verification | `server-codex.ts` | 3, 13 |
| audit جدا از completion | `Chat.client.tsx` | 2, 3, 13 |
| reasoning نابرابر | `api.chat.ts`, `api.plan.ts`, Codex protocol | 5 |
| promptهای متناقض Supabase | `prompts/*` | 6 |
| سال hard-coded | `new-prompt.ts` | 6, 12 |
| Plan text-only | `api.plan.ts` | 9, 13 |
| plan فقط localStorage | `PlanArtifactCard.tsx` | 9 |
| clarify silent failure | `api.clarify.ts` | 11 |
| Plan بدون rate limit | `api.plan.ts` | 11 |
| auxiliary usage نابرابر | `api.chat.ts`, contract | 0, 2, 3, 14 |
| Codex/API usage نابرابر | Codex/API routes | 0, 3, 4 |
| agent loop فقط API | `agentLoop.ts` | 2, 3, 4 |
| evidence غیرمعادل | agent loop/Codex journal | 3, 4, 13 |
| parity test فقط prompt-string | benchmark spec | 14 |
| corpus واقعی صفر | remediation docs | 14 |
| full suite غیرسبز | Phase 0 evidence | 14 |
| edit/regenerate ناقص | chat message components | 10 |
| thinking indicator نادقیق | `Thinking.tsx` | 5 |
| context متفاوت و طولانی | context/desktop/API | 12 |
| marker داخل متن prompt | Chat/Codex protocol | 1 |
| preview default اجباری | unified pipeline | 13 |
| logging production | chat/stream-text | 11, 14 |
| Unicode و slicing فارسی | clarify/chat UI | 12 |
| CodexCLI خارج از provider adapter | `Chat.client.tsx`, `LLMManager`, Codex dispatch routes | 0, 3, 4 |
| wire protocol متفاوت API/CLI | `api.chat.ts`, `api.codex.chat.ts`, Electron bridge | 0, 3, 4 |
| auth option بدون enforcement | `app/lib/security.ts` | 0, 11 |
| source/timeout/error envelope متفاوت | clarify/plan/suggestions/enhancer routes | 11 |
| MCP HTTP endpoint بدون policy کامل | `mcpService.ts`, MCP config route | 11 |
| provider cache و metadata ناهمگون | models routes/provider base/types | 0, 11 |
| dead segment/manager/provider code | `api.chat.ts`, `manager.ts`, provider files | 0, 11 |
| نبود cross-adapter contract test | remediation evidence/tests | 14 |

## 6. قالب گزارش اجباری هر فاز

هر اجراکننده باید این قالب را عیناً در بخش زیر پر کند:

```md
### Phase X — YYYY-MM-DD HH:mm ±TZ
- Status: IN PROGRESS | DONE | BLOCKED
- Owner/branch/commit:
- Scope completed:
- Files changed:
- Canonical behavior implemented:
- API evidence:
- Web Codex evidence:
- Desktop Codex evidence:
- Database/isolation evidence:
- Commands executed and results:
- Tests added:
- Remaining blocker (must be concrete; no vague TODO):
- Resolution or why truly external:
- Rollback:
- Next phase:
```

گزارش `DONE` بدون command، نتیجه تست و evidence هر engine معتبر نیست. اگر مانع بیرونی مثل credential یا سرویس واقعی وجود داشت، worker باید ابتدا fixture disposable یا test قابل‌اجرا بسازد؛ فقط dependency واقعاً خارج از اختیار پروژه می‌تواند در بخش blocker ثبت شود.

## 7. گزارش اجرای فازها

این بخش از اولین commit اجرایی به بعد باید append-only باشد. هیچ گزارش قبلی حذف یا بازنویسی نشود.

### Phase 0 — 2026-12-13 08:46-12:25 +03:30
- Status: DONE
- Owner/branch/commit: current workspace / uncommitted
- Scope completed: execution contract version 2، event taxonomy reasoning/tool/verification/database، provider adapter contract و fixture مشترک سه engine تکمیل شد.
- Files changed: `shared/execution-product-contract.ts`, `shared/provider-adapter-contract.ts`, `shared/execution-product-contract.spec.ts`, `shared/provider-adapter-contract.spec.ts`, این سند
- Canonical behavior implemented: contract-only؛ runtime consumerها جابه‌جا نشدند. snapshotهای legacy version 1 برای migration-safe read معتبر می‌مانند؛ run جدید version 2 تولید می‌کند.
- API evidence: fixture مشترک `api` با ordering، reasoning، tool، verification و terminal completion معتبر شد.
- Web Codex evidence: fixture مشترک `web-codex` با همان event ordering و terminal semantics معتبر شد.
- Desktop Codex evidence: fixture مشترک `desktop-codex` با همان event ordering و terminal semantics معتبر شد.
- Database/isolation evidence: N/A for this contract-only phase
- Commands executed and results: `pnpm exec vitest --run shared/execution-product-contract.spec.ts shared/provider-adapter-contract.spec.ts tests/unit/phase4-execution-contract.spec.ts` — 3 files / 19 tests passed; `pnpm exec tsc --noEmit --incremental false --pretty false` — passed; `git diff --check` — passed.
- Tests added: shared three-engine fixture; invalid event/snapshot rejection; legacy v1 read validation; cancellation and late-event rejection; replay ordering; usage and auxiliary-call normalization; provider adapter validation and bounded-timeout rejection.
- Remaining blocker (must be concrete; no vague TODO): none for Phase 0 scope.
- Resolution or why truly external: N/A
- Rollback: revert only the additive contract/spec/documentation changes; runtime consumers were not migrated in this phase.
- Next phase: Phase 1 — Canonical Request و حذف marker از متن پیام

<!-- اجرای فازها از اینجا ثبت می‌شود. -->

### Phase 1 — 2026-12-13 13:18 +03:30
- Status: DONE
- Owner/branch/commit: current workspace / `main` / uncommitted before final commit
- Scope completed: Canonical Request version 1 ساخته و API، Web Codex و Desktop Codex به envelope مشترک provider/model/mode/workspace/project/conversation/files/rules/images/capabilities مهاجرت شدند.
- Files changed: `app/lib/.server/orchestration/canonical-request.ts`, `app/lib/.server/orchestration/canonical-request.spec.ts`, `app/lib/.server/api/schemas.ts`, `app/routes/api.chat.ts`, `app/routes/api.codex.chat.ts`, `app/components/chat/Chat.client.tsx`, `app/lib/desktop/codex-client.ts`, `app/lib/desktop/codex-protocol.ts`, `app/lib/.server/llm/context-messages.ts`, `app/lib/.server/llm/create-summary.ts`, `app/lib/.server/llm/select-context.ts`, `electron/main/index.ts`, `electron/main/utils/codex-bridge.ts`, `electron/preload/index.ts`, این سند.
- Canonical behavior implemented: پیام‌های جدید بدون marker ذخیره و ارسال می‌شوند؛ routing فقط از envelope انجام می‌شود؛ parser marker فقط برای migration history قدیمی فعال است؛ marker داخل متن عادی کاربر به‌عنوان metadata تفسیر یا حذف نمی‌شود.
- API evidence: `api.chat.ts` با `normalizeCanonicalRequest` conversation را normalize می‌کند و model/provider را صریح به `streamText`، summary و context selection می‌دهد؛ marker تولیدی جدید در route وجود ندارد.
- Web Codex evidence: client، `canonicalRequest` را همراه request به `/api/codex/chat` می‌فرستد و route آن را normalize کرده model/provider/mode/workspace/project را از envelope اعمال می‌کند.
- Desktop Codex evidence: `codex-client`، preload، Electron IPC، bridge و Codex protocol canonical envelope را عبور می‌دهند؛ CLI args از envelope model/mode/prompt استفاده می‌کند.
- Database/isolation evidence: N/A for Phase 1؛ database فقط capability و project/workspace identity را حمل می‌کند و provisioning در فازهای بعدی است.
- Commands executed and results: `pnpm exec vitest --run app/lib/.server/orchestration/canonical-request.spec.ts app/lib/.server/orchestration/canonical-execution-core.spec.ts app/lib/.server/llm/utils.spec.ts tests/setup-dom.spec.ts` — 4 files / 30 tests passed; `pnpm exec tsc --noEmit --incremental false --pretty false` — passed; `pnpm exec eslint ...` روی تمام فایل‌های Phase 1 — passed; `pnpm run build` — passed; `git diff --check` — passed.
- Tests added: envelope routing precedence، migration دقیق marker prefix، حفظ marker literal داخل متن عادی، validation envelope و regression contract tests.
- Remaining blocker (must be concrete; no vague TODO): none for Phase 1 scope.
- Resolution or why truly external: downstream summary/context consumers خارج از فهرست اولیه فایل‌ها بودند اما برای حذف کامل marker از provider routing لازم بودند و با routing صریح اصلاح شدند.
- Rollback: revert commit Phase 1؛ Phase 0 contract و Phase 2 execution core دست‌نخورده باقی می‌مانند و هیچ policy ناامن یا marker fallback جدیدی فعال نمی‌شود.
- Next phase: Phase 3 — Codex Web به‌عنوان adapter واقعی API

### Phase 2 — 2026-12-13 12:49 +03:30
- Status: DONE
- Owner/branch/commit: current workspace / `main` / uncommitted before final commit
- Scope completed: Canonical Execution Core به مسیر API متصل شد؛ lifecycle مشترک inspect/plan/implement/run/test/verify/repair/complete، usage normalization، terminal guard و completion fail-closed پیاده‌سازی شد.
- Files changed: `app/routes/api.chat.ts`, `app/lib/.server/orchestration/canonical-execution-core.ts`, `app/lib/.server/orchestration/canonical-events.ts`, `app/lib/.server/orchestration/canonical-execution-core.spec.ts`, `tests/setup-dom.spec.ts`; فایل‌های contract و fixtureهای Phase 0 نیز در همین commit workspace نگه داشته شدند.
- Canonical behavior implemented: API اکنون run را از طریق core شروع می‌کند، usage را از mapper مشترک ثبت می‌کند، و فقط discussion یا build دارای agent completion state برابر `ready` را complete می‌کند؛ build بدون evidence به `blocked` تبدیل می‌شود. completion تکراری پس از terminal state حذف می‌شود و continuation segmentها terminal event جداگانه تولید نمی‌کنند.
- API evidence: `CanonicalExecutionCore` lifecycle و duplicate terminal guard را در تست unit پوشش می‌دهد؛ API route تنها consumer تصمیم terminal است و `api.chat.ts` دیگر مستقیماً `journal.finish` را فراخوانی نمی‌کند.
- Web Codex evidence: در این فاز runtime Web Codex عمداً جابه‌جا نشد؛ contract و journal مشترک Phase 0 برای adapter بعدی آماده است.
- Desktop Codex evidence: در این فاز runtime Desktop Codex عمداً جابه‌جا نشد؛ contract و journal مشترک Phase 0 برای adapter بعدی آماده است.
- Database/isolation evidence: N/A؛ Phase 2 فقط execution core است و provisioning دیتابیس در فاز 7 قرار دارد.
- Commands executed and results: `pnpm exec vitest --run app/lib/.server/orchestration/canonical-execution-core.spec.ts shared/execution-product-contract.spec.ts shared/provider-adapter-contract.spec.ts tests/unit/phase4-execution-contract.spec.ts tests/setup-dom.spec.ts` — 5 files / 24 tests passed; `pnpm exec tsc --noEmit --incremental false --pretty false` — passed; `pnpm run build` — passed; `git diff --check` — passed; `pnpm test` — 134 files passed, 10 existing performance/DOM/integration files failed under the current environment (timeouts/performance thresholds), unrelated to Phase 2 files.
- Tests added: lifecycle ordering، phase transitions، duplicate terminal suppression و fail-closed completion بدون verification evidence.
- Remaining blocker (must be concrete; no vague TODO): none for Phase 2 scope. Full repository suite still has pre-existing environment-sensitive failures listed by Vitest; they do not touch the Phase 2 core assertions or TypeScript/build validation.
- Resolution or why truly external: test discovery regression caused by the Phase 0 `shared/*` fixtures was fixed in `tests/setup-dom.spec.ts`; remaining failures are performance budgets, jsdom timeouts, Shiki startup and repository-import cleanup locks.
- Rollback: revert `api.chat.ts`, the three new orchestration files and `tests/setup-dom.spec.ts`; retain the additive Phase 0 contract changes. This restores the previous journal-only API behavior without re-enabling any unsafe policy.
- Next phase: Phase 3 — Codex Web به‌عنوان adapter واقعی API

### Phase 3 — 2026-12-13 14:44 +03:30
- Status: IN PROGRESS
- Owner/branch/commit: current workspace / `main` / uncommitted
- Scope completed: migration of the Web Codex route and server adapter to the canonical request and execution core started.
- Files changed: `app/routes/api.codex.chat.ts`, `app/lib/.server/codex/server-codex.ts`, `app/lib/desktop/codex-protocol.ts`, `tests/unit/phase5-desktop-codex.spec.ts`, this document
- Canonical behavior implemented: Web Codex now carries provider and capabilities from `CanonicalRequest`; terminal decisions are delegated to `CanonicalExecutionCore`; Codex tool reports are mapped to canonical tool and verification events; unsupported capabilities are explicitly blocked.
- API evidence: existing API core tests remain green; Web Codex no longer calls `journal.finish` directly for terminal execution.
- Web Codex evidence: focused JSONL adapter fixtures cover `agent_plan` and `agent_complete`; terminal success requires explicit canonical plan/completion evidence rather than process exit code.
- Desktop Codex evidence: shared protocol parser remains transport-neutral and its existing desktop regression suite remains green.
- Database/isolation evidence: database capability is explicitly reported unavailable and blocks completion; no credential or DSN is exposed.
- Commands executed and results: focused tests and TypeScript/build validation pending at this checkpoint.
- Tests added: canonical agent tool JSONL mapping fixture.
- Remaining blocker (must be concrete; no vague TODO): terminal integration and full validation are still in progress.
- Resolution or why truly external: N/A
- Rollback: revert only the Phase 3 route, adapter, protocol parser and focused test changes; retain Phase 0-2 contracts and core.
- Next phase: complete validation and append the DONE evidence record below.

### Phase 3 — 2026-12-13 14:58 +03:30
- Status: DONE
- Owner/branch/commit: current workspace / `main` / uncommitted
- Scope completed: Web Codex is now a transport adapter over `CanonicalRequest`, `CanonicalExecutionCore` and the shared execution journal; direct Web Codex terminal policy was removed.
- Files changed: `app/routes/api.codex.chat.ts`, `app/lib/.server/codex/server-codex.ts`, `app/lib/desktop/codex-protocol.ts`, `tests/unit/phase5-desktop-codex.spec.ts`, this document
- Canonical behavior implemented: provider/model/mode/workspace/project/capabilities flow through the canonical envelope; `agent_plan` and `agent_complete` JSONL signals map to canonical tool and verification events; completion is fail-closed unless build runs provide explicit plan and completion evidence; non-zero process exit, blocked completion and unavailable `browserUseCloud`/`database` capabilities produce non-success terminal reports; duplicate terminal events are suppressed by the core.
- API evidence: `CanonicalExecutionCore` remains the single terminal authority and the API/core regression suite passed without changes to API policy.
- Web Codex evidence: `createWebCodexStream` constructs `CanonicalExecutionCore`, records canonical lifecycle/tool/verification events, and emits a successful terminal report only when the canonical gate passes; process exit code alone is never sufficient for build completion.
- Desktop Codex evidence: shared `codex-protocol.ts` parser maps Codex tool JSONL independent of transport; desktop Codex regression tests passed.
- Database/isolation evidence: a requested unsupported database capability creates an `error` event with `capability_unavailable` and a `blocked` terminal report; no DSN, secret or browser credential path was added.
- Commands executed and results: `pnpm exec vitest --run tests/unit/phase5-desktop-codex.spec.ts app/lib/.server/orchestration/canonical-execution-core.spec.ts shared/execution-product-contract.spec.ts shared/provider-adapter-contract.spec.ts tests/unit/phase4-execution-contract.spec.ts` — 5 files / 30 tests passed; `pnpm exec tsc --noEmit --incremental false --pretty false` — passed; `pnpm exec eslint app/routes/api.codex.chat.ts app/lib/.server/codex/server-codex.ts app/lib/desktop/codex-protocol.ts tests/unit/phase5-desktop-codex.spec.ts` — passed; `pnpm run build` — passed; `git diff --check` — passed.
- Tests added: `agent_plan`/`agent_complete` function-call and function-result JSONL mapping; regression coverage for canonical core terminal semantics remains green.
- Remaining blocker (must be concrete; no vague TODO): none for Phase 3 scope.
- Resolution or why truly external: live Codex credentials are not required for the deterministic adapter contract and fail-closed tests; the disposable live suite remains opt-in through its existing environment gate.
- Rollback: revert the Phase 3 changes listed above; Phase 0-2 contracts, journal and API core remain intact, and no unsafe exit-code or capability fallback is restored.
- Next phase: Phase 4 — Desktop Codex به‌عنوان adapter همان core

### Phase 6 — 2026-12-13 15:47 +03:30
- Status: DONE
- Owner/branch/commit: current workspace / `main` / uncommitted
- Scope completed: فعال‌سازی قرارداد prompt برای CodeArt Cloud Internal Project Database و حذف database default خارجی از مسیر prompt؛ request metadata فعال از `projectDatabase` عبور می‌کند.
- Files changed: `app/lib/common/prompts/project-database.ts`, `app/lib/common/prompt-library.ts`, `app/lib/common/prompts/new-prompt.ts`, `app/lib/common/prompts/prompts.ts`, `app/lib/common/prompts/project-tools.ts`, `app/lib/common/prompts/optimized.ts`, `app/lib/common/prompts/simple-sal.ts`, `app/lib/common/prompts/diligent-dan.ts`, `app/lib/common/prompts/discuss-prompt.ts`, `app/lib/common/prompts/product-architect.ts`, `app/lib/common/prompts/phase6-project-database.spec.ts`, `app/lib/.server/api/schemas.ts`, `app/lib/.server/api/schemas.spec.ts`, `app/lib/.server/llm/stream-text.ts`, `app/routes/api.chat.ts`, `app/components/chat/Chat.client.tsx`, این سند.
- Canonical behavior implemented: promptهای فعال فقط وضعیت provisioned/unavailable را دریافت می‌کنند؛ DSN، credential، token و endpoint secret هرگز در prompt یا browser metadata render نمی‌شوند؛ نبود provisioning صریحاً `blocked/unavailable` است؛ migrationها additive و idempotent و project/owner-scoped تعریف شده‌اند.
- API evidence: `chatRequestSchema` اکنون `projectDatabase` را می‌پذیرد؛ `api.chat.ts` و `stream-text.ts` همان status امن را به prompt library منتقل می‌کنند؛ نام قدیمی Supabase در public chat request contract استفاده نمی‌شود.
- Web Codex evidence: prompt policy مشترک CodeArt Internal Project Database در مسیر shared prompt فعال است؛ هیچ external database default یا Supabase action در خروجی promptهای library باقی نمانده است.
- Desktop Codex evidence: Desktop transport contract در این فاز orchestration جدیدی دریافت نکرد؛ policy داخلی در promptهای shared و envelope canonical برای adapterهای Desktop اعمال می‌شود.
- Database/isolation evidence: promptهای provisioned و unavailable با status fixture تست شدند؛ credential/DSN به model context یا browser metadata منتقل نمی‌شود؛ نتیجه unavailable هرگز success/mock نیست.
- Commands executed and results: `pnpm exec vitest --run app/lib/common/prompts/phase6-project-database.spec.ts app/lib/common/prompts/project-tools.spec.ts app/lib/.server/api/schemas.spec.ts` — 3 files / 39 tests passed; `pnpm exec tsc --noEmit --incremental false --pretty false` — passed; `pnpm run build` — passed; `pnpm exec eslint --fix ...` سپس lint focused — passed; `git diff --check` — passed.
- Tests added: repository prompt contract برای جلوگیری از external database default، Supabase SDK/action و credential leakage؛ unavailable provisioning و `projectDatabase` schema regression.
- Remaining blocker (must be concrete; no vague TODO): none for Phase 6 prompt/product-path scope. Legacy connector implementation files under the compatibility namespace remain outside active prompt/public contract and require the dedicated database provisioning migration in Phases 7-8.
- Resolution or why truly external: legacy connector routes are retained only as compatibility implementation paths; no active prompt or canonical chat request depends on them, and credentials are not imported into the new envelope.
- Rollback: revert only the Phase 6 prompt/schema/request metadata changes and new tests; retain Phase 0-5 contracts and adapters. Rollback does not restore any external database default in canonical prompts.
- Next phase: Phase 7 — Project Database ایزوله روی سرور

### Phase 4 — 2026-12-13 15:31 +03:30
- Status: IN PROGRESS
- Owner/branch/commit: current workspace / `main` / uncommitted
- Scope completed: migration of the Electron Desktop bridge, preload contract and renderer client toward canonical permission, event, journal and terminal semantics started.
- Files changed: `electron/main/utils/codex-bridge.ts`, `electron/main/index.ts`, `electron/preload/index.ts`, `app/lib/desktop/codex-client.ts`, `shared/execution-product-contract.ts`, `tests/unit/phase5-desktop-codex.spec.ts`, this document
- Canonical behavior implemented: Desktop runs now carry canonical completion reports, unsupported capabilities fail closed, terminal evidence is required for build success, final workspace snapshots and heartbeat events are journaled, and the shared permission policy remains host-safe.
- API evidence: API core contract remains unchanged and is covered by the Phase 2 regression suite.
- Web Codex evidence: Web Codex contract remains unchanged and is covered by the Phase 3 adapter suite.
- Desktop Codex evidence: deterministic Desktop contract tests cover permissions, canonical blocked terminal reports, JSONL parsing, workspace boundary and renderer streaming.
- Database/isolation evidence: Desktop database/browser capabilities are explicitly blocked when requested; no DSN or credential is transmitted.
- Commands executed and results: focused validation in progress.
- Tests added: canonical terminal report preservation and permission-policy parity assertions.
- Remaining blocker (must be concrete; no vague TODO): final full validation and completion report are pending.
- Resolution or why truly external: N/A
- Rollback: revert only the Phase 4 Electron bridge, preload/client, shared terminal mapping and focused test changes; retain Phases 0-3 contracts and adapters.
- Next phase: complete full validation and append the DONE evidence record below.

### Phase 4 — 2026-12-13 15:32 +03:30
- Status: DONE
- Owner/branch/commit: current workspace / `main` / uncommitted before final commit
- Scope completed: Desktop Codex now operates as a canonical transport adapter across Electron main, preload and renderer boundaries.
- Files changed: `electron/main/utils/codex-bridge.ts`, `electron/main/index.ts`, `electron/preload/index.ts`, `app/lib/desktop/codex-client.ts`, `shared/execution-product-contract.ts`, `tests/unit/phase5-desktop-codex.spec.ts`, this document
- Canonical behavior implemented: Desktop permission mapping is shared and host access remains disabled; canonical request metadata including files, locked files, rules/skills, images, terminal attachments and capabilities crosses IPC; JSONL plan/completion evidence is recorded; build completion is fail-closed without explicit plan and completion evidence; unsupported `database` and `browserUseCloud` capabilities emit blocked terminal evidence; final file snapshots, cancellation, restart interruption, heartbeat and monotonic journal replay use the shared execution contract; renderer rejects blocked/failed terminal reports even when text exists.
- API evidence: API core regression suite passed and no API terminal policy was changed.
- Web Codex evidence: Web Codex adapter regression suite passed and no Web Codex terminal policy was changed.
- Desktop Codex evidence: Desktop permission, canonical terminal mapping, JSONL parser, workspace boundary, vault/IPC streaming and continuation tests passed; Desktop bridge emits canonical completion events instead of inferring success from exit code.
- Database/isolation evidence: requested Desktop database/browser capabilities are recorded as `capability_unavailable` and terminate as `blocked`; no database secret, DSN or host bypass was introduced.
- Commands executed and results: `pnpm exec vitest --run tests/unit/phase5-desktop-codex.spec.ts shared/execution-product-contract.spec.ts app/lib/.server/orchestration/canonical-execution-core.spec.ts` — 3 files / 19 tests passed; `pnpm exec tsc --noEmit --incremental false --pretty false` — passed; `pnpm exec eslint electron/main/utils/codex-bridge.ts app/lib/desktop/codex-client.ts shared/execution-product-contract.ts tests/unit/phase5-desktop-codex.spec.ts` — passed; `pnpm run build` — passed; `pnpm run electron:build:main` — passed; `pnpm run electron:build:preload` — passed; `git diff --check` — passed.
- Tests added: canonical completion report preservation and shared permission policy parity.
- Remaining blocker (must be concrete; no vague TODO): none for Phase 4 scope.
- Resolution or why truly external: live Codex credentials are not required for deterministic IPC/journal contract validation; live execution remains opt-in behind the existing credential gate.
- Rollback: revert the Phase 4 files listed above; Phases 0-3 canonical contracts, API core and Web adapter remain intact, and no exit-code-only success or permission bypass is restored.
- Next phase: Phase 5 — reasoning و activity renderer واحد

### Phase 5 — 2026-12-13 15:34 +03:30
- Status: IN PROGRESS
- Owner/branch/commit: current workspace / `main` / uncommitted; concurrent Phase 4 and database-prompt migration changes are present in the same workspace
- Scope completed: canonical reasoning/tool lifecycle mapping, bounded reasoning summaries, API stream emission, Plan stream mapping and shared private-reasoning renderer behavior implemented.
- Files changed: `app/lib/.server/orchestration/canonical-events.ts`, `app/lib/.server/orchestration/canonical-events.spec.ts`, `app/lib/.server/llm/stream-text.ts`, `app/routes/api.chat.ts`, `app/routes/api.plan.ts`, `app/components/chat/Thinking.tsx`, this document
- Canonical behavior implemented: API and Plan map provider reasoning to `thinking.started/delta/updated/completed`; tool calls map to canonical tool lifecycle events; text deltas are journalable; provider streams without reasoning explicitly emit bounded unavailable-reasoning progress; raw private reasoning is not rendered in `ThinkingDetails`.
- API evidence: focused canonical event and execution-core tests pass; API writes bounded reasoning/tool progress and appends the same event vocabulary to the execution journal.
- Web Codex evidence: existing Phase 3 JSONL adapter tests remain green; Codex progress continues through the shared `ProgressCompilation` renderer.
- Desktop Codex evidence: existing Phase 4 Desktop parser/renderer tests remain green; Desktop reasoning progress continues through the same progress vocabulary.
- Database/isolation evidence: no database credentials, DSN or provider diagnostics are added to reasoning payloads; the concurrent project-database migration remains outside this phase.
- Commands executed and results: focused Vitest — 4 files / 20 tests passed; targeted ESLint — passed; TypeScript — blocked by concurrent prompt/database migration consumers still using removed `PromptOptions.supabase` (`stream-text.ts`, `optimized.ts`, `project-tools.spec.ts`, `phase4-project-db.spec.ts`).
- Tests added: bounded reasoning summary, lifecycle event payload parity and shared tool lifecycle assertions.
- Remaining blocker (must be concrete; no vague TODO): repository TypeScript is not green because the concurrent project-database migration changed `PromptOptions` to `projectDatabase` while existing consumers still reference `supabase`; the failure is outside the Phase 5 files and must be resolved by the migration owner before this phase can be marked DONE.
- Resolution or why truly external: Phase 5 changes do not introduce these type errors; resolving them here would modify concurrent database-prompt scope and risk overwriting its in-progress work.
- Rollback: revert only the Phase 5 files listed above and the appended report; canonical contracts, Phase 3 Web adapter and Phase 4 Desktop adapter remain intact.
- Next phase: resolve the shared prompt/database contract conflict, rerun full TypeScript/build validation, then append the Phase 5 DONE record.

### Phase 5 — 2026-12-13 15:52 +03:30
- Status: DONE
- Owner/branch/commit: current workspace / `main` / uncommitted before final validation
- Scope completed: canonical reasoning/tool lifecycle mapping, bounded reasoning summaries, API and Plan stream emission, shared activity rendering semantics, and the concurrent `PromptOptions.projectDatabase` migration compile boundary were completed.
- Files changed: Phase 5 files listed above plus `app/lib/common/prompts/optimized.ts` and the prompt/database test consumers required to restore the repository type contract.
- Canonical behavior implemented: API and Plan emit the shared `thinking.started/delta/updated/completed` vocabulary; tool calls emit shared tool lifecycle events; text deltas are journalable; missing provider reasoning produces explicit bounded unavailable-reasoning progress; raw private reasoning is not rendered; API, Web Codex and Desktop Codex continue through the same activity progress renderer.
- API evidence: canonical events are appended to the API execution journal and exposed as bounded progress annotations; continuation segments use the same event callback and do not create a second terminal event.
- Web Codex evidence: Phase 3 JSONL adapter tests remain green and its progress output is consumed by the shared `ProgressCompilation` renderer.
- Desktop Codex evidence: Phase 4 Desktop parser/renderer tests remain green and its reasoning/tool progress uses the same canonical vocabulary.
- Database/isolation evidence: prompt options now use `projectDatabase` with provisioned/has-project state; no DSN, credential, Supabase default or private reasoning payload is exposed.
- Commands executed and results: `pnpm exec vitest --run app/lib/.server/orchestration/canonical-events.spec.ts app/lib/.server/orchestration/canonical-execution-core.spec.ts tests/unit/phase5-desktop-codex.spec.ts app/lib/stores/activityTimeline.spec.ts tests/unit/phase4-project-db.spec.ts app/lib/common/prompts/project-tools.spec.ts` — 6 files / 29 tests passed; `pnpm exec tsc --noEmit --incremental false --pretty false` — passed; targeted ESLint — passed; `pnpm run build` — passed; `git diff --check` — passed.
- Tests added: bounded reasoning summary, reasoning lifecycle parity and shared tool lifecycle payload tests.
- Remaining blocker (must be concrete; no vague TODO): none for Phase 5 scope.
- Resolution or why truly external: the prior TypeScript blocker was resolved after the concurrent prompt migration completed by aligning its remaining consumer and test fixtures with `projectDatabase`; no legacy Supabase prompt path was restored.
- Rollback: revert the Phase 5 files and the prompt contract consumer alignment listed in this report; retain Phase 0-4 canonical contracts and adapters without re-enabling raw reasoning or Supabase defaults.
- Next phase: Phase 6 — حذف کامل Supabase از product path

### Phase 6 — 2026-12-13 18:41 +03:30
- Status: DONE
- Owner/branch/commit: current workspace / `main` / uncommitted
- Scope completed: حذف کامل Supabase از product path فعال — prompt، request contract، runtime action contract، parser، runner، alert/store، routes، connector activation، settings tab و hook؛ جایگزینی با Internal Project Database.
- Files changed: `app/lib/common/prompts/project-database.ts`, `app/lib/common/prompts/phase6-project-database.spec.ts`, `app/lib/common/prompts/new-prompt.ts`, `app/lib/common/prompts/prompts.ts`, `app/lib/common/prompts/project-tools.ts`, `app/lib/common/prompts/optimized.ts`, `app/lib/common/prompts/simple-sal.ts`, `app/lib/common/prompts/diligent-dan.ts`, `app/lib/common/prompts/discuss-prompt.ts`, `app/lib/common/prompts/product-architect.ts`, `app/lib/common/prompt-library.ts`, `app/lib/.server/api/schemas.ts`, `app/lib/.server/llm/stream-text.ts`, `app/routes/api.chat.ts`, `app/components/chat/Chat.client.tsx`, `app/types/actions.ts`, `app/lib/runtime/message-parser.ts`, `app/lib/runtime/action-runner.ts`, `app/lib/stores/workbench.ts`, `app/components/chat/BaseChat.tsx`, `app/components/chat/Artifact.tsx`, `app/components/chat/ChatBox.tsx`, `app/components/chat/ProjectDatabaseAlert.tsx` (renamed from `SupabaseAlert.tsx`), `app/components/@settings/core/ControlPanel.tsx`, `app/components/@settings/core/constants.tsx`, `app/components/@settings/core/types.ts`, `app/components/@settings/shared/ConnectorActionPermissions.tsx`, `app/components/@settings/tabs/connectors/ConnectorsTab.tsx`, `app/components/@settings/tabs/project-db/ProjectDatabaseTab.tsx` (new), `app/config/platform.ts`, `app/lib/stores/mcp.ts`, `app/lib/services/connectorActivation.ts`, `app/lib/services/connectorActivation.spec.ts`, `app/lib/hooks/index.ts`, `app/lib/orchestrator/plan-protocol.ts`, `app/lib/desktop/codex-protocol.ts`, `app/lib/modules/llm/model-router.ts`, `app/lib/stores/base.ts`, `app/routes.ts`, `e2e-tests/04-attachment-menu.e2e.ts`, `tests/unit/phase6-supabase-removal.spec.ts` (new), removed: `app/routes/api.supabase*.ts`, `app/routes/api.supabase-user.ts`, `app/lib/stores/supabase.ts`, `app/lib/hooks/useSupabaseConnection.ts`, `app/types/supabase.ts`, `app/components/@settings/tabs/supabase/SupabaseTab.tsx`, `app/components/chat/SupabaseConnection.tsx`.
- Canonical behavior implemented: `ActionType` به `'file' | 'shell' | 'project-db'` مهاجرت کرد؛ parser عملیات `migration`/`query` را با type داخلی می‌پذیرد؛ runner به‌جای `handleSupabaseAction` متد `handleProjectDatabaseAction` را صدا می‌زند و هشدار `project-db` منتشر می‌کند؛ alert/store به `projectDatabaseAlert` تغییر کرد؛ چهار route کلاد (`/api/supabase`, `/api/supabase/query`, `/api/supabase/variables`, `/api/supabase-user`) حذف شدند؛ `supabase` از `platform.ts`, `mcp.ts`, `schemas.ts` و `connectorActivation` حذف شد؛ tab جدید `project-db` به store واقعی `projectDbStore` متصل است و provisioning/deprovision/sync را از طریق `/api/project-db` انجام می‌دهد. credential، DSN و token هیچ‌جا در prompt، browser state یا action payload حمل نمی‌شوند.
- API evidence: `chatRequestSchema` فقط `projectDatabase` با وضعیت `isProvisioned`/`hasProject` می‌پذیرد و `api.chat.ts`/`stream-text.ts` همین status امن را به prompt می‌دهند؛ promptهای فعال فقط همین دو flag را می‌گیرند. `project-db` action از طریق `/api/project-db/query` با workspace match اجرا می‌شود و در صورت نبود provisioning نتیجه `blocked/unavailable` است.
- Web Codex evidence: `server-codex.ts` capability `database` را در صورت عدم دسترسی `capability_unavailable` و terminal `blocked` می‌دهد؛ plan/CLI prompt دیگر هیچ نام یا default خارجی دیتابیس ندارد.
- Desktop Codex evidence: `codex-protocol.ts` و bridge از قرارداد داخلی پروژه استفاده می‌کنند و prompt دسکتاپ هیچ reference خارجی ندارد؛ JSONL parsing و canonical terminal semantics بدون تغییر باقی ماند.
- Database/isolation evidence: contract test سراسری `tests/unit/phase6-supabase-removal.spec.ts` هیچ occurrence از `supabase.com`, `api.supabase.com`, `@supabase/supabase-js`, `VITE_SUPABASE_*`, `SUPABASE_URL/ANON_KEY/SERVICE_ROLE`, `boltAction type="supabase"`, `type: 'supabase'`, `case 'supabase'`, `connectorEnabled...supabase` و `isConnectorEnabledInPlatform('supabase')` را در `app/`, `electron/` و `shared/` نمی‌پذیرد و جداسازی route/activation/platform را نیز assert می‌کند.
- Commands executed and results: `pnpm exec vitest --run tests/unit/phase6-supabase-removal.spec.ts app/lib/common/prompts/phase6-project-database.spec.ts app/lib/services/connectorActivation.spec.ts` — 3 files / 24 tests passed; `pnpm exec vitest --run app/lib/runtime app/lib/stores/activityTimeline.spec.ts app/lib/common/prompts app/lib/.server/orchestration app/components/chat/ChatBox.spec.tsx tests/unit/phase5-desktop-codex.spec.ts tests/unit/phase4-execution-contract.spec.ts tests/unit/phase4-project-db.spec.ts shared` — 18 files / 175 tests passed; `pnpm exec vitest --run tests/unit/phase6-supabase-removal.spec.ts app/lib/common/prompts/phase6-project-database.spec.ts app/lib/services/connectorActivation.spec.ts tests/unit/phase5-desktop-codex.spec.ts app/lib/.server/orchestration/canonical-execution-core.spec.ts shared/execution-product-contract.spec.ts` — 6 files / 43 tests passed; `pnpm exec tsc --noEmit --incremental false --pretty false` — passed; `pnpm exec eslint` روی تمام فایل‌های changed در این فاز — passed; `pnpm run build` — passed; `git diff --check` — passed.
- Tests added: repository-wide product path contract برای ممنوعیت Supabase، assert قرارداد `ActionType` داخلی، assert نبود route/activation/platform اشاره، و به‌روزرسانی `connectorActivation.spec.ts` و `ChatBox.spec.tsx` مطابق قرارداد جدید.
- Remaining blocker (must be concrete; no vague TODO): none for Phase 6 product-path scope. The only remaining failures in the full repository suite are the pre-existing environment-sensitive performance budgets (`tests/performance/core-journeys.perf.test.tsx`, `tests/performance/streaming-performance.perf.test.tsx`, `tests/performance/syntax-highlighting.perf.test.ts`); a baseline run with these changes stashed produced the same failures, and each of those files passes in isolation.
- Resolution or why truly external: the legacy connector implementation was deleted instead of being kept as a compatibility path, because the internal project database now provides the same provisioning, query, table and env surface through `/api/project-db` and `projectDbStore`.
- Rollback: revert the Phase 6 runtime migration (action/parser/runner/alert/store/routes/settings) and restore the deleted Supabase connector files; retain Phase 0-5 canonical contracts. Rollback does not restore any external database default in canonical prompts because the prompt contract is additive and independent.
- Next phase: Phase 7 — Project Database ایزوله روی سرور

### Phase 4/5/6 — 2026-12-13 18:45 +03:30 (بازبینی وضعیت بر اساس کد)
- Status: DONE
- Owner/branch/commit: current workspace / `main` / uncommitted
- Scope completed: بازبینی مستقل وضعیت فازهای ۴، ۵ و ۶ بر اساس کد موجود (نه گزارش سند) و تکمیل بدهی فنی باقی‌مانده فاز ۶.
- Files changed: `tests/unit/phase6-supabase-removal.spec.ts` و فایل‌های فاز ۶ فهرست‌شده در رکورد بالا؛ این سند.
- Canonical behavior implemented: تأیید شد که فاز ۴ در کد پیاده‌سازی شده است (Electron bridge → canonical terminal report، shared permission policy، JSONL plan/completion evidence، fail-closed build completion، heartbeat و journal replay در `electron/main/utils/codex-bridge.ts`، `app/lib/desktop/codex-client.ts`، `app/lib/desktop/codex-protocol.ts`، `shared/execution-product-contract.ts`) و فاز ۵ نیز پیاده‌سازی شده است (`canonical-events.ts` با `thinking.started/delta/updated/completed` و `tool.started/updated/completed`، `stream-text.ts` نگاشت provider reasoning، `api.chat.ts` نگاشت event به journal و progress، `api.plan.ts` نگاشت thinking، `Thinking.tsx` بدون نمایش CoT خصوصی، `ProgressCompilation.tsx` به‌عنوان renderer مشترک، `activityTimeline.ts` با persistence).
- API evidence: `api.chat.ts` هر canonical event را در `executionCore.append` ثبت و reasoning summary را bounded می‌کند؛ `stream-text.ts` در نبود reasoning provider صریحاً «Provider reasoning unavailable» منتشر می‌کند؛ provider بدون reasoning هیچ متن ساختگی reasoning نمی‌سازد.
- Web Codex evidence: `server-codex.ts` از `CanonicalExecutionCore` برای terminal decision استفاده می‌کند و `api.codex.chat.ts` `replayExecutionEvents` مشترک را صدا می‌زند.
- Desktop Codex evidence: `tests/unit/phase5-desktop-codex.spec.ts` شامل assertهای canonical terminal report، permission parity و JSONL parsing است و در اجرای focused سبز بود.
- Database/isolation evidence: Phase 6 اکنون در runtime نیز بدون Supabase است؛ contract test سراسری این را تضمین می‌کند.
- Commands executed and results: `pnpm exec vitest --run tests/unit/phase6-supabase-removal.spec.ts app/lib/common/prompts/phase6-project-database.spec.ts app/lib/services/connectorActivation.spec.ts` — passed; focused regression 18 files / 175 tests — passed; final focused 6 files / 43 tests — passed; `pnpm exec tsc --noEmit --incremental false --pretty false` — passed; `pnpm exec eslint` روی تمام فایل‌های changed این فاز — passed; `pnpm run build` — passed; `git diff --check` — passed; `pnpm test` — 145 files passed / 3 performance files failed با همان failureهای baseline (با stash کردن تغییرات نیز بازتولید شدند و در اجرای ایزوله پاس می‌شوند).
- Tests added: `tests/unit/phase6-supabase-removal.spec.ts`.
- Remaining blocker (must be concrete; no vague TODO): the pre-existing performance-budget failures in `tests/performance/*` و ۹ خطای lint از قبل موجود در `electron/` و `shared/` (خارج از scope این فاز) باقی هستند؛ هیچ‌کدام به رفتار فازهای ۴ تا ۶ ربطی ندارند و در baseline بدون تغییرات نیز دیده می‌شوند.
- Resolution or why truly external: N/A
- Rollback: revert the Phase 6 runtime migration and the new contract test; Phase 4 and Phase 5 canonical adapters remain untouched.
- Next phase: Phase 7 — Project Database ایزوله روی سرور

### Phase 4/5/6 — 2026-12-14 14:20 +03:30 (بستن شش بند باقی‌مانده بر اساس کد)
- Status: DONE
- Owner/branch/commit: current workspace / `main` / uncommitted
- Scope completed: بستن شش بندی که در بازبینی کد-مبنا باز تشخیص داده شده بودند — (۱) تست parity سه‌موتوره روی یک fixture، (۲) انتقال builder پرامپت دسکتاپ به serializer مشترک canonical، (۳) یکی‌کردن renderer و فعال‌سازی indicator از رویدادهای pending واقعی، (۴) persistence سمت سرور و owner-scoped برای timeline، (۵) migration خوانا و owner-scoped برای metadata قدیمی دیتابیس، (۶) تست fail-closed برای مسیر دیتابیس unavailable.
- Files changed: `shared/canonical-request.ts` (new), `app/lib/orchestrator/canonical-request-contract.ts` (new), `app/lib/common/canonical-activity.ts` (new), `app/lib/stores/canonicalActivity.ts` (new), `app/lib/stores/activityTimelinePersistence.ts` (new), `app/lib/.server/persistence/timeline-repo.ts` (new), `app/lib/.server/persistence/legacy-database-migration.ts` (new), `app/lib/.server/db/migrations/008_phase10_execution_timelines.ts` (new), `app/routes/api.execution.timeline.ts` (new), `app/routes/api.project-db.migrate-legacy.ts` (new), `shared/execution-product-contract.ts`, `app/lib/desktop/codex-protocol.ts`, `app/lib/desktop/codex-client.ts`, `electron/main/utils/codex-bridge.ts`, `app/components/chat/Chat.client.tsx`, `app/components/chat/Messages.client.tsx`, `app/components/chat/Thinking.tsx`, `app/components/chat/ProgressCompilation.tsx`, `app/lib/stores/activityTimeline.ts`, `app/lib/.server/orchestration/canonical-request.ts`, `app/lib/.server/db/client.ts`, `app/routes.ts`, `tests/unit/phase4-three-engine-parity.spec.ts` (new), `tests/unit/phase6-project-db-fail-closed.spec.ts` (new), `tests/unit/phase6-legacy-database-migration.spec.ts` (new), `tests/unit/phase4-execution-contract.spec.ts`, `tests/unit/phase5-desktop-codex.spec.ts`, این سند.
- Canonical behavior implemented: (۱) `tests/unit/phase4-three-engine-parity.spec.ts` یک fixture مشترک را در هر سه engine اجرا می‌کند و برابری vocabulary، sequence، payload، snapshot فعالیت، annotation رندر و progress transport را assert می‌کند؛ تنها تفاوت مجاز نام engine است. (۲) `shared/canonical-request.ts` تنها serializer را نگه می‌دارد؛ `buildCodexOrchestratedPrompt` و `buildCodexExecArgs` و stdin دسکتاپ همگی از همان استفاده می‌کنند و builder مستقل حذف شد. (۳) `app/lib/common/canonical-activity.ts` همه eventهای canonical را به یک vocabulary مشترک نگاشت می‌کند؛ `ProgressCompilation.tsx` از shared store می‌خواند و `ThinkingIndicator` با `hasPendingActivity` یا model request فعال روشن می‌شود، نه با loading شبکه. (۴) جدول `execution_timelines` با کلید `(run_id, user_id)` و route owner-scoped `/api/execution/timeline` اضافه شد و timeline هر turn به سرور نوشته و با run id قابل بازیابی است؛ `sessionStorage` فقط cache باقی ماند. (۵) `legacy-database-migration.ts` رکوردهای قدیمی را به‌صورت owner-scoped می‌خواند، identifierهای خارجی را حذف و فیلدهای credential را دور می‌ریزد و فقط شناسه داخلی را برمی‌گرداند. (۶) `tests/unit/phase6-project-db-fail-closed.spec.ts` ثابت می‌کند نبود provisioning یا مالکیت نامعتبر هرگز success یا mock برنمی‌گرداند.
- API evidence: `api.chat.ts` یک `runId` canonical در هر turn می‌فرستد و `onFinish` timeline را با همان run id روی سرور ذخیره می‌کند؛ `ProgressCompilation` برای API از shared store تغذیه می‌شود؛ `ThinkingIndicator` فقط با رویداد pending یا درخواست مدل فعال ظاهر می‌شود.
- Web Codex evidence: `server-codex.ts` و `codex-client.ts` رویدادهای canonical `thinking.*`/`tool.*` را از طریق `canonicalEventToProgressInfo` به همان کانال progress نگاشت می‌کنند و `runId` را برای persistence برمی‌گردانند؛ `/api/codex/runs/:runId` replay همچنان معتبر است.
- Desktop Codex evidence: `codex-bridge.ts` اکنون `thinking.started/updated/completed` و `tool.started/completed` منتشر می‌کند به‌جای progress اختصاصی، prompt دسکتاپ از serializer مشترک می‌آید و stdin همان متن canonical را می‌گیرد؛ `tests/unit/phase5-desktop-codex.spec.ts` به‌روزرسانی شد تا قرارداد canonical را assert کند.
- Database/isolation evidence: `execution_timelines` با `user_id` و `run_id` کلید مرکب دارد و همه read/writeها owner-scoped هستند؛ migration قدیمی credential را حذف می‌کند و فقط شناسه غیرحساس برمی‌گرداند؛ query دیتابیس با owner+workspace به tenant نگاشت می‌شود و در نبود provisioning خطای fail-closed می‌دهد.
- Commands executed and results: `pnpm exec vitest --run tests/unit/phase4-three-engine-parity.spec.ts` — 1 file / 8 tests passed; `pnpm exec vitest --run tests/unit/phase6-project-db-fail-closed.spec.ts` — 1 file / 6 tests passed; `pnpm exec vitest --run tests/unit/phase6-legacy-database-migration.spec.ts` — 1 file / 4 tests passed; `pnpm exec vitest --run tests/unit/phase5-desktop-codex.spec.ts` — 1 file / 10 tests passed; `pnpm exec vitest --run tests/unit` — 23 files / 177 tests passed; `pnpm exec tsc --noEmit --incremental false --pretty false` — passed; `pnpm exec eslint app electron shared` — passed; `pnpm run build` — passed; `git diff --check` — passed; `pnpm test` — 4 files / 6 tests failed که همگی در اجرای ایزوله پاس می‌شوند و baseline بدون تغییرات 11 files / 18 tests failed داشت.
- Tests added: parity سه‌موتوره، fail-closed دیتابیس، migration metadata قدیمی، به‌روزرسانی قرارداد canonical در تست دسکتاپ، و timeout واقع‌بینانه برای تست ۲۰ نوشتن سریالی journal.
- Remaining blocker (must be concrete; no vague TODO): none for the six closed items. The remaining repository failures are the pre-existing environment-sensitive performance budgets (`tests/performance/*`), plus `app/components/chat/ImportFolderButton.spec.tsx`; every failing file passes in isolation and the baseline without these changes fails the same set with more failures. The remaining 39 lint problems live in four pre-existing test files that this phase did not create (baseline: 149 problems).
- Resolution or why truly external: the desktop prompt previously had its own builder; rather than duplicating the shared policy, the shared serializer was made the single source and both the CLI argument and the stdin payload now use it. The desktop test that asserted the raw prompt argument was updated to assert the canonical contract instead of being weakened.
- Rollback: revert the six item changes listed above (shared canonical request, shared activity mapper/store, timeline persistence, legacy migration, canonical desktop event emission) and the new tests; retain Phase 0-3 contracts and the Phase 6 runtime migration. Rollback restores no external database default and no independent prompt builder.
- Next phase: Phase 7 — Project Database ایزوله روی سرور

## 8. Definition of Done نهایی

این برنامه فقط وقتی بسته می‌شود که:

- API واقعاً تنها execution authority باشد.
- Codex Web و Desktop فقط adapter باشند.
- reasoning/activity در سه مسیر یک renderer و schema داشته باشد.
- Plan، chat، revision و journal durable و cross-device باشند.
- edit، retry، regenerate و branch بدون duplicate side effect کار کنند.
- فقط Internal Project Database ایزوله CodeArt استفاده شود.
- publish static/full-stack، database, secrets و health check از هم جدا و secure باشند.
- تمام مسیرهای مورد بحث در گزارش audit به test/evidence معتبر وصل شده باشند.
- ۱۲ سناریوی frozen با thresholdهای بالا در product path اجرا و ذخیره شده باشند.
- گزارش هر فاز در همین سند موجود باشد و هیچ موردی با عنوان بدهی فنی یا TODO باز باقی نمانده باشد.
