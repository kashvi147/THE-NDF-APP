import {useEffect, useMemo, useRef, useState} from 'react';
import {calculateAge, getTodayIST} from '../lib/helpers';

const MONTHS = [
  {num: 1, short: 'Jan', full: 'January'},
  {num: 2, short: 'Feb', full: 'February'},
  {num: 3, short: 'Mar', full: 'March'},
  {num: 4, short: 'Apr', full: 'April'},
  {num: 5, short: 'May', full: 'May'},
  {num: 6, short: 'Jun', full: 'June'},
  {num: 7, short: 'Jul', full: 'July'},
  {num: 8, short: 'Aug', full: 'August'},
  {num: 9, short: 'Sep', full: 'September'},
  {num: 10, short: 'Oct', full: 'October'},
  {num: 11, short: 'Nov', full: 'November'},
  {num: 12, short: 'Dec', full: 'December'},
];

function daysInMonth(year: number, month: number): number {
  if (!month || month < 1 || month > 12) return 31;
  const y = year >= 1900 && year <= 2100 ? year : 2000;
  return new Date(Date.UTC(y, month, 0)).getUTCDate();
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

interface ScrollColumnProps {
  label: string;
  items: {value: number; label: string}[];
  selectedValue: number | null;
  onSelect: (val: number) => void;
}

function ScrollColumn({label, items, selectedValue, onSelect}: ScrollColumnProps) {
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!listRef.current || selectedValue === null) return;
    const activeEl = listRef.current.querySelector<HTMLButtonElement>(
      `[data-wheel-val="${selectedValue}"]`,
    );
    if (activeEl) {
      activeEl.scrollIntoView({block: 'center', behavior: 'auto'});
    }
  }, [selectedValue]);

  return (
    <div className="flex flex-col">
      <span className="mb-1 text-center text-[11px] font-semibold text-muted">{label}</span>
      <div
        ref={listRef}
        className="h-[156px] overflow-y-auto overscroll-contain snap-y snap-mandatory rounded-[12px] border border-line bg-canvas p-1"
        role="listbox"
        aria-label={`Scroll ${label}`}
      >
        {items.map((item) => {
          const active = item.value === selectedValue;
          return (
            <button
              key={item.value}
              type="button"
              role="option"
              aria-selected={active}
              data-wheel-val={item.value}
              onClick={() => onSelect(item.value)}
              className={`snap-center flex h-[40px] w-full items-center justify-center rounded-[10px] text-[14px] tabular-nums transition ${
                active
                  ? 'bg-plum font-bold text-white'
                  : 'font-medium text-ink hover:bg-plum-soft'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface BirthdayInputProps {
  value: string;
  onChange: (isoDate: string) => void;
  error?: string | null;
  idPrefix?: string;
  optional?: boolean;
}

export function BirthdayInput({
  value,
  onChange,
  error,
  idPrefix = 'bday',
  optional = false,
}: BirthdayInputProps) {
  const currentYear = Number(getTodayIST().split('-')[0]);
  const minYear = 1920;

  const parseInitial = (iso: string) => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
      const [y, m, d] = iso.split('-');
      return {day: d, month: String(Number(m)), year: y};
    }
    return {day: '', month: '', year: ''};
  };

  const [dayText, setDayText] = useState(() => parseInitial(value).day);
  const [monthText, setMonthText] = useState(() => parseInitial(value).month);
  const [yearText, setYearText] = useState(() => parseInitial(value).year);
  const [showScrollPicker, setShowScrollPicker] = useState(false);

  // Sync if parent resets value (e.g. opening modal for different student)
  useEffect(() => {
    if (!value) return;
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const [y, m, d] = value.split('-');
      const curD = dayText ? pad2(Number(dayText)) : '';
      const curM = monthText ? pad2(Number(monthText)) : '';
      if (y !== yearText || m !== curM || d !== curD) {
        setYearText(y);
        setMonthText(String(Number(m)));
        setDayText(String(Number(d)));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const emitIfValid = (dStr: string, mStr: string, yStr: string) => {
    const d = Number(dStr);
    const m = Number(mStr);
    const y = Number(yStr);
    if (
      dStr.length >= 1 &&
      mStr.length >= 1 &&
      yStr.length === 4 &&
      y >= minYear &&
      y <= currentYear &&
      m >= 1 &&
      m <= 12 &&
      d >= 1 &&
      d <= daysInMonth(y, m)
    ) {
      onChange(`${y}-${pad2(m)}-${pad2(d)}`);
    } else {
      onChange('');
    }
  };

  const handleDayChange = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 2);
    if (digits && Number(digits) > 31) return;
    setDayText(digits);
    emitIfValid(digits, monthText, yearText);
  };

  const handleMonthChange = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 2);
    if (digits && Number(digits) > 12) return;
    setMonthText(digits);
    const maxD = daysInMonth(Number(yearText) || 2000, Number(digits) || 1);
    const clampedDay = dayText && Number(dayText) > maxD ? String(maxD) : dayText;
    if (clampedDay !== dayText) setDayText(clampedDay);
    emitIfValid(clampedDay, digits, yearText);
  };

  const handleYearChange = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 4);
    setYearText(digits);
    const maxD = daysInMonth(Number(digits) || 2000, Number(monthText) || 1);
    const clampedDay = dayText && Number(dayText) > maxD ? String(maxD) : dayText;
    if (clampedDay !== dayText) setDayText(clampedDay);
    emitIfValid(clampedDay, monthText, digits);
  };

  const dayItems = useMemo(() => {
    const max = daysInMonth(Number(yearText) || 2000, Number(monthText) || 1);
    return Array.from({length: max}, (_, i) => ({value: i + 1, label: pad2(i + 1)}));
  }, [yearText, monthText]);

  const monthItems = useMemo(
    () => MONTHS.map((m) => ({value: m.num, label: m.short})),
    [],
  );

  const yearItems = useMemo(() => {
    const list: {value: number; label: string}[] = [];
    for (let y = currentYear; y >= minYear; y -= 1) {
      list.push({value: y, label: String(y)});
    }
    return list;
  }, [currentYear]);

  const age = calculateAge(value);
  const selectedDayNum = dayText ? Number(dayText) : null;
  const selectedMonthNum = monthText ? Number(monthText) : null;
  const selectedYearNum = yearText.length === 4 ? Number(yearText) : null;

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="text-[14px] font-semibold text-ink">
          Student birthday
          {optional && <span className="font-normal text-muted"> (optional)</span>}
        </span>
        <button
          type="button"
          onClick={() => setShowScrollPicker((prev) => !prev)}
          className="text-[13px] font-semibold text-plum hover:underline whitespace-nowrap"
        >
          {showScrollPicker ? 'Hide scroll picker' : 'Scroll to pick'}
        </button>
      </div>

      {/* Three separate inputs so users can type Day, Month, and Year independently */}
      <div className="grid grid-cols-[1fr_1.25fr_1.2fr] gap-2.5">
        <div>
          <label htmlFor={`${idPrefix}-day`} className="mb-1 block text-[12px] text-muted">
            Day
          </label>
          <input
            id={`${idPrefix}-day`}
            type="text"
            inputMode="numeric"
            placeholder="DD"
            maxLength={2}
            value={dayText}
            onChange={(e) => handleDayChange(e.target.value)}
            className="ndf-input text-center tabular-nums px-2"
          />
        </div>

        <div>
          <label htmlFor={`${idPrefix}-month`} className="mb-1 block text-[12px] text-muted">
            Month
          </label>
          <input
            id={`${idPrefix}-month`}
            type="text"
            inputMode="numeric"
            placeholder="MM"
            maxLength={2}
            list={`${idPrefix}-month-list`}
            value={monthText}
            onChange={(e) => handleMonthChange(e.target.value)}
            className="ndf-input text-center tabular-nums px-2"
          />
          <datalist id={`${idPrefix}-month-list`}>
            {MONTHS.map((m) => (
              <option key={m.num} value={String(m.num)}>
                {m.full}
              </option>
            ))}
          </datalist>
        </div>

        <div>
          <label htmlFor={`${idPrefix}-year`} className="mb-1 block text-[12px] text-muted">
            Year
          </label>
          <input
            id={`${idPrefix}-year`}
            type="text"
            inputMode="numeric"
            placeholder="YYYY"
            maxLength={4}
            value={yearText}
            onChange={(e) => handleYearChange(e.target.value)}
            className="ndf-input text-center tabular-nums px-2"
          />
        </div>
      </div>

      {/* Optional month name helper when month number is typed */}
      {selectedMonthNum !== null && selectedMonthNum >= 1 && selectedMonthNum <= 12 && !error && (
        <p className="mt-1 text-[12px] text-muted">
          {MONTHS[selectedMonthNum - 1].full}
          {dayText ? ` ${Number(dayText)}` : ''}
          {yearText.length === 4 ? `, ${yearText}` : ''}
        </p>
      )}

      {/* Tactile 3-column scroll-snap picker for Day, Month, and Year separately */}
      {showScrollPicker && (
        <div className="mt-3 rounded-[16px] border border-line bg-surface p-3">
          <div className="grid grid-cols-3 gap-2">
            <ScrollColumn
              label="Day"
              items={dayItems}
              selectedValue={selectedDayNum}
              onSelect={(d) => {
                const s = String(d);
                setDayText(s);
                emitIfValid(s, monthText, yearText);
              }}
            />
            <ScrollColumn
              label="Month"
              items={monthItems}
              selectedValue={selectedMonthNum}
              onSelect={(m) => {
                const s = String(m);
                setMonthText(s);
                const maxD = daysInMonth(Number(yearText) || 2000, m);
                const clamped = dayText && Number(dayText) > maxD ? String(maxD) : dayText;
                if (clamped !== dayText) setDayText(clamped);
                emitIfValid(clamped, s, yearText);
              }}
            />
            <ScrollColumn
              label="Year"
              items={yearItems}
              selectedValue={selectedYearNum}
              onSelect={(y) => {
                const s = String(y);
                setYearText(s);
                const maxD = daysInMonth(y, Number(monthText) || 1);
                const clamped = dayText && Number(dayText) > maxD ? String(maxD) : dayText;
                if (clamped !== dayText) setDayText(clamped);
                emitIfValid(clamped, monthText, s);
              }}
            />
          </div>
          <p className="mt-2.5 text-center text-[12px] text-muted">
            Scroll each column and tap a value to select
          </p>
        </div>
      )}

      {age !== null && (
        <p className="mt-2 text-[13px] font-semibold text-plum tabular-nums">
          Age: {age} {age === 1 ? 'year' : 'years'} old
        </p>
      )}
      {error && <p className="mt-1.5 text-[13px] font-medium text-late-fg">{error}</p>}
    </div>
  );
}
