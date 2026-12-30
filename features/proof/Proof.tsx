import React, { useEffect, useMemo, useRef, useState } from 'react';
import { clampSealRadius, SEAL_DEFAULT_RADIUS, type Doc, type Run } from '../../shared/model';
import { shape, type Shape } from '../../shared/fonts';
import { cylinderVisible, outlinePlacement, interpolateDoc } from './geometry';
import './proof.css';

type Props = { d: Doc; t?: number; guides?: string[]; highlight?: string };
type Lines = Shape[];
type Shaped = { en: Lines; ar: Lines; warnings: string[] };
const empty: Shaped = { en: [], ar: [], warnings: [] };
const SEAL_CENTER = 100;
const SEAL_RING_RADIUS = 99.7;
const SEAL_TEXT_SCALE = 0.34;

function shapeLines(run: Run, script: 'en' | 'ar', stacked: boolean) {
  const lines = stacked ? run.text.trim().split(/\s+/) : run.text.split(/\r?\n/);
  return Promise.all(lines.map(text => shape({ ...run, text }, script)));
}

function specimen(script: 'en' | 'ar', lines: Lines, doc: Doc, highlight?: string) {
  const run = doc[script], p = doc.p;
  const seal = doc.fx === 'seal', lower = seal && script === 'en';
  const mixed = doc.mode === 'mix' && !!doc.en.text && !!doc.ar.text && !seal;
  const stacked = doc.fx === 'vertical' && !p.view;
  const rotated = doc.fx === 'vertical' && !stacked;
  const side = mixed && (doc.layout === 'side' || rotated);
  const first = doc.layout === 'ar' || doc.layout === 'stack' ? 'ar' : 'en';
  const sign = script === first ? -1 : 1;
  const height = run.size * run.leading;
  const gap = height * (stacked ? p.lineGap : 1);
  const box = side ? 210 : rotated ? 300 : 416;
  const width = Math.max(...lines.map(line => line.width), 1) * run.width / 100;
  const fit = seal ? 1 : Math.min(1, box / width, (mixed && !side ? 140 : 310) / (gap * (lines.length - 1) + height));
  const cx = seal ? SEAL_CENTER : 240 + (side ? sign * 114 : 0);
  const cy = seal ? SEAL_CENTER : 180 + (mixed && !side ? sign * (height * .68 + gap * (lines.length - 1) / 2) * fit : 0);
  const alignment = (doc.align === 'center' ? 0 : doc.align === 'start' ? -1 : 1) * (script === 'ar' ? -1 : 1);
  const projected: Doc = seal ? { ...doc, p: { ...p, topRadius: lower ? p.bottomRadius : p.topRadius, start: lower ? 90 : -90, bend: lower ? -1 : 1 } }
    : stacked ? { ...doc, fx: 'straight' } : doc;
  const paths = lines.map((data, i) => {
    const total = data.width * run.width / 100;
    const align = alignment * Math.max(0, box / fit - total) / 2;
    const row = (i - (lines.length - 1) / 2) * gap;
    const centerX = seal ? SEAL_CENTER : 240 + (rotated ? row : align);
    const centerY = seal ? SEAL_CENTER : 180 + (rotated ? align : row) + (rotated || doc.fx === 'arc' ? 0 : run.size * 0.32 + (run.leading - 1.25) * run.size / 2);
    const place = outlinePlacement(data, run, projected, script, seal ? { centerX, centerY, scale: SEAL_TEXT_SCALE } : { centerX, centerY });
    return <g key={i}>{place.paths.map((g, j) => {
      if (doc.fx === 'cylinder' && !cylinderVisible(g.x + g.advance / 2, total, doc)) return null;
      return <React.Fragment key={j}><path d={g.d} />
        {highlight && run.text.slice(g.cluster).startsWith(highlight) && <circle className="proof-highlight" cx={centerX + g.x - total/2 + g.advance/2} cy={centerY - run.size * .62} r="4" />}
      </React.Fragment>;
    })}</g>;
  });
  const a = p.depthAngle * Math.PI / 180;
  const shade = .5 + .32 * Math.cos(a - p.light * Math.PI / 180);
  const copy = doc.fx === 'overlap' && <g className="proof-ghost" fill="#283dd5" opacity={p.opacity} transform={`translate(${p.offsetX} ${p.offsetY})`}>{paths}</g>;
  return <g className={`proof-run proof-${script}`} lang={script} direction={script === 'ar' ? 'rtl' : 'ltr'} aria-label={run.text}
    transform={seal ? undefined : `translate(${cx} ${cy}) scale(${fit}) translate(-240 -180)`}>
    <g className="proof-outline" fill={doc.ink} fillRule="evenodd">
      {doc.fx === 'extrusion' && <g fill="#283dd5" opacity={shade}>
        {Array.from({ length: Math.ceil(p.depth) }, (_, i) => <g key={i} transform={`translate(${(p.depth-i)*Math.cos(a)} ${(p.depth-i)*Math.sin(a)})`}>{paths}</g>)}
      </g>}
      {!p.layer && copy}{paths}{!!p.layer && copy}
    </g>
    <text className="proof-selectable" opacity="0" x={seal ? SEAL_CENTER : 240} y={seal ? SEAL_CENTER : 180} textAnchor="middle">{run.text}</text>
  </g>;
}

export function Proof({ d, t = 0, guides = [], highlight }: Props) {
  const [shaped, setShaped] = useState<Shaped>(empty);
  const [pending, setPending] = useState(true);
  const version = useRef(0);
  const clipId = React.useId();
  const stacked = d.fx === 'vertical' && !d.p.view;
  const resolved = useMemo(() => {
    if (d.fx !== 'motion') return d;
    const start = { ...d, p: { ...d.p, amplitude: d.p.startAmplitude ?? 0, phase: d.p.startPhase ?? 0 } };
    const easing = (['linear', 'ease', 'ease-in', 'ease-out'] as const)[d.p.easing ?? 1];
    return { ...d, p: interpolateDoc(start, d, t, easing).p };
  }, [d, t]);

  useEffect(() => {
    const id = ++version.current;
    let alive = true;
    setPending(true);
    Promise.all([shapeLines(d.en, 'en', stacked), shapeLines(d.ar, 'ar', stacked)]).then(([en, ar]) => {
      if (!alive || id !== version.current) return;
      setShaped({ en, ar, warnings: [...en,...ar].flatMap(line => line.warnings) });
      setPending(false);
    }).catch(err => {
      if (!alive || id !== version.current) return;
      setShaped({ en: [], ar: [], warnings: [err instanceof Error ? err.message : String(err)] });
      setPending(false);
    });
    return () => { alive = false; };
  }, [d.en, d.ar, stacked]);

  const enOn = resolved.mode !== 'ar' && !!resolved.en.text;
  const arOn = resolved.mode !== 'en' && !!resolved.ar.text;
  const lineY = (resolved.layout === 'stack' && enOn && arOn) ? 140 : 180;
  const ready = !pending && shaped.en.length > 0 && shaped.ar.length > 0;
  const warnings = [...shaped.warnings];
  if (resolved.fx === 'cylinder' && [...shaped.en,...shaped.ar].some(line => line.glyphs.some(g => !cylinderVisible(g.x + g.advance/2, line.width, resolved)))) warnings.push('Cylinder clips glyphs behind its silhouette.');
  const seal = resolved.fx === 'seal';
  return <section className="proof" aria-label="Typography proof" data-fx={resolved.fx}>
    <svg className="proof-svg" data-ready={ready ? 'true' : 'false'} viewBox={seal ? '0 0 200 200' : '0 0 480 360'} role="img" aria-label={`${resolved.en.text} ${resolved.ar.text}`}>
      <rect className="proof-paper" width={seal ? 200 : 480} height={seal ? 200 : 360} rx={seal ? 4 : 8} fill={resolved.paper} />
      {guides.includes('grid') && <g className="proof-grid">{seal
        ? Array.from({ length: 11 }, (_, i) => <React.Fragment key={i}><path d={`M${i * 20} 0V200`} /><path d={`M0 ${i * 20}H200`} /></React.Fragment>)
        : <>{Array.from({ length: 19 }, (_, i) => <path key={`v${i}`} d={`M${i * 25.25} 0V360`} />)}{Array.from({ length: 15 }, (_, i) => <path key={`h${i}`} d={`M0 ${i * 25.7}H480`} />)}</>}</g>}
      {guides.includes('circle') && <circle className="proof-ring" fill="none" stroke={resolved.ink} cx={seal ? SEAL_CENTER : 240} cy={seal ? SEAL_CENTER : 180} r={seal ? clampSealRadius(resolved.p.radius ?? SEAL_DEFAULT_RADIUS) : 110} />}
      {guides.includes('baseline') && <path className="proof-guide" d={seal ? 'M16 100H184' : `M36 ${lineY}H444`} />}
      {guides.includes('bounds') && <rect className="proof-bounds" x={seal ? 15 : 40} y={seal ? 15 : 60} width={seal ? 170 : 400} height={seal ? 170 : 240} />}
      {guides.includes('joins') && <path className="proof-guide proof-joins" d="M150 180H330" />}
      {guides.includes('path') && <path className="proof-guide" d={`M100 180Q240 ${180 - (resolved.p.amplitude || 20)} 380 180`} />}
      {resolved.fx === 'cylinder' && <defs><clipPath id={clipId}><rect x={240 - Math.max(30, Math.abs(resolved.p.cylinderRadius || 110))} y="40" width={2 * Math.max(30, Math.abs(resolved.p.cylinderRadius || 110))} height="280" /></clipPath></defs>}
      <g clipPath={resolved.fx === 'cylinder' ? `url(#${clipId})` : undefined}>
        {ready && enOn && specimen('en', shaped.en, resolved, highlight)}
        {ready && arOn && specimen('ar', shaped.ar, resolved, highlight)}
      </g>
      {resolved.grid.length > 0 && <g aria-label="Square Kufi" fill={resolved.ink} transform={`translate(12 12) scale(${resolved.p.gridSnap / 2})`}>
        {resolved.grid.map(cell => {
          const [x,y] = cell.split(',').map(Number);
          return <rect key={cell} x={x} y={y} width="1" height="1" />;
        })}
      </g>}
      {resolved.inline && <text className="proof-inline" x="240" y="328" textAnchor="middle"><tspan>{resolved.inline.replace(/B-12/g, '\u2066B-12\u2069')}</tspan></text>}
      {seal && <>
        <circle className="proof-ring" fill="none" stroke={resolved.ink} cx={SEAL_CENTER} cy={SEAL_CENTER} r={SEAL_RING_RADIUS} />
        <circle className="proof-lock-dot" cx={SEAL_CENTER} cy={SEAL_CENTER} r="2.5" />
      </>}
      {resolved.fx === 'extrusion' && <path fill="none" stroke="#e4fc67" className="proof-light" d="M60 45h22" transform={`rotate(${resolved.p.light} 60 45)`} />}
      {resolved.fx === 'cylinder' && <path fill="none" stroke="#283dd5" className="proof-silhouette" d="M240 65A115 115 0 0 1 240 295" />}
      {!ready && <text className="proof-status" x={seal ? SEAL_CENTER : 240} y={seal ? SEAL_CENTER : 180} textAnchor="middle">Shaping…</text>}
      {warnings.length > 0 && <g className="proof-warnings"><title>{warnings.join(' ')}</title><text x="16" y="344">{warnings.length} coverage / clipping warning{warnings.length === 1 ? '' : 's'}</text></g>}
      <text className="proof-accessible" x="0" y="0">{[resolved.en.text, resolved.ar.text].filter(Boolean).join(' · ')}</text>
    </svg>
    {warnings.length > 0 && <ul className="proof-warning-list" aria-live="polite">{warnings.map((w, i) => <li key={`${i}-${w}`}>{w}</li>)}</ul>}
  </section>;
}
