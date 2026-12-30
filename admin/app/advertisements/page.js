
'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
);

const emptyForm = {
  title: '',
  description: '',
  media_type: 'image',
  media_url: '',
  button_text: 'Shop Now',
  button_url: '',
  active: false,
  sort_order: 0,
  starts_at: '',
  ends_at: ''
};

const STORE_ORIGIN='https://ultra-sneakers.pages.dev';
const productLink=id=>STORE_ORIGIN+'/?product='+encodeURIComponent(id);
function destinationId(url){
  try{const u=new URL(url||'',STORE_ORIGIN);const id=u.searchParams.get('product')||'';return u.origin===STORE_ORIGIN&&u.pathname==='/'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)?id.toLowerCase():'';}catch{return '';}
}
const priceLabel=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(Number(n||0)/100);
function ProductDestination({value,onChange,products,loading,error,onReload}){
  const [search,setSearch]=useState('');
  const id=destinationId(value);
  const selected=products.find(p=>p.id===id);
  const filtered=products.filter(p=>p.id===id||[p.name,p.brand,p.model].filter(Boolean).join(' ').toLowerCase().includes(search.trim().toLowerCase()));
  return <div style={{padding:14,border:'1px solid rgba(211,233,255,.23)',borderRadius:14,marginTop:14,background:'rgba(184,213,250,.07)'}}>
    <h3 style={{margin:'0 0 6px'}}>Advertisement destination</h3>
    <p style={{margin:'0 0 8px',fontSize:13,color:'#bac9dd'}}>Choose an advertised product to open its product page directly when a customer taps the ad.</p>
    <label>Search products<input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search name, brand or model"/></label>
    <label>Linked product<select value={id} disabled={loading} onChange={e=>onChange(e.target.value?productLink(e.target.value):'')}>
      <option value="">Custom link / general store</option>
      {id&&!selected&&<option value={id}>Previously linked product (not currently available)</option>}
      {filtered.map(p=><option key={p.id} value={p.id}>{[p.name,p.brand,p.model].filter(Boolean).join(' · ')} — {priceLabel(p.price_cents)}</option>)}
    </select></label>
    {loading&&<p role="status">Loading published products…</p>}
    {error&&<p role="alert">{error}</p>}
    <button type="button" onClick={onReload} disabled={loading} style={{padding:'9px 13px'}}>Refresh products</button>
    {selected&&<div style={{display:'flex',alignItems:'center',gap:12,marginTop:12}}>
      {selected.image_urls?.[0]&&<img src={selected.image_urls[0]} alt="" style={{width:68,height:68,objectFit:'contain',borderRadius:9,background:'#e8edf6'}}/>}
      <div style={{flex:1,minWidth:0}}><strong>{selected.name}</strong><p style={{margin:'5px 0',color:'#bac9dd'}}>{priceLabel(selected.price_cents)} · Published product</p><a href={productLink(selected.id)} target="_blank" rel="noreferrer">Open product preview</a></div>
    </div>}
    {id&&!selected&&!loading&&!error&&<p role="alert">This product is not currently published. Choose an available product before saving.</p>}
    <label>{id?'Product link (generated automatically)':'Destination link (optional)'}<input value={value} readOnly={!!id} placeholder="https://... or /?q=..." onChange={e=>onChange(e.target.value)}/></label>
    {id&&<button type="button" onClick={()=>onChange('')} style={{padding:'9px 13px'}}>Remove product link</button>}
  </div>;
}

function localDate(value) {
  if (!value) return '';
  const date = new Date(value);
  return new Date(
    date.getTime() - date.getTimezoneOffset() * 60000
  ).toISOString().slice(0, 16);
}

export default function AdvertisementsPage() {
  const [hero,setHero]=useState({title:'Step into your style.',subtitle:'ULTRA COLLECTION',color:'#ffe7eb',media_url:'',button_text:'Shop sneakers',button_url:'',id:null});
  const [heroBusy,setHeroBusy]=useState(false);
  const [authorized, setAuthorized] = useState(false);
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState([]);
  const [products,setProducts]=useState([]),[productLoading,setProductLoading]=useState(true),[productError,setProductError]=useState('');
  const [form, setForm] = useState({ ...emptyForm });
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function loadProducts(){
    setProductLoading(true);setProductError('');
    try{
      const rows=[];
      for(let i=0;;i+=500){
        const {data,error}=await supabase.from('products').select('id,name,brand,model,price_cents,image_urls').eq('active',true).order('name').order('id').range(i,i+499);
        if(error)throw error;rows.push(...(data||[]));if((data||[]).length<500)break;
      }
      setProducts(rows);
    }catch(err){setProducts([]);setProductError(err.message||'Unable to load products');}
    finally{setProductLoading(false);}
  }
  async function verifyProductDestination(link){
    const id=destinationId(link);if(!id){try{const u=new URL(link||'',STORE_ORIGIN);if(u.origin===STORE_ORIGIN&&u.pathname==='/'&&u.searchParams.has('product'))throw new Error('Invalid product link. Choose a published product from the list.');}catch(err){if(err.message.startsWith('Invalid product link'))throw err;}return;}
    const {data,error}=await supabase.from('products').select('id').eq('id',id).eq('active',true).maybeSingle();
    if(error)throw error;
    if(!data)throw new Error('The linked product is no longer published. Select another product.');
  }
  const productDestinationProps={products,loading:productLoading,error:productError,onReload:loadProducts};

  async function loadItems() {
    const { data, error } = await supabase
      .from('advertisements')
      .select('*')
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: false });

    if (error) throw error;
    const rows=data||[];
    setItems(rows.filter(x=>x.sort_order!==2147483000));
    const h=rows.filter(x=>x.sort_order===2147483000).sort((a,b)=>String(b.updated_at).localeCompare(String(a.updated_at)))[0];
    if(h){let meta={};try{meta=JSON.parse(h.description||'{}');}catch{}setHero({id:h.id,title:h.title||'',subtitle:meta.subtitle||'ULTRA COLLECTION',color:meta.color||'#ffe7eb',media_url:h.media_url||'',button_text:h.button_text||'Shop sneakers',button_url:h.button_url||''});}
  }

  useEffect(() => {
    let mounted = true;

    async function initialize() {
      try {
        const { data, error } =
          await supabase.auth.getUser();

        if (error || !data.user) {
          throw new Error('Please sign in as administrator.');
        }

        const { data: admin, error: adminError } =
          await supabase
            .from('admins')
            .select('user_id')
            .eq('user_id', data.user.id)
            .maybeSingle();

        if (adminError || !admin) {
          throw new Error('Administrator access required.');
        }

        if (!mounted) return;

        setAuthorized(true);
        await Promise.all([loadItems(),loadProducts()]);

      } catch (err) {
        if (mounted) setError(err.message);
      } finally {
        if (mounted) setLoading(false);
      }
    }

    initialize();

    const { data: listener } =
      supabase.auth.onAuthStateChange((event) => {
        if (event === 'SIGNED_OUT') {
          setAuthorized(false);
          setItems([]);
          setProducts([]);
        }
      });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  async function uploadHero(e){
    const file=e.target.files?.[0];if(!file||heroBusy)return;
    if(!['image/jpeg','image/png','image/webp','image/gif'].includes(file.type)||file.size>50*1024*1024){setError('Choose a JPG, PNG, WEBP or GIF under 50 MB.');return;}
    setHeroBusy(true);setError('');
    try{const path=crypto.randomUUID()+'-'+file.name.replace(/[^a-zA-Z0-9._-]/g,'_');const {error}=await supabase.storage.from('advertisements').upload(path,file,{contentType:file.type});if(error)throw error;const {data}=supabase.storage.from('advertisements').getPublicUrl(path);setHero(h=>({...h,media_url:data.publicUrl}));}catch(err){setError(err.message);}finally{setHeroBusy(false);e.target.value='';}
  }
  async function saveHero(e){
    e.preventDefault();if(heroBusy)return;setError('');setMessage('');
    if(!hero.media_url){setError('Upload a homepage banner image first.');return;}
    const link=hero.button_url.trim();
    if(link&&!/^https?:\/\//i.test(link)&&!(link.startsWith('/')&&!link.startsWith('//')&&!link.includes('\\'))){setError('Use an HTTPS or internal store link.');return;}
    setHeroBusy(true);
    try{await verifyProductDestination(link);const payload={title:hero.title.trim(),description:JSON.stringify({subtitle:hero.subtitle,color:hero.color}),media_type:'image',media_url:hero.media_url,button_text:hero.button_text,button_url:link||null,active:true,sort_order:2147483000,starts_at:null,ends_at:null,updated_at:new Date().toISOString()};const q=hero.id?supabase.from('advertisements').update(payload).eq('id',hero.id):supabase.from('advertisements').insert(payload);const {data,error}=await q.select('id').single();if(error)throw error;setHero(h=>({...h,id:data.id}));setMessage('Homepage banner published.');}catch(err){setError(err.message);}finally{setHeroBusy(false);}
  }
  function change(name, value) {
    setForm(previous => ({
      ...previous,
      [name]: value
    }));
  }

  function resetForm() {
    setEditing(null);
    setForm({ ...emptyForm });
    setError('');
    setMessage('');
  }

  async function uploadMedia(event) {
    const file = event.target.files?.[0];
    if (!file || busy) return;

    setError('');
    setMessage('');

    const allowed = [
      'image/jpeg',
      'image/png',
      'image/webp',
      'image/gif',
      'video/mp4',
      'video/webm',
      'video/quicktime'
    ];

    if (!allowed.includes(file.type)) {
      setError('Unsupported file format.');
      return;
    }

    if (file.size > 50 * 1024 * 1024) {
      setError('Maximum file size is 50 MB.');
      return;
    }

    setBusy(true);

    try {
      const safeName = file.name.replace(
        /[^a-zA-Z0-9._-]/g, '_'
      );

      const path =
        `${crypto.randomUUID()}-${safeName}`;

      const { error: uploadError } =
        await supabase.storage
          .from('advertisements')
          .upload(path, file, {
            contentType: file.type,
            upsert: false
          });

      if (uploadError) throw uploadError;

      const { data } = supabase.storage
        .from('advertisements')
        .getPublicUrl(path);

      setForm(previous => ({
        ...previous,
        media_url: data.publicUrl,
        media_type: file.type.startsWith('video/')
          ? 'video'
          : 'image'
      }));

      setMessage('Media uploaded successfully.');

    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
      event.target.value = '';
    }
  }

  async function saveAdvertisement(event) {
    event.preventDefault();

    if (busy) return;

    setError('');
    setMessage('');

    if (!form.media_url) {
      setError('Please upload an image or video.');
      return;
    }

    if (
      form.starts_at &&
      form.ends_at &&
      new Date(form.ends_at) <= new Date(form.starts_at)
    ) {
      setError('End date must be after start date.');
      return;
    }

    const link = form.button_url.trim();

    if (
      link &&
      !/^https?:\/\//i.test(link) &&
      !(link.startsWith('/') && !link.startsWith('//') &&
        !link.includes('\\'))
    ) {
      setError('Use a valid HTTPS or internal store link.');
      return;
    }

    setBusy(true);

    try {
      await verifyProductDestination(link);
      const payload = {
        title: form.title.trim(),
        description: form.description,
        media_type: form.media_type,
        media_url: form.media_url,
        button_text: form.button_text,
        button_url: link || null,
        active: form.active,
        sort_order: Math.max(0,Math.min(2147482999,Math.trunc(Number(form.sort_order)||0))),
        starts_at: form.starts_at
          ? new Date(form.starts_at).toISOString()
          : null,
        ends_at: form.ends_at
          ? new Date(form.ends_at).toISOString()
          : null,
        updated_at: new Date().toISOString()
      };

      const result = editing
        ? await supabase
            .from('advertisements')
            .update(payload)
            .eq('id', editing)
            .select('id')
            .single()
        : await supabase
            .from('advertisements')
            .insert(payload)
            .select('id')
            .single();

      if (result.error) throw result.error;

      resetForm();
      setMessage('Advertisement saved successfully.');
      await loadItems();

    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function editAdvertisement(item) {
    setEditing(item.id);

    setForm({
      title: item.title || '',
      description: item.description || '',
      media_type: item.media_type,
      media_url: item.media_url,
      button_text: item.button_text || '',
      button_url: item.button_url || '',
      active: item.active,
      sort_order: item.sort_order || 0,
      starts_at: localDate(item.starts_at),
      ends_at: localDate(item.ends_at)
    });

    setMessage('');
    setError('');

    window.scrollTo({
      top: 0,
      behavior: 'smooth'
    });
  }

  async function toggleAdvertisement(item) {
    if (busy) return;

    setBusy(true);
    setError('');
    setMessage('');

    try {
      if(!item.active)await verifyProductDestination(item.button_url);
      const { error } = await supabase
        .from('advertisements')
        .update({
          active: !item.active,
          updated_at: new Date().toISOString()
        })
        .eq('id', item.id)
        .select('id')
        .single();

      if (error) throw error;

      if (editing === item.id) {
        change('active', !item.active);
      }

      await loadItems();
      setMessage('Advertisement status updated.');

    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function deleteAdvertisement(item) {
    if (busy) return;

    if (!window.confirm('Delete this advertisement?')) {
      return;
    }

    setBusy(true);
    setError('');
    setMessage('');

    try {
      const { error } = await supabase
        .from('advertisements')
        .delete()
        .eq('id', item.id)
        .select('id')
        .single();

      if (error) throw error;

      if (editing === item.id) resetForm();

      await loadItems();
      setMessage('Advertisement deleted.');

    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function status(item) {
    if (!item.active) return 'Inactive';

    const now = Date.now();

    if (
      item.ends_at &&
      new Date(item.ends_at).getTime() <= now
    ) return 'Expired';

    if (
      item.starts_at &&
      new Date(item.starts_at).getTime() > now
    ) return 'Scheduled';

    return 'Active';
  }

  if (loading) {
    return <p style={{ padding: 24 }}>Loading...</p>;
  }

  if (!authorized) {
    return (
      <div style={{ padding: 24 }}>
        <p>{error || 'Access denied.'}</p>
        <a href="/">Return to login</a>
      </div>
    );
  }

  return (
    <main className="ads-page">

      <div className="ads-heading">
        <small>ULTRA SNEAKERS</small>
        <h1>Advertising & Promotions</h1>
        <p>Manage your store homepage campaigns.</p>
      </div>

      {error && (
        <div className="ads-error">{error}</div>
      )}

      {message && (
        <div className="ads-success">{message}</div>
      )}

      <form className="ads-card" id="homepage-banner" onSubmit={saveHero}>
        <h2>Homepage Banner</h2>
        <p>Customize the main store banner independently of promotions.</p>
        <fieldset disabled={heroBusy}>
        {[['subtitle','Subtitle'],['title','Main title'],['button_text','Button text']].map(([key,label])=><label key={key}>{label}<input value={hero[key]} onChange={e=>setHero(h=>({...h,[key]:e.target.value}))}/></label>)}
        <ProductDestination value={hero.button_url} onChange={v=>setHero(h=>({...h,button_url:v}))} {...productDestinationProps}/>
        <label>Background color</label>
        <div style={{display:'flex',gap:10,flexWrap:'wrap'}}>{['#ffe7eb','#dbeafe','#dcfce7','#ffffff','#fef3c7'].map(color=><button key={color} type="button" aria-label={color} aria-pressed={hero.color===color} onClick={()=>setHero(h=>({...h,color}))} style={{width:36,height:36,borderRadius:18,background:color,border:hero.color===color?'3px solid #ff365e':'1px solid #777'}}/>)}</div>
        <label className="ads-upload">Upload Banner Image<input type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={uploadHero}/></label>
        <div style={{display:'flex',alignItems:'center',gap:12,background:hero.color,color:'#171922',padding:14,borderRadius:14}}>
          <div style={{flex:1,minWidth:0}}><small style={{color:'#bc2445'}}>{hero.subtitle}</small><h3 style={{overflowWrap:'anywhere'}}>{hero.title}</h3><span style={{background:'#bc2445',color:'white',padding:8,borderRadius:8,display:'inline-block'}}>{hero.button_text}</span></div>
          {hero.media_url&&<img src={hero.media_url} alt="Banner preview" style={{width:'44%',aspectRatio:'1',objectFit:'contain',borderRadius:12}}/>}
        </div>
        <button className="ads-primary" type="submit">{heroBusy?'Please wait...':'Save & Publish Homepage Banner'}</button>
        </fieldset>
      </form>
      <div className="ads-stats">
        <div>
          <strong>{items.length}</strong>
          <span>Total campaigns</span>
        </div>
        <div>
          <strong>
            {items.filter(i => status(i) === 'Active').length}
          </strong>
          <span>Active</span>
        </div>
        <div>
          <strong>
            {items.filter(i => status(i) === 'Scheduled').length}
          </strong>
          <span>Scheduled</span>
        </div>
      </div>

      <form
        className="ads-card"
        onSubmit={saveAdvertisement}
      >
        <h2>
          {editing
            ? 'Edit Advertisement'
            : 'Create Advertisement'}
        </h2>

        <fieldset disabled={busy}>

          <label>Promotion title</label>
          <input
            value={form.title}
            placeholder="Special Offer — $25 OFF"
            onChange={e => change('title', e.target.value)}
          />

          <label>Description</label>
          <textarea
            value={form.description}
            placeholder="Write your promotion details..."
            onChange={e =>
              change('description', e.target.value)
            }
          />

          <label className="ads-upload">
            <strong>📷 Upload Image or Video</strong>
            <span>JPG, PNG, WEBP, GIF, MP4, MOV</span>
            <span>Maximum 50 MB</span>

            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
              onChange={uploadMedia}
            />
          </label>

          {form.media_url && (
            <div className="ads-preview">

              {form.media_type === 'video' ? (
                <video
                  src={form.media_url}
                  controls
                  muted
                  playsInline
                />
              ) : (
                <img
                  src={form.media_url}
                  alt="Advertisement preview"
                />
              )}

              <button
                type="button"
                className="ads-secondary"
                onClick={() => change('media_url', '')}
              >
                Remove media
              </button>

            </div>
          )}

          <label>Button text</label>
          <input
            value={form.button_text}
            placeholder="Shop Now"
            onChange={e =>
              change('button_text', e.target.value)
            }
          />

          <ProductDestination value={form.button_url} onChange={v=>change('button_url',v)} {...productDestinationProps}/>

          <div className="ads-grid">
            <div>
              <label>Start date</label>
              <input
                type="datetime-local"
                value={form.starts_at}
                onChange={e =>
                  change('starts_at', e.target.value)
                }
              />
            </div>

            <div>
              <label>End date</label>
              <input
                type="datetime-local"
                value={form.ends_at}
                onChange={e =>
                  change('ends_at', e.target.value)
                }
              />
            </div>
          </div>

          <label>Display order</label>
          <input
            type="number"
            min="0"
            value={form.sort_order}
            onChange={e =>
              change('sort_order', e.target.value)
            }
          />

          <label className="ads-switch">
            <input
              type="checkbox"
              checked={form.active}
              onChange={e =>
                change('active', e.target.checked)
              }
            />
            Active promotion
          </label>

          <button
            type="submit"
            className="ads-primary"
            disabled={busy}
          >
            {busy
              ? 'Please wait...'
              : editing
                ? 'Save Changes'
                : form.active
                  ? 'Save & Publish'
                  : 'Save Draft'}
          </button>

          {editing && (
            <button
              type="button"
              className="ads-secondary"
              onClick={resetForm}
            >
              Cancel Editing
            </button>
          )}

        </fieldset>
      </form>

      <section className="ads-card">

        <h2>My Advertisements</h2>

        {items.length === 0 && (
          <p>No advertisements created yet.</p>
        )}

        <div className="ads-list">
          {items.map(item => (
            <article
              className="ads-item"
              key={item.id}
            >

              {item.media_type === 'video' ? (
                <video
                  src={item.media_url}
                  controls
                  muted
                  playsInline
                  preload="metadata"
                />
              ) : (
                <img
                  src={item.media_url}
                  alt={item.title || 'Advertisement'}
                />
              )}

              <div className="ads-item-content">

                <span className={
                  status(item) === 'Active'
                    ? 'ads-badge ads-active'
                    : 'ads-badge'
                }>
                  {status(item)}
                </span>

                <h3>{item.title || 'Advertisement'}</h3>

                <p>{item.description}</p>
                {destinationId(item.button_url)&&<p><strong>Linked product:</strong> {products.find(p=>p.id===destinationId(item.button_url))?.name||'Unavailable product'} · <a href={productLink(destinationId(item.button_url))} target="_blank" rel="noreferrer">Open</a></p>}

                <small>
                  {item.media_type.toUpperCase()}
                  {' • Order: '}
                  {item.sort_order}
                </small>

                <div className="ads-actions">

                  <button
                    disabled={busy}
                    onClick={() => editAdvertisement(item)}
                  >
                    Edit
                  </button>

                  <button
                    disabled={busy}
                    onClick={() => toggleAdvertisement(item)}
                  >
                    {item.active ? 'Deactivate' : 'Activate'}
                  </button>

                  <button
                    disabled={busy}
                    className="ads-delete"
                    onClick={() => deleteAdvertisement(item)}
                  >
                    Delete
                  </button>

                </div>
              </div>
            </article>
          ))}
        </div>

      </section>

      <style jsx>{`
        .ads-page {
          max-width: 1100px;
          margin: auto;
          padding: 20px 14px 60px;
          color: #f5f5f5;
          font-family: Arial, sans-serif;
        }

        .ads-page * {
          box-sizing: border-box;
        }

        .ads-heading {
          background: linear-gradient(
            135deg, #16161b, #381320
          );
          border: 1px solid #4d2330;
          border-radius: 18px;
          padding: 24px;
          margin-bottom: 20px;
        }

        .ads-heading small {
          color: #ff365e;
          font-weight: 900;
          letter-spacing: 3px;
        }

        .ads-heading h1 {
          font-size: 26px;
          margin: 12px 0;
        }

        .ads-heading p {
          color: #b6b6bf;
          font-size: 14px;
        }

        .ads-stats {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 8px;
          margin-bottom: 20px;
        }

        .ads-stats div {
          background: #19191e;
          border: 1px solid #34343b;
          border-radius: 12px;
          padding: 15px 8px;
          text-align: center;
        }

        .ads-stats strong {
          display: block;
          font-size: 26px;
          color: #ff365e;
        }

        .ads-stats span {
          display: block;
          font-size: 11px;
          margin-top: 6px;
          color: #b6b6bf;
        }

        .ads-card {
          background: #19191e;
          border: 1px solid #34343b;
          border-radius: 16px;
          padding: 18px;
          margin-bottom: 20px;
        }

        .ads-card h2 {
          font-size: 20px;
          margin: 0 0 22px;
        }

        fieldset {
          border: 0;
          padding: 0;
          margin: 0;
          min-width: 0;
        }

        label {
          display: block;
          font-size: 13px;
          font-weight: 700;
          margin: 14px 0 8px;
          color: #dedee4;
        }

        input, textarea {
          width: 100%;
          min-width: 0;
          background: #111115;
          border: 1px solid #383840;
          color: white;
          border-radius: 9px;
          padding: 13px;
          font-size: 16px;
          color-scheme: dark;
        }

        textarea {
          min-height: 85px;
          resize: vertical;
        }

        .ads-upload {
          border: 2px dashed #8b2943;
          border-radius: 14px;
          padding: 25px 12px;
          text-align: center;
          background: #25151d;
          cursor: pointer;
        }

        .ads-upload strong {
          display: block;
          color: #ff5275;
          font-size: 16px;
        }

        .ads-upload span {
          display: block;
          color: #b5a8ae;
          font-size: 11px;
          margin: 8px 0;
        }

        .ads-upload input {
          margin-top: 12px;
          font-size: 12px;
        }

        .ads-preview img,
        .ads-preview video {
          width: 100%;
          max-height: 350px;
          object-fit: contain;
          border-radius: 12px;
          background: #08080b;
        }

        .ads-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 12px;
        }

        .ads-grid > div {
          min-width: 0;
        }

        .ads-switch {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 12px 0;
        }

        .ads-switch input {
          width: 22px;
          height: 22px;
          accent-color: #e60039;
        }

        button {
          cursor: pointer;
          font-weight: 700;
        }

        button:disabled {
          opacity: .5;
          cursor: not-allowed;
        }

        .ads-primary {
          width: 100%;
          border: none;
          background: #e60039;
          color: white;
          padding: 16px;
          border-radius: 10px;
          font-size: 15px;
          margin-top: 12px;
        }

        .ads-secondary {
          width: 100%;
          background: #29292f;
          color: white;
          border: 1px solid #44444c;
          border-radius: 9px;
          padding: 12px;
          margin-top: 10px;
        }

        .ads-list {
          display: grid;
          grid-template-columns:
            repeat(auto-fit, minmax(240px, 1fr));
          gap: 16px;
        }

        .ads-item {
          background: #111115;
          border: 1px solid #35353c;
          border-radius: 12px;
          overflow: hidden;
        }

        .ads-item img,
        .ads-item video {
          width: 100%;
          height: 180px;
          object-fit: contain;
          background: #08080b;
        }

        .ads-item-content {
          padding: 15px;
          overflow-wrap: anywhere;
        }

        .ads-item h3 {
          font-size: 17px;
        }

        .ads-item p,
        .ads-item small {
          color: #a9a9b2;
          font-size: 12px;
        }

        .ads-badge {
          display: inline-block;
          padding: 6px 10px;
          background: #303037;
          color: #ddd;
          border-radius: 20px;
          font-size: 11px;
        }

        .ads-active {
          background: #123b29;
          color: #54e99a;
        }

        .ads-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 7px;
          margin-top: 16px;
        }

        .ads-actions button {
          flex: 1;
          border: 1px solid #414149;
          background: #25252c;
          color: white;
          border-radius: 7px;
          padding: 10px 6px;
          font-size: 12px;
        }

        .ads-actions .ads-delete {
          color: #ff5275;
          border-color: #642338;
        }

        .ads-error,
        .ads-success {
          padding: 14px;
          border-radius: 10px;
          margin-bottom: 15px;
          font-size: 14px;
          overflow-wrap: anywhere;
        }

        .ads-error {
          background: #421622;
          color: #ff7895;
        }

        .ads-success {
          background: #123b29;
          color: #66eda3;
        }

        @media (max-width: 550px) {
          .ads-grid {
            grid-template-columns: 1fr;
          }

          .ads-heading h1 {
            font-size: 23px;
          }

          .ads-list {
            grid-template-columns: 1fr;
          }
        }
      `}</style>

    </main>
  );
}
