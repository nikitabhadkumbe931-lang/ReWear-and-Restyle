import React, { useEffect, useMemo, useState } from 'react';
import { Routes, Route, Link, NavLink, Navigate, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, BarChart3, Leaf, LogOut, Package, PlusCircle, ShoppingBag, Store, Trash2, ShieldCheck, UserRound, TrendingUp } from 'lucide-react';

const BASE = import.meta.env.VITE_API_URL || '';
const API = `${BASE}/api`;
const CATS = ['T-Shirts','Shirts','Jeans','Trousers','Jackets','Dresses','Sweaters','Hoodies','Coats','Shorts','Sportswear','Other'];
const img = (x) => x ? `${BASE}${x}` : '';
let rzpLoading;
function loadRazorpay(){ if(window.Razorpay) return Promise.resolve(); if(!rzpLoading) rzpLoading=new Promise((ok,no)=>{const sc=document.createElement('script');sc.src='https://checkout.razorpay.com/v1/checkout.js';sc.onload=ok;sc.onerror=()=>no(new Error('Could not load the payment window. Check your internet and retry.'));document.body.appendChild(sc);}); return rzpLoading; }
async function payOnline({cfg,order,prefill,token,onPaid,onDismiss,onError}){
  try{ await loadRazorpay();
    new window.Razorpay({key:cfg.razorpay_key,order_id:order.razorpay_order_id,amount:order.amount,currency:'INR',name:'ReWear & Restyle',prefill,
      handler:async(r)=>{try{await api('/payments/verify',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify(r)});onPaid();}catch(e){onError(e.message);}},
      modal:{ondismiss:onDismiss}}).open();
  }catch(e){onError(e.message);}
}
const sess = () => JSON.parse(localStorage.getItem('rw_session') || 'null');
const money = (n) => `₹${Number(n || 0).toFixed(0)}`;
const kg = (n) => `${Number(n || 0).toFixed(1)} kg`;









async function api(path, options = {}) {
  const r = await fetch(`${API}${path}`, options);
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(d.message || 'Something went wrong'); e.code = d.code; e.data = d; throw e; }
  return d;
}

function Header({ s, out }) {
  const [n,setN]=useState(0);
  useEffect(()=>{ if(!s){setN(0);return;} const f=()=>api('/notifications',{headers:{Authorization:`Bearer ${s.token}`}}).then(d=>setN(d.unread)).catch(()=>{}); f(); const t=setInterval(f,20000); window.addEventListener('rw-notif',f); return ()=>{clearInterval(t);window.removeEventListener('rw-notif',f);}; },[s?.token]);
  return <header>
    <Link className="brand" to="/"><b>R</b> ReWear & Restyle</Link>
    <nav>
      <NavLink to="/shop">Marketplace</NavLink>
      <NavLink to="/impact">Our impact</NavLink>
      {s && <NavLink to={`/dashboard/${s.user.role}`}>Dashboard{n>0&&<span className="badge">{n}</span>}</NavLink>}
      {(!s || s.user.role === 'buyer') && <NavLink to="/cart">Cart</NavLink>}
      {s ? <button onClick={out}><LogOut size={15}/> Logout</button> : <><NavLink to="/login">Login</NavLink><NavLink to="/register">Register</NavLink></>}
    </nav>
  </header>;
}

function Layout({ children, s, out }) {
  return <><Header s={s} out={out}/><main>{children}</main><footer><b>ReWear & Restyle</b><span><Leaf size={18}/> Give pre-loved clothes another life.</span></footer></>;
}

function Home() {
  const [tot,setTot]=useState(null); useEffect(()=>{api('/impact/summary').then(setTot).catch(()=>{});},[]);
  const facts=[['8–10%','of global greenhouse gas emissions are attributed to fashion in widely cited estimates'],['~2,700 L','of water is estimated to go into making one cotton shirt (World Resources Institute figure)'],['~92 million t','of textile waste is estimated to be produced worldwide every year'],['1–3 kg','of CO₂e avoided per garment reused, in estimates from resale platforms and EU reuse research']];
  return <><section className="hero"><div><small>PRE-LOVED • LOWER IMPACT</small><h1>Wear it again.<br/><em>Change the story.</em></h1><p>Buy and sell pre-loved clothing and see an estimated CO₂e benefit with every order.</p><div className="actions"><Link className="btn" to="/shop">Explore marketplace <ArrowRight size={17}/></Link><Link className="btn secondary" to="/register">Start selling</Link></div></div><div className="heroCard"><Leaf size={45}/><h2>Circular fashion, made simple.</h2><p>Every second-hand purchase keeps a garment out of landfill and avoids the emissions of making a new one.</p><div className="impactMini"><b>{tot&&tot.total_kg>0?`${kg(tot.total_kg)} CO₂e avoided by our community so far`:'Track your CO₂e saved'}</b><span>Estimated per item · <Link to="/impact" style={{textDecoration:'underline'}}>how we calculate it</Link></span></div></div></section>
  <section className="awareness"><div className="page"><small>WHY IT MATTERS</small><h2>Fashion has a carbon problem.</h2><p className="muted">Making new clothes takes energy, water and chemicals. Extending a garment's life is one of the simplest things you can do to cut your footprint.</p>
    <div className="facts">{facts.map(([n,t])=><div key={n} className="fact"><b>{n}</b><span>{t}</span></div>)}</div>
    <div className="how"><div><b>1. Buy pre-loved</b><span>Each order shows the CO₂e you avoided.</span></div><div><b>2. Sell what you don't wear</b><span>Give clothes a second owner instead of a landfill.</span></div><div><b>3. Watch it add up</b><span>Your dashboard tracks your personal impact.</span></div></div>
    <p className="smallText muted">These are widely cited estimates and they vary by source. Savings shown on listings are calculated with our published method. <Link to="/impact" style={{textDecoration:'underline'}}>See how it works</Link>.</p></div></section></>;
}

function Forgot({reset}) {
  const [f,setF]=useState({email:'',password:''}),[m,setM]=useState(''),[err,setErr]=useState('');
  async function go(e){e.preventDefault();setErr('');try{const t=new URLSearchParams(location.search).get('token');const d=await api(reset?'/auth/reset':'/auth/forgot',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(reset?{token:t,password:f.password}:{email:f.email})});setM(d.message);}catch(e){setErr(e.message);}}
  return <section className="auth"><form onSubmit={go}><h1>{reset?'Set new password':'Forgot password'}</h1>{reset?<label>New password<input required type="password" minLength="8" value={f.password} onChange={e=>setF({...f,password:e.target.value})}/></label>:<label>Email<input required type="email" value={f.email} onChange={e=>setF({...f,email:e.target.value})}/></label>}{err&&<p className="err">{err}</p>}{m&&<p className="ok">{m}</p>}<button className="btn">Submit</button><p><Link to="/login">Back to login</Link></p></form></section>;
}

function Auth({ type, setS }) {
  const nav = useNavigate();
  const [f, setF] = useState({ name:'', email:'', password:'', role:'buyer', phone:'', channel:'email' });
  const [cfg, setCfg] = useState({}), [sent, setSent] = useState(''), [step, setStep] = useState('form'), [otp, setOtp] = useState(''), [wait, setWait] = useState(0);
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false), [ok, setOk] = useState('');
  useEffect(()=>{api('/config').then(setCfg).catch(()=>{});},[]);
  useEffect(()=>{ if(wait<=0) return; const t=setTimeout(()=>setWait(w=>w-1),1000); return ()=>clearTimeout(t); },[wait]);
  const finish = (d) => { localStorage.setItem('rw_session', JSON.stringify(d)); setS(d); nav(`/dashboard/${d.user.role}`); };
  async function go(e) {
    e.preventDefault(); setErr(''); setOk(''); setBusy(true);
    try {
      const d = await api(`/auth/${type}`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(type === 'login' ? {email:f.email,password:f.password} : f) });
      if (type === 'register') { if (!d.verify_required) { setOk(d.message); return; } setSent(d.sent_to); setStep('otp'); setOk(d.message); setWait(60); return; }
      finish(d);
    } catch (e) {
      setErr(e.message);
    } finally { setBusy(false); }
  }
  async function verify(e) {
    e.preventDefault(); setErr(''); setBusy(true);
    try { finish(await api('/auth/verify-otp', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ email:f.email, otp }) })); }
    catch (e) { setErr(e.message); } finally { setBusy(false); }
  }
  async function resend() {
    setErr(''); setOk('');
    try { const d = await api('/auth/resend-otp', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ email:f.email }) }); setOk(d.message); setWait(60); }
    catch (e) { setErr(e.message); }
  }
  if (step === 'otp') return <section className="auth"><form onSubmit={verify}><small>ONE MORE STEP</small><h1>Verify your account</h1>
    <p className="muted">Enter the 6-digit code sent to <b>{sent||f.email}</b>. <b>Your account is created only after you verify.</b> The code expires in 10 minutes.</p>
    <label>Verification code<input required autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength="6" value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,''))} style={{letterSpacing:'8px',fontSize:24,textAlign:'center'}}/></label>
    {err && <p className="err">{err}</p>}{ok && <p className="ok">{ok}</p>}
    <button className="btn" disabled={busy || otp.length!==6}>{busy ? 'Checking...' : 'Verify & continue'}</button>
    <p><button type="button" onClick={resend} disabled={wait>0} style={{textDecoration:'underline',color:'#315c45'}}>{wait>0?`Resend code in ${wait}s`:'Resend code'}</button> · <button type="button" onClick={()=>{setStep('form');setOtp('');setOk('');setErr('');}} style={{textDecoration:'underline'}}>Change details</button></p>
  </form></section>;
  return <section className="auth"><form onSubmit={go}><small>{type === 'login' ? 'WELCOME BACK' : 'JOIN REWEAR'}</small><h1>{type === 'login' ? 'Login' : 'Create account'}</h1>
    {type === 'register' && <><label>Name<input required value={f.name} onChange={e=>setF({...f,name:e.target.value})}/></label><label>Account type<select value={f.role} onChange={e=>setF({...f,role:e.target.value})}><option value="buyer">Buyer</option><option value="seller">Seller</option></select></label></>}
    <label>Email<input required type="email" value={f.email} onChange={e=>setF({...f,email:e.target.value})}/></label>
    {type === 'register' && <><label>Mobile number<input required inputMode="numeric" pattern="[6-9][0-9]{9}" maxLength="10" title="10-digit Indian mobile number" value={f.phone} onChange={e=>setF({...f,phone:e.target.value.replace(/\D/g,'')})}/></label>
      <label>Send my verification code to my<select value={f.channel} onChange={e=>setF({...f,channel:e.target.value})}>{cfg.otp_email!==false&&<option value="email">Email</option>}{cfg.otp_phone&&<option value="phone">Mobile number (SMS)</option>}</select></label></>}
    <label>Password<input required type="password" minLength="8" title="8+ characters, letters and numbers" value={f.password} onChange={e=>setF({...f,password:e.target.value})}/></label>
    {err && <p className="err">{err}</p>}{ok && <p className="ok">{ok}</p>}<button className="btn" disabled={busy}>{busy ? 'Please wait...' : type === 'login' ? 'Login' : 'Create account'}</button>
    <p>{type === 'login' ? <><Link to="/register">Create an account</Link> · <Link to="/forgot">Forgot password?</Link></>  : <Link to="/login">Already registered? Login</Link>}</p>
  </form></section>;
}

function Impact() {
  const [m,setM]=useState(null), [tot,setTot]=useState(null);
  useEffect(()=>{api('/impact/methodology').then(setM).catch(()=>{});api('/impact/summary').then(setTot).catch(()=>{});},[]);
  const P=m?.params;
  const src=[['Green Story / thredUP: how second-hand vs. new clothing footprints are compared','https://www.thredup.com/bg/p/our-eco-stats'],['Beni: the savings formula (production + retail + end-of-life) × replacement × displacement − resale operations','https://joinbeni.com/post/how-we-calculate-impact-at-beni'],['WRAP displacement benchmark of 54%, as used by SATCoL','https://www.salvationist.org.uk/articles/satcol-sustainable-fashion-survey-second-hand-success'],['Depop / WRAP: 3 in 5 second-hand purchases displace a new one','https://www.theindustry.fashion/depop-reveals-second-hand-fast-fashion-is-displacing-new-purchases/'],['Vinted study: about 1.25 kg CO₂e saved per second-hand item (2 kg for women’s jeans)','https://www.just-style.com/features/explainer-how-vinted-is-changing-the-second-hand-fashion-market/'],['EuRIC: about 3 kg CO₂e saved per good-quality garment reused','https://www.just-style.com/news/global-textile-recycling-plea-as-secondhand-clothes-deemed-70x-more-sustainable'],['Jeans footprint range 11–22 kg CO₂e (Carbonfact)','https://www.carbonfact.com/carbon-footprint/jeans'],['T-shirt footprint range 4.5–8.5 kg CO₂e (Arbor)','https://www.arbor.eco/carbon-footprint/t-shirt']];
  return <section className="page"><small>OUR IMPACT</small><h1>How we calculate CO₂e avoided.</h1>
    <p className="muted" style={{maxWidth:720}}>Making a new garment creates greenhouse gas emissions (fibre, spinning, dyeing, sewing, shipping). When you buy a pre-loved item <i>instead of</i> a new one, part of that footprint is avoided. We show that as an <b>estimate</b> in kg of CO₂ equivalent (CO₂e).</p>
    {tot&&tot.total_kg>0&&<div className="impactBanner"><Leaf/><div><b>{kg(tot.total_kg)} CO₂e avoided so far</b><span>Across {tot.orders} order(s) on ReWear, using the method below.</span></div></div>}
    <div className="panel wide"><h2>The formula</h2>
      <p><b>CO₂e avoided = footprint of a new item × displacement × replacement − delivery of the resale</b></p>
      <ul>
        <li><b>Footprint of a new item</b>: emissions from producing one new garment of that category (table below).</li>
        <li><b>Displacement ({P?Math.round(P.displacement*100):54}%)</b>: not every second-hand purchase stops someone buying something new. Studies put this at roughly 54–72%; we use the cautious end.</li>
        <li><b>Replacement ({P?Math.round(P.replacement*100):50}%)</b>: a used garment has less life left than a new one, so we count only about half of the new item’s footprint. This is our own assumption.</li>
        <li><b>Delivery of the resale ({P?P.opsKg:0.3} kg)</b>: packaging and courier emissions of sending the pre-loved item. Also our assumption.</li>
      </ul></div>
    <div className="panel wide" style={{marginTop:16,overflowX:'auto'}}><h2>Per category</h2>
      <table className="impactTable"><thead><tr><th>Category</th><th>New item (kg CO₂e)</th><th>Avoided by buying pre-loved</th></tr></thead><tbody>{m?.rows.map(r=><tr key={r.category}><td>{r.category}</td><td>{r.new_kg}</td><td><b>{r.avoided_kg} kg</b></td></tr>)}</tbody></table>
      <p className="smallText muted">The “new item” values are taken from the <i>low end</i> of published ranges so we do not overstate the benefit.</p></div>
    <div className="panel wide" style={{marginTop:16}}><h2>What this is — and is not</h2>
      <ul><li>It is an <b>estimate by category</b>, not a measurement of your exact garment. Fabric, brand and country of manufacture change the real number.</li><li>Published footprints for the same garment differ several times over between studies, so treat the totals as a guide.</li><li>The seller cannot change this number: it is calculated by our server from the category.</li><li>Second-hand still has an impact (delivery, packaging), which is why we subtract it.</li></ul></div>
    <div className="panel wide" style={{marginTop:16}}><h2>Where the numbers come from</h2><ul>{src.map(([t,u])=><li key={u}><a href={u} target="_blank" rel="noreferrer" style={{textDecoration:'underline'}}>{t}</a></li>)}</ul></div>
  </section>;
}

function Protected({s, children}) { return s ? children : <Navigate to="/login" replace state={{from: location.pathname}}/>; }

function Shop() {
  const [p,setP]=useState([]), [cat,setCat]=useState('All'), [loading,setLoading]=useState(true), [err,setErr]=useState('');
  useEffect(()=>{api('/products').then(setP).catch(e=>setErr(e.message)).finally(()=>setLoading(false));},[]);
  const visible = useMemo(()=>p.filter(x=>cat==='All'||x.category===cat),[p,cat]);
  return <section className="page"><div className="sectionTop"><div><small>MARKETPLACE</small><h1>Find something worth rewearing.</h1><p className="muted">Every listing shows an estimated CO₂e benefit.</p></div></div>
    <div className="chips"><button className={cat==='All'?'selected':''} onClick={()=>setCat('All')}>All</button>{CATS.map(c=><button className={cat===c?'selected':''} key={c} onClick={()=>setCat(c)}>{c}</button>)}</div>
    {loading && <p>Loading marketplace...</p>}{err && <p className="err">{err}</p>}{!loading && !visible.length && <div className="empty"><Store size={28}/><h2>No listings in this category yet.</h2><p>Try another category or add the first listing as a seller.</p></div>}
    <div className="grid">{visible.map(x=><article key={x.id}><Link to={`/shop/${x.id}`}><div className="pic">{x.image_url?<img src={img(x.image_url)} alt={x.title}/>:x.category}</div></Link><div className="cardBody"><small>{x.brand ? `${x.brand} • ` : ''}{x.category} • {x.status === 'sold' ? 'Sold' : 'Available'}</small><h3>{x.title}</h3><p>{money(x.price)} · Size {x.size}</p><span className="co2">~{kg(x.co2e_kg)} CO₂e avoided</span></div></article>)}</div>
  </section>;
}

function Detail({s}) {
  const {id}=useParams(), [p,setP]=useState(), [err,setErr]=useState('');
  useEffect(()=>{api('/products').then(x=>setP(x.find(v=>String(v.id)===id))).catch(e=>setErr(e.message));},[id]);
  if(err) return <section className="page"><p className="err">{err}</p></section>;
  if(!p) return <section className="page">Loading...</section>;
  async function add(){if(!s)return;try{await api('/cart/items',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${s.token}`},body:JSON.stringify({product_id:p.id})});alert('Added to your cart');}catch(e){alert(e.message);}}
  return <section className="detail page"><div className="bigpic">{p.image_url?<img src={img(p.image_url)} alt={p.title}/>:p.category}</div><div><small>{p.category}</small><h1>{p.title}</h1><h2>{money(p.price)} {p.original_price&&<s className="muted" style={{fontSize:16}}>{money(p.original_price)}</s>}</h2><p><span className="soldBadge"><ShieldCheck size={13}/> Checked by ReWear</span></p><p>{p.description || 'A pre-loved clothing item ready for another life.'}</p><p>{p.brand&&<>Brand: {p.brand}<br/></>}Condition: {p.condition_text}<br/>Worn: {p.times_worn ?? 0} time(s)<br/>Size: {p.size}<br/>Seller: {p.seller_name}</p>{p.video_url&&<video className="detailVideo" src={img(p.video_url)} controls preload="metadata"/>}<div className="impact"><Leaf/><div><b>Estimated CO₂e avoided: {kg(p.co2e_kg)}</b><small>Calculated for this category with our published method. <Link to="/impact" style={{textDecoration:'underline'}}>How is this worked out?</Link></small></div></div>{p.status === 'sold' ? <span className="soldBadge">Sold</span> : s?.user.role==='buyer' ? <button className="btn" onClick={add}>Add to cart</button> : <span className="muted">Buyer accounts can add items to cart.</span>}</div></section>;
}

function Guard({s,r,children}) { return s?.user.role===r ? children : <Navigate to="/login" replace/>; }
function DashboardRedirect({s}) { return s ? <Navigate to={`/dashboard/${s.user.role}`} replace/> : <Navigate to="/login" replace/>; }

function AuthImg({s,orderId,kind,alt}) {
  const [url,setUrl]=useState(''), [bad,setBad]=useState(false);
  useEffect(()=>{let u,dead=false;fetch(`${API}/orders/${orderId}/photo/${kind}`,{headers:{Authorization:`Bearer ${s.token}`}}).then(r=>{if(!r.ok)throw 0;return r.blob();}).then(b=>{if(dead)return;u=URL.createObjectURL(b);setUrl(u);}).catch(()=>setBad(true));return()=>{dead=true;if(u)URL.revokeObjectURL(u);};},[orderId,kind,s.token]);
  if(bad) return <small className="muted">Photo unavailable</small>;
  return url?<a href={url} target="_blank" rel="noreferrer" title="Open full size"><img className="proofImg" src={url} alt={alt}/></a>:<div className="proofImg skeleton"/>;
}

function Notifications({s}) {
  const [d,setD]=useState({items:[],unread:0}); const H={Authorization:`Bearer ${s.token}`};
  const load=()=>api('/notifications',{headers:H}).then(setD).catch(()=>{});
  useEffect(()=>{load();const t=setInterval(load,20000);return()=>clearInterval(t);},[s.token]);
  async function readAll(){await api('/notifications/read',{method:'POST',headers:H}).catch(()=>{});load();window.dispatchEvent(new Event('rw-notif'));}
  if(!d.items.length) return null;
  return <div className="panel wide" style={{marginBottom:16}}><div className="panelTitle"><h2>Notifications {d.unread>0&&<span className="badge">{d.unread} new</span>}</h2>{d.unread>0&&<button onClick={readAll} style={{textDecoration:'underline'}}>Mark all read</button>}</div>
    {d.items.slice(0,5).map(n=><div key={n.id} className={n.is_read?'nrow':'nrow unread'}><span>{n.message}</span><small>{new Date(n.created_at).toLocaleString()}</small></div>)}</div>;
}

function ShipForm({o,s,cfg,done,onError}) {
  const [c,setC]=useState(''), [awb,setAwb]=useState(''), [file,setFile]=useState(null), [busy,setBusy]=useState(false);
  async function go(e){e.preventDefault();setBusy(true);const fd=new FormData();fd.append('courier',c||cfg.couriers[0]);fd.append('tracking_no',awb);fd.append('parcel',file);
    try{await api(`/orders/${o.id}/ship`,{method:'POST',headers:{Authorization:`Bearer ${s.token}`},body:fd});done();}catch(er){onError(er.message);}finally{setBusy(false);}}
  return <form className="shipForm" onSubmit={go}><b>Handed the parcel to a courier? Mark it as shipped</b>
    <div className="two"><label>Courier partner<select value={c||cfg.couriers[0]||''} onChange={e=>setC(e.target.value)}>{cfg.couriers.map(x=><option key={x}>{x}</option>)}</select></label><label>Tracking / AWB number<input required value={awb} onChange={e=>setAwb(e.target.value.trim())}/></label></div>
    <label>Photo of the packed parcel (the buyer will see it)<input required type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>setFile(e.target.files?.[0]||null)}/></label>
    <button className="btn" disabled={busy||!file||!awb}>{busy?'Uploading...':'Mark as shipped'}</button></form>;
}

function ReceiveForm({x,s,done,onError}) {
  const [open,setOpen]=useState(false), [file,setFile]=useState(null), [busy,setBusy]=useState(false);
  async function go(e){e.preventDefault();setBusy(true);const fd=new FormData();fd.append('proof',file);
    try{await api(`/orders/${x.id}/delivered`,{method:'POST',headers:{Authorization:`Bearer ${s.token}`},body:fd});alert('Thanks! Delivery confirmed and the seller has been notified.');done();}catch(er){onError(er.message);}finally{setBusy(false);}}
  if(!open) return <button className="btn" onClick={()=>setOpen(true)}>Product delivered — I received it</button>;
  return <form className="shipForm" onSubmit={go}><b>Confirm you received order #{x.id}</b><p className="smallText muted">Upload a photo of the parcel you received. It is sent to the seller as proof of delivery.</p>
    <input required type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>setFile(e.target.files?.[0]||null)}/>
    <div className="actions" style={{marginTop:10}}><button className="btn" disabled={busy||!file}>{busy?'Sending...':'Confirm delivery & send photo'}</button><button type="button" className="btn secondary" onClick={()=>setOpen(false)}>Not yet</button></div></form>;
}

function Buyer({s}) {
  const [o,setO]=useState([]), [loading,setLoading]=useState(true), [err,setErr]=useState(''), [cfg,setCfg]=useState({});
  const H={Authorization:`Bearer ${s.token}`};
  const load=()=>api('/orders',{headers:H}).then(setO).catch(e=>setErr(e.message)).finally(()=>setLoading(false));
  useEffect(()=>{load();api('/config').then(setCfg).catch(()=>{});},[s.token]);
  const live=o.filter(x=>x.status!=='Cancelled');
  const co2=live.reduce((a,x)=>a+Number(x.co2e_saved||0),0), spend=live.reduce((a,x)=>a+Number(x.total_amount||0),0);
  async function cancel(x){ if(!confirm(`Cancel order #${x.id}?`)) return; try{ const d=await api(`/orders/${x.id}/cancel`,{method:'POST',headers:H}); if(d.payment_status==='Refund Due') alert('Order cancelled. Your payment will be refunded by our team.'); load(); }catch(e){setErr(e.message);} }
  async function pay(x){ setErr(''); try{ const d=await api(`/orders/${x.id}/pay`,{method:'POST',headers:H}); payOnline({cfg,order:d,prefill:{name:x.ship_name,contact:x.ship_phone,email:s.user.email},token:s.token,onPaid:load,onDismiss:()=>{},onError:setErr}); }catch(e){setErr(e.message);} }
  return <section className="page"><div className="dashboardHead"><div><small>BUYER DASHBOARD</small><h1>Welcome, {s.user.name}.</h1><p className="muted">Track purchases and the estimated CO₂e benefit from your rewear choices.</p></div><Link className="btn" to="/shop"><Store size={17}/> Browse marketplace</Link></div>
    <div className="stats"><Stat icon={<ShoppingBag/>} value={live.length} label="Orders"/><Stat icon={<Leaf/>} value={kg(co2)} label="CO₂e avoided"/><Stat icon={<TrendingUp/>} value={money(spend)} label="Total spent"/><Stat icon={<UserRound/>} value={s.user.role} label="Account type"/></div>
    <Notifications s={s}/>
    <div className="panel wide"><div className="panelTitle"><h2>My orders</h2><Link to="/shop">Continue shopping →</Link></div>{err&&<p className="err">{err}</p>}{loading?<p>Loading orders...</p>:o.length===0?<div className="empty small"><Package/><p>No orders yet. Your first rewear purchase will appear here.</p></div>:o.map(x=><div className="row" key={x.id}><Package/><span><b>Order #{x.id}</b><br/><small>{x.items} · sold by {x.seller_name}</small></span><span>{money(x.total_amount)}</span><span>{kg(x.co2e_saved)} CO₂e</span><span className="status">{x.status}</span><span className="status pay">{x.payment_method==='COD'?'Cash on delivery':'Online'} · {x.payment_status}</span>
      {x.status==='Awaiting Payment'&&<button className="btn" onClick={()=>pay(x)}>Pay now</button>}{['Awaiting Payment','Placed','Confirmed'].includes(x.status)&&<button onClick={()=>cancel(x)} style={{textDecoration:'underline'}}>Cancel order</button>}
      {x.courier&&<p className="smallText" style={{width:'100%',margin:'4px 0 0'}}>Shipped via <b>{x.courier}</b> · Tracking no. <b>{x.tracking_no}</b> (search this number on the courier’s website)</p>}
      {x.has_ship_photo&&<div className="proofBox"><small>Parcel photo from the seller</small><AuthImg s={s} orderId={x.id} kind="parcel" alt="Parcel photo from seller"/></div>}
      {x.status==='Shipped'&&<ReceiveForm x={x} s={s} done={load} onError={setErr}/>}
      {x.status==='Delivered'&&<p className="smallText" style={{width:'100%',margin:'4px 0 0'}}>Delivered{x.delivered_at?` on ${new Date(x.delivered_at).toLocaleDateString()}`:''}. You confirmed receipt.</p>}
      {x.has_proof&&<div className="proofBox"><small>Your delivery photo</small><AuthImg s={s} orderId={x.id} kind="proof" alt="Your delivery photo"/></div>}
      {x.payment_status==='Refund Due'&&<p className="smallText" style={{width:'100%',margin:'4px 0 0'}}>Your refund is being processed by our team.</p>}
      <Track o={x}/></div>)}</div>
  </section>;
}
function Track({o}) {
  const steps=['Placed','Confirmed','Shipped','Delivered']; const cancelled=o.status==='Cancelled'; const idx=steps.indexOf(o.status);
  return <div className="track">{cancelled?<span className="err">Order cancelled</span>:steps.map((t,i)=><div key={t} className={i<=idx?'step done':'step'}><i/><span>{t}</span></div>)}</div>;
}
function Stat({icon,value,label}) { return <div className="statCard">{icon}<b>{value}</b><span>{label}</span></div>; }

const EMPTY={title:'',brand:'',category:'T-Shirts',size:'M',condition_text:'Good',original_price:'',price:'',times_worn:'0',description:''};
const BADGE={pending:['Pending review','#fff4d6'],approved:['Live on marketplace','#e2f0e4'],rejected:['Rejected','#fdE3de']};
const auth = (s) => ({ Authorization: `Bearer ${s.token}` });
async function openInvoice(s, id) {
  const w = window.open('', '_blank');
  try {
    const r = await fetch(`${API}/products/${id}/invoice`, { headers: auth(s) });
    if (!r.ok) throw new Error('Could not load invoice');
    w.location = URL.createObjectURL(await r.blob());
  } catch (e) { w.close(); alert(e.message); }
}

function Seller({s}) {
  const [p,setP]=useState([]), [stats,setStats]=useState(null), [f,setF]=useState(EMPTY), [files,setFiles]=useState({image:null,invoice:null,video:null}), [msg,setMsg]=useState(''), [err,setErr]=useState(''), [busy,setBusy]=useState(false), [formKey,setFormKey]=useState(0);
  const load=async()=>{try{const [a,b]=await Promise.all([api('/seller/products',{headers:auth(s)}),api('/seller/stats',{headers:auth(s)})]);setP(a);setStats(b);}catch(e){setErr(e.message)}};
  useEffect(()=>{load();},[s.token]);
  const [ords,setOrds]=useState([]); const loadO=()=>api('/seller/orders',{headers:auth(s)}).then(setOrds).catch(()=>{}); useEffect(()=>{loadO();},[s.token]);
  const [cfg,setCfg]=useState({couriers:[]}), [ship,setShip]=useState({}), [pk,setPk]=useState({pickup_name:'',pickup_phone:'',pickup_address:'',pickup_pincode:''}), [pkMsg,setPkMsg]=useState(''), [pkSaved,setPkSaved]=useState(true);
  useEffect(()=>{api('/config').then(setCfg).catch(()=>{});api('/seller/pickup',{headers:auth(s)}).then(d=>{setPk(v=>({...v,...Object.fromEntries(Object.entries(d).map(([k,x])=>[k,x||'']))}));setPkSaved(!!d.pickup_address);}).catch(()=>{});},[s.token]);
  async function savePk(e){e.preventDefault();setPkMsg('');setErr('');try{const d=await api('/seller/pickup',{method:'PUT',headers:{'Content-Type':'application/json',...auth(s)},body:JSON.stringify(pk)});setPkMsg(d.message);setPkSaved(true);}catch(er){setErr(er.message)}}
  async function advance(o,next){try{await api(`/orders/${o.id}/status`,{method:'PATCH',headers:{'Content-Type':'application/json',...auth(s)},body:JSON.stringify({status:next})});loadO();}catch(e){setErr(e.message)}}
  const worn=Number(f.times_worn);
  async function add(e){
    e.preventDefault();setMsg('');setErr('');
    if(worn>5){setErr('Items worn more than 5 times cannot be listed.');return;}
    if(!files.image||!files.invoice||!files.video){setErr('Please upload a photo, the invoice and a video.');return;}
    setBusy(true);
    const fd=new FormData();Object.entries(f).forEach(([k,v])=>fd.append(k,v));Object.entries(files).forEach(([k,v])=>fd.append(k,v));
    try{const d=await api('/products',{method:'POST',headers:auth(s),body:fd});setMsg(d.message);setF(EMPTY);setFiles({image:null,invoice:null,video:null});setFormKey(k=>k+1);await load();}catch(e){setErr(e.message)}finally{setBusy(false)}
  }
  async function del(id){if(!confirm('Delete this listing?'))return;try{await api(`/products/${id}`,{method:'DELETE',headers:auth(s)});await load();}catch(e){setErr(e.message)}}
  const set=(k)=>(e)=>setF({...f,[k]:e.target.value}); const file=(k)=>(e)=>setFiles({...files,[k]:e.target.files?.[0]||null});
  return <section className="page"><div className="dashboardHead"><div><small>SELLER DASHBOARD</small><h1>Your selling studio.</h1><p className="muted">Submit clothes for review. Once our team verifies them and sets the price, they go live.</p></div><Link className="btn" to="/shop"><Store size={17}/> View marketplace</Link></div>
    <div className="stats"><Stat icon={<Package/>} value={stats?.active_listings ?? '—'} label="Live listings"/><Stat icon={<ShieldCheck/>} value={stats?.pending_review ?? '—'} label="Awaiting review"/><Stat icon={<ShoppingBag/>} value={stats?.sold_items ?? '—'} label="Items sold"/><Stat icon={<TrendingUp/>} value={money(stats?.sales_revenue ?? 0)} label="Sales revenue"/></div>
    <div className="impactBanner"><Leaf/><div><b>{kg(stats?.sold_co2e ?? 0)} CO₂e avoided through completed sales</b><span>Potential impact from live listings: {kg(stats?.potential_co2e ?? 0)}</span></div></div>
    <Notifications s={s}/>
    {err&&<p className="err">{err}</p>}
    <form className="panel wide" onSubmit={savePk} style={{marginBottom:16}}><div className="panelTitle"><h2>Pickup address</h2>{!pkSaved&&<span className="status" style={{background:'#fff4d6'}}>Required before you can list items</span>}</div><p className="muted smallText">The courier collects sold items from here. Buyers never see it.</p>
      <div className="two"><label>Contact name<input required value={pk.pickup_name} onChange={e=>setPk({...pk,pickup_name:e.target.value})}/></label><label>Contact mobile<input required inputMode="numeric" pattern="[6-9][0-9]{9}" maxLength="10" value={pk.pickup_phone} onChange={e=>setPk({...pk,pickup_phone:e.target.value.replace(/\D/g,'')})}/></label></div>
      <div className="two"><label>Full address<textarea required minLength="10" value={pk.pickup_address} onChange={e=>setPk({...pk,pickup_address:e.target.value})}/></label><label>Pincode<input required pattern="[0-9]{6}" maxLength="6" value={pk.pickup_pincode} onChange={e=>setPk({...pk,pickup_pincode:e.target.value.replace(/\D/g,'')})}/></label></div>
      {pkMsg&&<p className="ok">{pkMsg}</p>}<button className="btn">Save pickup address</button></form>
    <div className="panel wide"><div className="panelTitle"><h2>Orders to fulfil</h2></div>{!ords.length?<p className="muted">No orders yet.</p>:ords.map(o=><div className="row" key={o.id}><b>#{o.id}</b><span>{o.items}<br/><small>{o.ship_name}, {o.ship_phone} · {o.ship_address} - {o.ship_pincode}</small></span><span className="status">{o.status}</span><span className="status pay">{o.payment_method==='COD'?'COD':'Online'} · {o.payment_status}</span>
      {o.status==='Placed'&&<button className="btn" onClick={()=>advance(o,'Confirmed')}>Confirm order</button>}
      {['Placed','Confirmed'].includes(o.status)&&<button onClick={()=>advance(o,'Cancelled')}>Cancel</button>}
      {o.status==='Confirmed'&&<ShipForm o={o} s={s} cfg={cfg} done={loadO} onError={setErr}/>}
      {o.courier&&<p className="smallText" style={{width:'100%',margin:'4px 0 0'}}>Shipped via <b>{o.courier}</b> · Tracking <b>{o.tracking_no}</b>{o.status==='Shipped'&&' · Waiting for the buyer to confirm delivery'}</p>}
      {o.has_ship_photo&&<div className="proofBox"><small>Your parcel photo</small><AuthImg s={s} orderId={o.id} kind="parcel" alt="Parcel photo"/></div>}
      {o.has_proof&&<div className="proofBox"><small>Buyer's delivery photo — order delivered</small><AuthImg s={s} orderId={o.id} kind="proof" alt="Buyer delivery photo"/></div>}
    </div>)}</div>
    <div className="seller"><form key={formKey} className="panel" onSubmit={add}><h2><PlusCircle/> Submit clothing for review</h2><p className="muted smallText">Every item is checked by our team before it appears in the marketplace. The admin sets the final selling price based on condition.</p>
      <label>Title<input required value={f.title} onChange={set('title')} placeholder="e.g. Blue straight-fit jeans"/></label>
      <div className="two"><label>Brand<input required value={f.brand} onChange={set('brand')} placeholder="e.g. Levi's"/></label><label>Category<select value={f.category} onChange={set('category')}>{CATS.map(c=><option key={c}>{c}</option>)}</select></label></div>
      <div className="two"><label>Size<input required value={f.size} onChange={set('size')}/></label><label>Condition<select value={f.condition_text} onChange={set('condition_text')}><option>Like New</option><option>Good</option><option>Fair</option></select></label></div>
      <div className="two"><label>Original price (₹)<input required type="number" min="1" value={f.original_price} onChange={set('original_price')}/></label><label>Your expected price (₹)<input required type="number" min="1" max={f.original_price||undefined} value={f.price} onChange={set('price')}/></label></div>
      <label>Times worn<input required type="number" min="0" max="5" step="1" value={f.times_worn} onChange={set('times_worn')}/></label>{worn>5&&<p className="err">Items worn more than 5 times cannot be listed.</p>}
      <p className="smallText muted">CO₂e avoided is calculated automatically from the category. <Link to="/impact" style={{textDecoration:'underline'}}>How?</Link></p>
      <label>Description<textarea value={f.description} onChange={set('description')} placeholder="Fit, material, any flaws..."/></label>
      <label>Photo (JPG/PNG/WebP, max 5 MB)<input required type="file" accept="image/*" onChange={file('image')}/></label>
      <label>Purchase invoice (PDF/JPG/PNG, max 5 MB)<input required type="file" accept="application/pdf,image/*" onChange={file('invoice')}/></label>
      <label>Short video of the item (MP4/WebM/MOV, max 30 MB)<input required type="file" accept="video/mp4,video/webm,video/quicktime" onChange={file('video')}/></label>
      {msg&&<p className="ok">{msg}</p>}<button className="btn" disabled={busy||worn>5}>{busy?'Uploading...':'Submit for review'}</button></form>
      <div className="panel listingPanel"><div className="panelTitle"><h2>My listings</h2></div>{!p.length?<div className="empty small"><Package/><p>You have no listings yet.</p></div>:p.map(x=>{const [lbl,bg]=BADGE[x.review_status]||['',''];return <div className="listingRow" key={x.id}><div className="thumb">{x.image_url?<img src={img(x.image_url)} alt=""/>:<Package/>}</div><div className="listingInfo"><b>{x.title}</b><span>{x.brand} · {x.category} · {x.size} · worn {x.times_worn}×</span><small>{x.review_status==='approved'?`Listed at ${money(x.price)} (you asked ${money(x.seller_price)})`:`You asked ${money(x.seller_price)}`}{x.status==='sold'?' · Sold':''}</small><span className="status" style={{background:bg,width:'fit-content'}}>{lbl}</span>{x.admin_note&&<small>Admin note: {x.admin_note}</small>}</div>{x.status!=='sold'&&<button title="Delete listing" onClick={()=>del(x.id)}><Trash2 size={17}/></button>}</div>})}</div>
    </div>
  </section>;
}

const FACTOR={'Like New':.6,'Good':.45,'Fair':.3};
function ReviewCard({x,s,done}) {
  const suggested=Math.max(10,Math.round((Number(x.original_price)*(FACTOR[x.condition_text]||.4))/10)*10);
  const [price,setPrice]=useState(String(suggested)), [cond,setCond]=useState(x.condition_text), [note,setNote]=useState(''), [busy,setBusy]=useState(false), [err,setErr]=useState('');
  const tooWorn=Number(x.times_worn)>5;
  async function send(decision){setBusy(true);setErr('');try{await api(`/admin/products/${x.id}/review`,{method:'POST',headers:{'Content-Type':'application/json',...auth(s)},body:JSON.stringify({decision,price:Number(price),note,condition_text:cond})});done();}catch(e){setErr(e.message);}finally{setBusy(false);}}
  return <div className="review"><div className="reviewMedia"><img src={img(x.image_url)} alt={x.title}/><video src={img(x.video_url)} controls preload="metadata"/></div>
    <div className="reviewInfo"><h3>{x.title}</h3><p className="muted">{x.brand} · {x.category} · Size {x.size}<br/>Seller: {x.seller_name} ({x.seller_email})</p>
      <p>Original price: <b>{money(x.original_price)}</b> · Seller asks: <b>{money(x.seller_price)}</b><br/>Worn: <b style={{color:tooWorn?'#a13e32':'inherit'}}>{x.times_worn} times</b>{tooWorn&&' — over the 5-wear limit'}</p>
      {x.description&&<p className="smallText">{x.description}</p>}
      <button className="btn secondary" type="button" onClick={()=>openInvoice(s,x.id)}>View invoice</button></div>
    {x.review_status==='pending'?<div className="reviewAct"><label>Condition (after your check)<select value={cond} onChange={e=>setCond(e.target.value)}><option>Like New</option><option>Good</option><option>Fair</option></select></label>
      <label>Final selling price (₹)<input type="number" min="1" max={x.original_price} value={price} onChange={e=>setPrice(e.target.value)}/></label><small className="muted">Suggested {money(suggested)} ({Math.round((FACTOR[cond]||.4)*100)}% of original for “{x.condition_text}”). Change it as you see fit.</small>
      <label>Note to seller (required if rejecting)<input value={note} onChange={e=>setNote(e.target.value)}/></label>{err&&<p className="err">{err}</p>}
      <div className="actions"><button className="btn" disabled={busy||tooWorn} onClick={()=>send('approve')}>Approve & publish</button><button className="btn secondary" disabled={busy} onClick={()=>send('reject')}>Reject</button></div></div>
      :<div className="reviewAct"><span className="status">{x.review_status}</span>{x.review_status==='approved'&&<p>Listed at <b>{money(x.price)}</b></p>}{x.admin_note&&<p className="smallText">Note: {x.admin_note}</p>}</div>}
  </div>;
}

function Admin({s}) {
  const [x,setX]=useState(null),[err,setErr]=useState(''),[tab,setTab]=useState('pending'),[q,setQ]=useState([]);
  const loadQ=()=>api(`/admin/products?status=${tab}`,{headers:auth(s)}).then(setQ).catch(e=>setErr(e.message));
  const loadS=()=>api('/admin/stats',{headers:auth(s)}).then(setX).catch(e=>setErr(e.message));
  useEffect(()=>{loadS();},[s.token]); useEffect(()=>{loadQ();},[tab,s.token]);
  return <section className="page adminDark"><div className="dashboardHead"><div><small>ADMIN DASHBOARD</small><h1>Marketplace overview.</h1><p className="muted">Review seller submissions, verify condition and set the selling price.</p></div><Link className="btn" to="/shop"><Store size={17}/> View marketplace</Link></div>{err&&<p className="err">{err}</p>}
    <div className="stats"><Stat icon={<UserRound/>} value={x?.users??'—'} label="Users"/><Stat icon={<ShieldCheck/>} value={x?.pending??'—'} label="Awaiting review"/><Stat icon={<ShoppingBag/>} value={x?.orders??'—'} label="Orders"/><Stat icon={<Leaf/>} value={kg(x?.co2e??0)} label="CO₂e from sales"/></div>
    <div className="chips">{['pending','approved','rejected'].map(t=><button key={t} className={tab===t?'selected':''} onClick={()=>setTab(t)}>{t[0].toUpperCase()+t.slice(1)}</button>)}</div>
    {!q.length?<div className="empty small"><Package/><p>Nothing in “{tab}”.</p></div>:q.map(i=><ReviewCard key={i.id+tab} x={i} s={s} done={()=>{loadQ();loadS();}}/>)}
  </section>;
}

function Cart({s}) {
  const [i,setI]=useState([]),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[err,setErr]=useState(''),nav=useNavigate();
  async function load(){if(!s||s.user.role!=='buyer'){setLoading(false);return;}setLoading(true);try{setI(await api('/cart',{headers:{Authorization:`Bearer ${s.token}`}}));setErr('');}catch(e){setErr(e.message);}finally{setLoading(false);}}
  useEffect(()=>{load();},[s?.token]);
  const total=i.reduce((a,x)=>a+Number(x.price),0),co2=i.reduce((a,x)=>a+Number(x.co2e_kg),0);
  async function remove(id){try{await api(`/cart/items/${id}`,{method:'DELETE',headers:{Authorization:`Bearer ${s.token}`}});await load();}catch(e){setErr(e.message);}}
  const [f,setF]=useState({name:s?.user.name||'',phone:'',address:'',pincode:'',method:'COD'}),[cfg,setCfg]=useState({methods:['COD']});
  useEffect(()=>{api('/config').then(setCfg).catch(()=>{});},[]);
  const hdr={'Content-Type':'application/json',Authorization:`Bearer ${s?.token}`};
  const codOk=total<=(cfg.cod_max??5000);
  useEffect(()=>{ if(f.method==='COD'&&!codOk&&cfg.methods?.includes('ONLINE')) setF(v=>({...v,method:'ONLINE'})); },[codOk,cfg]);
  async function checkout(e){e.preventDefault();setBusy(true);setErr('');try{
    const d=await api('/orders',{method:'POST',headers:hdr,body:JSON.stringify(f)});
    if(f.method==='ONLINE'){
      payOnline({cfg,order:d,prefill:{name:f.name,contact:f.phone,email:s.user.email},token:s.token,onPaid:()=>nav('/dashboard/buyer'),
        onDismiss:()=>{nav('/dashboard/buyer');},onError:(m)=>{setErr(m);nav('/dashboard/buyer');}});
    } else { nav('/dashboard/buyer'); }
  }catch(e){setErr(e.message);await load();}finally{setBusy(false);}}
  if(!s)return <Navigate to="/login" replace/>;
  if(s.user.role!=='buyer')return <section className="page"><div className="empty"><ShoppingBag/><h2>Cart is for buyer accounts</h2><p>Browse the marketplace to view available clothing.</p><Link className="btn" to="/shop">Browse marketplace</Link></div></section>;
  return <section className="page"><small>CART</small><h1>Your pre-loved picks.</h1>{err&&<p className="err">{err}</p>}{loading?<p>Loading your cart...</p>:i.length?<div className="cart"><div>{i.map(x=><div className="row" key={x.product_id}><div><b>{x.title}</b><small>{x.category} · Size {x.size} · {x.seller_name}</small></div><b>{money(x.price)}</b><button onClick={()=>remove(x.product_id)} title="Remove from cart"><Trash2 size={17}/></button></div>)}</div><aside className="panel"><h2>Order summary</h2><p>Items: <b>{i.length}</b></p><p>Total: <b>{money(total)}</b></p><p>Estimated CO₂e avoided: <b>{kg(co2)}</b></p><form onSubmit={checkout}><h3>Delivery details</h3><label>Full name<input required value={f.name} onChange={e=>setF({...f,name:e.target.value})}/></label><label>Mobile<input required inputMode="numeric" pattern="[6-9][0-9]{9}" title="10-digit Indian mobile" value={f.phone} onChange={e=>setF({...f,phone:e.target.value})}/></label><label>Address<textarea required minLength="10" value={f.address} onChange={e=>setF({...f,address:e.target.value})}/></label><label>Pincode<input required pattern="[0-9]{6}" value={f.pincode} onChange={e=>setF({...f,pincode:e.target.value})}/></label><h3>Payment method</h3><label className="radio"><input type="radio" disabled={!codOk} checked={f.method==='COD'} onChange={()=>setF({...f,method:'COD'})}/> Cash on delivery{!codOk&&<small> (available up to ₹{cfg.cod_max})</small>}</label>{cfg.methods.includes('ONLINE')?<label className="radio"><input type="radio" checked={f.method==='ONLINE'} onChange={()=>setF({...f,method:'ONLINE'})}/> Pay online — UPI, cards, netbanking, wallets</label>:<p className="smallText muted">Online payment (UPI, cards, netbanking) is coming soon.</p>}{new Set(i.map(x=>x.seller_name)).size>1&&<p className="smallText muted">Your items are from {new Set(i.map(x=>x.seller_name)).size} different sellers, so they will arrive as separate parcels.</p>}<button className="btn" disabled={busy}>{busy?'Placing order...':f.method==='COD'?'Place order':'Pay now'}</button></form></aside></div>:<div className="empty"><ShoppingBag/><h2>Your cart is empty.</h2><p>Your cart is private to your account. Add an available item from the marketplace.</p><Link className="btn" to="/shop">Browse marketplace</Link></div>}</section>; }

export default function App(){const[s,setS]=useState(sess()),out=()=>{localStorage.removeItem('rw_session');setS(null);};return <Layout s={s} out={out}><Routes><Route path="/" element={<Home/>}/><Route path="/shop" element={<Protected s={s}><Shop/></Protected>}/><Route path="/shop/:id" element={<Protected s={s}><Detail s={s}/></Protected>}/><Route path="/login" element={<Auth type="login" setS={setS}/>}/><Route path="/register" element={<Auth type="register" setS={setS}/>}/><Route path="/impact" element={<Impact/>}/><Route path="/forgot" element={<Forgot/>}/><Route path="/reset" element={<Forgot reset/>}/><Route path="/cart" element={<Protected s={s}><Cart s={s}/></Protected>}/><Route path="/dashboard" element={<DashboardRedirect s={s}/>}/><Route path="/dashboard/buyer" element={<Guard s={s} r="buyer"><Buyer s={s}/></Guard>}/><Route path="/dashboard/seller" element={<Guard s={s} r="seller"><Seller s={s}/></Guard>}/><Route path="/dashboard/admin" element={<Guard s={s} r="admin"><Admin s={s}/></Guard>}/><Route path="*" element={<Navigate to="/" replace/>}/></Routes></Layout>;}
