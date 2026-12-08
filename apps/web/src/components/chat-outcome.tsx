'use client';

import { useChatOutcome } from '@sozhiteli/api-client/activity';
import { useState } from 'react';

import { useApi } from '@/lib/api';
import { refreshIncomingCount } from '@/lib/incoming';
import { ErrorMessage, Loading } from './states';

export function ChatOutcomeActions({ requestId }: { requestId: string }) {
  const api = useApi();
  const result = useChatOutcome(api.interaction, requestId);
  const [confirmClose, setConfirmClose] = useState(false);

  async function finishSearch() {
    if (await result.save('agreed', true)) {
      refreshIncomingCount();
      setConfirmClose(false);
    }
  }

  return (
    <section className="stack stack-tight" aria-label="Итог знакомства">
      <strong>Итог знакомства</strong>
      {!result.outcome && !result.problem && <Loading />}
      {result.problem && (
        <>
          <ErrorMessage problem={result.problem} />
          {!result.outcome && (
            <button type="button" className="btn btn-small" onClick={result.retry}>
              Повторить
            </button>
          )}
        </>
      )}
      {result.outcome === 'open' && (
        <div className="row">
          <button
            type="button"
            className="btn btn-small"
            disabled={result.saving}
            onClick={() => void result.save('agreed')}
          >
            Договорились
          </button>
          <button
            type="button"
            className="btn btn-small"
            disabled={result.saving}
            onClick={() => void result.save('ended')}
          >
            Не подошли друг другу
          </button>
        </div>
      )}
      {result.outcome === 'agreed' && (
        <>
          <p className="small" role="status">
            {result.searchClosed
              ? 'Ваша анкета скрыта, ожидающие входящие запросы закрыты.'
              : 'Вы отметили, что договорились.'}
          </p>
          {confirmClose && (
            <p className="small">Анкета скроется. Тем, кто ждёт вашего ответа, придёт уведомление.</p>
          )}
          <div className="row">
            {!result.searchClosed && (
              <button
                type="button"
                className="btn btn-accent btn-small"
                disabled={result.saving}
                onClick={() => (confirmClose ? void finishSearch() : setConfirmClose(true))}
              >
                {confirmClose ? 'Подтвердить закрытие поиска' : 'Закрыть мой поиск'}
              </button>
            )}
            <button
              type="button"
              className="btn btn-small"
              disabled={result.saving}
              onClick={() => (confirmClose ? setConfirmClose(false) : void result.save('open'))}
            >
              {confirmClose ? 'Отмена' : 'Снять отметку'}
            </button>
          </div>
        </>
      )}
      {result.outcome === 'ended' && (
        <>
          <p className="small" role="status">
            Чат в вашем архиве. Переписка сохранена.
          </p>
          <button
            type="button"
            className="btn btn-small"
            disabled={result.saving}
            onClick={() => void result.save('open')}
          >
            Вернуть в активные
          </button>
        </>
      )}
    </section>
  );
}
