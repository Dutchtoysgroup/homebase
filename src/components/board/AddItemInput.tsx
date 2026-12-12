"use client";

/** Laat de browser het concept bewaren. Pas bij bevestigen hoeft de tabel te veranderen. */
export function AddItemInput({ label, placeholder, autoFocus, onAdd }: {
  label: string;
  placeholder: string;
  autoFocus?: boolean;
  onAdd: (title: string) => void;
}) {
  const submit = (input: HTMLInputElement) => {
    const title = input.value.trim();
    input.value = "";
    if (title) onAdd(title);
  };
  return (
    <input
      autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
      className="mb-add-input"
      placeholder={placeholder}
      aria-label={label}
      autoFocus={autoFocus}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Enter") submit(e.currentTarget);
        if (e.key === "Escape") e.currentTarget.value = "";
      }}
      onBlur={(e) => submit(e.currentTarget)}
    />
  );
}
