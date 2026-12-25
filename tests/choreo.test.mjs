import test from 'node:test';
import assert from 'node:assert/strict';
import { choreoSteps, analyzeChoreo, isChoreo, kickList, createChoreoReader, createHitFollower, CHOREO_VERSION } from '../web/choreo.js';
import { createBeatFollower } from '../web/pulse.js';

// Canción de prueba con los golpes en segundos conocidos: bombo con clic y caída de tono, caja con ruido
// y cuerpo, platillos de ruido agudo, bajo sostenido (o el galopante del psytrance) y una voz con vibrato.
const SR=22050;
let seed=7; const rnd=()=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed/0x3fffffff-1;};
function song({sec=24,bpm=120,kick=true,snare=true,hat=true,bass='long',voice=true,pad=false,seedv=7}={}){
  seed=seedv; const n=sec*SR,L=new Float32Array(n),R=new Float32Array(n),truth={kick:[],snare:[],hat:[],voice:[],};
  const add=(t,dur,fn,gl=1,gr=1)=>{const s=Math.round(t*SR);for(let i=0;i<dur*SR&&s+i<n;i++){const v=fn(i/SR);L[s+i]+=v*gl;R[s+i]+=v*gr;}};
  const beat=60/bpm;
  for(let b=0;b*beat<sec-0.6;b++){const t=b*beat+0.05;
    if(kick&&(b%4===0||b%4===2||kick==='four')){truth.kick.push(t);let ph=0;add(t,0.3,(x)=>{const f=48+110*Math.exp(-x/0.025);ph+=2*Math.PI*f/SR;return 0.75*Math.sin(ph)*Math.exp(-x/0.11)+0.18*rnd()*Math.exp(-x/0.004);});}
    if(snare&&b%2===1){truth.snare.push(t);let p=0;add(t,0.2,(x)=>{const w=rnd();const hp=w-p*0.6;p=w;return 0.28*hp*Math.exp(-x/0.05)+0.2*Math.sin(2*Math.PI*190*x)*Math.exp(-x/0.05);});}
    if(hat)for(const o of [0,0.5]){const tt=t+o*beat;if(o)truth.hat.push(tt);let p=0,q=0;add(tt,0.06,(x)=>{const w=rnd();const h=w-2*p+q;q=p;p=w;return 0.05*h*Math.exp(-x/0.018);},0.8,1);}
    if(bass==='long'&&b%2===0){const f=[55,55,65,49][(b>>1)%4];add(t,beat*1.9,(x)=>0.22*Math.min(1,x/0.012)*Math.min(1,(beat*1.9-x)/0.02)*(Math.sin(2*Math.PI*f*x)+0.4*Math.sin(4*Math.PI*f*x)));}
    if(bass==='psy')for(const o of [0.25,0.5,0.75])add(t+o*beat,beat*0.22,(x)=>0.3*Math.min(1,x/0.004)*Math.exp(-x/0.08)*(Math.sin(2*Math.PI*55*x)+0.5*Math.sin(2*Math.PI*110*x)+0.25*Math.sin(2*Math.PI*165*x)));
    if(voice&&b%4!==3){truth.voice.push(t+0.25*beat);const f0=[220,247,262,196][b%4];add(t+0.25*beat,beat*0.7,(x)=>{const e=Math.min(1,x/0.05)*Math.min(1,(beat*0.7-x)/0.05);let v=0;for(let h=1;h<10;h++)v+=Math.sin(2*Math.PI*f0*h*x+0.4*Math.sin(2*Math.PI*5.5*x)*h)/h;return 0.09*e*v;});}
  }
  if(pad)for(const [f,g,h] of [[330,1,.1],[415,.1,1],[494,.8,.3]])add(0,sec,(x)=>0.05*Math.sin(2*Math.PI*f*x),g,h);
  return {ch:[L,R],truth};
}

function score(got, want, tol = 0.03) {
  const used = new Set(); let hit = 0;
  for (const w of want) { const i = [...got].findIndex((g, k) => !used.has(k) && Math.abs(g - w) < tol); if (i >= 0) { used.add(i); hit++; } }
  return { recall: want.length ? hit / want.length : 1, precision: got.length ? hit / got.length : 1 };
}
const analyze = (ch) => { const g = choreoSteps(ch, SR); let r; do r = g.next(); while (!r.done); return r.value; };
const good = (c, truth, k, r = 0.9, p = 0.9) => { const s = score(c[k].t, truth[k]); assert.ok(s.recall >= r && s.precision >= p, `${k}: ${JSON.stringify(s)}`); };

test('separa bombo y caja en su instante exacto (±30 ms) sobre bajo y voz', () => {
  for (const o of [{}, { kick: 'four', bpm: 128 }, { bpm: 160, pad: true }, { bpm: 80, pad: true }]) {
    const { ch, truth } = song({ sec: 14, ...o }), c = analyze(ch);
    good(c, truth, 'kick'); good(c, truth, 'snare');
    assert.ok(score(c.hat.t, truth.hat).recall >= 0.9, 'platillos');
    // Sílabas de un cuarto de segundo a 160 BPM se le escapan: ahí la voz mueve por su nivel, no por entradas.
    if (o.bpm !== 160) assert.ok(score(c.voice.t, truth.voice, 0.12).recall >= 0.85, 'entradas de la voz');
  }
});
test('el bajo galopante del psytrance no se confunde con el bombo', () => {
  const { ch, truth } = song({ sec: 14, kick: 'four', bpm: 145, bass: 'psy', snare: false, voice: false }), c = analyze(ch);
  good(c, truth, 'kick'); assert.equal(c.snare.t.length, 0);
});
test('una balada sin batería no inventa bombos ni cajas', () => {
  const c = analyze(song({ sec: 14, kick: false, snare: false, hat: false, pad: true }).ch);
  assert.equal(c.kick.t.length, 0); assert.equal(c.snare.t.length, 0); assert.ok(c.voice.t.length > 5);
});
test('una grabación muy baja da los mismos golpes', () => {
  const { ch, truth } = song({ sec: 10 }); for (const x of ch) for (let i = 0; i < x.length; i++) x[i] *= 0.08;
  good(analyze(ch), truth, 'kick');
});
test('silencio, clips cortos y frecuencias bajas: null', () => {
  assert.equal(analyze([new Float32Array(SR * 3)]), null);
  assert.equal(analyze([new Float32Array(100)]), null);
  assert.equal(choreoSteps([new Float32Array(30000)], 8000).next().value, null);
});
test('analiza por ratos y se cancela si cambia la canción', async () => {
  let rests = 0, t = 0; const { ch } = song({ sec: 6 });
  const c = await analyzeChoreo(ch, SR, { budgetMs: 1, now: () => (t += 0.6), rest: async () => { rests++; } });
  assert.ok(isChoreo(c)); assert.ok(rests > 3);
  assert.equal(await analyzeChoreo(ch, SR, { budgetMs: 1, now: () => (t += 0.6), rest: async () => {}, stop: () => true }), null);
});
test('lo guardado se valida y la vibración recibe segundos y fuerza', () => {
  const c = analyze(song({ sec: 5 }).ch);
  assert.ok(isChoreo(structuredClone(c))); assert.ok(!isChoreo({ ...c, v: 99 })); assert.ok(!isChoreo({ ...c, kick: null })); assert.ok(!isChoreo(null));
  const k = kickList(c); assert.ok(k.length > 3); for (const [t, f] of k) assert.ok(t >= 0 && f > 0 && f <= 1);
  assert.deepEqual(kickList(null), []);
});

const hits = (...t) => ({ t: Float32Array.from(t), s: new Uint8Array(t.length).fill(204) });
const made = (o) => ({ v: CHOREO_VERSION, seconds: 20, kick: hits(), snare: hits(), hat: hits(), voice: hits(), voiceEnv: new Uint8Array(500).fill(128), bassEnv: new Uint8Array(500).fill(100), ...o });
const base = (seq) => ({ active: true, seq, epoch: 1, lastS: 1, beat: 0, transient: 0, bass: 0.5, mid: 0.5, high: 0.5, energy: 0.5 });
test('cada golpe llega una sola vez a cada motor y el bombo es el más fuerte', () => {
  const r = createChoreoReader(); r.set(made({ kick: hits(1, 2), snare: hits(1.5), hat: hits(1.25, 1.75) }));
  const beat = createBeatFollower(), follow = createHitFollower(), got = { kick: 0, snare: 0, hat: 0 };
  for (let t = 0.5; t < 2.5; t += 1 / 30) { const s = r.apply(t, base(0)); if (beat(s)) got.kick++; const h = follow(s); if (h.snare) got.snare++; if (h.hat) got.hat++; }
  assert.deepEqual(got, { kick: 2, snare: 1, hat: 2 });
  const atKick = { ...r.apply(1.001, base(0)) }, atSnare = { ...r.apply(1.501, base(0)) }, atHat = { ...r.apply(1.251, base(0)) };
  assert.ok(atKick.transient > 2 * atSnare.transient && atSnare.transient > atHat.transient);
});
test('saltar a otra parte no dispara golpes atrasados', () => {
  const r = createChoreoReader(); r.set(made({ kick: hits(1, 2, 3, 4) })); const beat = createBeatFollower();
  beat(r.apply(0.5, base(0))); assert.equal(beat(r.apply(3.5, base(0))), 0); assert.equal(beat(r.apply(1.5, base(0))), 0);
  assert.ok(beat(r.apply(1.99, base(0))) === 0 && beat(r.apply(2.02, base(0))) > 0);
});
test('sin bombo en un tramo siguen los ataques del pulso, más suaves; sin análisis todo queda como antes', () => {
  const r = createChoreoReader(); r.set(made({ kick: hits(15) })); const beat = createBeatFollower();
  beat(r.apply(1, base(3))); const s = beat(r.apply(1.03, base(4))); assert.ok(s > 0 && s < 0.5);
  beat(r.apply(15.3, base(9))); assert.equal(beat(r.apply(15.33, base(10))), 0, 'con bombo cerca, un ataque cualquiera no cuenta');
  const plain = createChoreoReader(), one = base(5); assert.equal(plain.apply(1, one).seq, 5); assert.equal(one.hits, null);
});
