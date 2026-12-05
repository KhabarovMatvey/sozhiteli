(() => {
  const entry = document.querySelector('.email-code__entry');
  if (!entry) return;

  const input = entry.querySelector('#code');
  const cellGroup = entry.querySelector('.email-code__cells');
  const cells = [...cellGroup.querySelectorAll('.email-code__cell')];
  const digitsOnly = (text) => text.replace(/[^0-9]/g, '');

  function render() {
    const focused = document.activeElement === input;
    const start = input.selectionStart;
    const end = input.selectionEnd;
    const filled = input.value;
    cells.forEach((cell, index) => {
      cell.textContent = filled[index] ?? '';
      const active = start === end ? index === Math.min(start, cells.length - 1) : index >= start && index < end;
      cell.toggleAttribute('data-active', focused && active);
    });
  }

  input.addEventListener('input', () => {
    const original = input.value;
    const clean = digitsOnly(original).slice(0, cells.length);
    if (clean !== original) {
      const position = digitsOnly(original.slice(0, input.selectionStart)).length;
      input.value = clean;
      input.setSelectionRange(position, position);
    }
    render();
  });

  input.addEventListener('paste', (event) => {
    if (!event.clipboardData) return;
    const pasted = digitsOnly(event.clipboardData.getData('text')).slice(0, cells.length);
    event.preventDefault();
    if (pasted.length === cells.length) {
      input.value = pasted;
      input.setSelectionRange(pasted.length, pasted.length);
    } else if (pasted) {
      const start = input.selectionStart;
      const end = input.selectionEnd;
      const remaining = cells.length - (input.value.length - (end - start));
      input.setRangeText(pasted.slice(0, remaining), start, end, 'end');
    }
    render();
  });

  input.addEventListener('click', (event) => {
    if (!event.detail || input.selectionStart !== input.selectionEnd) return;
    const clicked = cells.findIndex((cell) => event.clientX <= cell.getBoundingClientRect().right);
    const position = Math.min(clicked === -1 ? cells.length : clicked, input.value.length);
    input.setSelectionRange(position, Math.min(position + 1, input.value.length));
    render();
  });

  for (const event of ['focus', 'blur', 'keyup', 'select']) {
    input.addEventListener(event, render);
  }

  entry.setAttribute('data-enhanced', '');
  cellGroup.hidden = false;
  render();
})();
