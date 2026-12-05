-- Выдача и карточки кандидатов. Только своя база:
-- данные анкет - проекция, которую поддерживает internal/projection.

-- name: GetCandidate :one
SELECT *
FROM candidate
WHERE user_id = sqlc.arg(user_id);

-- name: ListFeed :many
-- Балл для рекомендаций: +1 за совпадение, -1 за различие, 0 без ответа.
-- В обычной выдаче балл постоянный, сохраняется порядок по свежести.
SELECT sqlc.embed(c), ranking.score::integer AS score
FROM candidate c
CROSS JOIN LATERAL (
    SELECT CASE WHEN sqlc.arg(recommended)::boolean THEN (
        SELECT coalesce(sum(CASE WHEN a.value = c.habits ->> a.key THEN 1 ELSE -1 END), 0)::integer
        FROM jsonb_each_text(sqlc.arg(viewer_habits)::jsonb) a
        WHERE c.habits ? a.key
    ) ELSE 0 END AS score
) ranking
WHERE c.search_status = 'searching'
  AND c.city_id = sqlc.arg(city_id)
  AND c.user_id <> sqlc.arg(viewer_id)
  AND c.budget_min_rub <= sqlc.arg(budget_max_rub)
  AND c.budget_max_rub >= sqlc.arg(budget_min_rub)
  AND c.move_in_from <= sqlc.arg(move_in_to)
  AND c.move_in_to >= sqlc.arg(move_in_from)
  AND (sqlc.arg(viewer_roommate_gender)::text = 'any' OR c.gender = sqlc.arg(viewer_gender)::text)
  AND (c.roommate_gender = 'any' OR c.gender = sqlc.arg(viewer_gender)::text)
  -- Сценарии: pair - pair; room_offer - pair, готовый заехать в снятую квартиру.
  AND ((sqlc.arg(viewer_scenario)::text = 'pair' AND c.scenario = 'pair')
    OR (sqlc.arg(viewer_scenario)::text = 'room_offer' AND c.scenario = 'pair' AND c.accepts_room)
    OR (sqlc.arg(viewer_scenario)::text = 'pair' AND sqlc.arg(viewer_accepts_room)::boolean AND c.scenario = 'room_offer'))
  -- Обязательные вопросы обеих сторон: разный ответ исключает кандидата,
  -- отсутствие ответа - нет.
  AND NOT EXISTS (SELECT 1
                  FROM unnest(sqlc.arg(viewer_required)::text[]) AS q(code)
                  WHERE c.habits ? q.code
                    AND sqlc.arg(viewer_habits)::jsonb ? q.code
                    AND c.habits ->> q.code <> sqlc.arg(viewer_habits)::jsonb ->> q.code)
  AND NOT EXISTS (SELECT 1
                  FROM unnest(c.required_habits) AS q(code)
                  WHERE c.habits ? q.code
                    AND sqlc.arg(viewer_habits)::jsonb ? q.code
                    AND c.habits ->> q.code <> sqlc.arg(viewer_habits)::jsonb ->> q.code)
  AND NOT (c.user_id = ANY(COALESCE(sqlc.arg(excluded_user_ids)::uuid[], '{}'::uuid[])))
  AND (sqlc.narg(district)::text IS NULL OR strpos(lower(c.districts), lower(sqlc.narg(district)::text)) > 0)
  AND (sqlc.narg(filter_budget_min)::integer IS NULL
       OR sqlc.narg(filter_budget_min)::integer <= LEAST(c.budget_max_rub, sqlc.arg(budget_max_rub)::integer))
  AND (sqlc.narg(filter_budget_max)::integer IS NULL
       OR sqlc.narg(filter_budget_max)::integer >= GREATEST(c.budget_min_rub, sqlc.arg(budget_min_rub)::integer))
  AND (sqlc.narg(filter_move_in)::date IS NULL
       OR sqlc.narg(filter_move_in)::date BETWEEN GREATEST(c.move_in_from, sqlc.arg(move_in_from)::date)
                                            AND LEAST(c.move_in_to, sqlc.arg(move_in_to)::date))
  AND (sqlc.narg(filter_scenario)::text IS NULL OR c.scenario = sqlc.narg(filter_scenario)::text)
  AND (c.profile_updated_at, c.user_id) <
      (CASE WHEN sqlc.arg(recommended)::boolean THEN 'infinity'::timestamptz ELSE sqlc.arg(after_updated_at)::timestamptz END,
       sqlc.arg(after_user_id)::uuid)
  AND (ranking.score, c.profile_updated_at, c.user_id) <
      (sqlc.arg(after_score)::integer, sqlc.arg(after_updated_at)::timestamptz, sqlc.arg(after_user_id)::uuid)
ORDER BY ranking.score DESC, c.profile_updated_at DESC, c.user_id DESC
LIMIT sqlc.arg(page_size);

-- name: ListCandidatesByID :many
-- Порядок результата не гарантирован; его восстанавливает обработчик.
SELECT *
FROM candidate
WHERE user_id = ANY (sqlc.arg(user_ids)::uuid[]);

-- name: RecordCandidateView :exec
-- Факт просмотра карточки со сравнением для статистики (ADR-0010).
INSERT INTO candidate_view (viewer_id, candidate_id, matched_count, compared_count)
VALUES (sqlc.arg(viewer_id), sqlc.arg(candidate_id), sqlc.arg(matched_count), sqlc.arg(compared_count));
