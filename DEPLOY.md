# راهنمای تست لوکال و استقرار نهایی (Production) پلتفرم CodeArt

این راهنما نحوه **تست کامل نسخه نهایی روی سیستم لوکال (ویندوز/مک/لینوکس)** و سپس **انتقال و راه‌اندازی امن روی سرور VPS شخصی** را توضیح می‌دهد.

---

## بخش ۱: اجرای خودکار یک‌کلیکه (بدون درگیری با دستورات)

### روی ویندوز (سیستم لوکال شما):
کافی است روی یکی از دو فایل زیر در ریشه پروژه **دابل‌کلیک** کنید:
1. **[Start-CodeArt-Local.bat](file:///d:/1405/Mos/Code.Art/Start-CodeArt-Local.bat)**:
   - در صورت خاموش بودن Docker Desktop، آن را به‌صورت خودکار روشن و آماده می‌کند.
   - تمام متغیرهای لازم در `.env.local` (بدون دست‌کاری کلیدهای AI قبلی شما)، Codex CLI، دیتابیس `postgres` و ایمیج `codeart-sandbox:latest` را خودکار می‌سازد/راه‌اندازی می‌کند.
   - اگر Codex CLI روی Windows نصب نباشد، `@openai/codex@latest` را با npm نصب می‌کند؛ ورود به ChatGPT همچنان از داخل پنجره اتصال CodeArt انجام می‌شود.
   - منوی ساده برای انتخاب **نسخه وب (`http://localhost:5173`)**، **نسخه دسکتاپ**، **شبیه‌سازی پروداکشن (`http://localhost`)** یا **توقف کامل** نمایش می‌دهد و مرورگر را خودکار باز می‌کند.
2. **[Start-CodeArt-Desktop.bat](file:///d:/1405/Mos/Code.Art/Start-CodeArt-Desktop.bat)**:
   - پیش‌نیازها و سرور لوکال را آماده کرده و مستقیماً اپلیکیشن دسکتاپ **CodeArt** (`CodeArt.exe` یا Electron) را اجرا می‌کند.

### روی سرور لینوکس (Ubuntu / Debian VPS):
کافی است پس از کلون پروژه، فقط همین یک دستور را روی سرور بزنید:
```bash
sudo bash deploy/install-server.sh
```
این اسکریپت به‌طور خودکار Docker/Compose را چک یا نصب می‌کند، رمزهای قوی و تصادفی برای `.env.production` می‌سازد، ایمیج سندباکس را بیلد می‌گیرد، فایروال را امن می‌کند و کل پشته پروداکشن را (همراه با SSL خودکار Caddy در صورت وارد کردن دامنه، یا پورت 80 Nginx با IP) راه‌اندازی می‌کند.

---

## بخش ۲: تست کامل پروژه در سیستم لوکال (روش دستی)

### الف) تست سریع در حالت توسعه / لوکال (سریع‌ترین روش برای تست روزمره)
1. یک دیتابیس PostgreSQL راه‌اندازی کنید (مثلاً از فایل `docker-compose.yaml`):
   ```bash
   docker compose up -d postgres
   ```
2. فایل `.env.local` را بسازید و کلیدهای AI + تنظیمات پایه را وارد کنید (`DATABASE_URL=postgres://codeart:codeart@127.0.0.1:5435/codeart`).
3. ایمیج سندباکس پروژه کاربران را بسازید:
   ```bash
   pnpm run docker:build-sandbox
   ```
4. برنامه را اجرا کنید:
   ```bash
   pnpm run dev
   # یا بیلد تولید و اجرا:
   pnpm run build && pnpm run start
   ```
5. برای تست هم‌زمان **اپلیکیشن دسکتاپ Electron** روی سیستم لوکال:
   ```bash
   pnpm run electron:dev
   # یا ساخت خروجی نصبی بدون نصاب:
   pnpm run electron:build:unpack
   ```

### ب) تست شبیه‌سازی کامل پروداکشن روی Docker Desktop لوکال
برای تست معماری کامل فاز ۶ (شامل **Nginx، Node.js Production، Socket Proxy امن، PostgreSQL مرکزی، PostgreSQL مجزای پروژه‌ها و شبکه ایزوله سندباکس**):
1. مطمئن شوید ایمیج `codeart-sandbox:latest` ساخته شده است:
   ```bash
   pnpm run docker:build-sandbox
   ```
2. در `.env.production` یا محیط فعلی مقادیر `CODEART_WORKSPACES_HOST_DIR` را به مسیر مطلق پوشه `./data/workspaces` روی سیستم خودتان تنظیم کنید (مثلاً در ویندوز `D:/1405/Mos/Code.Art/data/workspaces` یا در لینوکس `/srv/codeart/data/workspaces`) تا کانتینرهای سندباکس ولوم مشترک را درست ببینند.
3. پشته کامل را اجرا کنید:
   ```bash
   docker compose -f docker-compose.production.yml up -d --build
   ```
4. مرورگر را روی `http://localhost` باز کنید و سلامت سرویس را در `http://localhost/api/health` ببینید.

---

## بخش ۲: استقرار نهایی روی سرور شخصی (Linux VPS + Domain + HTTPS)

1. **پیش‌نیاز سرور:** Ubuntu 22.04/24.04، نصب Docker Engine + Compose v2، حداقل 4GB RAM و فایروال UFW فعال (فقط پورت‌های `22`, `80`, `443` باز باشند).
2. **ساخت ایمیج سندباکس:**
   ```bash
   docker build -t codeart-sandbox:latest -f docker/sandbox/Dockerfile docker/sandbox
   ```
3. **پیکربندی محیط `.env.production`:**
   - حتماً `POSTGRES_PASSWORD`, `PROJECT_DB_PASSWORD`, `SESSION_SECRET` (رشته تصادفی بلند)، `CODEART_ADMIN_EMAIL` و `CODEART_ADMIN_PASSWORD` را به مقادیر قوی و اختصاصی تغییر دهید.
   - `APP_BASE_URL=https://codeart.yourdomain.com` را ست کنید.
   - `CODEART_WORKSPACES_HOST_DIR=/srv/codeart/data/workspaces` را مطابق مسیر هاست تنظیم کنید.
   - برای دسترسی صحیح کانتینر `app-prod` به پیش‌نمایش پروژه‌ها روی هاست لینوکس:
     `CODEART_SANDBOX_BIND_IP=0.0.0.0` (همراه با مسدودکردن دسترسی خارجی به پورت‌های ایزوله از طریق UFW) یا `172.17.0.1` را همراه با `CODEART_PREVIEW_UPSTREAM_HOST=host.docker.internal` تنظیم کنید.
4. **فعال‌سازی SSL (HTTPS):**
   - یا از الگوی Caddy در `deploy/caddy/Caddyfile.example` برای دریافت خودکار گواهی Let's Encrypt استفاده کنید،
   - یا پس از دریافت گواهی با `certbot` از `deploy/nginx/codeart-ssl.conf.example` استفاده کنید (وب‌سوکت ترمینال و جریان SSE از پیش تنظیم شده‌اند).
5. **نکات سخت‌سازی امنیتی اعمال‌شده در فاز ۶:**
   - کانتینر اصلی `app-prod` دسترسی مستقیم به `/var/run/docker.sock` ندارد و از طریق `docker-socket-proxy` محدودشده کار می‌کند.
   - دیتابیس اصلی (`postgres`) و پراکسی سوکت در شبکه داخلی `internal: true` ایزوله هستند و کانتینرهای کاربران (`codeart_sandbox`) هیچ راهی به آن‌ها یا به یکدیگر (`enable_icc=false`) ندارند.
   - متغیرهای حساس هاست (`SESSION_SECRET`, `CODEART_*`, `DOCKER_HOST`, `LD_PRELOAD`, `ZARINPAL_*`, `PROJECT_DB_ADMIN_URL`) پیش از اجرای هر دستور درون کانتینر سندباکس پاک‌سازی می‌شوند.
   - در محیط پرداخت واقعی، مقدار `ZARINPAL_MERCHANT_ID` حقیقی و `ZARINPAL_SANDBOX=false` را تنظیم کنید.

### پشتیبان‌گیری و بازیابی self-hosted (Phase 8)

پس از راه‌اندازی stack، از ریشه repository اجرا کنید:

```bash
CODEART_ENV_FILE=.env.production ./deploy/backup.sh
```

این دستور از هر دو PostgreSQL (`primary.dump` و `project.dump`) و storageهای `data/workspaces` و `data/published` نسخه‌ی archive می‌سازد و در `data/backups/<UTC-timestamp>/`، manifest و SHA-256 قرار می‌دهد.

بازیابی مخرب عمداً نیازمند تأیید صریح است:

```bash
RESTORE_CONFIRM=YES CODEART_ENV_FILE=.env.production ./deploy/restore.sh data/backups/<UTC-timestamp>
```

`deploy/install-server.sh` قبل از upgrade در صورت وجود PostgreSQL running backup می‌گیرد و پس از استقرار readiness/migration را از `/api/ready` بررسی می‌کند. تست واقعی restore روی VPS، DNS/TLS، gateway و پذیرش کاربر همچنان external gate است.
