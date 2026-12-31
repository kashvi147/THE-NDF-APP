import {COUNTRY_CODES} from '../lib/constants';
import {sanitizePhoneDigits} from '../lib/helpers';

interface PhoneInputProps {
  countryCode: string;
  phone: string;
  onCountryCodeChange: (code: string) => void;
  onPhoneChange: (digits: string) => void;
  error?: string | null;
  id?: string;
}

export function PhoneInput({
  countryCode,
  phone,
  onCountryCodeChange,
  onPhoneChange,
  error,
  id = 'phone-input',
}: PhoneInputProps) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[14px] font-semibold text-ink">
        Phone number
      </label>

      <div className="flex items-stretch gap-2">
        <select
          aria-label="Country code"
          value={countryCode}
          onChange={(e) => {
            const nextCode = e.target.value;
            onCountryCodeChange(nextCode);
            onPhoneChange(sanitizePhoneDigits(phone, nextCode));
          }}
          className="ndf-input w-[80px] flex-none px-2 text-center text-[14px] font-semibold tabular-nums"
        >
          {COUNTRY_CODES.map((cc) => (
            <option key={cc.code} value={cc.code}>
              {cc.code}
            </option>
          ))}
        </select>

        <input
          id={id}
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          maxLength={countryCode === '+91' ? 10 : 15}
          placeholder={countryCode === '+91' ? '10-digit mobile number' : 'Enter phone number'}
          value={phone}
          onChange={(e) => onPhoneChange(sanitizePhoneDigits(e.target.value, countryCode))}
          className="ndf-input min-w-0 flex-1 px-3.5 text-[16px] font-medium tracking-wider text-ink tabular-nums"
        />
      </div>

      {error && <p className="mt-1.5 text-[13px] font-medium text-late-fg">{error}</p>}
    </div>
  );
}
