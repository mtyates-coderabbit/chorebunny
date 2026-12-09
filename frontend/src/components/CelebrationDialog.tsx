"use client";

import { useLayoutEffect, useRef } from "react";
import type { ReactNode } from "react";

interface Props {
  titleId: string;
  opener?: HTMLButtonElement;
  onDismiss: () => void;
  children: ReactNode;
}

export function CelebrationDialog({ titleId, opener, onDismiss, children }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const restoreFocusTo = opener ?? document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (restoreFocusTo instanceof HTMLElement && restoreFocusTo.isConnected) {
        restoreFocusTo.focus();
      }
    };
  }, [opener]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className="fixed inset-0 m-0 h-full max-h-none w-full max-w-none border-0 bg-black/40 backdrop-blur-sm backdrop:bg-transparent open:flex items-center justify-center"
      onCancel={(event) => {
        event.preventDefault();
        onDismiss();
      }}
      onMouseDown={(event) => {
        if (event.button === 0 && event.target === event.currentTarget) onDismiss();
      }}
    >
      {children}
    </dialog>
  );
}
