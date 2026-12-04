"use client";

import { useState } from "react";
import { Input } from "@/components/ui";
import { formatCpf, isValidCpf, onlyDigits } from "@/lib/cpf";

export function CpfInput({ defaultValue = "", required }: { defaultValue?: string; required?: boolean }) {
  const [value, setValue] = useState(formatCpf(defaultValue));
  const [touched, setTouched] = useState(false);
  const invalid = touched && value !== "" && !isValidCpf(value);
  return (
    <>
      <Input
        name="cpf"
        value={value}
        onChange={(e) => setValue(formatCpf(e.target.value))}
        onBlur={() => setTouched(true)}
        inputMode="numeric"
        autoComplete="off"
        placeholder="000.000.000-00"
        maxLength={14}
        required={required}
        aria-invalid={invalid}
      />
      {invalid && onlyDigits(value).length > 0 && <p role="alert" className="mt-1 text-xs text-brand-text">CPF inválido.</p>}
    </>
  );
}
