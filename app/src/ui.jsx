import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BAR_INSET, knobBox } from './knob.js';

// Scroll area: native bar hidden, thin overlay knob (shows on scroll or hover, fades after 1.2 s),
// 20 px fade at every edge that has more content (mask, so it follows any background).
export function Scroll({ className = '', axis = 'y', children, ...rest }) {
  const ref = useRef(null);
  const knob = useRef(null);
  const [state, setState] = useState({ show: false, start: false, end: false, size: 0, pos: 0 });
  const timer = useRef(0);
  const x = axis === 'x';

  const measure = (show) => {
    const el = ref.current;
    if (!el) return;
    const view = x ? el.clientWidth : el.clientHeight;
    const full = x ? el.scrollWidth : el.scrollHeight;
    const at = x ? el.scrollLeft : el.scrollTop;
    const over = full > view + 1;
    const { size, pos } = knobBox(view, full, at);
    setState((s) => ({ show: show ?? s.show, start: over && at > 1, end: over && at < full - view - 1, size, pos }));
  };
  const flash = () => {
    measure(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState((s) => ({ ...s, show: false })), 1200);
  };

  useLayoutEffect(() => {
    measure();
    const ro = new ResizeObserver(() => measure());
    ro.observe(ref.current);
    for (const c of ref.current.children) ro.observe(c);
    return () => ro.disconnect();
  }, [children]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const drag = (e) => {
    e.preventDefault();
    const el = ref.current;
    const start = x ? e.clientX : e.clientY;
    const from = x ? el.scrollLeft : el.scrollTop;
    const view = x ? el.clientWidth : el.clientHeight;
    const full = x ? el.scrollWidth : el.scrollHeight;
    const k = (full - view) / (view - BAR_INSET - state.size);
    knob.current.dataset.drag = '1';
    const move = (ev) => { const d = ((x ? ev.clientX : ev.clientY) - start) * k; if (x) el.scrollLeft = from + d; else el.scrollTop = from + d; };
    const up = () => { delete knob.current.dataset.drag; removeEventListener('pointermove', move); removeEventListener('pointerup', up); flash(); };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  };

  return (
    <div className={`scroll-wrap ${x ? 'x' : 'y'} ${className}`}>
      <div ref={ref} className="scroll" data-start={state.start || undefined} data-end={state.end || undefined} onScroll={flash} {...rest}>
        {children}
      </div>
      {state.size > 0 && (
        <div className="bar" onPointerEnter={flash}>
          <div ref={knob} className="knob" data-show={state.show || undefined} onPointerDown={drag}
            style={x ? { width: state.size, transform: `translateX(${state.pos}px)` } : { height: state.size, transform: `translateY(${state.pos}px)` }} />
        </div>
      )}
    </div>
  );
}

export const Section = ({ title, note, children, tone }) => (
  <section className="section" data-tone={tone}>
    <header className="sec-head"><h2>{title}</h2>{note && <span className="sec-note">{note}</span>}</header>
    {children}
  </section>
);

export const Dot =({ color, hollow }) => <span className="dot" style={hollow ? { boxShadow: `inset 0 0 0 1.5px ${color}` } : { background: color }} />;

export function Check({ on, onChange, label }) {
  return (
    <button type="button" role="checkbox" aria-checked={on} aria-label={label} className="check" data-on={on || undefined} onClick={() => onChange(!on)}>
      <svg viewBox="0 0 16 16" aria-hidden><path d="M4 8.4l2.6 2.6L12 5.4" /></svg>
    </button>
  );
}

export function Star({ on, onChange, disabled }) {
  return (
    <button type="button" className="star" data-on={on || undefined} disabled={disabled} aria-pressed={on} aria-label={on ? 'Focus channel' : 'Make focus channel'} title={disabled ? 'Tick the channel first' : on ? 'Focus: gets its own post' : 'Make it a focus channel'} onClick={() => onChange(!on)}>
      <svg viewBox="0 0 16 16" aria-hidden><path d="M8 1.8l1.85 3.86 4.2.55-3.08 2.92.78 4.17L8 11.27l-3.75 2.03.78-4.17L1.95 6.2l4.2-.55z" /></svg>
    </button>
  );
}

// Small pop-up menu. Rows with a dot: the picked row's dot turns into the check mark.
// With `button` the trigger is that content in `buttonClass` (such as the tab strip's "…" segment), and no row is
// checked unless `value` is one of the options. An option's `note` (a count) sits at the right of its row.
export function Menu({ value, options, onChange, label, button, buttonClass, on, disabled }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    addEventListener('pointerdown', close);
    addEventListener('keydown', esc);
    return () => { removeEventListener('pointerdown', close); removeEventListener('keydown', esc); };
  }, [open]);
  const cur = options.find((o) => o.id === value) || (button ? {} : options[0]);
  return (
    <div className="menu" ref={ref}>
      <button type="button" className={button ? buttonClass : 'menu-btn'} data-on={on || undefined} aria-label={label} aria-haspopup="menu" aria-expanded={open} disabled={disabled} onClick={() => setOpen(!open)}>
        {button || (
          <>
            {cur.color && <Dot color={cur.color} hollow={cur.hollow} />}
            <span className="menu-label">{cur.label}</span>
            <svg className="chev" viewBox="0 0 10 16" aria-hidden><path d="M2.5 6L5 3.5 7.5 6M2.5 10L5 12.5 7.5 10" /></svg>
          </>
        )}
      </button>
      {open && (
        <div className="menu-pop" role="menu">
          {options.map((o) => (
            <button type="button" role="menuitemradio" aria-checked={o.id === cur.id} key={o.id} className="menu-row" data-desc={o.desc ? true : undefined} disabled={o.disabled} onClick={() => { onChange(o.id); setOpen(false); }}>
              <span className="menu-icon">
                {o.id === cur.id ? <svg viewBox="0 0 16 16" className="tick" aria-hidden><path d="M3.5 8.5l3 3 6-6.5" /></svg> : o.color ? <Dot color={o.color} hollow={o.hollow} /> : null}
              </span>
              {o.desc ? <span className="menu-text">{o.label}<span className="menu-desc">{o.desc}</span></span> : o.label}
              {o.note != null && <span className="menu-note">{o.note}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// Text field that saves on blur or Enter, so typing never writes the file per key.
export function Field({ value, onSave, multiline, ...rest }) {
  const [v, setV] = useState(value ?? '');
  useEffect(() => setV(value ?? ''), [value]);
  const commit = () => { if ((value ?? '') !== v) onSave(v); };
  const Tag = multiline ? 'textarea' : 'input';
  return <Tag className="field" value={v} onChange={(e) => setV(e.target.value)} onBlur={commit}
    onKeyDown={(e) => { if (!multiline && e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setV(value ?? ''); setTimeout(() => e.target.blur()); } }} {...rest} />;
}

export const kb = (n) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.round(n / 1e3)} KB`);
