# Repository Import → Execute → Edit Plan

> **هدف این سند:** قرارداد اجرایی و ledger مستقل قابلیت «کاربر یک فولدر repository بدهد، CodeArt آن را import کند، اجرا و بررسی کند، توسط Agent ویرایش کند، نتیجه را validate کند و امکان rollback بدهد». این سند از `docs/CODEART_REMEDIATION_ROADMAP.md` مستقل است و فقط وضعیت همین محصول/مسیر را ثبت می‌کند.

## وضعیت سند

| فیلد                       | مقدار                                                        |
| -------------------------- | ------------------------------------------------------------ |
| آخرین به‌روزرسانی          | 2026-12-11                                                   |
| وضعیت کلی                  | `LOCALLY IMPLEMENTED / EXTERNAL ACCEPTANCE OPEN`             |
| اصل گزارش‌دهی              | هیچ gate اجرا نشده یا external به‌عنوان complete ثبت نمی‌شود |
| commit/push این workstream | انجام نشده                                                   |

## تعریف محصول

کاربر باید بتواند:

1. فولدر، ZIP یا repository Git را انتخاب و import کند.
2. فایل‌ها را بدون از دست رفتن binary، lockfile یا فایل مخفی مجاز، در workspace مالک خودش ببیند.
3. workspace را انتخاب و در chatهای بعدی reuse کند.
4. پروژه را در runtime محدود اجرا کند و log/status/preview بگیرد.
5. از Agent بخواهد فایل‌ها را با scope محدود تغییر دهد.
6. diff، test/build result و quality evidence را ببیند.
7. در صورت شکست، به generation قبلی rollback کند یا workspace را cleanup کند.

## قرارداد وضعیت‌ها

- `DONE`: implementation، regression test و validation محلی موجود است.
- `IN PROGRESS`: بخشی از implementation یا evidence هنوز باز است.
- `EXTERNAL GATE`: کد محلی آماده است اما اثبات نیازمند Docker/Linux/browser/provider/production/user acceptance است.
- `BLOCKED`: پیش‌نیاز خارجی یا اطلاعات لازم موجود نیست.
- `PENDING`: هنوز implementation یا test لازم ایجاد نشده است.

## معماری هدف

```text
Folder / ZIP / Git
      ↓
Path + size + count validation
      ↓
begin-upload → upload-chunk → finalize-upload
      ↓
Disk staging, manifest, atomic replacement
      ↓
Owner/workspace selection
      ↓
Project metadata + read-only planning context
      ↓
Sandboxed execution / logs / preview
      ↓
Agent patch/edit inside workspace
      ↓
Build/test + five-dimensional verification
      ↓
Revision, diff, rollback, cleanup
```

## فازها و وضعیت واقعی

### Phase 0 — Contract, baseline and evidence

**وضعیت: `DONE`**

- [x] رفتارهای کاربر، تفاوت discuss/plan/build، existing-project و follow-up edit ثبت شده است.
- [x] baseline، gap matrix، quality rubric و evidence ledger در remediation roadmap ثبت شده‌اند.
- [x] preservation tests و characterization tests ایجاد شده‌اند.

**Evidence:** `docs/CODEART_REMEDIATION_ROADMAP.md`، `docs/remediation/PHASE0_EVIDENCE.md`، `docs/remediation/QUALITY_EVALUATION_SET.json`.

**باقی‌مانده:** هیچ کار locally actionable شناخته‌شده‌ای برای import workstream ندارد. full live quality corpus در Phase 7/8 و external gates دنبال می‌شود.

### Phase 1 — Secure import and containment

**وضعیت: `DONE LOCALLY / EXTERNAL GATE OPEN`**

- [x] owner-scoped workspace path.
- [x] workspace ID و upload ID validation.
- [x] traversal، absolute path، duplicate path و symlink escape protection.
- [x] max file count، max file size، max repository size و path length limits.
- [x] binary-safe bytes و lockfile preservation.
- [x] authenticated/scoped repository-import route.
- [x] Docker timeout، cleanup، rollback و restricted runtime foundations.
- [x] fail-closed verification foundations.

**External gates باز:** Linux Codex smoke، production wildcard DNS/TLS، Docker deployment در target environment و full hostile browser acceptance.

### Phase 2 — Repository transport and workspace lifecycle

**وضعیت: `DONE LOCALLY`**

- [x] `begin-upload` metadata را روی disk stage می‌کند.
- [x] `upload-chunk` با سقف 4 MiB و ownership/metadata binding کار می‌کند.
- [x] chunkهای تکراری یکسان idempotent هستند و chunk متعارض رد می‌شود.
- [x] undeclared path، تغییر `totalChunks` و missing chunk رد می‌شود.
- [x] finalize اتمیک است و در failure workspace قبلی را حفظ می‌کند.
- [x] cleanup خودکار uploadهای staged قدیمی اضافه شده است.
- [x] list، active selection، reuse، rollback و cleanup workspace پیاده شده‌اند.
- [x] Git import از safe import service استفاده می‌کند.
- [x] manifest revision و source metadata ذخیره می‌شوند.

**Evidence محلی:** `app/lib/.server/runtime/repository-import-service.spec.ts`، `app/lib/.server/runtime/repository-import-service.ts`، `app/routes/api.repository-import.ts`، `app/utils/repositoryImportClient.ts`.

**نکتهٔ طراحی:** هر فایل حداکثر 16 MiB و کل repository حداکثر 512 MiB است؛ بنابراین assembly حافظه bounded است، اما برای repositoryهای بزرگ‌تر باید import مستقیمِ staged-file به filesystem اضافه شود و نباید سقف‌ها با حذف limit بالا برده شوند.

### Phase 3 — Project understanding and existing-project planning

**وضعیت: `DONE LOCALLY / LIVE QUALITY OPEN`**

- [x] authoritative project metadata از locked-file payload جدا شده است.
- [x] Plan برای existing workspace context read-only دارد.
- [x] intent preservation، clarification و scope controls در مسیر موجود اعمال شده‌اند.
- [x] workspace context به build/chat metadata متصل شده است.

**باقی‌مانده:** کیفیت تصمیم‌گیری روی corpus واقعی مدل‌ها و promptهای representative باید با live provider evaluation سنجیده شود؛ prompt-string/unit test جای آن را نمی‌گیرد.

### Phase 4 — Execute in a controlled runtime

**وضعیت: `IMPLEMENTED LOCALLY / RUNTIME ACCEPTANCE OPEN`**

- [x] shared execution contract برای API، web Codex و desktop Codex.
- [x] owner-scoped durable journal، sequence، replay و reconnect بدون re-execution.
- [x] cancellation، restart classification و fail-closed completion.
- [x] Docker publish/runtime resource hardening foundations.
- [x] run status، logs و terminal result vocabulary.

**External gates باز:** Docker live در محیط هدف، Linux Codex، resource/egress/secret validation در deployment واقعی و target-capacity testing.

### Phase 5 — Agent edit, validation and repair

**وضعیت: `DONE LOCALLY / BROWSER ACCEPTANCE OPEN`**

- [x] editهای revision-aware و workspace-scoped.
- [x] diff و completion contract.
- [x] functional، visual، responsive، accessibility و RTL evidence.
- [x] criterion/revision-specific evidence.
- [x] bounded auto-repair با حداکثر دو تلاش و duplicate-loop stop.
- [x] stale/wrong-kind/unknown/fabricated evidence rejection.

**باقی‌مانده:** اجرای واقعی Chromium/Playwright روی نمونهٔ import‌شده و quality corpus کامل باید در محیط browser-enabled انجام شود.

### Phase 6 — Continuation, revision and recovery

**وضعیت: `DONE LOCALLY`**

- [x] explicit local/server identity binding.
- [x] content-hashed manifests و bidirectional continuation.
- [x] conflict detection قبل از write.
- [x] secret، symlink، quota و incomplete snapshot protection.
- [x] atomic replacement، rollback generation و cleanup.
- [x] Electron capability-scoped IPC، main-process token handling و encrypted vault.

### Phase 7 — Export, Git and publishing boundary

**وضعیت: `IMPLEMENTED LOCALLY / PROVIDER-PRODUCTION GATES OPEN`**

- [x] server-owned secret-free source export.
- [x] Git proxy owner binding، allowlist و credential sanitization.
- [x] immutable release، health-gated promotion و rollback target.
- [x] browser project DB owner authorization و credential redaction.
- [x] domain verification/TLS state machine و healthy-release-only serving.

**External gates باز:** Git provider acceptance، real DNS/TLS، production publish، custom-domain readiness و full-stack runtime acceptance.

### Phase 8 — Subscription and accounting required for execution at scale

**وضعیت: `DONE LOCALLY / PAYMENT-PRODUCTION GATE OPEN`**

- [x] expiry-aware entitlement و owner scoping.
- [x] resolved model/provider و auxiliary-call usage accounting.
- [x] reservation، adjustment، refund و terminal run identity.
- [x] idempotent payment/settlement/reconciliation.
- [x] disposable PostgreSQL acceptance و targeted/full local validation evidence.

**External gates باز:** real gateway callbacks، production checkout، expiry acceptance با user، reconciliation در production.

### Phase 9 — Self-hosted release readiness

**وضعیت: `PENDING / PARTLY EXTERNAL`**

- [ ] clean install روی server مالک.
- [ ] migration upgrade و rollback واقعی.
- [ ] backup/restore و failure recovery.
- [ ] readiness/observability و abuse controls.
- [ ] CI Docker target alignment و required live checks.
- [ ] target-capacity و concurrency test.
- [ ] حذف legacy pathهای موقت پس از acceptance.

این فاز پس از آماده‌شدن environment هدف باید اجرا شود؛ تا آن زمان نباید complete اعلام شود.

## معیار پذیرش end-to-end

سناریوی مرجع باید دقیقاً این مراحل را pass کند:

1. انتخاب یک sample repository واقعی با text، binary، lockfile و test.
2. import کامل با `begin/upload/finalize`.
3. مشاهدهٔ manifest و انتخاب workspace.
4. تشخیص stack و تولید project metadata.
5. اجرای build/test در runtime محدود.
6. ایجاد یک edit کوچک توسط Agent.
7. رد path خارج workspace و secret access.
8. اجرای مجدد test/build با evidence تازه.
9. نمایش diff و revision.
10. rollback و مشاهدهٔ محتوای revision قبلی.
11. cleanup workspace و staged artifacts.
12. reconnect/restart بدون اجرای دوبارهٔ side effect.

## کارهای باقی‌مانده با اولویت

### Locally actionable

- [x] bounded chunk protocol و disk staging.
- [x] conflict-safe retry و missing-chunk validation.
- [x] expired upload cleanup.
- [x] metadata consistency validation در finalize.
- [x] targeted import/quality regression tests.
- [x] TypeScript، ESLint، Prettier و `git diff --check`.
- [x] اجرای full suite و triage هر failure load-sensitive در همین checkout؛ full suite سبز است و failure مشاهده نشد.
- [x] اجرای integration سناریوی کامل import → execute → edit → verify → rollback با fixture ثابت در harness محلی؛ تست `tests/integration/repository-import-execute-edit-rollback.spec.ts`.

### External / not honestly closable in this workspace

- [ ] Docker live acceptance روی target deployment.
- [ ] Linux Codex smoke.
- [ ] real browser/Playwright E2E.
- [ ] Git provider و remote credential acceptance.
- [ ] DNS/TLS و custom domain production.
- [ ] payment gateway callback و production checkout.
- [ ] user acceptance و live provider/model quality corpus.
- [ ] backup/restore و capacity test روی self-hosted server.

## Validation record for current implementation

آخرین validation محلی ثبت‌شده:

- repository import targeted suite: 1 فایل، 8 تست موفق.
- full local suite: 140 فایل موفق، 7 فایل skip، مجموعاً 1004 تست موفق و 16 تست skip.
- local integration suite: 2 فایل موفق، 7 فایل skip، مجموعاً 18 تست موفق و 16 تست skip.
- repository import → execute → edit → verify → rollback integration: 1 تست موفق با fixture ثابت و cleanup نهایی workspace.
- Docker live sandbox روی Docker Desktop محلی: 1 تست موفق؛ ساخت sandbox، read/write/search، اجرای server، preview port و cleanup تأیید شد.
- `docker-compose.yaml` و `docker-compose.production.yml`: configuration validation موفق.
- TypeScript: موفق.
- ESLint: موفق.
- production build: موفق.
- Prettier: موفق.
- `git diff --check`: موفق.

این evidence فقط validation محلی است و به‌جای target deployment، Linux Codex، browser E2E، provider production، backup/restore یا capacity acceptance ثبت نمی‌شود.

## Definition of done

این قابلیت فقط وقتی `COMPLETE` اعلام می‌شود که:

- تمام checklistهای Phase 0 تا Phase 9 که در scope deployment انتخاب شده‌اند evidence داشته باشند؛
- full local suite و targeted suite سبز باشند یا failureهای رسمی با owner/date/impact ثبت شده باشند؛
- sample repository end-to-end واقعاً import، execute، edit، verify و rollback شود؛
- external gateها با اجرای واقعی، نه mock یا code inspection، ثبت شوند؛
- migration/rollback، cleanup، quota، secret handling و failure recovery evidence داشته باشند؛
- گزارش نهایی موارد blocked/external را صریحاً جدا کند.
