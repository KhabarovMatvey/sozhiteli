import { useChatOutcome } from '@sozhiteli/api-client/activity';
import { Alert } from 'react-native';

import { useApi } from '@/lib/api';
import { Button, ErrorBox, Loading, Panel, T } from './ui';

export function ChatOutcomeActions({ requestId }: { requestId: string }) {
  const api = useApi();
  const result = useChatOutcome(api.interaction, requestId);

  function confirmClose() {
    Alert.alert('Закрыть мой поиск?', 'Анкета скроется. Тем, кто ждёт вашего ответа, придёт уведомление.', [
      { text: 'Отмена', style: 'cancel' },
      { text: 'Закрыть поиск', onPress: () => void result.save('agreed', true) },
    ]);
  }

  return (
    <Panel title="Итог знакомства">
      {!result.outcome && !result.problem && <Loading />}
      {result.problem && (
        <ErrorBox problem={result.problem}>
          {!result.outcome && <Button title="Повторить" onPress={result.retry} />}
        </ErrorBox>
      )}
      {result.outcome === 'open' && (
        <>
          <Button title="Договорились" disabled={result.saving} onPress={() => void result.save('agreed')} />
          <Button
            title="Не подошли друг другу"
            disabled={result.saving}
            onPress={() => void result.save('ended')}
          />
        </>
      )}
      {result.outcome === 'agreed' && (
        <>
          <T>
            {result.searchClosed
              ? 'Ваша анкета скрыта, ожидающие входящие запросы закрыты.'
              : 'Вы отметили, что договорились.'}
          </T>
          {!result.searchClosed && (
            <Button primary title="Закрыть мой поиск" disabled={result.saving} onPress={confirmClose} />
          )}
          <Button title="Снять отметку" disabled={result.saving} onPress={() => void result.save('open')} />
        </>
      )}
      {result.outcome === 'ended' && (
        <>
          <T>Чат в вашем архиве. Переписка сохранена.</T>
          <Button
            title="Вернуть в активные"
            disabled={result.saving}
            onPress={() => void result.save('open')}
          />
        </>
      )}
    </Panel>
  );
}
