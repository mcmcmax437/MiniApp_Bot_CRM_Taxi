import { useRef, useState, type ReactNode, type MouseEvent, type PointerEvent } from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "./crm";
import { confirmAction } from "../telegram";

const DEFAULT_ACTION_WIDTH = 80;

export function SwipeToDelete(props: {
  children: ReactNode;
  onPress?: () => void;
  onEdit?: () => void;
  onDelete: () => void;
  readOnly?: boolean;
  className?: string;
  actionWidth?: number;
  iconSize?: number;
}) {
  if (props.readOnly) {
    return (
      <div
        className={["crm-swipe-row", props.className].filter(Boolean).join(" ")}
        role={props.onPress ? "button" : undefined}
        tabIndex={props.onPress ? 0 : undefined}
        onClick={(e) => {
          if ((e.target as HTMLElement | null)?.closest("[data-stop-press]")) return;
          props.onPress?.();
        }}
        onKeyDown={(e) => {
          if (props.onPress && (e.key === "Enter" || e.key === " ")) {
            if ((e.target as HTMLElement | null)?.closest("[data-stop-press]")) return;
            e.preventDefault();
            props.onPress?.();
          }
        }}
      >
        {props.children}
      </div>
    );
  }

  const actionWidth = props.actionWidth ?? DEFAULT_ACTION_WIDTH;
  const { t } = useTranslation();
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const startX = useRef(0);
  const startOffset = useRef(0);
  const offsetRef = useRef(0);
  const moved = useRef(false);

  function applyOffset(value: number) {
    const next = Math.max(-actionWidth, Math.min(0, value));
    offsetRef.current = next;
    setOffset(next);
  }

  function snap(openRow: boolean) {
    setOpen(openRow);
    applyOffset(openRow ? -actionWidth : 0);
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    const target = e.target as HTMLElement | null;
    if (target?.closest(".crm-swipe-action-btn")) return;
    if (target?.closest("[data-stop-press]")) {
      return;
    }
    startX.current = e.clientX;
    startOffset.current = offsetRef.current;
    moved.current = false;
    setDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    if (!dragging) return;
    const dx = e.clientX - startX.current;
    if (Math.abs(dx) > 8) moved.current = true;
    applyOffset(startOffset.current + dx);
  }

  function finishDrag(e: PointerEvent<HTMLDivElement>) {
    if (!dragging) return;
    setDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* pointer may already be released */
    }
    snap(offsetRef.current < -actionWidth / 2);
  }

  function onContentClick(e: MouseEvent<HTMLDivElement>) {
    if (moved.current) {
      moved.current = false;
      return;
    }
    if ((e.target as HTMLElement | null)?.closest("[data-stop-press]")) {
      return;
    }
    if (open) {
      snap(false);
      return;
    }
    props.onPress?.();
  }

  async function handleDelete(e: PointerEvent<HTMLButtonElement>) {
    e.stopPropagation();
    e.preventDefault();
    const ok = await confirmAction(t("common.confirmDelete"), t("common.delete"), t("common.cancel"));
    if (ok) {
      props.onDelete();
      snap(false);
    }
  }

  function handleEdit(e: PointerEvent<HTMLButtonElement>) {
    e.stopPropagation();
    e.preventDefault();
    snap(false);
    props.onEdit?.();
  }

  const actionsVisible = open || offset < -12;
  const actionsOpacity = open ? 1 : Math.min(1, Math.abs(offset) / 40);
  const rootClass = ["crm-swipe-row", props.className].filter(Boolean).join(" ");

  return (
    <div className={rootClass}>
      <div
        className={`crm-swipe-row__actions${actionsVisible ? " crm-swipe-row__actions--visible" : ""}`}
        aria-hidden={!actionsVisible}
        style={{ opacity: actionsOpacity }}
      >
        <button
          type="button"
          className="crm-swipe-action-btn crm-swipe-action-btn--delete"
          onPointerUp={handleDelete}
          aria-label={t("common.delete")}
        >
          <Icon name="delete-02" size={props.iconSize ?? 22} color="currentColor" />
        </button>
        {props.onEdit ? (
          <button
            type="button"
            className="crm-swipe-action-btn crm-swipe-action-btn--edit"
            onPointerUp={handleEdit}
            aria-label={t("common.edit")}
          >
            <Icon name="pencil" size={props.iconSize ?? 22} color="currentColor" />
          </button>
        ) : null}
      </div>
      <div
        role={props.onPress ? "button" : undefined}
        tabIndex={props.onPress ? 0 : undefined}
        className={`crm-swipe-row__content${dragging ? " crm-swipe-row__content--dragging" : ""}${open ? " crm-swipe-row__content--open" : ""}${offset < -4 ? " crm-swipe-row__content--shifted" : ""}`}
        style={{ transform: `translateX(${offset}px)` }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onClick={onContentClick}
        onKeyDown={(e) => {
          if (props.onPress && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            if ((e.target as HTMLElement | null)?.closest("[data-stop-press]")) return;
            onContentClick(e as unknown as MouseEvent<HTMLDivElement>);
          }
        }}
      >
        {props.children}
      </div>
    </div>
  );
}
