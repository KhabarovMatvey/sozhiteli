'use client';

import { formatRublesInput, readRublesInput, rublesCaret } from '@sozhiteli/api-client';
import { useLayoutEffect, useRef, type ComponentPropsWithoutRef } from 'react';

type Props = Omit<ComponentPropsWithoutRef<'input'>, 'value' | 'onChange' | 'type' | 'step'> & {
  value: string;
  onChange: (digits: string) => void;
  step?: number;
};

export function RublesInput({ value, onChange, step, ...props }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const nextCaret = useRef<number | null>(null);
  const formatted = formatRublesInput(value);

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    const amount = Number(value);
    input.setCustomValidity(
      step && amount > 1_000_000
        ? 'Укажите сумму от 0 до 1 000 000 ₽.'
        : step && amount % step !== 0
          ? `Укажите сумму, кратную ${step} ₽.`
          : '',
    );
    if (nextCaret.current !== null) {
      input.setSelectionRange(nextCaret.current, nextCaret.current);
      nextCaret.current = null;
    }
  }, [value, step]);

  return (
    <input
      {...props}
      ref={inputRef}
      type="text"
      inputMode="numeric"
      value={formatted}
      onKeyDown={(event) => {
        const input = event.currentTarget;
        const caret = input.selectionStart;
        if (caret === null || caret !== input.selectionEnd) return;
        if (event.key === 'Backspace' && formatted[caret - 1] === ' ') {
          input.setSelectionRange(caret - 1, caret - 1);
        }
        if (event.key === 'Delete' && formatted[caret] === ' ') {
          input.setSelectionRange(caret + 1, caret + 1);
        }
      }}
      onChange={(event) => {
        const input = event.currentTarget;
        const digits = readRublesInput(input.value);
        const digitsBeforeCaret = input.value.slice(0, input.selectionStart ?? undefined).replace(/\D/g, '');
        const caret = rublesCaret(formatRublesInput(digits ?? value), digitsBeforeCaret.length);
        if (digits === undefined || digits === value) {
          input.value = formatted;
          input.setSelectionRange(caret, caret);
          return;
        }
        nextCaret.current = caret;
        onChange(digits);
      }}
    />
  );
}
