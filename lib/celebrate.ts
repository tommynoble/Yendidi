// A tiny "celebrate!" signal. Any screen calls celebrate() at a finished milestone (an event published, a seat booked)
// and the one <ConfettiBurst /> mounted in app/_layout.tsx plays over whatever screen is showing, even after navigating.
type Listener = () => void;
const listeners = new Set<Listener>();

export function celebrate() {
    listeners.forEach(fn => fn());
}

export function onCelebrate(fn: Listener) {
    listeners.add(fn);
    return () => { listeners.delete(fn); };
}
