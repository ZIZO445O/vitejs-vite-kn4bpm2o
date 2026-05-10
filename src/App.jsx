import { useState, useCallback, useMemo } from "react";
import Papa from "papaparse";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
  PieChart, Pie, Cell, LineChart, Line, ReferenceLine, ResponsiveContainer
} from "recharts";

// ─── TARIFFS & CONSTANTS ────────────────────────────────────────
const T = {
  HC: 0.7398, HN: 1.0101, HPT: 1.4157,
  RPS: 427.19, TVA: 0.20,
  FIXES: 380.23 + 408.36 + 350.40,
  SMAX_MT01: 5000, SMAX_MT02: 5500,
};
const MONTHS_FR   = ['Jan','Fév','Mar','Avr','Mai','Jun','Jul','Aoû','Sep','Oct','Nov','Déc'];
const MONTHS_FULL = ['Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'];

// ─── COLORS ─────────────────────────────────────────────────────
const C = {
  cyan: '#00e5ff', blue: '#1565c0', blueDark: '#0d2137',
  green: '#00c853', orange: '#ff9800', red: '#f44336',
  purple: '#7c4dff', yellow: '#ffe082', teal: '#4fc3f7',
  bg: '#0a1628', card: '#0f1e35', border: '#1a3a5c',
  text: '#e0f0ff', muted: '#90caf9', dim: '#607d8b',
};

// ─── GLOBAL STYLES ───────────────────────────────────────────────
const GS = `
  @import url('https://fonts.googleapis.com/css2?family=Rajdhani:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500;600&display=swap');
  *{box-sizing:border-box;margin:0;padding:0}
  body{background:${C.bg};color:${C.text};font-family:'Rajdhani',sans-serif;font-size:15px}
  ::-webkit-scrollbar{width:6px;height:6px}
  ::-webkit-scrollbar-track{background:#0a1628}
  ::-webkit-scrollbar-thumb{background:#1565c0;border-radius:3px}
  input,select{background:#0f1e35;color:${C.text};border:1px solid ${C.border};border-radius:6px;padding:6px 10px;font-family:'Rajdhani',sans-serif;font-size:14px;outline:none}
  input:focus,select:focus{border-color:${C.cyan}}
  button{cursor:pointer;font-family:'Rajdhani',sans-serif}
  table{border-collapse:collapse;width:100%}
  th,td{padding:8px 12px;text-align:left;border-bottom:1px solid ${C.border}}
  th{color:${C.cyan};font-size:13px;font-weight:600;letter-spacing:.5px}
  td{color:${C.text};font-size:13px}
  tr:hover td{background:rgba(21,101,192,0.1)}
`;

// ─── CALCULATION FUNCTIONS ───────────────────────────────────────
function calcFacture(hc, hn, hpt, maxS, avgPf, jr, smaxSouscrite) {
  const rps  = jr * T.RPS * smaxSouscrite / 12;
  const rdps = maxS > smaxSouscrite ? 1.5 * jr * T.RPS * (maxS - smaxSouscrite) / 12 : 0;
  const rcHc = hc * T.HC, rcHn = hn * T.HN, rcHpt = hpt * T.HPT;
  const rc   = rcHc + rcHn + rcHpt;
  const maj  = (avgPf > 0 && avgPf < 0.8) ? 2 * (0.8 - avgPf) * (rc + rps + rdps) : 0;
  const totalHt  = rc + rps + rdps + maj + T.FIXES;
  const tvaVal   = totalHt * T.TVA;
  const totalTtc = totalHt + tvaVal;
  return { rps, rdps, rcHc, rcHn, rcHpt, rc, maj, fixes: T.FIXES, totalHt, tva: tvaVal, totalTtc, maxS, avgPf };
}

function parseCSV(file) {
  return new Promise((resolve, reject) => {
    Papa.parse(file, {
      header: true, skipEmptyLines: true,
      complete: (res) => {
        let rows = res.data.map(r => {
          const time = parseFloat(r['Time'] ?? r['time'] ?? 0);
          const dt   = new Date(time * 1000);
          return {
            time, dt,
            hour: dt.getHours(), month: dt.getMonth(), year: dt.getFullYear(), day: dt.getDate(),
            p0: parseFloat(r['p0'] ?? 0) || 0,
            s:  parseFloat(r['s']  ?? 0) || 0,
            Q:  parseFloat(r['Q']  ?? 0) || 0,
            pf: parseFloat(r['pf'] ?? 0) || 0,
            source: (r['source'] ?? '').trim(),
          };
        });
        if (rows.some(r => r.source)) rows = rows.filter(r => r.source === 'Network');
        resolve(rows);
      },
      error: reject,
    });
  });
}

function isHC(h) { return h >= 23 || h < 7; }
function isHN(h) { return h >= 7 && h < 17; }
function isHPT(h){ return h >= 17 && h < 23; }

function calcMonthly(data, year, month, smax) {
  const mdf = data.filter(r => r.year === year && r.month === month);
  if (!mdf.length) return null;
  const maxS  = Math.max(...mdf.map(r=>r.s));
  const maxP  = Math.max(...mdf.map(r=>r.p0));
  const maxQ  = Math.max(...mdf.map(r=>r.Q));
  const avgPf = mdf.reduce((a,r)=>a+r.pf,0)/mdf.length;
  const hc  = mdf.filter(r=>isHC(r.hour)).reduce((a,r)=>a+r.p0,0);
  const hn  = mdf.filter(r=>isHN(r.hour)).reduce((a,r)=>a+r.p0,0);
  const hpt = mdf.filter(r=>isHPT(r.hour)).reduce((a,r)=>a+r.p0,0);
  // daily max P
  const dim = new Date(year, month+1, 0).getDate();
  const dailyMap = {};
  mdf.forEach(r => { if (!dailyMap[r.day] || r.p0 > dailyMap[r.day]) dailyMap[r.day] = r.p0; });
  const daily = Array.from({length:dim},(_,i)=>({day:i+1, p: dailyMap[i+1]||0}));
  // annual: max P per month
  const annual = MONTHS_FR.map((m,mi)=>{
    const md = data.filter(r=>r.year===year&&r.month===mi);
    return { month:m, p: md.length ? Math.max(...md.map(r=>r.p0)) : 0 };
  });
  const bill = calcFacture(hc, hn, hpt, maxS, avgPf, 1, smax);
  return { maxS, maxP, maxQ, avgPf, sumHc:hc, sumHn:hn, sumHpt:hpt, daily, annual, bill };
}

function calcPeriod(data, tsStart, tsEnd, smax) {
  const mdf = data.filter(r=>r.time>=tsStart&&r.time<=tsEnd);
  if (!mdf.length) return null;
  const maxS  = Math.max(...mdf.map(r=>r.s));
  const maxP  = Math.max(...mdf.map(r=>r.p0));
  const maxQ  = Math.max(...mdf.map(r=>r.Q));
  const avgPf = mdf.reduce((a,r)=>a+r.pf,0)/mdf.length;
  const hc  = mdf.filter(r=>isHC(r.hour)).reduce((a,r)=>a+r.p0,0);
  const hn  = mdf.filter(r=>isHN(r.hour)).reduce((a,r)=>a+r.p0,0);
  const hpt = mdf.filter(r=>isHPT(r.hour)).reduce((a,r)=>a+r.p0,0);
  const jr  = (tsEnd - tsStart) / (3600*24*31);
  const bill = calcFacture(hc, hn, hpt, maxS, avgPf, jr, smax);
  return { maxS, maxP, maxQ, avgPf, sumHc:hc, sumHn:hn, sumHpt:hpt, bill };
}

function calcHistogrammes(data, year, smax) {
  return MONTHS_FR.map((m, mi) => {
    const mdf = data.filter(r=>r.year===year&&r.month===mi);
    if (!mdf.length) return { month:m, P:0,Q:0,S:0,pf:0,ttc:0,hc:0,hn:0,hpt:0 };
    const P  = mdf.reduce((a,r)=>a+r.p0,0);
    const Q  = mdf.reduce((a,r)=>a+r.Q,0);
    const S  = Math.max(...mdf.map(r=>r.s));
    const pf = mdf.reduce((a,r)=>a+r.pf,0)/mdf.length;
    const hc  = mdf.filter(r=>isHC(r.hour)).reduce((a,r)=>a+r.p0,0);
    const hn  = mdf.filter(r=>isHN(r.hour)).reduce((a,r)=>a+r.p0,0);
    const hpt = mdf.filter(r=>isHPT(r.hour)).reduce((a,r)=>a+r.p0,0);
    const bill = calcFacture(hc, hn, hpt, S, pf, 1, smax);
    return { month:m, P, Q, S, pf, ttc:bill.totalTtc, hc, hn, hpt };
  });
}

function aideDecision(hist, smax) {
  const active = hist.filter(h=>h.P>0);
  const avgPf   = active.length ? active.reduce((a,h)=>a+h.pf,0)/active.length : 0;
  const avgS    = active.length ? active.reduce((a,h)=>a+h.S,0)/active.length : 0;
  const totalP  = hist.reduce((a,h)=>a+h.P,0);
  const totalHpt= hist.reduce((a,h)=>a+h.hpt,0);
  const pctHpt  = totalP>0 ? totalHpt/totalP*100 : 0;
  const utilRate= avgS/smax*100;
  const ttcAct  = hist.filter(h=>h.ttc>0).map(h=>h.ttc);
  const saving  = Math.round(ttcAct.reduce((a,v)=>a+v,0)*0.12);
  const recs = [];
  if (avgPf<0.7)       recs.push({icon:'🔴',title:'Correction cos φ URGENTE',detail:`cos φ=${avgPf.toFixed(3)}<0.70. Pénalité majeure SRM. Batterie condensateurs automatique requise immédiatement.`,prio:'high'});
  else if (avgPf<0.8)  recs.push({icon:'🟠',title:'Amélioration cos φ nécessaire',detail:`cos φ=${avgPf.toFixed(3)}<0.80. Pénalités actives — corriger à ≥0.92 avec condensateurs.`,prio:'high'});
  else if (avgPf<0.92) recs.push({icon:'🟡',title:'Optimiser le cos φ',detail:`cos φ=${avgPf.toFixed(3)}. Amélioration à 0.95 conseillée pour réduire S (kVA).`,prio:'medium'});
  else                 recs.push({icon:'✅',title:'cos φ satisfaisant',detail:`cos φ=${avgPf.toFixed(3)}. Maintenir les condensateurs en service.`,prio:'low'});
  if (pctHpt>40)       recs.push({icon:'🕐',title:'Décalage de charge HPT URGENT',detail:`${pctHpt.toFixed(0)}% énergie en HPT (×1.4157). Décaler vers HC (×0.7398).`,prio:'high'});
  else if (pctHpt>25)  recs.push({icon:'🕐',title:'Réduire conso Heures de Pointe',detail:`${pctHpt.toFixed(0)}% en HPT — planifier équipements lourds hors pointe.`,prio:'medium'});
  else                 recs.push({icon:'✅',title:'Répartition tarifaire correcte',detail:`${pctHpt.toFixed(0)}% en HPT. Bonne discipline de gestion de charge.`,prio:'low'});
  if (utilRate>95)     recs.push({icon:'⚡',title:'DANGER — Puissance souscrite saturée',detail:`Taux=${utilRate.toFixed(0)}%. Risque RDPS permanent.`,prio:'high'});
  else if (utilRate>80)recs.push({icon:'⚠️',title:'Puissance souscrite sous tension',detail:`Taux=${utilRate.toFixed(0)}%. Relais de délestage recommandé.`,prio:'medium'});
  else                 recs.push({icon:'✅',title:'Marge de puissance suffisante',detail:`Taux=${utilRate.toFixed(0)}%. Bonne marge disponible.`,prio:'low'});
  return { recs, avgPf, utilRate, pctHpt, saving };
}

// ─── REUSABLE COMPONENTS ─────────────────────────────────────────
function MetricCard({ label, value, unit, color='#00e5ff', border }) {
  return (
    <div style={{
      background:'linear-gradient(135deg,#0d1b2a,#1a2e4a)',
      border:`1px solid ${border||C.border}`, borderRadius:10,
      padding:'14px 18px', color:C.text,
    }}>
      <div style={{fontSize:'1.6rem',fontWeight:700,color,fontFamily:'IBM Plex Mono'}}>
        {value}
      </div>
      {unit && <div style={{fontSize:'.75rem',color:C.muted}}>{unit}</div>}
      <div style={{fontSize:'.75rem',color:C.dim,marginTop:3}}>{label}</div>
    </div>
  );
}

function SectionTitle({ children }) {
  return (
    <div style={{
      borderLeft:`4px solid #0094CE`, paddingLeft:10,
      color:'#e0f0ff', fontSize:'1rem', fontWeight:600,
      margin:'20px 0 12px', letterSpacing:.5,
    }}>{children}</div>
  );
}

function AlertBox({ type='error', children }) {
  const s = type==='ok'
    ? {background:'rgba(0,200,83,0.1)',border:'1px solid #00c853',color:'#a5d6a7'}
    : {background:'linear-gradient(90deg,#c62828,#b71c1c)',borderLeft:'4px solid #ff5252',color:'#fff',fontWeight:'bold'};
  return <div style={{borderRadius:8,padding:'10px 16px',margin:'8px 0',...s}}>{children}</div>;
}

function RecBox({ icon, title, detail, prio }) {
  const colors = {high:'#f44336',medium:'#ff9800',low:'#4caf50'};
  return (
    <div style={{
      borderLeft:`4px solid ${colors[prio]}`, padding:'8px 14px', margin:'6px 0',
      background:`rgba(${prio==='high'?'244,67,54':prio==='medium'?'255,152,0':'76,175,80'},0.08)`,
      borderRadius:'0 6px 6px 0',
    }}>
      <div style={{fontWeight:600,color:C.text}}>{icon} {title}</div>
      <div style={{fontSize:'.8rem',color:C.muted,marginTop:3}}>{detail}</div>
    </div>
  );
}

// ─── SVG GAUGE ───────────────────────────────────────────────────
function Gauge({ value, maxVal, seg1, seg2, title, unit }) {
  const pct   = Math.min(value / maxVal, 1);
  const angle = -135 + pct * 270;
  // Arc path helper
  function polarToCart(cx, cy, r, deg) {
    const rad = (deg - 90) * Math.PI / 180;
    return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
  }
  function arcPath(cx, cy, r, startDeg, endDeg) {
    const [x1,y1] = polarToCart(cx,cy,r,startDeg);
    const [x2,y2] = polarToCart(cx,cy,r,endDeg);
    const large = (endDeg - startDeg) > 180 ? 1 : 0;
    return `M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2}`;
  }
  const cx=80,cy=80,r=55;
  const a0=-135, a1=-135+270*(seg1/maxVal), a2=-135+270*(seg2/maxVal), a3=135;
  const color = value <= seg1 ? C.green : value <= seg2 ? C.orange : C.red;
  // needle
  const nRad = (angle - 90) * Math.PI / 180;
  const nx = cx + 45 * Math.cos(nRad), ny = cy + 45 * Math.sin(nRad);
  return (
    <div style={{background:'#0f1e35',borderRadius:10,padding:12,textAlign:'center',border:`1px solid ${C.border}`}}>
      <svg viewBox="0 0 160 110" width="100%" style={{maxWidth:200}}>
        <path d={arcPath(cx,cy,r,a0,a1)} fill="none" stroke="#2e7d32" strokeWidth={8} strokeLinecap="round"/>
        <path d={arcPath(cx,cy,r,a1,a2)} fill="none" stroke="#e65100" strokeWidth={8} strokeLinecap="round"/>
        <path d={arcPath(cx,cy,r,a2,a3)} fill="none" stroke="#b71c1c" strokeWidth={8} strokeLinecap="round"/>
        <path d={arcPath(cx,cy,r,a0,a0+270*pct)} fill="none" stroke={color} strokeWidth={5} strokeLinecap="round"/>
        <line x1={cx} y1={cy} x2={nx} y2={ny} stroke="#fff" strokeWidth={2.5} strokeLinecap="round"/>
        <circle cx={cx} cy={cy} r={5} fill="#fff"/>
        <text x={cx} y={cy+22} textAnchor="middle" fill={color} fontSize={13} fontWeight="bold" fontFamily="IBM Plex Mono">
          {value.toLocaleString('fr-FR',{maximumFractionDigits:0})}
        </text>
        <text x={cx} y={cy+35} textAnchor="middle" fill={C.muted} fontSize={9}>{unit}</text>
      </svg>
      <div style={{fontSize:'.8rem',color:C.muted,marginTop:-4}}>{title}</div>
    </div>
  );
}

// ─── BILL DISPLAY ─────────────────────────────────────────────────
function BillDisplay({ bill, smax }) {
  const items = [
    ['RPS',           bill.rps,      C.blue],
    ['RDPS',          bill.rdps,     bill.rdps>0?C.red:C.dim],
    ['RC (HC)',        bill.rcHc,     C.green],
    ['RC (HN)',        bill.rcHn,     C.orange],
    ['RC (HPT)',       bill.rcHpt,    C.red],
    ['Majoration cos φ', bill.maj,   bill.maj>0?'#e65100':C.dim],
    ['Redevances fixes', bill.fixes, C.dim],
    ['Total HT',       bill.totalHt, C.blue],
    ['TVA 20%',        bill.tva,     C.dim],
  ];
  const cols = [items.slice(0,3), items.slice(3,6), items.slice(6,9)];
  return (
    <div>
      <div style={{display:'grid',gridTemplateColumns:'1fr 1fr 1fr',gap:10}}>
        {cols.map((col,ci)=>(
          <div key={ci}>
            {col.map(([lbl,val,color])=>(
              <MetricCard key={lbl} label={lbl} value={(val||0).toLocaleString('fr-FR',{minimumFractionDigits:2,maximumFractionDigits:2})} unit="DH" color={color}/>
            ))}
          </div>
        ))}
      </div>
      <div style={{
        fontSize:'1.8rem',fontWeight:'bold',color:'#ce93d8',textAlign:'center',
        padding:'16px',margin:'12px 0',
        background:'linear-gradient(135deg,#1a237e,#283593)',borderRadius:12,
      }}>
        💰 Montant TTC : <span style={{color:'#ce93d8'}}>{(bill.totalTtc||0).toLocaleString('fr-FR',{minimumFractionDigits:2,maximumFractionDigits:2})} MAD</span>
      </div>
      {bill.maxS > smax
        ? <AlertBox>⚠️ DÉPASSEMENT PUISSANCE SOUSCRITE — Smax = {Math.round(bill.maxS).toLocaleString()} kVA &gt; {smax.toLocaleString()} kVA souscrite !</AlertBox>
        : <AlertBox type="ok">✅ Puissance souscrite non dépassée</AlertBox>
      }
    </div>
  );
}

// ─── CSV UPLOAD BUTTON ────────────────────────────────────────────
function UploadBtn({ label, onLoad }) {
  const onChange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const rows = await parseCSV(f);
    onLoad(rows);
  };
  return (
    <label style={{
      display:'inline-block',cursor:'pointer',
      background:C.blue,color:'#fff',padding:'6px 14px',borderRadius:6,
      fontSize:'.85rem',fontWeight:600,letterSpacing:.5,
    }}>
      📁 {label}
      <input type="file" accept=".csv" style={{display:'none'}} onChange={onChange}/>
    </label>
  );
}

// ─── CHART COLORS & TOOLTIP ──────────────────────────────────────
const TT = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  return (
    <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:8,padding:'10px 14px'}}>
      <div style={{color:C.cyan,fontWeight:600,marginBottom:4}}>{label}</div>
      {payload.map((p,i)=>(
        <div key={i} style={{color:p.color,fontSize:'.85rem'}}>
          {p.name}: {typeof p.value==='number' ? p.value.toLocaleString('fr-FR',{maximumFractionDigits:1}) : p.value}
        </div>
      ))}
    </div>
  );
};

// ════════════════════════════════════════════════════════════════════
// PAGES
// ════════════════════════════════════════════════════════════════════

// ── PAGE HOME ────────────────────────────────────────────────────
function PageHome() {
  return (
    <div>
      {/* Hero */}
      <div style={{
        background:'linear-gradient(135deg,#0d2137 0%,#1a3a5c 60%,#003d00 100%)',
        borderRadius:16,padding:'36px 40px',marginBottom:24,
        boxShadow:'0 8px 32px rgba(0,0,0,0.4)',
      }}>
        <div style={{display:'flex',alignItems:'center',gap:20,flexWrap:'wrap'}}>
          <svg width="64" height="64" viewBox="0 0 64 64">
            <circle cx="32" cy="32" r="30" fill="rgba(0,149,206,0.18)" stroke="#0094CE" strokeWidth="2"/>
            <polygon points="36,8 18,36 32,36 28,56 46,28 32,28" fill="#ffe082"/>
          </svg>
          <div>
            <div style={{fontSize:'2rem',fontWeight:800,color:'#fff',letterSpacing:1}}>⚡ Facturation Énergétique</div>
            <div style={{fontSize:'1.4rem',fontWeight:700,color:C.teal}}>SRM (EX-RADEES) — OCP Green Water</div>
            <div style={{fontSize:'1rem',color:C.muted,marginTop:4}}>Usine de Dessalement · Postes MT01 &amp; MT02 · 20 kV</div>
            <div style={{marginTop:12,display:'flex',gap:8,flexWrap:'wrap'}}>
              {['🏭 Postes MT01 & MT02','⚡ 20 kV — 20 A/phase','💧 Dessalement OCP','📊 TVA 20%'].map(b=>(
                <span key={b} style={{background:'rgba(0,200,83,0.18)',border:'1px solid #00c853',borderRadius:20,padding:'4px 14px',color:'#a5d6a7',fontSize:'.85rem'}}>{b}</span>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Partners */}
      <SectionTitle>🤝 Partenaires & Intervenants</SectionTitle>
      <div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:16,marginBottom:24}}>
        {[
          {name:'GROUPE OCP',sub:'Office Chérifien des Phosphates',role:'✅ Client Final',color:'#00c853',bg:'linear-gradient(135deg,#001a00,#003d00)'},
          {name:'OCP Green Water',sub:'Dessalement & Eau Industrielle',role:'🏭 Opérateur Usine',color:'#0094CE',bg:'linear-gradient(135deg,#001a33,#003366)'},
          {name:'SRM (EX-RADEES)',sub:'Société Régionale Multiservices',role:'🔌 Fournisseur d\'Énergie',color:'#ff9800',bg:'linear-gradient(135deg,#1a0a00,#3d1a00)'},
        ].map(p=>(
          <div key={p.name} style={{background:p.bg,border:`2px solid ${p.color}`,borderRadius:12,padding:'24px 16px',textAlign:'center'}}>
            <div style={{fontSize:'2.5rem',marginBottom:12}}>
              {p.name.includes('OCP')&&!p.name.includes('Green')? '🏢' : p.name.includes('Green')? '💧':'⚡'}
            </div>
            <div style={{fontWeight:700,color:p.color,fontSize:'1.05rem'}}>{p.name}</div>
            <div style={{color:C.muted,fontSize:'.8rem',margin:'4px 0'}}>{p.sub}</div>
            <div style={{marginTop:10,background:`rgba(0,0,0,0.2)`,borderRadius:6,padding:'4px 10px',color:p.color,fontSize:'.8rem',fontWeight:600}}>{p.role}</div>
          </div>
        ))}
      </div>

      {/* Architecture stats */}
      <SectionTitle>📊 Architecture Électrique</SectionTitle>
      <div style={{display:'grid',gridTemplateColumns:'repeat(6,1fr)',gap:10,marginBottom:24}}>
        {[['20 kV','Tension MT'],['14','Transformateurs total'],['20 A/phase','Courant MT'],['400 V / 4000 A','Niveau BT'],['5 000 kVA','Souscrit MT01'],['5 500 kVA','Souscrit MT02']].map(([v,l])=>(
          <div key={l} style={{background:'rgba(21,101,192,0.2)',border:'1px solid #1565c0',borderRadius:10,padding:'14px 8px',textAlign:'center'}}>
            <div style={{fontSize:'1.2rem',fontWeight:'bold',color:C.cyan,fontFamily:'IBM Plex Mono'}}>{v}</div>
            <div style={{fontSize:'.75rem',color:C.muted,marginTop:4}}>{l}</div>
          </div>
        ))}
      </div>

      {/* Posts summary */}
      <SectionTitle>⚡ Résumé des Postes</SectionTitle>
      <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:16,marginBottom:24}}>
        {[
          {title:'MT01 (PHASE 2)',color:C.cyan,items:['Tension : 20 kV — 20 A par phase','6 transformateurs abaisseurs 20 kV/400 V','4 transformateurs lignes 1 à 8','2 transformateurs secours (BT5 & BT6)','Chaque poste BT : 400 V / 4 000 A','Puissance souscrite : 5 000 kVA']},
          {title:'MT02 (PHASE 1)',color:C.orange,items:['Tension : 20 kV — 20 A par phase','8 transformateurs abaisseurs 20 kV/400 V','3 transformateurs lignes 9 à 14','2 transformateurs via transformateurs d\'isolement','3 transformateurs secours (BT6, BT7, BT8)','Puissance souscrite : 5 500 kVA']},
        ].map(p=>(
          <div key={p.title} style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:10,padding:20}}>
            <div style={{fontWeight:700,color:p.color,fontSize:'1.05rem',marginBottom:10}}>🔌 Configuration {p.title}</div>
            {p.items.map(i=><div key={i} style={{color:C.text,fontSize:'.85rem',padding:'3px 0',display:'flex',gap:8}}><span style={{color:p.color}}>›</span>{i}</div>)}
          </div>
        ))}
      </div>

      {/* Tariffs */}
      <SectionTitle>💰 Tarification SRM (EX-RADEES)</SectionTitle>
      <div style={{display:'grid',gridTemplateColumns:'repeat(5,1fr)',gap:10}}>
        {[
          {code:'HC',val:'0.7398 DH/kWh',desc:'23h–7h',color:C.green},
          {code:'HN',val:'1.0101 DH/kWh',desc:'7h–17h',color:C.orange},
          {code:'HPT',val:'1.4157 DH/kWh',desc:'17h–23h',color:C.red},
          {code:'RPS',val:'427.19 DH/kVA·mois',desc:'Redevance puissance souscrite',color:C.blue},
          {code:'TVA',val:'20 %',desc:'Taxe sur valeur ajoutée',color:C.purple},
        ].map(t=>(
          <MetricCard key={t.code} label={t.desc} value={t.val} color={t.color} border={t.color}/>
        ))}
      </div>
    </div>
  );
}

// ── PAGE SYNOPTIQUE ───────────────────────────────────────────────
function PageSynoptique({ dataMT01, dataMT02 }) {
  const [month, setMonth] = useState(new Date().getMonth());
  const years = useMemo(()=>{
    const s=new Set();
    [...(dataMT01||[]),...(dataMT02||[])].forEach(r=>s.add(r.year));
    return [...s].sort((a,b)=>b-a);
  },[dataMT01,dataMT02]);
  const [year, setYear] = useState(years[0]||2024);

  const res01 = useMemo(()=>dataMT01?calcMonthly(dataMT01,+year,month,T.SMAX_MT01):null,[dataMT01,year,month]);
  const res02 = useMemo(()=>dataMT02?calcMonthly(dataMT02,+year,month,T.SMAX_MT02):null,[dataMT02,year,month]);

  return (
    <div>
      <div style={{background:'linear-gradient(135deg,#0d1b2a,#1a2e4a)',borderRadius:14,padding:20,marginBottom:16}}>
        <div style={{fontSize:'1.3rem',fontWeight:700,color:C.teal,letterSpacing:1}}>🏭 Architecture Électrique — Usine de Dessalement OCP</div>
        <div style={{fontSize:'.85rem',color:C.muted,marginTop:4}}>SRM (EX-RADEES) → Groupe OCP → Poste MT01 (PHASE 2) + Poste MT02 (PHASE 1) | MT 20 kV → BT 400 V / 4 000 A</div>
      </div>

      {/* Synoptique SVG */}
      <div style={{background:'#fff',borderRadius:12,padding:10,boxShadow:'0 4px 16px rgba(0,0,0,0.3)',marginBottom:16}}>
        <svg viewBox="0 0 800 320" width="100%" style={{display:'block'}}>
          <defs>
            <marker id="arr" markerWidth="8" markerHeight="6" refX="8" refY="3" orient="auto">
              <polygon points="0 0, 8 3, 0 6" fill="#1565c0"/>
            </marker>
          </defs>
          <rect width="800" height="320" fill="#f0f4f8"/>
          {/* SRM source */}
          <rect x="10" y="130" width="90" height="60" rx="8" fill="#1565c0"/>
          <text x="55" y="157" textAnchor="middle" fill="#fff" fontSize="11" fontWeight="bold">SRM</text>
          <text x="55" y="171" textAnchor="middle" fill="#fff" fontSize="9">EX-RADEES</text>
          <text x="55" y="185" textAnchor="middle" fill="#ffe082" fontSize="10">20 kV</text>
          {/* cable to OCP */}
          <line x1="100" y1="160" x2="160" y2="160" stroke="#1565c0" strokeWidth="3" markerEnd="url(#arr)"/>
          <text x="130" y="152" textAnchor="middle" fill="#1565c0" fontSize="9">MT 20kV</text>
          {/* OCP */}
          <rect x="160" y="120" width="100" height="80" rx="8" fill="#0d2137" stroke="#0094CE" strokeWidth="2"/>
          <text x="210" y="155" textAnchor="middle" fill="#0094CE" fontSize="11" fontWeight="bold">OCP</text>
          <text x="210" y="170" textAnchor="middle" fill="#90caf9" fontSize="9">Green Water</text>
          {/* split to MT01 and MT02 */}
          <line x1="260" y1="140" x2="340" y2="80" stroke="#00e5ff" strokeWidth="2.5" markerEnd="url(#arr)"/>
          <line x1="260" y1="180" x2="340" y2="240" stroke="#ff9800" strokeWidth="2.5" markerEnd="url(#arr)"/>
          {/* MT01 */}
          <rect x="340" y="50" width="110" height="60" rx="8" fill="#0d2137" stroke="#00e5ff" strokeWidth="2"/>
          <text x="395" y="77" textAnchor="middle" fill="#00e5ff" fontSize="11" fontWeight="bold">MT01</text>
          <text x="395" y="91" textAnchor="middle" fill="#90caf9" fontSize="9">PHASE 2 • 5000 kVA</text>
          <text x="395" y="103" textAnchor="middle" fill="#90caf9" fontSize="9">6 Transformateurs</text>
          {/* MT01 → BTs */}
          {[0,1,2,3].map(i=>(
            <g key={i}>
              <line x1="450" y1={65+i*12} x2="520" y2={30+i*55} stroke="#00e5ff" strokeWidth="1.5" markerEnd="url(#arr)"/>
              <rect x="520" y={18+i*55} width="70" height="28" rx="5" fill={i<4?"#1565c0":"#c62828"}/>
              <text x="555" y={31+i*55} textAnchor="middle" fill="#fff" fontSize="9" fontWeight="bold">BT{i+1}</text>
              <text x="555" y={42+i*55} textAnchor="middle" fill="#ccc" fontSize="8">Production</text>
              <rect x="593" y={18+i*55} width="70" height="28" rx="5" fill="#1565c0"/>
              <text x="628" y={31+i*55} textAnchor="middle" fill="#fff" fontSize="9" fontWeight="bold">BT{i+5}</text>
              <text x="628" y={42+i*55} textAnchor="middle" fill="#ccc" fontSize="8">+BT{i+6}</text>
            </g>
          ))}
          {/* Secours MT01 */}
          <rect x="700" y="20" width="70" height="28" rx="5" fill="#c62828"/>
          <text x="735" y="33" textAnchor="middle" fill="#fff" fontSize="9" fontWeight="bold">BT5 Sec.</text>
          <text x="735" y="44" textAnchor="middle" fill="#ccc" fontSize="8">SECOURS</text>
          <rect x="700" y="55" width="70" height="28" rx="5" fill="#c62828"/>
          <text x="735" y="68" textAnchor="middle" fill="#fff" fontSize="9" fontWeight="bold">BT6 Sec.</text>
          <text x="735" y="79" textAnchor="middle" fill="#ccc" fontSize="8">SECOURS</text>
          {/* MT02 */}
          <rect x="340" y="210" width="110" height="60" rx="8" fill="#0d2137" stroke="#ff9800" strokeWidth="2"/>
          <text x="395" y="237" textAnchor="middle" fill="#ff9800" fontSize="11" fontWeight="bold">MT02</text>
          <text x="395" y="251" textAnchor="middle" fill="#90caf9" fontSize="9">PHASE 1 • 5500 kVA</text>
          <text x="395" y="263" textAnchor="middle" fill="#90caf9" fontSize="9">8 Transformateurs</text>
          {/* MT02 → BTs */}
          {[0,1,2,3].map(i=>(
            <g key={i}>
              <line x1="450" y1={225+i*10} x2="520" y2={195+i*28} stroke="#ff9800" strokeWidth="1.5" markerEnd="url(#arr)"/>
              <rect x="520" y={185+i*28} width="70" height="22" rx="5" fill={i<3?"#1a3a5c":"#e65100"}/>
              <text x="555" y={199+i*28} textAnchor="middle" fill="#fff" fontSize="9" fontWeight="bold">BT{i+1}</text>
            </g>
          ))}
          {/* Secours MT02 */}
          {[0,1,2].map(i=>(
            <rect key={i} x="630" y={185+i*28} width="130" height="22" rx="5" fill="#b71c1c"/>
          ))}
          {[0,1,2].map(i=>(
            <text key={i} x="695" y={199+i*28} textAnchor="middle" fill="#fff" fontSize="9" fontWeight="bold">BT{i+6} SECOURS</text>
          ))}
          {/* Legend */}
          <rect x="10" y="295" width="780" height="18" rx="4" fill="rgba(21,101,192,0.1)" stroke="#1565c0" strokeWidth="1"/>
          <text x="400" y="308" textAnchor="middle" fill="#90caf9" fontSize="9">
            📋 Légende: BT = Poste Basse Tension 400V/4000A | SEC = Secours | Transfo 20kV/400V (rapport ≈50)
          </text>
        </svg>
      </div>

      {/* KPI filters */}
      <SectionTitle>📊 KPI — Postes MT01 &amp; MT02</SectionTitle>
      <div style={{display:'flex',gap:16,marginBottom:16,flexWrap:'wrap'}}>
        <div>
          <label style={{color:C.muted,fontSize:'.85rem',display:'block',marginBottom:4}}>Mois</label>
          <select value={month} onChange={e=>setMonth(+e.target.value)}>
            {MONTHS_FULL.map((m,i)=><option key={m} value={i}>{m}</option>)}
          </select>
        </div>
        <div>
          <label style={{color:C.muted,fontSize:'.85rem',display:'block',marginBottom:4}}>Année</label>
          <select value={year} onChange={e=>setYear(+e.target.value)}>
            {years.map(y=><option key={y} value={y}>{y}</option>)}
          </select>
        </div>
      </div>
      {(!dataMT01&&!dataMT02)&&<AlertBox type="ok">📂 Chargez les fichiers CSV MT01 et/ou MT02 dans la barre latérale pour afficher les KPI.</AlertBox>}

      {/* MT01 KPIs */}
      <div style={{marginBottom:8,color:C.cyan,fontWeight:600}}>⚡ Poste MT01</div>
      <div style={{display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:10,marginBottom:16}}>
        {[
          ['S max MT01','kVA',res01?.maxS,C.cyan],
          ['P max MT01','kW',res01?.maxP,C.teal],
          ['Q max MT01','kVAr',res01?.maxQ,C.purple],
          ['cos φ MT01','',res01?.avgPf,res01?.avgPf>=0.8?C.green:C.red],
        ].map(([lbl,unit,val,color])=>(
          <MetricCard key={lbl} label={lbl} unit={unit} color={color}
            value={val!=null?(lbl.includes('cos')?val.toFixed(3):Math.round(val).toLocaleString('fr-FR')):'—'}/>
        ))}
      </div>
      {res01?.maxS > T.SMAX_MT01 && <AlertBox>⚠️ DÉPASSEMENT MT01 — Smax = {Math.round(res01.maxS).toLocaleString()} kVA &gt; {T.SMAX_MT01.toLocaleString()} kVA souscrite !</AlertBox>}

      {/* MT02 KPIs */}
      <div style={{marginBottom:8,color:C.orange,fontWeight:600,marginTop:12}}>⚡ Poste MT02</div>
      <div style={{display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:10,marginBottom:16}}>
        {[
          ['S max MT02','kVA',res02?.maxS,C.yellow],
          ['P max MT02','kW',res02?.maxP,'#ffa726'],
          ['Q max MT02','kVAr',res02?.maxQ,'#ab47bc'],
          ['cos φ MT02','',res02?.avgPf,res02?.avgPf>=0.8?C.green:C.red],
        ].map(([lbl,unit,val,color])=>(
          <MetricCard key={lbl} label={lbl} unit={unit} color={color}
            value={val!=null?(lbl.includes('cos')?val.toFixed(3):Math.round(val).toLocaleString('fr-FR')):'—'}/>
        ))}
      </div>
      {res02?.maxS > T.SMAX_MT02 && <AlertBox>⚠️ DÉPASSEMENT MT02 — Smax = {Math.round(res02.maxS).toLocaleString()} kVA &gt; {T.SMAX_MT02.toLocaleString()} kVA souscrite !</AlertBox>}

      {/* Gauges */}
      {(res01||res02) && (
        <>
          <SectionTitle>📏 Jauges Puissances</SectionTitle>
          <div style={{display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:12}}>
            <Gauge value={res01?.maxS||0} maxVal={7000} seg1={3500} seg2={5000} title="S max MT01" unit="kVA"/>
            <Gauge value={res01?.maxP||0} maxVal={5500} seg1={2500} seg2={4500} title="P max MT01" unit="kW"/>
            <Gauge value={res02?.maxS||0} maxVal={8000} seg1={4000} seg2={5500} title="S max MT02" unit="kVA"/>
            <Gauge value={res02?.maxP||0} maxVal={6000} seg1={3000} seg2={5000} title="P max MT02" unit="kW"/>
          </div>
        </>
      )}
    </div>
  );
}

// ── PAGE PÉRIODE ──────────────────────────────────────────────────
function PagePeriode({ data, poste, smax }) {
  const [dStart, setDStart] = useState('');
  const [dEnd,   setDEnd]   = useState('');
  const [res, setRes]       = useState(null);
  const [err, setErr]       = useState('');

  const dtMin = useMemo(()=>data?new Date(Math.min(...data.map(r=>r.time))*1000).toISOString().slice(0,10):'', [data]);
  const dtMax = useMemo(()=>data?new Date(Math.max(...data.map(r=>r.time))*1000).toISOString().slice(0,10):'', [data]);

  const analyze = () => {
    if (!dStart||!dEnd) return setErr('Veuillez saisir les deux dates.');
    if (dStart>=dEnd)   return setErr('La date de début doit être antérieure à la date de fin.');
    setErr('');
    const ts0 = new Date(dStart).getTime()/1000;
    const ts1 = new Date(dEnd+'T23:59:59').getTime()/1000;
    const r = calcPeriod(data, ts0, ts1, smax);
    setRes(r||null);
    if (!r) setErr('Aucune donnée sur cette période.');
  };

  if (!data) return <AlertBox type="ok">📂 Chargez le fichier CSV {poste} dans la barre latérale.</AlertBox>;

  const pieData = res ? [
    {name:'HC (23h–7h)',value:res.sumHc,color:C.green},
    {name:'HN (7h–17h)',value:res.sumHn,color:C.orange},
    {name:'HPT (17h–23h)',value:res.sumHpt,color:C.red},
  ] : [];

  return (
    <div>
      <SectionTitle>📅 Sélection de la période</SectionTitle>
      <div style={{display:'flex',gap:16,flexWrap:'wrap',alignItems:'flex-end',marginBottom:16}}>
        <div>
          <label style={{color:C.muted,fontSize:'.85rem',display:'block',marginBottom:4}}>Date début {dtMin&&`(min: ${dtMin})`}</label>
          <input type="date" value={dStart} min={dtMin} max={dtMax} onChange={e=>setDStart(e.target.value)}/>
        </div>
        <div>
          <label style={{color:C.muted,fontSize:'.85rem',display:'block',marginBottom:4}}>Date fin {dtMax&&`(max: ${dtMax})`}</label>
          <input type="date" value={dEnd} min={dtMin} max={dtMax} onChange={e=>setDEnd(e.target.value)}/>
        </div>
        <button onClick={analyze} style={{background:C.blue,color:'#fff',border:'none',padding:'8px 20px',borderRadius:6,fontWeight:700,fontSize:'1rem'}}>
          🔍 Analyser
        </button>
      </div>
      {err && <AlertBox>{err}</AlertBox>}

      {res && (
        <>
          <SectionTitle>⚡ Énergie — {poste}</SectionTitle>
          <div style={{display:'grid',gridTemplateColumns:'repeat(5,1fr)',gap:10,marginBottom:16}}>
            {[
              ['Smax','kVA',Math.round(res.maxS).toLocaleString('fr-FR'),C.cyan],
              ['cos φ moy','',res.avgPf.toFixed(3),res.avgPf>=0.8?C.green:C.red],
              ['Σ HC (kWh)','kWh',res.sumHc.toLocaleString('fr-FR',{maximumFractionDigits:1}),C.green],
              ['Σ HN (kWh)','kWh',res.sumHn.toLocaleString('fr-FR',{maximumFractionDigits:1}),C.orange],
              ['Σ HPT (kWh)','kWh',res.sumHpt.toLocaleString('fr-FR',{maximumFractionDigits:1}),C.red],
            ].map(([lbl,unit,val,color])=>(
              <MetricCard key={lbl} label={lbl} unit={unit} value={val} color={color}/>
            ))}
          </div>

          <SectionTitle>📏 Puissances max — {poste}</SectionTitle>
          <div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:12,marginBottom:20}}>
            <Gauge value={res.maxS} maxVal={smax*1.4} seg1={smax*.7} seg2={smax} title="S max" unit="kVA"/>
            <Gauge value={res.maxP} maxVal={smax} seg1={smax*.5} seg2={smax*.8} title="P max" unit="kW"/>
            <Gauge value={res.maxQ} maxVal={smax*.7} seg1={smax*.3} seg2={smax*.55} title="Q max" unit="kVAr"/>
          </div>

          <SectionTitle>💰 Facture SRM (EX-RADEES) — {poste}</SectionTitle>
          <BillDisplay bill={res.bill} smax={smax}/>

          <SectionTitle>🔄 Répartition Tarifaire</SectionTitle>
          <div style={{height:300}}>
            <ResponsiveContainer>
              <PieChart>
                <Pie data={pieData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={60} outerRadius={110} label={({name,percent})=>`${name}: ${(percent*100).toFixed(1)}%`}>
                  {pieData.map((e,i)=><Cell key={i} fill={e.color}/>)}
                </Pie>
                <Tooltip formatter={v=>v.toLocaleString('fr-FR',{maximumFractionDigits:0})+' kWh'} contentStyle={{background:C.card,border:`1px solid ${C.border}`}}/>
                <Legend/>
              </PieChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </div>
  );
}

// ── PAGE FACTURES MENSUELLES ──────────────────────────────────────
function PageFactures({ data, poste, smax }) {
  const years = useMemo(()=>{
    if (!data) return [new Date().getFullYear()];
    return [...new Set(data.map(r=>r.year))].sort((a,b)=>b-a);
  }, [data]);
  const [month, setMonth] = useState(new Date().getMonth());
  const [year,  setYear]  = useState(years[0]);

  const res = useMemo(()=>data?calcMonthly(data,+year,month,smax):null,[data,year,month,smax]);

  if (!data) return <AlertBox type="ok">📂 Chargez le fichier CSV {poste} dans la barre latérale.</AlertBox>;

  return (
    <div>
      <div style={{display:'flex',gap:16,flexWrap:'wrap',marginBottom:16}}>
        <div>
          <label style={{color:C.muted,fontSize:'.85rem',display:'block',marginBottom:4}}>📅 Mois</label>
          <select value={month} onChange={e=>setMonth(+e.target.value)}>
            {MONTHS_FULL.map((m,i)=><option key={m} value={i}>{m}</option>)}
          </select>
        </div>
        <div>
          <label style={{color:C.muted,fontSize:'.85rem',display:'block',marginBottom:4}}>📆 Année</label>
          <select value={year} onChange={e=>setYear(+e.target.value)}>
            {years.map(y=><option key={y} value={y}>{y}</option>)}
          </select>
        </div>
      </div>

      {!res
        ? <AlertBox>Aucune donnée pour {MONTHS_FULL[month]} {year}.</AlertBox>
        : (
          <>
            <SectionTitle>📈 P max (kW) par Jour — {MONTHS_FULL[month]} {year}</SectionTitle>
            <div style={{height:280,marginBottom:20}}>
              <ResponsiveContainer>
                <BarChart data={res.daily}>
                  <CartesianGrid strokeDasharray="3 3" stroke={C.border}/>
                  <XAxis dataKey="day" stroke={C.muted} tick={{fill:C.muted,fontSize:11}}/>
                  <YAxis stroke={C.muted} tick={{fill:C.muted,fontSize:11}}/>
                  <Tooltip content={<TT/>}/>
                  <Bar dataKey="p" name="P max (kW)" fill={C.blue} radius={[3,3,0,0]}/>
                </BarChart>
              </ResponsiveContainer>
            </div>

            <SectionTitle>📊 Bilan Annuel P max par Mois — {year}</SectionTitle>
            <div style={{height:280,marginBottom:20}}>
              <ResponsiveContainer>
                <BarChart data={res.annual}>
                  <CartesianGrid strokeDasharray="3 3" stroke={C.border}/>
                  <XAxis dataKey="month" stroke={C.muted} tick={{fill:C.muted,fontSize:11}}/>
                  <YAxis stroke={C.muted} tick={{fill:C.muted,fontSize:11}}/>
                  <Tooltip content={<TT/>}/>
                  <Bar dataKey="p" name="P max (kW)" fill='#2ecc71' radius={[3,3,0,0]}/>
                </BarChart>
              </ResponsiveContainer>
            </div>

            <SectionTitle>📏 Puissances Max du Mois (P / Q / S)</SectionTitle>
            <div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:12,marginBottom:20}}>
              <Gauge value={res.maxS} maxVal={smax*1.3} seg1={smax*.7} seg2={smax} title="S max" unit="kVA"/>
              <Gauge value={res.maxP} maxVal={smax} seg1={smax*.5} seg2={smax*.8} title="P max" unit="kW"/>
              <Gauge value={res.maxQ} maxVal={smax*.8} seg1={smax*.4} seg2={smax*.6} title="Q max" unit="kVAr"/>
            </div>

            <SectionTitle>💰 Facture Mensuelle {poste} — SRM — {MONTHS_FULL[month]} {year}</SectionTitle>
            <BillDisplay bill={res.bill} smax={smax}/>

            {/* Détail */}
            <details style={{marginTop:16}}>
              <summary style={{cursor:'pointer',color:C.cyan,fontWeight:600,padding:'8px 0'}}>📄 Détail complet de la facture</summary>
              <div style={{background:'#0a1628',borderRadius:8,padding:14,marginTop:8,fontFamily:'IBM Plex Mono',fontSize:'.8rem',color:C.muted,lineHeight:1.8}}>
                {`${MONTHS_FULL[month]} ${year}  |  RPS:${res.bill.rps.toFixed(2)}  |  RDPS:${res.bill.rdps.toFixed(2)}  |  RC(HC):${res.bill.rcHc.toFixed(2)}  |  RC(HN):${res.bill.rcHn.toFixed(2)}  |  RC(HPT):${res.bill.rcHpt.toFixed(2)}  |  Maj:${res.bill.maj.toFixed(2)}  |  Fixes:${res.bill.fixes.toFixed(2)}  |  HT:${res.bill.totalHt.toFixed(2)}  |  TVA 20%:${res.bill.tva.toFixed(2)}  |  Smax:${Math.round(res.maxS)} kVA  |  cosφ:${res.avgPf.toFixed(3)}`}
              </div>
            </details>
          </>
        )
      }
    </div>
  );
}

// ── PAGE HISTOGRAMMES ─────────────────────────────────────────────
function PageHistogrammes({ dataMT01, dataMT02 }) {
  const [poste, setPoste] = useState('MT01');
  const data = poste==='MT01' ? dataMT01 : dataMT02;
  const smax = poste==='MT01' ? T.SMAX_MT01 : T.SMAX_MT02;

  const years = useMemo(()=>{
    if (!data) return [new Date().getFullYear()];
    return [...new Set(data.map(r=>r.year))].sort((a,b)=>b-a);
  }, [data]);
  const [year, setYear] = useState(years[0]);

  const hist = useMemo(()=>data?calcHistogrammes(data,+year,smax):null,[data,year,smax]);

  if (!data) return <AlertBox type="ok">📂 Chargez le fichier CSV {poste} dans la barre latérale.</AlertBox>;

  const pfColors = hist?.map(h=>h.pf>=0.92?C.green:h.pf>=0.8?C.orange:C.red)||[];

  return (
    <div>
      <div style={{display:'flex',gap:16,flexWrap:'wrap',marginBottom:16}}>
        <div>
          <label style={{color:C.muted,fontSize:'.85rem',display:'block',marginBottom:4}}>Poste</label>
          <select value={poste} onChange={e=>setPoste(e.target.value)}>
            <option>MT01</option><option>MT02</option>
          </select>
        </div>
        <div>
          <label style={{color:C.muted,fontSize:'.85rem',display:'block',marginBottom:4}}>Année</label>
          <select value={year} onChange={e=>setYear(+e.target.value)}>
            {years.map(y=><option key={y} value={y}>{y}</option>)}
          </select>
        </div>
      </div>

      <SectionTitle>⚡ Énergie Active / Réactive / Apparente</SectionTitle>
      <div style={{height:320,marginBottom:20}}>
        <ResponsiveContainer>
          <BarChart data={hist}>
            <CartesianGrid strokeDasharray="3 3" stroke={C.border}/>
            <XAxis dataKey="month" stroke={C.muted} tick={{fill:C.muted,fontSize:11}}/>
            <YAxis stroke={C.muted} tick={{fill:C.muted,fontSize:11}}/>
            <Tooltip content={<TT/>}/>
            <Legend/>
            <Bar dataKey="P" name="P actif (kWh)" fill={C.blue} radius={[3,3,0,0]}/>
            <Bar dataKey="Q" name="Q réactif (kVAr)" fill={C.purple} radius={[3,3,0,0]}/>
            <Bar dataKey="S" name="S max (kVA)" fill='#00bcd4' radius={[3,3,0,0]}/>
          </BarChart>
        </ResponsiveContainer>
      </div>

      <SectionTitle>🔄 Facteur de Puissance moyen cos φ</SectionTitle>
      <div style={{height:290,marginBottom:20}}>
        <ResponsiveContainer>
          <BarChart data={hist}>
            <CartesianGrid strokeDasharray="3 3" stroke={C.border}/>
            <XAxis dataKey="month" stroke={C.muted} tick={{fill:C.muted,fontSize:11}}/>
            <YAxis domain={[0,1.05]} stroke={C.muted} tick={{fill:C.muted,fontSize:11}}/>
            <Tooltip content={<TT/>}/>
            <ReferenceLine y={0.8}  stroke={C.red}   strokeDasharray="5 5" label={{value:'Seuil 0.80',fill:C.red,fontSize:11}}/>
            <ReferenceLine y={0.92} stroke={C.green} strokeDasharray="5 5" label={{value:'Objectif 0.92',fill:C.green,fontSize:11}}/>
            <Bar dataKey="pf" name="cos φ" radius={[3,3,0,0]}>
              {hist?.map((_,i)=><Cell key={i} fill={pfColors[i]}/>)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      <SectionTitle>💰 Montant Facture Mensuelle TTC (MAD)</SectionTitle>
      <div style={{height:290,marginBottom:20}}>
        <ResponsiveContainer>
          <BarChart data={hist}>
            <CartesianGrid strokeDasharray="3 3" stroke={C.border}/>
            <XAxis dataKey="month" stroke={C.muted} tick={{fill:C.muted,fontSize:11}}/>
            <YAxis stroke={C.muted} tick={{fill:C.muted,fontSize:11}}/>
            <Tooltip content={<TT/>}/>
            <Bar dataKey="ttc" name="Facture TTC (MAD)" fill='#ad15e5' radius={[3,3,0,0]}/>
          </BarChart>
        </ResponsiveContainer>
      </div>

      <SectionTitle>🕐 Répartition Tarifaire Mensuelle</SectionTitle>
      <div style={{height:290}}>
        <ResponsiveContainer>
          <BarChart data={hist}>
            <CartesianGrid strokeDasharray="3 3" stroke={C.border}/>
            <XAxis dataKey="month" stroke={C.muted} tick={{fill:C.muted,fontSize:11}}/>
            <YAxis stroke={C.muted} tick={{fill:C.muted,fontSize:11}}/>
            <Tooltip content={<TT/>}/>
            <Legend/>
            <Bar dataKey="hc"  name="HC (kWh)"  fill={C.green}  stackId="a"/>
            <Bar dataKey="hn"  name="HN (kWh)"  fill={C.orange} stackId="a"/>
            <Bar dataKey="hpt" name="HPT (kWh)" fill={C.red}    stackId="a" radius={[3,3,0,0]}/>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

// ── PAGE OPTIMISATION ─────────────────────────────────────────────
function PageOptimisation({ dataMT01, dataMT02 }) {
  const [tab, setTab]   = useState('calc');
  // Calculateur
  const [pfAct, setPfAct] = useState(0.75);
  const [pfTgt, setPfTgt] = useState(0.92);
  const [pKw,   setPKw]   = useState(3000);
  const uKv = 20.0;
  // Aide décision
  const [poste, setPoste] = useState('MT01');
  const [result, setResult] = useState(null);
  const data = poste==='MT01' ? dataMT01 : dataMT02;
  const smax = poste==='MT01' ? T.SMAX_MT01 : T.SMAX_MT02;
  const years = useMemo(()=>{
    if (!data) return [new Date().getFullYear()];
    return [...new Set(data.map(r=>r.year))].sort((a,b)=>b-a);
  }, [data]);
  const [year, setYear] = useState(years[0]);

  const condCalc = useMemo(()=>{
    if (pfAct>=pfTgt) return null;
    const tan1 = Math.tan(Math.acos(pfAct));
    const tan2 = Math.tan(Math.acos(pfTgt));
    const qc   = pKw * (tan1 - tan2);
    const cUf  = (qc*1000)/(2*Math.PI*50*uKv**2*1000)*1e6;
    const standards = [500,400,300,200,150,100,50];
    let rem = qc; const bancs = {};
    for (const s of standards) {
      const n = Math.floor(rem/s);
      if (n>0) { bancs[s]=n; rem-=n*s; }
    }
    if (rem>5) bancs[50]=(bancs[50]||0)+1;
    const totalI = Object.entries(bancs).reduce((a,[s,n])=>a+s*n,0);
    const Sa = Math.sqrt(pKw**2+(pKw*tan1)**2);
    const St = Math.sqrt(pKw**2+(pKw*tan2)**2);
    return { qc, cUf, tan1, tan2, bancs, totalI, Sa, St, Qa:pKw*tan1, Qt:pKw*tan2 };
  }, [pfAct,pfTgt,pKw]);

  const analyze = () => {
    if (!data) return;
    const hist = calcHistogrammes(data, +year, smax);
    setResult(aideDecision(hist, smax));
  };

  const tabBtn = (id,label) => (
    <button onClick={()=>setTab(id)} style={{
      padding:'8px 20px',border:'none',borderRadius:6,fontWeight:600,fontSize:'.95rem',
      background:tab===id?C.blue:'transparent',color:tab===id?'#fff':C.muted,
      borderBottom:tab===id?`2px solid ${C.cyan}`:'2px solid transparent',
    }}>{label}</button>
  );

  // Phasor chart data
  const phasorData = condCalc ? [
    {x:0,yAct:0,yTgt:0},
    {x:pKw,yAct:condCalc.Qa,yTgt:condCalc.Qt},
  ] : [];

  return (
    <div>
      <div style={{display:'flex',gap:4,marginBottom:20,borderBottom:`1px solid ${C.border}`,paddingBottom:8}}>
        {tabBtn('calc','🔌 Calculateur Condensateurs')}
        {tabBtn('aide','🧠 Aide à la Décision')}
      </div>

      {tab==='calc' && (
        <>
          <SectionTitle>Calculateur de Compensation cos φ</SectionTitle>
          <div style={{color:C.muted,fontSize:'.9rem',marginBottom:16}}>
            Calcule la puissance réactive à installer pour atteindre le facteur de puissance objectif et éviter les pénalités SRM.
          </div>
          <div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:16,marginBottom:20}}>
            <div>
              <label style={{color:C.muted,fontSize:'.85rem',display:'block',marginBottom:6}}>cos φ actuel : <b style={{color:C.cyan}}>{pfAct.toFixed(2)}</b></label>
              <input type="range" min="0.30" max="1.00" step="0.01" value={pfAct} onChange={e=>setPfAct(+e.target.value)} style={{width:'100%',accentColor:C.cyan}}/>
            </div>
            <div>
              <label style={{color:C.muted,fontSize:'.85rem',display:'block',marginBottom:6}}>cos φ objectif : <b style={{color:C.green}}>{pfTgt.toFixed(2)}</b></label>
              <input type="range" min="0.80" max="1.00" step="0.01" value={pfTgt} onChange={e=>setPfTgt(+e.target.value)} style={{width:'100%',accentColor:C.green}}/>
            </div>
            <div>
              <label style={{color:C.muted,fontSize:'.85rem',display:'block',marginBottom:6}}>Puissance active P (kW)</label>
              <input type="number" min="100" max="20000" step="50" value={pKw} onChange={e=>setPKw(+e.target.value)} style={{width:'100%'}}/>
            </div>
          </div>

          {!condCalc
            ? <AlertBox type="ok">✅ cos φ actuel déjà ≥ objectif — aucun condensateur requis.</AlertBox>
            : (
              <>
                <div style={{display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:10,marginBottom:16}}>
                  <MetricCard label="Qc nécessaire"  value={condCalc.qc.toFixed(1)} unit="kVAr" color={C.purple}/>
                  <MetricCard label="Capacité C"     value={condCalc.cUf.toFixed(4)} unit="μF" color={C.cyan}/>
                  <MetricCard label="tan φ actuel"   value={condCalc.tan1.toFixed(3)} color={C.red}/>
                  <MetricCard label="tan φ objectif" value={condCalc.tan2.toFixed(3)} color={C.green}/>
                </div>

                <SectionTitle>Composition en bancs standards (kVAr)</SectionTitle>
                <div style={{display:'flex',gap:10,flexWrap:'wrap',marginBottom:16}}>
                  {Object.entries(condCalc.bancs).map(([s,n])=>(
                    <div key={s} style={{background:'rgba(0,200,83,0.12)',border:`1px solid ${C.green}`,borderRadius:8,padding:'10px 16px',color:C.green,fontWeight:700}}>
                      {n}×{s} kVAr = {n*s} kVAr
                    </div>
                  ))}
                </div>
                <div style={{background:'rgba(0,149,206,0.12)',border:`1px solid #0094CE`,borderRadius:8,padding:'10px 16px',color:C.teal,marginBottom:16}}>
                  📦 Total installé : <b>{condCalc.totalI.toFixed(0)} kVAr</b> | Besoin : {condCalc.qc.toFixed(0)} kVAr | Tension : {uKv} kV
                </div>

                <SectionTitle>Diagramme Phasorel — Correction cos φ</SectionTitle>
                <div style={{height:260}}>
                  <ResponsiveContainer>
                    <LineChart data={phasorData}>
                      <CartesianGrid strokeDasharray="3 3" stroke={C.border}/>
                      <XAxis dataKey="x" name="P (kW)" stroke={C.muted} tick={{fill:C.muted}}/>
                      <YAxis stroke={C.muted} tick={{fill:C.muted}}/>
                      <Tooltip content={<TT/>}/>
                      <Legend/>
                      <Line dataKey="yAct" name={`S actuel (${condCalc.Sa.toFixed(0)} kVA)`} stroke={C.red} strokeWidth={3} dot={{r:4}}/>
                      <Line dataKey="yTgt" name={`S objectif (${condCalc.St.toFixed(0)} kVA)`} stroke={C.green} strokeWidth={3} dot={{r:4}}/>
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </>
            )
          }
        </>
      )}

      {tab==='aide' && (
        <>
          <SectionTitle>🧠 Aide à la Décision — Stratégie d'Optimisation</SectionTitle>
          <div style={{display:'flex',gap:16,flexWrap:'wrap',alignItems:'flex-end',marginBottom:16}}>
            <div>
              <label style={{color:C.muted,fontSize:'.85rem',display:'block',marginBottom:4}}>Poste</label>
              <select value={poste} onChange={e=>{setPoste(e.target.value);setResult(null);}}>
                <option>MT01</option><option>MT02</option>
              </select>
            </div>
            <div>
              <label style={{color:C.muted,fontSize:'.85rem',display:'block',marginBottom:4}}>Année</label>
              <select value={year} onChange={e=>setYear(+e.target.value)}>
                {years.map(y=><option key={y} value={y}>{y}</option>)}
              </select>
            </div>
            <button onClick={analyze} disabled={!data} style={{
              background:data?C.blue:'#333',color:'#fff',border:'none',padding:'8px 20px',
              borderRadius:6,fontWeight:700,fontSize:'1rem',cursor:data?'pointer':'not-allowed',
            }}>🧠 Analyser</button>
          </div>
          {!data && <AlertBox type="ok">📂 Chargez le fichier CSV {poste}.</AlertBox>}

          {result && (
            <>
              <div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:10,marginBottom:20}}>
                <MetricCard label="cos φ moyen" value={result.avgPf.toFixed(3)} color={result.avgPf>=0.8?C.green:C.red}/>
                <MetricCard label="Taux utilisation S" value={result.utilRate.toFixed(1)+'%'} color={result.utilRate<80?C.green:C.red}/>
                <MetricCard label="% Énergie HPT" value={result.pctHpt.toFixed(1)+'%'} color={result.pctHpt<25?C.green:C.red}/>
              </div>

              <SectionTitle>🎯 Recommandations</SectionTitle>
              {result.recs.map((r,i)=><RecBox key={i} {...r}/>)}

              <SectionTitle>💡 Plan d'Action</SectionTitle>
              <div style={{background:C.card,borderRadius:10,padding:20,border:`1px solid ${C.border}`}}>
                {[
                  ['1. Court terme (1 mois)','Installer batterie condensateurs automatique — correction cos φ ≥ 0.92.',C.red],
                  ['2. Moyen terme (3 mois)','Système GED/EMS — délestage auto + programmation charges en HC.',C.orange],
                  ['3. Long terme (6–12 mois)','Monitoring IoT + révision contrat SRM + autoconsommation solaire.',C.green],
                ].map(([t,d,c])=>(
                  <div key={t} style={{marginBottom:12}}>
                    <span style={{color:c,fontWeight:700}}>{t}</span>
                    <span style={{color:C.text,marginLeft:8}}>{d}</span>
                  </div>
                ))}
                <div style={{marginTop:16,background:'rgba(21,101,192,0.15)',borderRadius:8,padding:'12px 16px',color:C.cyan,fontWeight:600,fontSize:'1.05rem'}}>
                  💰 Économie potentielle estimée : {result.saving.toLocaleString('fr-FR')} MAD/an
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

// ════════════════════════════════════════════════════════════════════
// APP ROOT
// ════════════════════════════════════════════════════════════════════
const NAV = [
  {id:'home',     icon:'🏠',  label:'Accueil'},
  {id:'synop',    icon:'🏭',  label:'Synoptique Usine'},
  {id:'per01',    icon:'📊',  label:'MT01 — Période libre'},
  {id:'per02',    icon:'📊',  label:'MT02 — Période libre'},
  {id:'fac01',    icon:'📋',  label:'Factures MT01'},
  {id:'fac02',    icon:'📋',  label:'Factures MT02'},
  {id:'hist',     icon:'📈',  label:'Histogrammes'},
  {id:'optim',    icon:'⚡',  label:'Optimisation'},
];

export default function App() {
  const [page, setPage]       = useState('home');
  const [dataMT01, setDataMT01] = useState(null);
  const [dataMT02, setDataMT02] = useState(null);
  const [sideOpen, setSideOpen] = useState(true);

  const pageTitle = NAV.find(n=>n.id===page)?.label || '';

  const renderPage = () => {
    switch(page) {
      case 'home':  return <PageHome/>;
      case 'synop': return <PageSynoptique dataMT01={dataMT01} dataMT02={dataMT02}/>;
      case 'per01': return <PagePeriode data={dataMT01} poste="MT01" smax={T.SMAX_MT01}/>;
      case 'per02': return <PagePeriode data={dataMT02} poste="MT02" smax={T.SMAX_MT02}/>;
      case 'fac01': return <PageFactures data={dataMT01} poste="MT01" smax={T.SMAX_MT01}/>;
      case 'fac02': return <PageFactures data={dataMT02} poste="MT02" smax={T.SMAX_MT02}/>;
      case 'hist':  return <PageHistogrammes dataMT01={dataMT01} dataMT02={dataMT02}/>;
      case 'optim': return <PageOptimisation dataMT01={dataMT01} dataMT02={dataMT02}/>;
      default:      return null;
    }
  };

  return (
    <>
      <style>{GS}</style>
      <div style={{display:'flex',minHeight:'100vh',background:C.bg}}>
        {/* Sidebar */}
        <div style={{
          width: sideOpen?260:60, minHeight:'100vh', flexShrink:0, transition:'width .25s',
          background:'linear-gradient(180deg,#0d2137 0%,#1a3a5c 100%)',
          display:'flex',flexDirection:'column',
        }}>
          {/* Brand */}
          <div style={{padding:'20px 16px 12px',borderBottom:`1px solid ${C.border}`}}>
            {sideOpen ? (
              <div style={{textAlign:'center'}}>
                <div style={{fontSize:'1.5rem',fontWeight:900,color:C.cyan,letterSpacing:2}}>⚡ SRM</div>
                <div style={{fontSize:'.75rem',color:C.muted}}>EX-RADEES</div>
                <div style={{fontSize:'.65rem',color:C.dim,marginTop:2}}>Fournisseur d'énergie</div>
              </div>
            ) : <div style={{textAlign:'center',color:C.cyan,fontSize:'1.4rem'}}>⚡</div>}
          </div>

          {/* Toggle */}
          <button onClick={()=>setSideOpen(!sideOpen)} style={{
            background:'none',border:'none',color:C.muted,padding:'8px 16px',textAlign:'right',
          }}>{sideOpen?'◀':'▶'}</button>

          {/* Nav */}
          <nav style={{flex:1,padding:'8px 0'}}>
            {NAV.map(n=>(
              <button key={n.id} onClick={()=>setPage(n.id)} style={{
                display:'flex',alignItems:'center',gap:12,width:'100%',
                padding:sideOpen?'10px 18px':'10px 16px',border:'none',
                background:page===n.id?'rgba(0,229,255,0.12)':'none',
                color:page===n.id?C.cyan:C.muted,
                borderLeft:page===n.id?`3px solid ${C.cyan}`:'3px solid transparent',
                fontSize:'.9rem',fontWeight:page===n.id?700:400,cursor:'pointer',
                transition:'all .15s',textAlign:'left',
              }}>
                <span style={{fontSize:'1rem',flexShrink:0}}>{n.icon}</span>
                {sideOpen && <span style={{whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>{n.label}</span>}
              </button>
            ))}
          </nav>

          {/* File uploads */}
          {sideOpen && (
            <div style={{padding:'12px 16px',borderTop:`1px solid ${C.border}`}}>
              <div style={{color:C.teal,fontWeight:700,fontSize:'.85rem',marginBottom:8}}>📁 Fichiers CSV</div>
              <div style={{marginBottom:10}}>
                <UploadBtn label="CSV Poste MT01" onLoad={setDataMT01}/>
                {dataMT01 && <div style={{color:C.green,fontSize:'.75rem',marginTop:4}}>✅ {dataMT01.length.toLocaleString()} lignes chargées</div>}
              </div>
              <div style={{marginBottom:10}}>
                <UploadBtn label="CSV Poste MT02" onLoad={setDataMT02}/>
                {dataMT02 && <div style={{color:C.green,fontSize:'.75rem',marginTop:4}}>✅ {dataMT02.length.toLocaleString()} lignes chargées</div>}
              </div>
              <div style={{fontSize:'.7rem',color:C.dim,marginTop:10,lineHeight:1.6}}>
                <b style={{color:C.teal}}>Format CSV :</b><br/>
                <code style={{color:'#ccc'}}>Time, source, p0, s, Q, pf</code><br/>
                • Time : timestamp Unix (s)<br/>
                • source : "Network"<br/>
                • p0 : P active (kW)<br/>
                • s : S apparente (kVA)<br/>
                • Q : Q réactive (kVAr)<br/>
                • pf : cos φ
              </div>
            </div>
          )}
        </div>

        {/* Main content */}
        <div style={{flex:1,overflowY:'auto',minWidth:0}}>
          {/* Header */}
          <div style={{
            background:'linear-gradient(90deg,#0d1b2a,#1a2e4a)',
            borderBottom:`1px solid ${C.border}`,
            padding:'14px 28px',display:'flex',alignItems:'center',gap:12,
            position:'sticky',top:0,zIndex:10,
          }}>
            <div style={{fontSize:'1.2rem',fontWeight:700,color:C.text}}>{pageTitle}</div>
            <div style={{flex:1}}/>
            <div style={{fontSize:'.8rem',color:C.dim}}>
              HC=0.7398 · HN=1.0101 · HPT=1.4157 DH/kWh · TVA 20%
            </div>
          </div>

          {/* Page content */}
          <div style={{padding:'24px 28px',maxWidth:1400}}>
            {renderPage()}
          </div>

          {/* Footer */}
          <div style={{borderTop:`1px solid ${C.border}`,padding:'12px 28px',color:C.dim,fontSize:'.75rem',textAlign:'center'}}>
            ⚡ Facturation Énergétique SRM (EX-RADEES) — OCP Green Water | Usine de Dessalement &nbsp;|&nbsp;
            Tarifs MT : HC=0.7398 · HN=1.0101 · HPT=1.4157 DH/kWh &nbsp;|&nbsp; TVA 20% &nbsp;|&nbsp; RPS=427.19 DH/kVA·mois
          </div>
        </div>
      </div>
    </>
  );
}
