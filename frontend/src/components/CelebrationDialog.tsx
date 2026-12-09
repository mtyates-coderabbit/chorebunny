"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import type { ReactNode } from "react";
import type { Options as ConfettiOptions, CreateTypes } from "canvas-confetti";

export interface ConfettiBurst {
  options: ConfettiOptions;
  delay?: number;
}

interface Props {
  titleId: string;
  opener?: HTMLButtonElement;
  onDismiss: () => void;
  children: ReactNode;
  bursts: readonly ConfettiBurst[];
}

export function CelebrationDialog({ titleId, opener, onDismiss, children, bursts }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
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

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let dismissed = false;
    let fire: CreateTypes | undefined;
    const timers: ReturnType<typeof setTimeout>[] = [];
    void import("canvas-confetti").then(({ default: confetti }) => {
      if (dismissed) return;
      const cannon = confetti.create(canvas, { resize: true });
      fire = cannon;
      for (const { options, delay } of bursts) {
        if (delay) timers.push(setTimeout(() => void cannon(options), delay));
        else void cannon(options);
      }
    });
    return () => {
      dismissed = true;
      timers.forEach((timer) => clearTimeout(timer));
      fire?.reset();
    };
  }, [bursts]);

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
      <canvas ref={canvasRef} aria-hidden="true" className="pointer-events-none absolute inset-0 z-10 h-full w-full" />
    </dialog>
  );
}
