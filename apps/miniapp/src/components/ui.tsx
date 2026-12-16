import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { getCurrencySymbol, useAppCurrency } from "../currency";
import { formatDate, isoDateOnly, todayInput } from "../dates";

export { formatMoney, getCurrencySymbol } from "../currency";
export { formatDate, isoDateOnly, todayInput };

const MODAL_CLOSE_MS = 300;

export type ModalHandle = { dismiss: () => void };

export type ModalProps = {
  open: boolean;
  title: string;
  /** Optional control rendered to the right of the title (e.g. refresh). */
  headerAction?: React.ReactNode;
  /** Called after the slide-down exit animation finishes. */
  onClose: () => void;
  backLabel?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  /**
   * "side": on desktop the sheet docks to the right edge and leaves the page
   * behind it usable (list on the left, card on the right). Phones are
   * unchanged.
   */
  variant?: "sheet" | "side";
};

export const Modal = forwardRef<ModalHandle, ModalProps>(function Modal(props, ref) {
  const { t } = useTranslation();
  const [render, setRender] = useState(props.open);
  const [active, setActive] = useState(false);
  const exitingRef = useRef(false);

  const dismiss = useCallback(() => {
    if (!render || exitingRef.current) return;
    exitingRef.current = true;
    setActive(false);
  }, [render]);

  useImperativeHandle(ref, () => ({ dismiss }), [dismiss]);

  useEffect(() => {
    if (props.open) {
      exitingRef.current = false;
      setRender(true);
      const frame = requestAnimationFrame(() => {
        requestAnimationFrame(() => setActive(true));
      });
      return () => cancelAnimationFrame(frame);
    }
    if (render) dismiss();
  }, [props.open, render, dismiss]);

  useEffect(() => {
    if (!active && render && exitingRef.current) {
      const timer = window.setTimeout(() => {
        exitingRef.current = false;
        setRender(false);
        props.onClose();
      }, MODAL_CLOSE_MS);
      return () => clearTimeout(timer);
    }
  }, [active, render, props.onClose]);

  if (!render) return null;

  return createPortal(
    <div
      className={`crm-modal-overlay taxi-crm-theme${props.variant === "side" ? " crm-modal-overlay--side" : ""}${active ? " crm-modal-overlay--active" : ""}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) dismiss();
      }}
      aria-hidden={!active}
    >
      <div className="crm-modal-sheet" role="dialog" aria-modal="true">
        <div className="crm-modal-head">
          {props.backLabel ? (
            <button type="button" className="crm-modal-back" onClick={dismiss}>
              <span className="crm-modal-back__chevron" aria-hidden>
                ‹
              </span>
              {props.backLabel}
            </button>
          ) : null}
          <div className="crm-modal-head__row">
            <h3 className="crm-modal-head__title">{props.title}</h3>
            {props.headerAction ?? null}
            <button
              type="button"
              className="crm-modal-close"
              onClick={dismiss}
              aria-label={t("common.close")}
              data-stop-press="true"
            >
              ×
            </button>
          </div>
        </div>
        <div className="crm-modal-body">{props.children}</div>
        {props.footer ? <div className="crm-modal-footer">{props.footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
});

export function Field(props: {
  label: string;
  children: React.ReactNode;
  invalid?: boolean;
  errorMessage?: string;
  // Optional helper text shown below the label and above the input.
  // Used for fields where the meaning isn't obvious from the label
  // alone — e.g. the new inline discount on the payment form, where
  // we want to clarify "what should I put here?".
  hint?: string;
}) {
  // A wrapping <label> steals taps on iOS/Android WebViews: choosing a
  // dropdown option (driver, car) is treated as a label click and the
  // search input is re-focused instead of the value being committed.
  return (
    <div className={`form-stack${props.invalid ? " crm-field--error" : ""}`}>
      <span className="crm-field-label">{props.label}</span>
      {props.hint ? <span className="crm-field-hint">{props.hint}</span> : null}
      {props.children}
      {props.invalid && props.errorMessage ? (
        <span className="crm-field-error">{props.errorMessage}</span>
      ) : null}
    </div>
  );
}

/** Titled block that groups related form fields (e.g. "Amount", "Details"). */
export function FormGroup(props: { title: string; children: React.ReactNode }) {
  return (
    <section className="crm-form-group">
      <h3 className="crm-form-group__title">{props.title}</h3>
      <div className="crm-form-group__body">{props.children}</div>
    </section>
  );
}

/** Single-choice pill buttons — a one-tap replacement for a short <select>. */
export function ChoiceChips<T extends string>(props: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  invalid?: boolean;
  ariaLabel?: string;
}) {
  return (
    <div
      className={`crm-choice-chips${props.invalid ? " crm-choice-chips--error" : ""}`}
      role="radiogroup"
      aria-label={props.ariaLabel}
    >
      {props.options.map((o) => {
        const on = o.value === props.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            className={`crm-choice-chip${on ? " crm-choice-chip--on" : ""}`}
            onClick={() => props.onChange(o.value)}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function inputClass(invalid?: boolean): string {
  return invalid ? "crm-input crm-input--error" : "crm-input";
}

export function TextInput(props: {
  value: string;
  onChange: (v: string) => void;
  type?: string;
  placeholder?: string;
  invalid?: boolean;
  list?: string;
}) {
  return (
    <input
      className={inputClass(props.invalid)}
      type={props.type ?? "text"}
      value={props.value}
      placeholder={props.placeholder}
      list={props.list}
      onChange={(e) => props.onChange(e.target.value)}
    />
  );
}

export function TextArea(props: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  invalid?: boolean;
  /** Max characters. Shows a live counter when set. */
  maxLength?: number;
  /** Visible rows. Defaults to a comfortable multi-line height. */
  rows?: number;
  /** Auto-grow the textarea up to this many rows as the user types. */
  maxRows?: number;
  /** Disable browser resize handle / spellcheck etc. */
  autoCorrect?: "on" | "off";
}) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const minRows = props.rows ?? 4;

  // Auto-grow up to maxRows so the field never traps text behind a
  // scrollbar on small screens, but caps so very long notes don't push
  // the rest of the form off-screen.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const max = props.maxRows ?? 12;
    el.style.height = "auto";
    const lineHeight = 20;
    const padding = 22;
    const next = Math.min(el.scrollHeight, lineHeight * max + padding);
    el.style.height = `${Math.max(next, lineHeight * minRows + padding)}px`;
  }, [props.value, props.maxRows, minRows]);

  const remaining =
    props.maxLength != null ? props.maxLength - props.value.length : null;
  const tooLong = remaining != null && remaining < 0;

  return (
    <div className={`crm-textarea${tooLong ? " crm-textarea--error" : ""}`}>
      <textarea
        ref={ref}
        className={`crm-input${props.invalid ? " crm-input--error" : ""} crm-textarea__field`}
        value={props.value}
        placeholder={props.placeholder}
        rows={minRows}
        maxLength={props.maxLength}
        autoCorrect={props.autoCorrect ?? "off"}
        spellCheck={false}
        onChange={(e) => props.onChange(e.target.value)}
      />
      {remaining != null ? (
        <div className={`crm-textarea__counter${tooLong ? " crm-textarea__counter--error" : ""}`}>
          {remaining}/{props.maxLength}
        </div>
      ) : null}
    </div>
  );
}

export function NumberInput(props: {
  value: number | "";
  onChange: (v: number | "") => void;
  placeholder?: string;
  invalid?: boolean;
}) {
  return (
    <input
      className={inputClass(props.invalid)}
      type="number"
      inputMode="decimal"
      value={props.value}
      placeholder={props.placeholder}
      onChange={(e) => props.onChange(e.target.value === "" ? "" : Number(e.target.value))}
    />
  );
}

export function DateInput(props: {
  value: string;
  onChange: (v: string) => void;
  /** Example date shown when empty (avoids clashing with the browser date mask). */
  example?: string;
  /** @deprecated Use `example` */
  placeholder?: string;
  invalid?: boolean;
  /** Show a clear button when a date is set. */
  clearable?: boolean;
  /** Minimum selectable date (YYYY-MM-DD). Earlier dates are blocked. */
  min?: string;
  /** Maximum selectable date (YYYY-MM-DD). Later dates are blocked. */
  max?: string;
}) {
  const { t } = useTranslation();
  const [focused, setFocused] = useState(false);
  const example = props.example ?? props.placeholder;
  const empty = !props.value;
  const showExample = empty && Boolean(example) && !focused;
  const showClear = Boolean(props.clearable && props.value);
  const dateClass = `${inputClass(props.invalid)} crm-input-date${empty ? " crm-input-date--empty" : ""}`;

  return (
    <div className={`crm-date-field${showClear ? " crm-date-field--clearable" : ""}`}>
      <input
        className={`${dateClass} crm-date-field__input`}
        type="date"
        value={props.value}
        min={props.min}
        max={props.max}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(e) => props.onChange(e.target.value)}
      />
      {showExample ? <span className="crm-date-field__example">{example}</span> : null}
      {showClear ? (
        <button
          type="button"
          className="crm-date-field__clear"
          aria-label={t("common.clear")}
          data-stop-press="true"
          // On iOS Safari, tapping inside a <input type="date"> opens the
          // native picker. We have to cancel the gesture at every stage:
          // touchstart, pointerdown and mousedown. preventDefault on each
          // of these is what stops the picker from opening; the click
          // handler then commits the empty value.
          onTouchStart={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            props.onChange("");
          }}
        >
          ×
        </button>
      ) : null}
    </div>
  );
}

export function PasswordInput(props: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  invalid?: boolean;
}) {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);

  return (
    <div className="crm-password-field">
      <input
        className={inputClass(props.invalid)}
        type={visible ? "text" : "password"}
        value={props.value}
        placeholder={props.placeholder}
        autoComplete="off"
        onChange={(e) => props.onChange(e.target.value)}
      />
      <button
        type="button"
        className="crm-password-field__toggle"
        aria-label={visible ? t("common.hide") : t("common.show")}
        onClick={() => setVisible((v) => !v)}
      >
        {visible ? t("common.hide") : t("common.show")}
      </button>
    </div>
  );
}

export function SelectInput<T extends string>(props: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  invalid?: boolean;
}) {
  return (
    <select
      className={inputClass(props.invalid)}
      value={props.value}
      onChange={(e) => props.onChange(e.target.value as T)}
    >
      {props.options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function SearchableSelect<T extends string>(props: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; hint?: string }[];
  placeholder?: string;
  searchPlaceholder?: string;
  invalid?: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [listBox, setListBox] = useState<{ top: number; left: number; width: number; maxHeight: number } | null>(
    null,
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // Guards the option click from being eaten by the document-close handler
  // or by an input blur on iOS Safari. The synthetic mousedown that iOS
  // dispatches ~300ms after a tap must not collapse the just-set selection.
  const justPickedRef = useRef(0);

  const selected = props.options.find((o) => o.value === props.value);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return props.options;
    return props.options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) || (o.hint ? o.hint.toLowerCase().includes(q) : false),
    );
  }, [props.options, query]);

  useEffect(() => {
    if (!open) {
      setListBox(null);
      return;
    }
    function sync() {
      const el = inputRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const gap = 8;
      const spaceBelow = window.innerHeight - r.bottom - gap;
      const spaceAbove = r.top - gap;
      const openDown = spaceBelow >= 140 || spaceBelow >= spaceAbove;
      const maxHeight = Math.max(120, Math.min(220, openDown ? spaceBelow : spaceAbove));
      setListBox({
        top: openDown ? r.bottom : Math.max(gap, r.top - maxHeight),
        left: r.left,
        width: r.width,
        maxHeight,
      });
    }
    sync();
    window.addEventListener("resize", sync);
    document.addEventListener("scroll", sync, true);
    return () => {
      window.removeEventListener("resize", sync);
      document.removeEventListener("scroll", sync, true);
    };
  }, [open, filtered.length]);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent | TouchEvent) {
      if (Date.now() - justPickedRef.current < 800) return;
      const node = e.target as Node | null;
      const el = node instanceof Element ? node : node?.parentElement;
      if (rootRef.current?.contains(node)) return;
      if (el?.closest(".crm-searchable-select__popup")) return;
      setOpen(false);
      setQuery("");
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("touchstart", onDoc, { passive: true });
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("touchstart", onDoc);
    };
  }, [open]);

  function pick(value: T) {
    justPickedRef.current = Date.now();
    props.onChange(value);
    setOpen(false);
    setQuery("");
    // Important: do NOT blur the input on iOS Safari. When the input
    // blurs after a selection, iOS auto-advances focus to the next
    // focusable element (the next input in the form), which on phones
    // re-opens the keyboard for that next field and shifts the modal
    // away from the field the user just interacted with. Keeping
    // focus on the (now read-only, label-displaying) input means the
    // keyboard stays put, the user sees their selection, and they can
    // tap the next field themselves when they're ready to move on.
    // They can dismiss the keyboard by tapping outside the input.
  }

  function optionPointerDown(e: React.PointerEvent, value: T) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    pick(value);
  }

  const displayValue = open ? query : (selected?.label ?? "");
  const searchPh = props.searchPlaceholder ?? t("common.searchToFilter");
  const popupStyle = listBox
    ? {
        top: listBox.top,
        left: listBox.left,
        width: listBox.width,
        maxHeight: listBox.maxHeight,
      }
    : undefined;

  const popup =
    open && listBox
      ? createPortal(
          filtered.length > 0 ? (
            <ul
              className="crm-searchable-select__list crm-searchable-select__popup"
              role="listbox"
              style={popupStyle}
            >
              {filtered.map((o) => (
                <li key={o.value || "__none"}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={o.value === props.value}
                    data-stop-press="true"
                    className={`crm-searchable-select__option${o.value === props.value ? " crm-searchable-select__option--active" : ""}`}
                    onPointerDown={(e) => optionPointerDown(e, o.value)}
                    onTouchStart={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      pick(o.value);
                    }}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      pick(o.value);
                    }}
                  >
                    <span className="crm-searchable-select__label">{o.label}</span>
                    {o.hint ? <span className="crm-searchable-select__hint">{o.hint}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="crm-searchable-select__empty crm-searchable-select__popup" style={popupStyle}>
              {t("common.empty")}
            </div>
          ),
          document.body,
        )
      : null;

  return (
    <div className={`crm-searchable-select${open ? " crm-searchable-select--open" : ""}`} ref={rootRef}>
      <input
        ref={inputRef}
        className={inputClass(props.invalid)}
        value={displayValue}
        placeholder={open ? searchPh : (props.placeholder ?? searchPh)}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="done"
        onFocus={() => {
          setOpen(true);
          setQuery("");
        }}
        onChange={(e) => {
          setOpen(true);
          setQuery(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setOpen(false);
            setQuery("");
            inputRef.current?.blur();
          }
          if (e.key === "Enter") {
            e.preventDefault();
            const first = filtered[0];
            if (first) pick(first.value);
          }
        }}
      />
      {popup}
    </div>
  );
}

/** Copies `value` on double-tap (touch) or double-click (desktop). */
export function CopyOnDoubleTap(props: {
  value: string;
  className?: string;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const lastTapRef = useRef(0);
  const [copied, setCopied] = useState(false);

  async function copy() {
    const text = props.value.trim();
    if (!text || text === "—") return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {
      /* clipboard may be unavailable in some WebViews */
    }
  }

  function onTap() {
    const now = Date.now();
    if (now - lastTapRef.current < 400) void copy();
    lastTapRef.current = now;
  }

  return (
    <span
      className={["crm-copyable", copied ? "crm-copyable--copied" : "", props.className]
        .filter(Boolean)
        .join(" ")}
      onDoubleClick={() => void copy()}
      onClick={onTap}
      title={copied ? t("common.copied") : t("common.doubleTapToCopy")}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter") void copy();
      }}
    >
      {props.children ?? props.value}
    </span>
  );
}

export function FormActions(props: { onCancel: () => void; onSave: () => void; saving?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className="crm-form-actions">
      <button type="button" className="crm-btn-outline" onClick={props.onCancel} disabled={props.saving}>
        {t("common.cancel")}
      </button>
      <button type="button" className="crm-btn-primary" onClick={props.onSave} disabled={props.saving}>
        {props.saving ? <span className="crm-spinner crm-form-actions__spinner" aria-hidden /> : null}
        <span>{t("common.save")}</span>
      </button>
    </div>
  );
}

export function MoneyNumberInput(props: {
  value: number | "";
  onChange: (v: number | "") => void;
  placeholder?: string;
  invalid?: boolean;
}) {
  useAppCurrency();
  const symbol = getCurrencySymbol();

  return (
    <div className="crm-money-input">
      <NumberInput {...props} />
      <span className="crm-money-input__symbol" aria-hidden>
        {symbol}
      </span>
    </div>
  );
}
