export function formatRublesInput(digits: string) {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

export function readRublesInput(text: string) {
  const digits = text.replace(/\s/g, '');
  return /^\d{0,7}$/.test(digits) ? digits : undefined;
}

export function rublesCaret(formatted: string, digitsBeforeCaret: number) {
  if (digitsBeforeCaret === 0) return 0;
  for (let index = 0; index < formatted.length; index += 1) {
    if (formatted[index] !== ' ' && --digitsBeforeCaret === 0) return index + 1;
  }
  return formatted.length;
}
