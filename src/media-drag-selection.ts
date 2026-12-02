interface SelectionStroke {
    source: "mouse" | "touch";
    id: number;
    start: HTMLInputElement;
    x: number;
    y: number;
    checked?: boolean;
}

const MOVE_THRESHOLD = 8;

export function bindMediaDragSelection(grid: HTMLElement, longPressMs: number, onSelectionChange: () => void): () => void {
    let stroke: SelectionStroke | null = null;
    let longPressTimer: ReturnType<typeof setTimeout> | undefined;
    let ignoreMouseClick = false;

    const findCheckbox = (target: EventTarget | null): HTMLInputElement | undefined => {
        if (!(target instanceof Element)) return;
        const input = target.closest(".weibo-img-select-item")?.querySelector<HTMLInputElement>('input[type="checkbox"]');
        if (input && grid.contains(input)) return input;
    };

    const reset = (): void => {
        clearTimeout(longPressTimer);
        stroke = null;
    };

    const activate = (current: SelectionStroke): void => {
        current.checked = !current.start.checked;
        current.start.checked = current.checked;
    };

    const movedPastThreshold = (current: SelectionStroke, x: number, y: number): boolean =>
        Math.hypot(x - current.x, y - current.y) >= MOVE_THRESHOLD;

    const selectAlongPath = (current: SelectionStroke, x: number, y: number): void => {
        const checked = current.checked;
        if (checked === undefined) return;
        const dx = x - current.x;
        const dy = y - current.y;
        // 快速滑动时，两次事件之间可能跨过多张缩略图。
        const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 12));
        let changed = false;
        for (let step = 1; step <= steps; step++) {
            const target = grid.ownerDocument.elementFromPoint(current.x + dx * step / steps, current.y + dy * step / steps);
            const input = findCheckbox(target);
            if (input && input.checked !== checked) {
                input.checked = checked;
                changed = true;
            }
        }
        current.x = x;
        current.y = y;
        if (changed) onSelectionChange();
    };

    grid.addEventListener("pointerdown", (event) => {
        if (event.pointerType !== "mouse" || event.button !== 0) return;
        ignoreMouseClick = false;
        const start = findCheckbox(event.target);
        if (!start || stroke) return;
        stroke = { source: "mouse", id: event.pointerId, start, x: event.clientX, y: event.clientY };
        // 捕获在原目标上，短按松手仍由原生复选框处理。
        (event.target as Element).setPointerCapture(event.pointerId);
    });

    grid.addEventListener("pointermove", (event) => {
        const current = stroke;
        if (current?.source !== "mouse" || current.id !== event.pointerId) return;
        if (current.checked === undefined) {
            if (!movedPastThreshold(current, event.clientX, event.clientY)) return;
            ignoreMouseClick = true;
            activate(current);
            onSelectionChange();
        }
        selectAlongPath(current, event.clientX, event.clientY);
    });

    const endMouse = (event: PointerEvent): void => {
        if (stroke?.source === "mouse" && stroke.id === event.pointerId) reset();
    };
    grid.addEventListener("pointerup", endMouse);
    grid.addEventListener("pointercancel", endMouse);
    grid.addEventListener("lostpointercapture", endMouse);
    grid.addEventListener("click", (event) => {
        if (ignoreMouseClick && event.detail > 0) {
            ignoreMouseClick = false;
            event.preventDefault();
        }
    }, true);

    grid.addEventListener("touchstart", (event) => {
        if (event.touches.length !== 1) {
            if (stroke?.source === "touch") reset();
            return;
        }
        const touch = event.changedTouches[0];
        const start = findCheckbox(touch.target);
        if (!start || stroke) return;
        ignoreMouseClick = false;
        const current: SelectionStroke = { source: "touch", id: touch.identifier, start, x: touch.clientX, y: touch.clientY };
        stroke = current;
        longPressTimer = setTimeout(() => {
            activate(current);
            onSelectionChange();
        }, longPressMs);
    }, { passive: true });

    // 保留原生滚动，只有长按成功后才取消触摸滑动的默认行为。
    grid.addEventListener("touchmove", (event) => {
        const current = stroke;
        if (current?.source !== "touch") return;
        if (event.touches.length !== 1 || !event.cancelable) {
            reset();
            return;
        }
        const touch = event.touches[0];
        if (touch.identifier !== current.id) return;
        if (current.checked === undefined) {
            if (movedPastThreshold(current, touch.clientX, touch.clientY)) reset();
            return;
        }
        event.preventDefault();
        selectAlongPath(current, touch.clientX, touch.clientY);
    }, { passive: false });

    const endTouch = (event: TouchEvent): void => {
        const current = stroke;
        if (current?.source !== "touch" || !Array.from(event.changedTouches).some((touch) => touch.identifier === current.id)) return;
        if (current.checked !== undefined && event.cancelable) event.preventDefault();
        reset();
    };
    grid.addEventListener("touchend", endTouch, { passive: false });
    grid.addEventListener("touchcancel", endTouch);
    grid.addEventListener("contextmenu", (event) => {
        if (stroke?.source === "touch") event.preventDefault();
    });
    grid.addEventListener("scroll", () => {
        if (stroke?.source === "touch" && stroke.checked === undefined) reset();
    }, { passive: true });

    return reset;
}
