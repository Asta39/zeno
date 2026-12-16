import type { FormEvent } from "react";

/**
 * A submit handler that keeps what people typed. React 19 clears a form after
 * its `action` runs, even when the save fails, so a validation error would wipe
 * every field. Handling submit ourselves leaves the inputs alone.
 */
export function submitForm(fn: (fd: FormData) => void) {
  return (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    fn(new FormData(e.currentTarget));
  };
}
