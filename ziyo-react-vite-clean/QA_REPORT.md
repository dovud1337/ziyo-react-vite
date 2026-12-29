# QA_REPORT — Отчёт о проверке качества платформы NOOR

Дата проверки: 2026-12-29

## Сводка результатов

| Проверка | Команда | Статус | Детали |
|---|---|---|---|
| Линтер | `npm run lint` | PASS | 0 ошибок и 0 предупреждений (ESLint для `src`, `tests`, `*.config.js`) |
| Тесты БД и Edge Function | `npm test` | PASS | 7/7 сценариев PostgreSQL/PGlite + 1/1 сценарий `create-bunny-upload` |
| HTTP API тесты | `npm run test:api` | PASS | PostgreSQL 17 + PostgREST 13.0.4 (Podman): каталог, вложенные секции, права уроков, редактирование, заказы, квитанции, прогресс, выручка автора |
| Production build | `npm run build` | PASS | Сборка без ошибок (`dist/`) |
| Тестовая сборка с Supabase env | `VITE_SUPABASE_URL=... VITE_SUPABASE_ANON_KEY=... npx vite build` | PASS | Без предупреждений Vite >500 kB (`index` 144,46 kB, `supabase` 216,82 kB, `react-vendor` 232,11 kB) |
| Сквозные браузерные тесты | `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/google-chrome npm run test:e2e` | PASS | 10/10 сценариев в Chrome (гость, студент, преподаватель, администратор, 320–1440 px, `ru`/`en`, светлая/тёмная темы) |

## Покрытые пользовательские и технические сценарии

1. **Безопасность БД и права доступа (`tests/database.test.js`, `tests/postgrest.mjs`):**
   - Защита колонок `public.lessons` (`content`, `video_url`, `resources`, `quiz`) для ролей `anon` и `authenticated`.
   - Приватность черновиков (`draft`) и архивных (`archived`) курсов; публичный каталог `course_cards` (`security_invoker = true`) показывает только `published` + агрегированное число студентов без раскрытия `enrollments`.
   - Атомарная публикация (`publish_course`) и атомарное редактирование (`course_for_edit`, `update_course`) только владельцем с сохранением `lesson.id` и прогресса студентов (`completed_lessons`).
   - 1-click бесплатная запись (`enroll_free`) только на опубликованные курсы с эффективной ценой `0 TJS`.
   - Заметки студента (`lesson_notes`), результаты тестов (`quiz_attempts`), последний урок (`save_last_lesson`) ограничены составными внешними ключами к `enrollments` и `lessons`.
   - Ролевая защита (`app_metadata.role = 'admin'`) для `admin_enrollment_count`, `admin_users`, `admin_courses`, `admin_reviews`, `admin_orders`, `admin_reports`, `admin_audit_logs`, `admin_set_course_status`, `admin_delete_review`, `admin_set_user_blocked`, `admin_resolve_report`.
   - Блокировка нарушителей (`is_blocked`) останавливает публикацию/редактирование курсов и запись; все административные действия фиксируются в `admin_audit_logs`.
   - Проверка апгрейда со старой исторической схемы через все 5 миграций.

2. **Сквозные браузерные проверки (`tests/release.spec.js`):**
   - Регистрация, восстановление сессии, закрытый урок до покупки, корзина, checkout, ожидание подтверждения, подтверждение заказа, открытие урока, учебные материалы, прохождение теста, сохранение заметки, отметка завершения урока, история заказов (`/student/orders`).
   - Прямой переход на `/payment-success`, ошибка загрузки корзины и повтор, защита маршрутов `/admin/*` для гостя и обычного пользователя.
   - Администрирование: пользователи, архивация курса с `ConfirmModal`, удаление отзыва с `ConfirmModal`, решение жалобы, просмотр журнала действий (`/admin/audit`), заказы, отчёты.
   - Гонки запросов каталога и карточки курса (`course_cards` vs `courses`).
   - Преподаватель: статистика студентов (`/instructor/students`), отзывы (`/instructor/reviews`), создание курса с превью, редактирование курса (`/instructor/courses/:id/edit`).
   - Студент: редактирование профиля и `bio` (`/student/profile`), смена пароля (`/student/settings`), рабочая кнопка «В корзине · перейти», уведомления (`/student/notifications`), 404, Центр помощи (`/help`), черновики правовых страниц (`/privacy`, `/terms`), форма контактов (`/contact`).
   - Адаптивность и доступность: 0 px горизонтального переполнения при ширинах `320, 375, 768, 820, 821, 1024, 1440 px`, переключение языков и тем, фокус и клавиатурное управление меню (Tab / Escape).

## Известные ограничения внешнего окружения

- Браузерные тесты используют синтетические HTTP-ответы Auth/Data API; реальные SQL-права, транзакции и ограничения проверяются в `npm test` и `npm run test:api`.
- Реальная отправка писем Auth, внешний платёжный шлюз, загрузка реальных видео в Bunny Stream и проверка облачного Supabase Advisor требуют применения миграций и настройки секретов на выделенном тестовом проекте Supabase.
- Страницы `/privacy` и `/terms` помечены как черновики до заполнения реальных юридических реквизитов компании.
