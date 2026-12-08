'use client';

import { chatOutcomeLabel, type useChatOutcome } from '@sozhiteli/api-client/activity';
import { useState } from 'react';

import { refreshIncomingCount } from '@/lib/incoming';
import { ErrorMessage, Loading } from './states';

export function ChatOutcomeActions({ outcome }: { outcome: ReturnType<typeof useChatOutcome> }) {
  const { result, problem, saving, searchClosed, save, retry } = outcome;
  const [confirmClose, setConfirmClose] = useState(false);

  async function finishSearch() {
    if (await save({ close_search: true })) {
      refreshIncomingCount();
      setConfirmClose(false);
    }
  }

  const showCloseConfirmation = confirmClose && result?.status === 'agreed' && !searchClosed;
  const canConfirm = result?.my_decision === 'open' && result.status !== 'ended';

  return (
    <section className="stack stack-tight" aria-label="Итог знакомства">
      <strong>Итог знакомства</strong>
      {!result && !problem && <Loading />}
      {problem && (
        <>
          <ErrorMessage problem={problem} />
          {!result && (
            <button type="button" className="btn btn-small" onClick={retry}>
              Повторить
            </button>
          )}
        </>
      )}
      {result && (
        <>
          {result.status !== 'open' && (
            <p className="small" role="status">
              {chatOutcomeLabel(result)}
            </p>
          )}
          {searchClosed && (
            <p className="small" role="status">
              Ваша анкета скрыта, ожидающие входящие запросы закрыты.
            </p>
          )}
          {showCloseConfirmation ? (
            <>
              <p className="small">Анкета скроется. Тем, кто ждёт вашего ответа, придёт уведомление.</p>
              <div className="row">
                <button
                  type="button"
                  className="btn btn-accent btn-small"
                  disabled={saving}
                  onClick={() => void finishSearch()}
                >
                  Подтвердить закрытие поиска
                </button>
                <button
                  type="button"
                  className="btn btn-small"
                  disabled={saving}
                  onClick={() => setConfirmClose(false)}
                >
                  Отмена
                </button>
              </div>
            </>
          ) : (
            <div className="row">
              {canConfirm && (
                <button
                  type="button"
                  className="btn btn-accent btn-small"
                  disabled={saving}
                  onClick={() => void save({ decision: 'agreed' })}
                >
                  {result.status === 'pending' ? 'Подтвердить' : 'Запросить подтверждение'}
                </button>
              )}
              {result.status !== 'ended' && (
                <button
                  type="button"
                  className="btn btn-small"
                  disabled={saving}
                  onClick={() => void save({ decision: 'ended' })}
                >
                  Не подошли друг другу
                </button>
              )}
              {result.my_decision !== 'open' && (
                <button
                  type="button"
                  className="btn btn-small"
                  disabled={saving}
                  onClick={() => void save({ decision: 'open' })}
                >
                  {result.my_decision === 'ended' ? 'Снять отказ' : 'Снять подтверждение'}
                </button>
              )}
              {result.status === 'agreed' && !searchClosed && (
                <button
                  type="button"
                  className="btn btn-small"
                  disabled={saving}
                  onClick={() => setConfirmClose(true)}
                >
                  Закрыть мой поиск
                </button>
              )}
              <button
                type="button"
                className="btn btn-small"
                disabled={saving}
                onClick={() => void save({ archived: !result.archived })}
              >
                {result.archived ? 'Вернуть в активные' : 'Убрать в архив'}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
