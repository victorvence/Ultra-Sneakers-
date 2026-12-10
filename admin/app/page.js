


'use client';
import { useEffect, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
const sizes = Array.from({ length: 29 }, (_, i) => String(2 + i * .5));
const palette = [['White', '#fff'], ['Black', '#080808'], ['Red', '#e52235'], ['Blue', '#2563eb'], ['Baby Blue', '#a6d9f7'], ['Navy Blue', '#172554'], ['Green', '#16803c'], ['Olive Green', '#737a39'], ['Mint Green', '#a5e8c5'], ['Yellow', '#facc15'], ['Orange', '#f97316'], ['Pink', '#f472b6'], ['Baby Pink', '#fbcfe8'], ['Purple', '#9333ea'], ['Lavender', '#c4b5fd'], ['Brown', '#79482c'], ['Beige', '#d9c5a0'], ['Cream', '#fff1d2'], ['Gray', '#808080'], ['Light Gray', '#d1d5db'], ['Dark Gray', '#42454b'], ['Burgundy', '#800020'], ['Gold', '#d4af37'], ['Silver', '#c0c0c0'], ['Turquoise', '#27c5c3'], ['Coral', '#ff7f50'], ['Peach', '#ffdab9'], ['Tan', '#bc956b'], ['Neon Green', '#a3ff12'], ['Neon Yellow', '#efff00'], ['Off White', '#eeeade'], ['Multicolor', 'linear-gradient(90deg,red,yellow,green,blue,purple)']];
const combos = [['White', 'Black'], ['White', 'Blue'], ['White', 'Red'], ['Black', 'Red'], ['Black', 'Gold'], ['White', 'Pink'], ['Black', 'Blue'], ['White', 'Green'], ['Gray', 'White']].map(([a, b]) => [`${a} / ${b}`, `linear-gradient(90deg,${palette.find(p => p[0] === a)[1]} 50%,${palette.find(p => p[0] === b)[1]} 50%)`]);
const blank = { name: '', brand: '', price_cents: 0, shipping_included: true, shipping_cost_cents: 0, active: false, image_urls: [] };
const initial = { gender: 'men', mode: 'preorder', stock: 0, preorder_delivery_days: 15 };
const grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(76px,1fr))', gap: 8 };
const selectStyle = { width: '100%', padding: 14, background: '#202024', color: 'white', borderRadius: 10 };
export default function Home() {
    const [session, S] = useState(null), [ready, R] = useState(false), [admin, A] = useState(false), [items, I] = useState([]), [edit, E] = useState(null), [msg, M] = useState(''), [busy, B] = useState(false), [variants, V] = useState([]), [variant, SV] = useState(initial), [ss, SS] = useState([]), [colors, C] = useState([]), [loaded, L] = useState(false), [custom, CU] = useState('');
    const field = (k, v) => E(o => ({ ...o, [k]: v }));
    const vf = (k, v) => SV(o => ({ ...o, [k]: v }));
    function reset() { SV({ ...initial }); SS([]); C([]); CU(''); }
    async function run(fn) { B(true); M(''); try {
        await fn();
    }
    catch (e) {
        M(e.message || String(e));
    }
    finally {
        B(false);
    } }
    async function load() { const { data, error } = await db.from('products').select('*').order('name'); if (error)
        throw error; I(data || []); }
    async function inventory(id) { L(false); V([]); if (!id)
        return; let rows = []; for (let offset = 0;; offset += 500) {
        const { data, error } = await db.from('product_variants').select('*').eq('product_id', id).order('id').range(offset, offset + 499);
        if (error)
            throw error;
        rows.push(...data);
        if (data.length < 500)
            break;
    } V(rows.sort((a, b) => a.gender.localeCompare(b.gender) || a.color.localeCompare(b.color) || Number(a.size_label) - Number(b.size_label))); L(true); }
    useEffect(() => { db.auth.getSession().then(({ data }) => { S(data.session); R(true); }); const { data } = db.auth.onAuthStateChange((_, s) => { S(s); if (!s) {
        A(false);
        I([]);
        E(null);
        V([]);
        L(false);
        reset();
    } }); return () => data.subscription.unsubscribe(); }, []);
    useEffect(() => { let live = true; if (session)
        db.from('admins').select('user_id').eq('user_id', session.user.id).maybeSingle().then(({ data, error }) => { if (!live)
            return; A(!!data); if (data)
            load().catch(e => M(e.message));
        else
            M(error?.message || 'Access denied'); }); return () => { live = false; }; }, [session]);
    function open(p) { if (edit && !window.confirm('Close current editor? Unsaved changes will be lost.'))
        return; run(async () => { reset(); E({ ...p, image_urls: [...(p.image_urls || [])] }); await inventory(p.id); }); setTimeout(() => document.getElementById('product-editor')?.scrollIntoView({ behavior: 'smooth' }), 100); }
    function toggle(value, set) { set(old => variant.id ? [value] : old.includes(value) ? old.filter(x => x !== value) : [...old, value]); }
    async function saveSizes() { if (!admin || busy || !edit?.id || !loaded)
        return; await run(async () => { if (!ss.length || !colors.length)
        throw Error('Select sizes and colors.'); const stock = variant.mode === 'preorder' ? 0 : Number(variant.stock), days = Number(variant.preorder_delivery_days); if (!Number.isInteger(stock) || stock < 0 || !Number.isInteger(days) || days < 1 || (variant.mode !== 'preorder' && String(variant.stock).trim() === ''))
        throw Error('Invalid stock or delivery days.'); if (!variant.id && variant.mode !== 'preorder' && stock === 0)
        throw Error('Enter actual stock quantity or choose Pre-order.'); const rows = colors.flatMap(color => ss.map(size_label => ({ product_id: edit.id, gender: variant.gender, color, size_label, stock, allow_preorder: variant.mode !== 'stock', preorder_delivery_days: days }))); const exists = p => variants.some(v => v.id !== variant.id && v.gender === p.gender && v.size_label === p.size_label && v.color.trim().toLowerCase() === p.color.toLowerCase()); let message; if (variant.id) {
        if (rows.length !== 1 || exists(rows[0]))
            throw Error('Select one unique size and color.');
        const { error } = await db.from('product_variants').update(rows[0]).eq('id', variant.id).eq('product_id', edit.id).select('id').single();
        if (error)
            throw error;
        message = 'Variant updated.';
    }
    else {
        const fresh = rows.filter(p => !exists(p));
        if (!fresh.length)
            throw Error('All variants already exist. Use Edit.');
        if (!window.confirm(`Save ${fresh.length} new size/color combinations? Confirm each selected size is available in every selected color.`))
            return;
        const { data, error } = await db.from('product_variants').upsert(fresh, { onConflict: 'product_id,gender,size_label,color', ignoreDuplicates: true }).select('id');
        if (error)
            throw error;
        message = `${data.length} variants saved. ${rows.length - data.length} existing variants skipped.`;
    } reset(); await inventory(edit.id); M(message); }); }
    function editVariant(v) { SV({ ...v, mode: v.allow_preorder ? (v.stock > 0 ? 'both' : 'preorder') : 'stock' }); SS([v.size_label]); C([v.color]); document.getElementById('inventory-editor')?.scrollIntoView({ behavior: 'smooth' }); }
    function removeVariant(v) { if (!window.confirm('Delete this size and color?'))
        return; run(async () => { const { error } = await db.from('product_variants').delete().eq('id', v.id).eq('product_id', edit.id).select('id').single(); if (error)
        throw error; reset(); await inventory(edit.id); M('Variant deleted.'); }); }
    async function save(e) { e.preventDefault(); if (!admin || busy)
        return; if ((ss.length || colors.length) && !window.confirm('Unsaved inventory selections will be cleared. Save product only?'))
        return; await run(async () => { const { id, name, brand, price_cents, shipping_included, shipping_cost_cents, active, image_urls } = edit; const p = { name, brand, price_cents, shipping_included, shipping_cost_cents: shipping_included ? 0 : shipping_cost_cents, active, image_urls, updated_at: new Date().toISOString() }; const { data, error } = await (id ? db.from('products').update(p).eq('id', id) : db.from('products').insert(p)).select('*').single(); if (error)
        throw error; E(data); reset(); await load(); await inventory(data.id); M('Product saved.'); }); }
    function upload(e) { const files = Array.from(e.target.files || []); e.target.value = ''; if (!admin || busy)
        return; run(async () => { for (const f of files) {
        const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[f.type];
        if (!ext || f.size > 10485760)
            throw Error('Use JPG, PNG or WEBP, max 10 MB.');
        const path = `${session.user.id}/${crypto.randomUUID()}.${ext}`;
        const { error } = await db.storage.from('product-images').upload(path, f, { contentType: f.type, upsert: false });
        if (error)
            throw error;
        const { data } = db.storage.from('product-images').getPublicUrl(path);
        E(o => ({ ...o, image_urls: [...o.image_urls, data.publicUrl] }));
    } M('Images uploaded. Save Product to confirm.'); }); }
    const btn = (selected) => ({ background: selected ? '#d90429' : '#252529', color: 'white', border: selected ? '2px solid #ff526d' : '1px solid #555', borderRadius: 9, padding: 8, minHeight: 48, width: '100%' });
    function colorGrid(entries) { return <div style={grid}>{entries.map(([name, bg]) => <button key={name} type="button" aria-pressed={colors.includes(name)} style={btn(colors.includes(name))} onClick={() => toggle(name, C)}><span style={{ display: 'block', fontSize: 12 }}>{name}</span><span style={{ display: 'block', height: 36, background: bg, border: '1px solid #888', borderRadius: 6, marginTop: 6, color: 'white', textShadow: '0 1px 4px black' }}>{colors.includes(name) ? '✓' : ''}</span></button>)}</div>; }
    return <main><h1>ULTRA <span style={{ color: '#d90429' }}>SNEAKERS</span></h1><h2>Management Dashboard</h2>{msg && <p role="status">{msg}</p>}{!ready ? <p>Loading...</p> : !session ? <form className="card login" onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); run(async () => { const { error } = await db.auth.signInWithPassword({ email: f.get('email'), password: f.get('password') }); if (error)
            throw error; }); }}><h2>Administrator Login</h2><label>Email<input name="email" type="email" required/></label><label>Password<input name="password" type="password" required/></label><button disabled={busy}>Sign in</button></form> : <><button disabled={busy} onClick={() => db.auth.signOut()}>Sign out</button>{admin && <><section className="card"><h2>Products ({items.length})</h2><button disabled={busy} onClick={() => open(blank)}>+ Add Product</button></section><div className="grid">{items.map(p => <div className="card" key={p.id}>{p.image_urls?.[0] && <img src={p.image_urls[0]} alt={p.name} loading="lazy" style={{ width: '100%', height: 220, objectFit: 'contain', borderRadius: 14, background: '#202024' }}/>}<h2>{p.name}</h2><p>{p.brand}</p><h2>${(p.price_cents / 100).toFixed(2)}</h2><p>{p.shipping_included ? 'Free shipping' : 'Extra shipping'}</p><p>{p.active ? 'Published' : 'Draft'}</p><p>{p.image_urls?.length || 0} photos</p><button disabled={busy} onClick={() => open(p)}>Edit Product</button></div>)}</div>{edit && <form id="product-editor" className="card" onSubmit={save}><h2>Edit Product</h2><fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}><label>Product Name<input required value={edit.name} onChange={e => field('name', e.target.value)}/></label><label>Brand<input value={edit.brand || ''} onChange={e => field('brand', e.target.value)}/></label><label>Price (USD)<input required type="number" min="0" step="0.01" value={edit.price_cents / 100} onChange={e => field('price_cents', Math.round(Number(e.target.value) * 100))}/></label><label><input type="checkbox" checked={edit.shipping_included} onChange={e => field('shipping_included', e.target.checked)}/>Shipping included</label>{!edit.shipping_included && <label>Shipping Cost (USD)<input required type="number" min="0" step="0.01" value={edit.shipping_cost_cents / 100} onChange={e => field('shipping_cost_cents', Math.round(Number(e.target.value) * 100))}/></label>}
 <hr /><section id="inventory-editor"><h2>Sizes, Colors & Inventory</h2>{!edit.id ? <p>Save Product first to add inventory.</p> : !loaded ? <button type="button" onClick={() => run(() => inventory(edit.id))}>Reload Inventory</button> : <><label>Size Category<select style={selectStyle} value={variant.gender} onChange={e => { vf('gender', e.target.value); if (!variant.id)
                    SS([]); }}><option value="men">Men</option><option value="women">Women</option><option value="unisex">Unisex</option></select></label><h3>Select Product Colors ({colors.length})</h3>{!variant.id && <><button type="button" onClick={() => C([...palette, ...combos].map(p => p[0]))}>Select All Colors</button> <button type="button" onClick={() => C([])}>Clear Colors</button></>}{colorGrid(palette)}<h3>Color Combinations</h3>{colorGrid(combos)}<label>Other color / combination (optional)<input value={custom} onChange={e => CU(e.target.value)}/></label><button type="button" onClick={() => { const c = custom.trim(); if (c) {
                    C(old => variant.id ? [c] : old.some(x => x.toLowerCase() === c.toLowerCase()) ? old : [...old, c]);
                    CU('');
                } }}>+ Add Custom Color</button><p>Selected: {colors.join(', ') || 'None'}</p>{colors.filter(c => ![...palette, ...combos].some(p => p[0] === c)).map(c => <button key={c} type="button" onClick={() => C(old => old.filter(x => x !== c))}>{c} ×</button>)}<label>Product Availability<select style={selectStyle} value={variant.mode} onChange={e => vf('mode', e.target.value)}><option value="stock">In Stock</option><option value="preorder">Pre-order</option><option value="both">Both - Stock & Pre-order</option></select></label><h3>Select Sizes (US) — {ss.length} selected</h3>{!variant.id && <><button type="button" onClick={() => SS([...sizes])}>Select All Sizes</button> <button type="button" onClick={() => SS([])}>Clear Sizes</button></>}<div style={grid}>{[...new Set([...sizes, ...ss])].map(s => <button key={s} type="button" aria-pressed={ss.includes(s)} style={btn(ss.includes(s))} onClick={() => toggle(s, SS)}>{s}</button>)}</div>{variant.mode !== 'preorder' && <label>Stock Quantity Per Size & Color<input type="number" min="0" step="1" value={variant.stock} onChange={e => vf('stock', e.target.value)}/></label>}{variant.mode !== 'stock' && <label>Estimated Delivery (Days)<input type="number" min="1" step="1" value={variant.preorder_delivery_days} onChange={e => vf('preorder_delivery_days', e.target.value)}/></label>}<p>{colors.length} colors × {ss.length} sizes = {colors.length * ss.length} combinations. Select only sizes available in every chosen color.</p><button type="button" disabled={!ss.length || !colors.length || busy} onClick={saveSizes}>{variant.id ? 'Update Variant' : `Save ${colors.length * ss.length} Selected Variants`}</button>{variant.id && <button type="button" onClick={reset}>Cancel Edit</button>}<p>Existing variants are skipped to protect stock. Use Edit to change them.</p>{msg && <p role="status">{msg}</p>}<h3>Available Variants ({variants.length})</h3>{['men', 'women', 'unisex'].map(g => <div key={g}>{variants.some(v => v.gender === g) && <h3>{g.toUpperCase()}</h3>}{variants.filter(v => v.gender === g).map(v => <div key={v.id} style={{ border: '1px solid #555', borderRadius: 12, padding: 12, marginBottom: 12 }}><strong>US {v.size_label} — {v.color}</strong><p>Stock: {v.stock}</p><p>{v.stock > 0 ? 'In Stock' : v.allow_preorder ? 'Available to Order' : 'Sold Out'}</p>{v.allow_preorder && <p>Pre-order: {v.preorder_delivery_days} days</p>}<button type="button" onClick={() => editVariant(v)}>Edit</button> <button type="button" onClick={() => removeVariant(v)}>Delete</button></div>)}</div>)}</>}</section><hr /><h2>Product Images</h2><p>JPG, PNG or WEBP — max 10 MB each.</p><input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={upload}/><div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(130px,1fr))', gap: 12 }}>{edit.image_urls.map((url, i) => <div key={url + i} style={{ background: '#202024', padding: 10, borderRadius: 12 }}><img src={url} alt={`Product photo ${i + 1}`} style={{ width: '100%', height: 130, objectFit: 'contain' }}/><p>{i === 0 ? 'Main Photo' : `Photo ${i + 1}`}</p>{i !== 0 && <button type="button" onClick={() => E(o => ({ ...o, image_urls: [o.image_urls[i], ...o.image_urls.filter((_, j) => j !== i)] }))}>Set as Main</button>}<button type="button" onClick={() => E(o => ({ ...o, image_urls: o.image_urls.filter((_, j) => j !== i) }))}>Remove</button></div>)}</div><label><input type="checkbox" checked={edit.active} onChange={e => field('active', e.target.checked)}/>Publish Product</label><button disabled={busy}>{busy ? 'Please wait...' : 'Save Product'}</button> <button type="button" onClick={() => { if (window.confirm('Close editor? Unsaved changes will be lost.')) {
                    E(null);
                    reset();
                    V([]);
                    L(false);
                } }}>Close</button>{msg && <p role="status">{msg}</p>}</fieldset></form>}</>}</>}</main>;
}
