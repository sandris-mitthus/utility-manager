"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import {
  dangerButtonClassName,
  primaryButtonClassName,
  secondaryButtonClassName,
} from "@/app/components/ui/form-styles";

type ButtonVariant = "primary" | "secondary" | "danger" | "none";
type TooltipPlacement = "top" | "bottom";

type TooltipButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  tooltip: string;
  icon?: ReactNode;
  variant?: ButtonVariant;
  tooltipPlacement?: TooltipPlacement;
  fullWidth?: boolean;
  block?: boolean;
};

function variantClassName(variant: ButtonVariant): string {
  switch (variant) {
    case "primary":
      return primaryButtonClassName;
    case "secondary":
      return secondaryButtonClassName;
    case "danger":
      return dangerButtonClassName;
    default:
      return "inline-flex cursor-pointer items-center justify-center gap-2";
  }
}

function iconOnlyClassName(variant: ButtonVariant, className: string): string {
  const compact = "!px-2.5 !py-2.5";
  switch (variant) {
    case "primary":
      return `${primaryButtonClassName} ${compact} ${className}`.trim();
    case "secondary":
      return `${secondaryButtonClassName} ${compact} ${className}`.trim();
    case "danger":
      return `${dangerButtonClassName} ${compact} ${className}`.trim();
    default:
      return `inline-flex cursor-pointer items-center justify-center rounded-md p-2 text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-800 disabled:cursor-not-allowed disabled:opacity-50 ${className}`.trim();
  }
}

function hideTooltipOnActivate(
  event: MouseEvent<HTMLButtonElement>,
  setVisible: (visible: boolean) => void,
  onClick?: ButtonHTMLAttributes<HTMLButtonElement>["onClick"],
) {
  setVisible(false);
  event.currentTarget.blur();
  onClick?.(event);
}

function tooltipPosition(
  anchor: DOMRect,
  tooltip: DOMRect,
  placement: TooltipPlacement,
): { top: number; left: number } {
  const gap = 8;
  const margin = 8;
  const preferBottom = placement === "bottom";
  const spaceAbove = anchor.top - margin;
  const spaceBelow = window.innerHeight - anchor.bottom - margin;
  const fitsAbove = tooltip.height + gap <= spaceAbove;
  const fitsBelow = tooltip.height + gap <= spaceBelow;
  const showBelow = preferBottom ? fitsBelow || !fitsAbove : !fitsAbove && fitsBelow;

  let top = showBelow ? anchor.bottom + gap : anchor.top - tooltip.height - gap;
  let left = anchor.left + anchor.width / 2 - tooltip.width / 2;
  left = Math.max(margin, Math.min(left, window.innerWidth - tooltip.width - margin));
  top = Math.max(margin, Math.min(top, window.innerHeight - tooltip.height - margin));

  return { top, left };
}

function TooltipLayer({
  tooltip,
  visible,
  placement,
  anchorRef,
}: {
  tooltip: string;
  visible: boolean;
  placement: TooltipPlacement;
  anchorRef: RefObject<HTMLElement | null>;
}) {
  const tooltipRef = useRef<HTMLSpanElement | null>(null);

  const updatePosition = useCallback(() => {
    const anchor = anchorRef.current;
    const node = tooltipRef.current;
    if (!anchor || !node) {
      return;
    }

    const next = tooltipPosition(
      anchor.getBoundingClientRect(),
      node.getBoundingClientRect(),
      placement,
    );
    node.style.top = `${next.top}px`;
    node.style.left = `${next.left}px`;
    node.style.visibility = "visible";
  }, [anchorRef, placement]);

  useLayoutEffect(() => {
    if (!visible) {
      return;
    }

    updatePosition();
  }, [tooltip, updatePosition, visible]);

  useEffect(() => {
    if (!visible) {
      return;
    }

    window.addEventListener("scroll", updatePosition, true);
    window.addEventListener("resize", updatePosition);
    return () => {
      window.removeEventListener("scroll", updatePosition, true);
      window.removeEventListener("resize", updatePosition);
    };
  }, [updatePosition, visible]);

  if (!visible || typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <span
      ref={tooltipRef}
      role="tooltip"
      className="pointer-events-none fixed z-[80] max-w-[min(20rem,calc(100vw-1rem))] whitespace-normal rounded-md bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-white shadow-lg"
      style={{
        top: 0,
        left: 0,
        visibility: "hidden",
      }}
    >
      {tooltip}
    </span>,
    document.body,
  );
}

function useTooltipVisibility() {
  const [tooltipVisible, setTooltipVisible] = useState(false);
  const anchorRef = useRef<HTMLSpanElement | null>(null);

  return { tooltipVisible, setTooltipVisible, anchorRef };
}

export function TooltipButton({
  tooltip,
  icon,
  variant = "none",
  tooltipPlacement = "top",
  fullWidth = false,
  block = false,
  className = "",
  children,
  type = "button",
  onClick,
  onMouseEnter,
  onMouseLeave,
  ...props
}: TooltipButtonProps) {
  const { tooltipVisible, setTooltipVisible, anchorRef } = useTooltipVisibility();

  const classes = [
    variantClassName(variant),
    block || fullWidth ? "w-full" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <span
      ref={anchorRef}
      className={`relative ${block || fullWidth ? "flex w-full" : "inline-flex"} ${fullWidth ? "w-full" : ""}`}
    >
      <button
        type={type}
        className={classes}
        aria-label={props["aria-label"] ?? tooltip}
        onMouseEnter={(event) => {
          setTooltipVisible(true);
          onMouseEnter?.(event);
        }}
        onMouseLeave={(event) => {
          setTooltipVisible(false);
          onMouseLeave?.(event);
        }}
        onClick={(event) => hideTooltipOnActivate(event, setTooltipVisible, onClick)}
        {...props}
      >
        {icon}
        {children}
      </button>
      <TooltipLayer
        tooltip={tooltip}
        visible={tooltipVisible}
        placement={tooltipPlacement}
        anchorRef={anchorRef}
      />
    </span>
  );
}

type TooltipIconButtonProps = Omit<TooltipButtonProps, "children" | "icon"> & {
  icon: ReactNode;
  variant?: ButtonVariant;
};

export function TooltipIconButton({
  tooltip,
  icon,
  variant = "secondary",
  tooltipPlacement = "top",
  className = "",
  type = "button",
  onClick,
  onMouseEnter,
  onMouseLeave,
  ...props
}: TooltipIconButtonProps) {
  const { tooltipVisible, setTooltipVisible, anchorRef } = useTooltipVisibility();
  const isFullWidth = className.includes("w-full");

  return (
    <span ref={anchorRef} className={`relative inline-flex ${isFullWidth ? "w-full" : ""}`}>
      <button
        type={type}
        className={iconOnlyClassName(variant, `${isFullWidth ? "w-full " : ""}${className}`)}
        aria-label={props["aria-label"] ?? tooltip}
        onMouseEnter={(event) => {
          setTooltipVisible(true);
          onMouseEnter?.(event);
        }}
        onMouseLeave={(event) => {
          setTooltipVisible(false);
          onMouseLeave?.(event);
        }}
        onClick={(event) => hideTooltipOnActivate(event, setTooltipVisible, onClick)}
        {...props}
      >
        {icon}
      </button>
      <TooltipLayer
        tooltip={tooltip}
        visible={tooltipVisible}
        placement={tooltipPlacement}
        anchorRef={anchorRef}
      />
    </span>
  );
}
