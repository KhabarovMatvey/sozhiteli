'use client';

import type { InteractionSchemas } from '@sozhiteli/api-client';
import { useEffect, useRef, useState, type ReactNode } from 'react';

type Report = InteractionSchemas['AdminAnalytics'];
type Daily = InteractionSchemas['AnalyticsDaily'];
type Cell = string | number;

const sourceName: Record<InteractionSchemas['AnalyticsSource'], string> = {
  direct: 'Прямой переход',
  search: 'Поисковики',
  telegram: 'Telegram',
  vk: 'ВКонтакте',
  avito: 'Авито',
  email: 'Почта',
  qr: 'QR-код',
  referral: 'Ссылка с другого сайта',
  other_source: 'Другой источник',
};

const pageName: Record<InteractionSchemas['AnalyticsPage'], string> = {
  home: 'Главная',
  search: 'Поиск соседей',
  candidate: 'Карточка соседа',
  profile: 'Моя анкета',
  requests: 'Запросы',
  chats: 'Список чатов',
  chat: 'Чат',
  notifications: 'Уведомления',
  settings: 'Настройки',
};

const whole = new Intl.NumberFormat('ru-RU');
const percent = new Intl.NumberFormat('ru-RU', { style: 'percent', maximumFractionDigits: 1 });
const dayLabel = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function ratio(numerator: number, denominator: number) {
  return denominator ? percent.format(numerator / denominator) : '—';
}

function DownloadAnalytics({ report }: { report: Report }) {
  function download() {
    const rows: Cell[][] = [
      [
        'section',
        'period_from_utc',
        'period_to_utc',
        'date_utc',
        'source',
        'campaign',
        'page',
        'metric',
        'value',
      ],
    ];
    function add(section: string, dimensions: string[], metrics: Record<string, number>) {
      for (const [metric, value] of Object.entries(metrics)) {
        rows.push([section, report.from, report.to, ...dimensions, metric, value]);
      }
    }

    add('web_total', ['', '', '', ''], report.web);
    add('product_total', ['', '', '', ''], report.product);
    for (const day of report.daily) {
      add('web_daily', [day.date, '', '', ''], day.web);
      add('product_daily', [day.date, '', '', ''], day.product);
    }
    for (const source of report.sources) {
      add('source', ['', source.source, source.campaign, ''], source.web);
    }
    for (const page of report.pages) {
      add('page', ['', '', '', page.page], { browsers: page.browsers, page_views: page.page_views });
    }

    const csv = rows
      .map((row) => row.map((value) => '"' + String(value).replaceAll('"', '""') + '"').join(','))
      .join('\r\n');
    const url = URL.createObjectURL(new Blob(['\ufeff', csv, '\r\n'], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'uzhivemsya-metrics-' + report.from + '-' + report.to + '.csv';
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <button type="button" className="btn" onClick={download}>
      Скачать CSV
    </button>
  );
}

const series = {
  sessions: { label: 'Сессии сайта', value: (day: Daily) => day.web.sessions },
  searches: { label: 'Запуски поиска', value: (day: Daily) => day.web.searches },
  requests: { label: 'Отправленные запросы', value: (day: Daily) => day.product.requests_sent },
  chats: { label: 'Двусторонние чаты', value: (day: Daily) => day.product.two_way_chats },
};

function AnalyticsTrend({ daily }: { daily: Daily[] }) {
  const [selected, setSelected] = useState<keyof typeof series>('sessions');
  const canvas = useRef<HTMLCanvasElement>(null);
  const metric = series[selected];

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext('2d');
    const first = daily.at(0);
    const last = daily.at(-1);
    if (!element || !context || !first || !last) return;
    const draw = () => {
      const width = element.clientWidth;
      const height = element.clientHeight;
      if (!width || !height) return;
      const scale = window.devicePixelRatio || 1;
      element.width = Math.round(width * scale);
      element.height = Math.round(height * scale);
      context.scale(scale, scale);

      const colors = getComputedStyle(element);
      const values = daily.map(metric.value);
      const max = Math.max(1, ...values);
      const left = 44;
      const right = width - 18;
      const top = 14;
      const bottom = height - 31;
      const slot = (right - left) / daily.length;
      const y = (value: number) => bottom - ((bottom - top) * value) / max;
      context.font = '12px system-ui, sans-serif';
      context.strokeStyle = colors.getPropertyValue('--line').trim() || '#d5ddd7';
      context.fillStyle = colors.getPropertyValue('--text-muted').trim() || '#555';
      context.textAlign = 'right';
      for (const mark of [...new Set([0, Math.round(max / 2), max])]) {
        const row = y(mark);
        context.beginPath();
        context.moveTo(left, row);
        context.lineTo(right, row);
        context.stroke();
        context.fillText(whole.format(mark), left - 7, row + 4, left - 10);
      }
      context.textAlign = 'left';
      context.fillText(dayLabel.format(new Date(first.date)), left, height - 8);
      if (daily.length > 1) {
        context.textAlign = 'right';
        context.fillText(dayLabel.format(new Date(last.date)), right, height - 8);
      }
      context.fillStyle = colors.getPropertyValue('--primary').trim() || '#23634a';
      const bar = Math.max(1, Math.min(24, slot * 0.7));
      values.forEach((value, position) => {
        if (value)
          context.fillRect(left + slot * (position + 0.5) - bar / 2, y(value), bar, bottom - y(value));
      });
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(element);
    return () => observer.disconnect();
  }, [daily, metric]);

  return (
    <section className="panel stack">
      <div className="admin-analytics-heading">
        <h3>Динамика по дням</h3>
        <label className="admin-analytics-field">
          <span className="small muted">Показатель</span>
          <select
            className="input"
            value={selected}
            onChange={(event) => setSelected(event.target.value as keyof typeof series)}
          >
            {Object.entries(series).map(([key, { label }]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <canvas
        ref={canvas}
        className="admin-analytics-chart"
        role="img"
        aria-label={metric.label + ' по дням. Числа приведены в таблице ниже.'}
      />
      <details>
        <summary>Таблица по дням</summary>
        <AnalyticsTable
          label="Показатели по дням"
          columns={[
            'Дата UTC',
            'Браузеры',
            'Сессии',
            'Поиски',
            'Пустые',
            'Запросы',
            'Принятые',
            'Двусторонние чаты',
          ]}
        >
          {daily.map(({ date, web, product }) => (
            <tr key={date}>
              <th scope="row">{date}</th>
              {[
                web.browsers,
                web.sessions,
                web.searches,
                web.search_empty,
                product.requests_sent,
                product.requests_accepted,
                product.two_way_chats,
              ].map((value, position) => (
                <td key={position}>{whole.format(value)}</td>
              ))}
            </tr>
          ))}
        </AnalyticsTable>
      </details>
    </section>
  );
}

function AnalyticsTable({
  label,
  columns,
  children,
}: {
  label: string;
  columns: string[];
  children: ReactNode;
}) {
  return (
    <div className="admin-table-scroll" role="region" aria-label={label} tabIndex={0}>
      <table className="admin-table admin-analytics-table">
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function AnalyticsReport({ report }: { report: Report }) {
  const { web, product } = report;
  const actions: [string, number][] = [
    ['Начали вход', web.sign_in_starts],
    ['Вошли', web.sign_ins],
    ['Создали анкету', web.profiles_created],
    ['Запустили поиск', web.search_sessions],
    ['Открыли карточку', web.candidate_sessions],
    ['Отправили запрос с сайта', web.request_sessions],
  ];
  const searches: [string, number][] = [
    ['С результатами', web.search_results],
    ['Без результатов', web.search_empty],
    ['Анкета не готова', web.search_profile_required],
    ['Ошибки', web.search_errors],
    ['С фильтром', web.filtered_searches],
  ];
  const totals: [string, number][] = [
    ['Браузеры', web.browsers],
    ['Сессии сайта', web.sessions],
    ['Запуски поиска', web.searches],
    ['Двусторонние чаты', product.two_way_chats],
  ];

  return (
    <>
      <div className="admin-analytics-heading">
        <p className="small muted">Просмотры страниц · {whole.format(web.page_views)}</p>
        <DownloadAnalytics report={report} />
      </div>
      <dl className="admin-analytics-kpis">
        {totals.map(([label, value]) => (
          <div className="panel" key={label}>
            <dt>{label}</dt>
            <dd>{whole.format(value)}</dd>
          </div>
        ))}
      </dl>

      <AnalyticsTrend daily={report.daily} />

      <div className="admin-analytics-grid">
        <section className="panel stack">
          <h3>Действия по сессиям</h3>
          <p className="small muted">
            Сессия учитывается один раз для каждого действия. Один посетитель может вернуться с готовой
            анкетой и сразу перейти к поиску.
          </p>
          <dl className="admin-counts">
            {actions.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>
                  {whole.format(value)} · {ratio(value, web.sessions)}
                </dd>
              </div>
            ))}
          </dl>
          <p className="small muted">Открытий карточек · {whole.format(web.candidate_views)}</p>
        </section>

        <section className="panel stack">
          <h3>Результаты поиска</h3>
          <dl className="admin-counts">
            {searches.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{whole.format(value)}</dd>
              </div>
            ))}
          </dl>
          <p className="small muted">
            Пустая выдача среди завершённых поисков ·{' '}
            {ratio(web.search_empty, web.search_results + web.search_empty)}.
          </p>
        </section>

        <section className="panel stack">
          <h3>Запросы и чаты</h3>
          <dl className="admin-counts">
            <div>
              <dt>Отправленные запросы</dt>
              <dd>{whole.format(product.requests_sent)}</dd>
            </div>
            <div>
              <dt>Принятые запросы</dt>
              <dd>{whole.format(product.requests_accepted)}</dd>
            </div>
            <div>
              <dt>Сообщения</dt>
              <dd>{whole.format(product.messages_sent)}</dd>
            </div>
            <div>
              <dt>Новые двусторонние чаты</dt>
              <dd>{whole.format(product.two_way_chats)}</dd>
            </div>
          </dl>
          <p className="small muted">
            Данные сервера для сайта и приложения. Двусторонним чат становится после первого сообщения от
            второй стороны.
          </p>
        </section>
      </div>

      <section className="panel stack">
        <h3>Источники и кампании</h3>
        {report.sources.length === 0 ? (
          <p className="muted">За выбранный период посещения ещё не записаны.</p>
        ) : (
          <AnalyticsTable
            label="Посещения по источникам"
            columns={[
              'Источник',
              'Кампания',
              'Браузеры',
              'Сессии',
              'Вошли',
              'Создали анкету',
              'Искали',
              'Отправили запрос',
            ]}
          >
            {report.sources.map(({ source, campaign, web: counts }) => (
              <tr key={source + '/' + campaign}>
                <th scope="row">{sourceName[source]}</th>
                <td>{campaign || '—'}</td>
                {[
                  counts.browsers,
                  counts.sessions,
                  counts.sign_ins,
                  counts.profiles_created,
                  counts.search_sessions,
                  counts.request_sessions,
                ].map((value, position) => (
                  <td key={position}>{whole.format(value)}</td>
                ))}
              </tr>
            ))}
          </AnalyticsTable>
        )}
      </section>

      <section className="panel stack">
        <h3>Страницы</h3>
        {report.pages.length === 0 ? (
          <p className="muted">За выбранный период просмотры ещё не записаны.</p>
        ) : (
          <AnalyticsTable label="Просмотры страниц" columns={['Страница', 'Просмотры', 'Браузеры']}>
            {report.pages.map(({ page, page_views, browsers }) => (
              <tr key={page}>
                <th scope="row">{pageName[page]}</th>
                <td>{whole.format(page_views)}</td>
                <td>{whole.format(browsers)}</td>
              </tr>
            ))}
          </AnalyticsTable>
        )}
      </section>
    </>
  );
}
