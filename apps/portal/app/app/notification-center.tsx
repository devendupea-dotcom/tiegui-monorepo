"use client";

import { useId, useRef, useState, type MouseEvent } from "react";
import { useLocale } from "next-intl";
import { trapDialogFocus } from "@/lib/dialog-focus";
import { useNotifications, type NotificationItem } from "./use-notifications";
import "./notification-center.css";

const symbols = {
  bell: "M18.5 10a6.5 6.5 0 0 0-13 0c0 5-2.5 5.3-2.5 7h18c0-1.7-2.5-2-2.5-7ZM10 20a2.5 2.5 0 0 0 4 0M12 2v1.5",
  lead: "M14 20a6 6 0 0 0-12 0M12 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm3 3h7m-3.5-3.5v7",
  message: "M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6 4V6a2 2 0 0 1 2-2ZM7 9h10M7 13h6",
  booking: "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 3v4m10-4v4M3 10h18m-13 5 2.5 2.5L16 13",
  read: "m5 12 4.5 4.5L19 7",
  close: "M6 6l12 12M6 18 18 6",
};

function Icon({ name }: { name: keyof typeof symbols }) {
  return (
    <svg width="21" height="21" viewBox="0 0 24 24" stroke="currentColor" fill="none" aria-hidden="true"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={symbols[name]} /></svg>
  );
}

export default function NotificationCenter({ viewerId, initialCount }: { viewerId: string; initialCount: number | null }) {
  const id = useId();
  const locale = useLocale();
  const es = locale.startsWith("es");
  const [open, setOpen] = useState(false);
  const bell = useRef<HTMLButtonElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDialogElement>(null);
  const feed = useNotifications(viewerId, initialCount);
  const { count, history, error, loadingMore, saving } = feed;
  const title = es ? "Notificaciones" : "Notifications";
  const unread = es ? count + " sin leer" : count + " unread";
  const names = es
    ? { lead: "Nuevo lead", message: "Nuevo mensaje", booking: "Cambio en la agenda" }
    : { lead: "New lead", message: "New message", booking: "Schedule update" };
  const newest = history?.items[0]?.id;
  const formatter = open ? new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }) : null;

  function show() {
    if (!panel.current || panel.current.open) return;
    panel.current.showModal();
    close.current?.focus({ preventScroll: true });
    setOpen(true);
    feed.setOpen(true);
  }

  async function follow(event: MouseEvent<HTMLAnchorElement>, item: NotificationItem) {
    if (item.readAt || event.defaultPrevented || event.button !== 0 ||
        event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    // Give the read receipt time to reach other tabs. Navigation still works
    // if the acknowledgement is slow or the service temporarily fails.
    const target = event.currentTarget.href;
    await Promise.race([
      feed.markRead({ id: item.id }, true),
      new Promise(resolve => window.setTimeout(resolve, 1500)),
    ]);
    if (panel.current?.open) window.location.assign(target);
  }

  return (
    <>
      <button type="button" className="notice-bell" data-glass="" data-notification-bell=""
        data-unread-count={count ?? undefined} ref={bell}
        aria-haspopup="dialog" aria-controls={id} aria-expanded={open}
        aria-label={count ? title + ", " + unread : title} title={title} onClick={show}>
        <Icon name="bell" />
        {!!count && <span aria-hidden="true" className="notice-badge">{count > 99 ? "99+" : count}</span>}
      </button>
      <dialog id={id} className="notice-panel" data-notification-center="" ref={panel}
        aria-labelledby={id + "-title"} onKeyDown={trapDialogFocus}
        onClose={() => {
          setOpen(false);
          feed.setOpen(false);
          bell.current?.focus({ preventScroll: true });
        }}
        onClick={event => {
          if (event.target !== event.currentTarget) return;
          const { left, top, right, bottom } = event.currentTarget.getBoundingClientRect();
          if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) {
            event.currentTarget.close();
          }
        }}>
        <div className="notice-head">
          <h2 id={id + "-title"}>{title}</h2>
          <button type="button" data-glass="" data-notification-close="" className="notice-icon-button"
            ref={close} aria-label={es ? "Cerrar" : "Close"} onClick={() => panel.current?.close()}>
            <Icon name="close" />
          </button>
        </div>
        {open && <>
          {newest && <div className="notice-summary">
            <span role="status">{count ? unread : es ? "Todo leído" : "All caught up"}</span>
            {!!count && <button type="button" data-notification-read-all="" disabled={saving || loadingMore}
              onClick={() => {
                close.current?.focus({ preventScroll: true });
                void feed.markRead({ all: true, through: newest });
              }}>
              {es ? "Marcar todo como leído" : "Mark all as read"}
            </button>}
          </div>}
          <div className="notice-history" aria-busy={!history && !error || loadingMore}>
            {error && <div className="notice-state" role="alert">
              {error === "read"
                ? (es ? "No se pudo guardar el cambio." : "Couldn’t update read status.")
                : (es ? "No se pudieron cargar las notificaciones." : "Couldn’t load notifications.")}
              {error !== "read" && <button type="button" data-notification-retry="" data-glass=""
                onClick={() => void feed.refresh(error === "more" ? history?.nextCursor ?? undefined : undefined)}>
                {es ? "Reintentar" : "Try again"}
              </button>}
            </div>}
            {!error && !history && <p role="status" className="notice-state">{es ? "Cargando…" : "Loading…"}</p>}
            {!error && history?.items.length === 0 && <div role="status" data-notification-empty="" className="notice-state">
              <span className="notice-symbol"><Icon name="bell" /></span>
              <strong>{es ? "Sin notificaciones por ahora" : "No notifications yet"}</strong>
              <span>{es ? "Aquí verás nuevos leads, mensajes y cambios en la agenda." :
                "New leads, messages and schedule changes will appear here."}</span>
            </div>}
            {!!history?.items.length && <ul>
              {history.items.map(item => {
                const action = es ? "Marcar como leída" : "Mark as read";
                const date = formatter?.format(new Date(item.createdAt));
                return (
                  <li key={item.id} data-notification-item="" data-unread={!item.readAt} data-kind={item.kind}>
                    <a data-notification-open="" href={item.href} onClick={event => void follow(event, item)}>
                      <span className="notice-symbol"><Icon name={item.kind} /></span>
                      <span className="notice-copy">
                        <strong>{names[item.kind]}</strong>
                        <span>{item.orgName}</span>
                        <time dateTime={item.createdAt}>{date}</time>
                      </span>
                    </a>
                    {!item.readAt && <button type="button" className="notice-icon-button" data-notification-read=""
                      title={action} aria-label={[action, names[item.kind], item.orgName, date].join(", ")}
                      disabled={saving || loadingMore} onClick={event => {
                        event.currentTarget.parentElement?.querySelector("a")?.focus({ preventScroll: true });
                        void feed.markRead({ id: item.id });
                      }}>
                      <Icon name="read" />
                    </button>}
                  </li>
                );
              })}
            </ul>}
            {history?.nextCursor && error !== "more" && <button type="button" className="notice-more"
              data-notification-more="" data-glass="" disabled={loadingMore || saving}
              onClick={() => void feed.refresh(history.nextCursor ?? undefined)}>
              {loadingMore ? (es ? "Cargando…" : "Loading…") : (es ? "Ver más" : "Load more")}
            </button>}
          </div>
        </>}
      </dialog>
    </>
  );
}
