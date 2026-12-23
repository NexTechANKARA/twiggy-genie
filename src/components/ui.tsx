import type { ComponentProps, ReactNode } from "react";

const control =
  "w-full rounded-md border border-line bg-white px-3 py-2.5 text-base aria-invalid:border-chilli aria-invalid:bg-chilli-tint";

export function Button({ look = "main", ...props }: ComponentProps<"button"> & { look?: "main" | "quiet" }) {
  const colors =
    look === "main" ? "bg-leaf text-white hover:bg-leaf-dark" : "border border-leaf text-leaf hover:bg-leaf-tint";
  return (
    <button
      {...props}
      className={`rounded-md px-5 py-2.5 text-base font-semibold disabled:cursor-wait disabled:opacity-60 ${colors} ${props.className ?? ""}`}
    />
  );
}

/** A label, its input, and its hint or error, wired together for screen readers. */
export function Field({
  label,
  name,
  hint,
  error,
  children,
  ...input
}: { label: string; name: string; hint?: string; error?: string; children?: ReactNode } & ComponentProps<"input"> &
  Pick<ComponentProps<"select">, "onChange">) {
  const shared = {
    id: name,
    name,
    "aria-invalid": Boolean(error),
    "aria-describedby": error || hint ? `${name}-note` : undefined,
    className: control,
  };
  return (
    <div>
      <label htmlFor={name} className="mb-1 block font-semibold">
        {label}
      </label>
      {children ? (
        <select {...shared} {...(input as ComponentProps<"select">)}>
          {children}
        </select>
      ) : (
        <input {...shared} {...input} />
      )}
      {(error || hint) && (
        <p id={`${name}-note`} className={`mt-1 text-sm ${error ? "text-chilli" : "text-muted"}`}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
}

export function FormError({ children }: { children?: ReactNode }) {
  return (
    <div role="alert">
      {children && <p className="rounded-md bg-chilli-tint px-3 py-2.5 text-chilli">{children}</p>}
    </div>
  );
}
