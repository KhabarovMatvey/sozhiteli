import { chatOutcomeLabel, type useChatOutcome } from '@sozhiteli/api-client/activity';
import { Alert } from 'react-native';

import { Button, ErrorBox, Loading, Panel, T } from './ui';

export function ChatOutcomeActions({ outcome }: { outcome: ReturnType<typeof useChatOutcome> }) {
  const { result, problem, saving, searchClosed, save, retry } = outcome;
  const canConfirm = result?.my_decision === 'open' && result.status !== 'ended';

  function confirmClose() {
    Alert.alert('Закрыть мой поиск?', 'Анкета скроется. Тем, кто ждёт вашего ответа, придёт уведомление.', [
      { text: 'Отмена', style: 'cancel' },
      { text: 'Закрыть поиск', onPress: () => void save({ close_search: true }) },
    ]);
  }

  return (
    <Panel title="Итог знакомства">
      {!result && !problem && <Loading />}
      {problem && (
        <ErrorBox problem={problem}>{!result && <Button title="Повторить" onPress={retry} />}</ErrorBox>
      )}
      {result && (
        <>
          {result.status !== 'open' && <T>{chatOutcomeLabel(result)}</T>}
          {searchClosed && <T>Ваша анкета скрыта, ожидающие входящие запросы закрыты.</T>}
          {canConfirm && (
            <Button
              primary
              title={result.status === 'pending' ? 'Подтвердить' : 'Запросить подтверждение'}
              disabled={saving}
              onPress={() => void save({ decision: 'agreed' })}
            />
          )}
          {result.status !== 'ended' && (
            <Button
              title="Не подошли друг другу"
              disabled={saving}
              onPress={() => void save({ decision: 'ended' })}
            />
          )}
          {result.my_decision !== 'open' && (
            <Button
              title={result.my_decision === 'ended' ? 'Снять отказ' : 'Снять подтверждение'}
              disabled={saving}
              onPress={() => void save({ decision: 'open' })}
            />
          )}
          {result.status === 'agreed' && !searchClosed && (
            <Button title="Закрыть мой поиск" disabled={saving} onPress={confirmClose} />
          )}
          <Button
            title={result.archived ? 'Вернуть в активные' : 'Убрать в архив'}
            disabled={saving}
            onPress={() => void save({ archived: !result.archived })}
          />
        </>
      )}
    </Panel>
  );
}
