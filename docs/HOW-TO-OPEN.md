# ApplyPath — как открыть и как всё устроено

## Открыть приложение
**https://applypath-prototype.vercel.app** — работает у любого человека по ссылке, с телефона тоже.

Справа вверху кружок → **Sign in** (вход) или **Create an account** (регистрация по почте и паролю).
Без входа всё тоже работает, но хранится только в этом браузере. После входа профиль, шортлист, стратегии, письма и тариф сохраняются на сервере и открываются на любом устройстве.

## Демо-пользователи (уже в базе)
| Почта | Пароль | Кто это |
|---|---|---|
| maria.demo@applypath.app | ApplyPathDemo-1 | Quant finance, Великобритания и Ирландия, тариф **Plus**, 4 программы, готовый SOP для Imperial, переписка с Imperial и задача из ответа |
| ivan.demo@applypath.app | ApplyPathDemo-2 | Биолог → data science, вся Европа, только бесплатно / полная стипендия, тариф Free |
| olga.demo@applypath.app | ApplyPathDemo-3 | Маркетинг, Испания / Италия / Франция, бюджет до €35 000, частичная стипендия |

Демо-пароли лежат в открытом репозитории, поэтому это только для показа. Настоящие пароли пользователей хранятся в базе в виде хэша (scrypt), их никто не видит.

## Где база данных
Vercel → проект **applypath-prototype** → **Storage** → **applypath-db** → **Data Editor** (таблицы) или **Query** (SQL).

Самое удобное для просмотра — два готовых представления (во вкладке Query):
```sql
select * from v_applicants;   -- кто зарегистрирован: предмет, диплом, GPA, тесты, страны, бюджет, сколько заявок и эссе
select * from v_strategy;     -- стратегии: вуз, программа, статус, дедлайн, выполненные задачи, готовые эссе, письма
```
Остальные таблицы: `users`, `applicant_profiles`, `test_scores`, `applications`, `application_tasks`, `application_documents`, `essays`, `essay_interview_answers`, `letter_threads`, `letter_messages`, `letter_todos`, `subscriptions`, `email_codes`, а также справочники `countries`, `universities`, `programmes`, `programme_requirements`, `programme_deadlines`, `scholarships`. Подробно — в `docs/DATABASE.md`.

## Регистрация и код на почту
При регистрации пользователь получает 6-значный код подтверждения (действует 15 минут, 5 попыток). Есть «Forgot password?» — сброс пароля тоже по коду.

Чтобы коды реально приходили на почту:
1. Зарегистрируйся на resend.com (бесплатно 3 000 писем в месяц) → API Keys → создай ключ.
2. Vercel → Settings → Environment Variables → `RESEND_API_KEY` = ключ → Save → Redeploy.
3. Пока не подтверждён свой домен, Resend отправляет письма только на почту владельца аккаунта Resend. Для всех пользователей: Resend → Domains → добавь свой домен и укажи `EMAIL_FROM`, например `ApplyPath <hello@твой-домен>`.

Пока ключа нет, сайт показывает код прямо на экране с пометкой, что отправка почты не включена — так весь процесс можно проверить.

## Как устроено
```
Браузер (index.html + *.mjs)
   │  fetch /api/...
   ▼
Vercel Functions (папка api/)
   ├─ auth.js        регистрация, вход, выход (cookie-сессия, 30 дней)
   ├─ state.js       сохранить / загрузить данные пользователя
   ├─ programmes.js  поиск по базе программ, добавление найденных ИИ
   ├─ admin.js       статус базы и загрузка стартовых данных
   └─ claude.js      ИИ: Gemini (бесплатно) или Claude по ключу
   ▼
Neon Postgres (бесплатный план, Франкфурт)
```

## Что нужно, чтобы заработал ИИ на сайте
1. Бесплатный ключ Gemini: aistudio.google.com → Get API key.
2. Vercel → applypath-prototype → Settings → Environment Variables → `GEMINI_API_KEY` = ключ → Save.
3. Deployments → у последнего деплоя «…» → Redeploy.

Без ключа работает всё, кроме: интервью и генерации SOP, поиска программ и стипендий ИИ, проверки стоимости и писем, написанных ИИ.

## Обновление
Каждый `git push` в GitHub (Mariaal1/applypath-prototype) автоматически обновляет сайт через минуту.

## Ограничения прототипа
- Оплата Plus — демо, деньги не списываются; тариф просто записывается в аккаунт.
- Файлы документов (PDF и т. п.) хранятся в браузере, на сервер пока не загружаются.
- Восстановления пароля по почте пока нет.

## Privacy and access

- The database (Neon, Frankfurt) is reachable only with its connection string, which is stored in the Vercel project's environment variables. Only the owner of the Vercel account can open it (Storage → applypath-db).
- Passwords are stored as scrypt hashes; email codes are stored as HMAC hashes. Nobody, including the owner, can read a password.
- Through the website a signed-in user can read and change only their own data (`/api/state` checks the session cookie). The programme catalogue is public on purpose.
- The service endpoint `/api/admin` (seeding, counts) is closed. To use it, add `ADMIN_KEY` (any random string, 16+ characters) in Vercel → Settings → Environment Variables, redeploy, and send it as the `x-admin-key` header.
