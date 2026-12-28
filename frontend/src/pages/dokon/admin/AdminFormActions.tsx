import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { formErrorText, type FormError } from "@/lib/formError";

export const adminDialogClass = "scroll-pb-24 max-[374px]:[&_form>.grid]:grid-cols-1 [overflow-wrap:anywhere] [&>div:first-child_button]:min-h-11 [&>div:first-child_button]:min-w-11";

// A page-level alert sits behind a modal. Keep failures visible next to Save as well.
export function useDialogError(open: boolean, report: (error: FormError) => void) {
  const [error, setError] = useState<FormError>(null);
  useEffect(() => { if (!open) setError(null); }, [open]);
  const fail = (reason: FormError) => {
    setError(reason);
    report(reason);
  };
  return { error, fail };
}

export function AdminFormActions({ children, error }: { children: ReactNode; error: FormError }) {
  const { t } = useTranslation();
  return (
    <div className="sticky bottom-0 z-10 -mb-5 border-t border-line bg-card py-3 [@media(max-height:450px)]:static">
      {error && <p role="alert" className="mb-2 max-h-24 overflow-y-auto text-sm text-bad [overflow-wrap:anywhere]">{formErrorText(t, error)}</p>}
      <div className="flex flex-wrap justify-end gap-2 [&>button]:h-auto [&>button]:min-h-11 [&>button]:max-w-full [&>button]:px-3 [&>button]:py-2 sm:[&>button]:px-4">
        {children}
      </div>
    </div>
  );
}
