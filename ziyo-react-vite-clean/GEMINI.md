# Инструкции для Gemini по проекту NOOR

## Контекст проекта
NOOR — коммерческая образовательная платформа для Центральной Азии и СНГ на стеке React 19, Vite 7, React Router 7, Zustand, Supabase JS (`@supabase/supabase-js`) и `tus-js-client` со стилями в `src/styles/global.css`.

## Правила работы
1. Следуй всем правилам из `AGENTS.md` (язык ответа — русский, KISS, без лишних зависимостей и дублирования кода, без раскрытия `.env`, без `git push` и деплоя без явного разрешения).
2. Перед началом работы читай `PROGRESS.md`, `TASKS.md` и `QA_REPORT.md`, чтобы продолжить точно с незавершённого шага.
3. Все новые строки интерфейса обязательно переводи на три языка (`ru`, `tg`, `en`) в `src/i18n/translations.js`.
4. Все новые элементы интерфейса проверяй в светлой и тёмной темах (`data-theme`) и на ширинах `320px–1440px` (0px горизонтального переполнения).
5. Изменения схемы БД оформляй новой версионируемой миграцией в `supabase/migrations/` и подключай её в `supabase/schema.sql`. Никогда не ослабляй RLS и защиту `public.lessons` (`content`, `video_url`, `resources`, `quiz`). Production-базу без отдельного разрешения не трогай.
6. Не добавляй фиктивные данные или неработающие кнопки. Юридические документы без реквизитов компании явно помечай как черновики.
7. После каждого завершённого этапа обновляй `PROGRESS.md` и `TASKS.md`.

## Обязательные команды проверки
- `npm run lint`
- `npm test` (PostgreSQL/PGlite + Edge Function)
- `npm run test:api` (PostgreSQL 17 + PostgREST 13 через Podman/Docker)
- `npm run build` и тестовая сборка с `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` (проверка отсутствия предупреждения >500 kB)
- `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/google-chrome npm run test:e2e`
