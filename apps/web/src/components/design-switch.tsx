'use client';

import { useState } from 'react';

export function DesignSwitch({ initial }: { initial: 'modern' | 'classic' }) {
  const [design, setDesign] = useState(initial);

  return (
    <label className="design-switch">
      <span className="small">Дизайн</span>
      <select
        aria-label="Оформление сайта"
        value={design}
        onChange={(event) => {
          const next = event.target.value === 'classic' ? 'classic' : 'modern';
          document.documentElement.dataset.design = next;
          document.cookie = `sozhiteli-design=${next}; Path=/; Max-Age=31536000; SameSite=Lax`;
          setDesign(next);
        }}
      >
        <option value="modern">Новый</option>
        <option value="classic">Прежний</option>
      </select>
    </label>
  );
}
