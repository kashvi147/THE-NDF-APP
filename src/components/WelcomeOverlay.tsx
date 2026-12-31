import {useEffect} from 'react';
import {firstName} from '../lib/helpers';

interface WelcomeOverlayProps {
  name: string;
  onContinue: () => void;
}

export function WelcomeOverlay({name, onContinue}: WelcomeOverlayProps) {
  useEffect(() => {
    const timer = window.setTimeout(onContinue, 2800);
    return () => window.clearTimeout(timer);
  }, [onContinue]);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-plum px-6 text-center text-white"
      role="status"
      aria-live="polite"
    >
      <div className="max-w-sm animate-ndf-fade">
        <img
          src="/logo-white.png"
          alt="Neha Dance and Fitness logo"
          className="mx-auto h-14 w-auto object-contain"
        />
        <div
          className="mx-auto my-6 h-[2px] w-16 rounded-full bg-gold animate-ndf-line"
          aria-hidden="true"
        />
        <h1 className="text-[24px] font-bold leading-snug text-balance">
          Welcome to the NDF family, {firstName(name)}!
        </h1>
        <p className="mt-3 text-[15px] leading-relaxed text-white/85">
          We are so happy you are here. Your first step is already done.
        </p>
        <button
          type="button"
          onClick={onContinue}
          className="mt-8 inline-flex min-h-[48px] items-center justify-center rounded-[14px] bg-white px-7 text-[15px] font-semibold text-plum transition hover:bg-plum-soft"
        >
          Continue
        </button>
      </div>
    </div>
  );
}
