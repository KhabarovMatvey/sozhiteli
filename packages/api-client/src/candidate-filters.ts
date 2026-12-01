export interface CandidateFilters {
  district: string;
  budget_min: string;
  budget_max: string;
  move_in: string;
  scenario: '' | 'pair' | 'room_offer';
}

export const emptyCandidateFilters: CandidateFilters = {
  district: '',
  budget_min: '',
  budget_max: '',
  move_in: '',
  scenario: '',
};

export function candidateFilters(input: CandidateFilters) {
  const district = input.district.trim();
  const lower = input.budget_min.trim();
  const upper = input.budget_max.trim();
  const amountValid = (value: string) => !value || (/^\d{1,7}$/.test(value) && Number(value) <= 1_000_000);
  const moveIn = input.move_in.trim().replace(/^(\d{2})\.(\d{2})\.(\d{4})$/, '$3-$2-$1');
  const timestamp = Date.parse(moveIn);
  let error: string | undefined;
  if (district.length === 1) error = 'Укажите хотя бы два символа района.';
  else if (!amountValid(lower) || !amountValid(upper)) error = 'Укажите бюджет от 0 до 1 000 000 ₽.';
  else if (lower && upper && Number(lower) > Number(upper))
    error = 'Бюджет «до» должен быть не меньше бюджета «от».';
  else if (
    moveIn &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(moveIn) ||
      !Number.isFinite(timestamp) ||
      new Date(timestamp).toISOString().slice(0, 10) !== moveIn)
  )
    error = 'Проверьте дату заселения.';
  return {
    error,
    query: {
      district: district || undefined,
      budget_min: lower ? Number(lower) : undefined,
      budget_max: upper ? Number(upper) : undefined,
      move_in: moveIn || undefined,
      scenario: input.scenario || undefined,
    },
  };
}
