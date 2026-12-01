# Диаграмма классов «Сожители»

Диаграмма построена по Go-структурам, SQL-миграциям и контрактам OpenAPI проекта.
Основная схема показывает предметную модель; опросник и проекция Matching вынесены
в отдельные представления для читаемости. Поля `Profile` распределены между первой
и второй схемами. В `Candidate` показаны основные поля: структура также копирует
остальные данные анкеты, включая условия свободного места.

Структуры Go представлены как UML-классы. Методы указаны только там, где они есть
в коде. `User` — внешняя учётная запись Keycloak, а не отдельная структура или
таблица пользовательского сервиса; её `id` соответствует `sub` токена и полям
`UserID` / `SenderID` / `RecipientID` и другим идентификаторам участников.

## Основные сущности

![UML: пользователь, анкета, контакт, запросы, договорённости, избранное, блокировки и жалобы](diagrams/classes-domain.svg)

[Исходник Mermaid](diagrams/classes-domain.mmd) · [PNG для вставки в отчёт](diagrams/classes-domain.png).

## Опросник и остальные поля анкеты

![UML: анкета, версия опросника, вопросы, варианты и ошибки проверки](diagrams/classes-questionnaire.svg)

[Исходник Mermaid](diagrams/classes-questionnaire.mmd).

`Habits` хранится как JSON-объект «код вопроса → код варианта ответа»;
`RequiredHabits` содержит коды вопросов с обязательным совпадением. Отдельных
таблиц ответов, вопросов и вариантов нет: определения опросника версионируются
в коде `profile/internal/questionnaire`.

В структуре `Definition` метод `Check` проверяет ответы и возвращает нарушения.
Объекты `Violation` описывают ошибки конкретных вопросов.

## Проекция и просмотры кандидатов

![UML: источник анкеты, отметки удаления, копия кандидата, синхронизация и просмотры](diagrams/classes-matching.svg)

[Исходник Mermaid](diagrams/classes-matching.mmd).

`Candidate` — самостоятельная копия данных `Profile`, а не его наследник.
`Syncer` читает внутреннюю HTTP-ленту Profile и сохраняет курсор в `SyncState`.
`ProfileDeletion` хранит отметку после удаления анкеты; по ней Matching удаляет
проекцию. Просмотры сохраняют идентификаторы участников и не связаны с
`Candidate` внешними ключами: история может существовать после удаления проекции.

## Обозначения и ограничения

- `1`, `0..1`, `0..*`, `1..*` — кратности связей. `+` — экспортируемое поле или
  метод Go; `?` — допускается отсутствие значения. `Date` / `DateTime` обозначают
  дату / момент времени, а `JSON` — сериализованный объект (`[]byte` в store).
- Сплошная линия — ассоциация предметной модели; она сама по себе не означает
  внешний ключ. Пунктирная стрелка — зависимость или ссылка по идентификатору.
  Ромб — композиция: вопросы и варианты входят в определение опросника;
  договорённости удаляются вместе с запросом (`ON DELETE CASCADE`).
- Связи с `User` логические: у сервисов отдельные базы, межсервисных внешних
  ключей и SQL JOIN нет. Внешние ключи в показанной модели есть у
  `Profile.CityID → City.ID` и `Agreement.RequestID → ContactRequest.ID`.
- Роли «отправитель» и «получатель», «владелец» и «сохранённый пользователь»,
  «инициатор» и «заблокированный», «автор» и «адресат жалобы» — разные ссылки
  на одну и ту же сущность `User`; действие на самого себя запрещено.
- `Contact.Kind`: `telegram | vk`. Контакт другого участника раскрывается
  только при `ContactRequest.Status = accepted` и отсутствии блокировки пары.
- `ContactRequest.Status`: `pending | accepted | declined`; у направленной
  пары отправитель–получатель не более одного запроса, встречный запрос
  запрещает сервис. `RespondedAt` отсутствует только у `pending`.
- На запрос приходится не более одной записи `Agreement`; чтение и изменение
  доступны обоим участникам принятого запроса при отсутствии блокировки.
  `UpdatedBy` — один из участников; `Items` содержит текст по темам
  `cleaning`, `guests`, `noise`, `payments`, `move_in`, `other`.
- Ключи `Favorite` и `UserBlock` — пары идентификаторов. Для одной направленной
  пары пользователей допускается не более одной открытой жалобы.
  `Report.Status`: `open | resolved`; причины:
  `fake | commercial | offensive | fraud | other`.
- `Profile.SearchStatus`: `searching | paused | found`;
  `Profile.Scenario`: `pair | room_offer`.
  Для `room_offer` бюджетные границы равны арендной плате за место,
  `UtilitiesRub` и `DepositRub` обязательны, `AcceptsRoom = false`.
  Для `pair` коммунальные и залог отсутствуют, а `PlaceNote` пуст.
- `Gender`: `female | male`; `RoommateGender`: `any | same`.
  `BudgetMinRub ≤ BudgetMaxRub`, `MoveInFrom ≤ MoveInTo`.

## Основания в коде

| Часть модели | Исходники |
| --- | --- |
| Анкета, город, отметки удаления | [store/models.go](../backend/services/profile/internal/store/models.go), [миграции Profile](../backend/services/profile/migrations) |
| Определение опросника и проверка ответов | [questionnaire.go](../backend/services/profile/internal/questionnaire/questionnaire.go) |
| Контакты, запросы, договорённости и безопасность | [store/models.go](../backend/services/interaction/internal/store/models.go), [миграции Interaction](../backend/services/interaction/migrations), [favorites.go](../backend/services/interaction/internal/api/favorites.go) |
| Кандидаты и просмотры | [store/models.go](../backend/services/matching/internal/store/models.go), [миграции Matching](../backend/services/matching/migrations) |
| Фоновая синхронизация | [syncer.go](../backend/services/matching/internal/projection/syncer.go) |
| Внешние контракты | [contracts/openapi](../contracts/openapi) |

## Обновление изображений

Из корня репозитория в PowerShell:

```powershell
foreach ($diagram in 'classes-domain', 'classes-questionnaire', 'classes-matching') {
    npx --yes --package @mermaid-js/mermaid-cli mmdc -i "docs/diagrams/$diagram.mmd" -o "docs/diagrams/$diagram.svg" -c docs/diagrams/mermaid-config.json
}
npx --yes --package @mermaid-js/mermaid-cli mmdc -i docs/diagrams/classes-domain.mmd -o docs/diagrams/classes-domain.png -c docs/diagrams/mermaid-config.json -s 1.5
```
