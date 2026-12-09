

'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@supabase/supabase-js';

const db = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
);

const blank = {
  name: '',
  brand: '',
  price_cents: 0,
  shipping_included: true,
  shipping_cost_cents: 0,
  active: false,
  image_urls: []
};

export default function Home() {
  const [session, S] = useState(null);
  const [ready, R] = useState(false);
  const [admin, A] = useState(false);
  const [items, I] = useState([]);
  const [edit, E] = useState(null);
  const [msg, M] = useState('');
  const [busy, B] = useState(false);
  const [variants, V] = useState([]);
  const [variant, SV] = useState({
    size_label: '',
    color: '',
    stock: 0,
    allow_preorder: false,
    preorder_delivery_days: 15
  });

  async function loadVariants(productId) {
    V([]);
    if (!productId) return;

    const { data, error } = await db
      .from('product_variants')
      .select('*')
      .eq('product_id', productId)
      .order('size_label');

    if (error) {
      M(error.message);
      return;
    }

    V(data || []);
  }

  async function saveVariant() {
    if (!admin || busy || !edit?.id) return;

    if (!variant.size_label.trim() ||
        !variant.color.trim()) {
      M('Enter size and color.');
      return;
    }

    if (!Number.isInteger(Number(variant.stock)) ||
        Number(variant.stock) < 0 ||
        !Number.isInteger(Number(variant.preorder_delivery_days)) ||
        Number(variant.preorder_delivery_days) < 1) {
      M('Invalid stock or delivery days.');
      return;
    }

    B(true);

    try {
      const payload = {
        product_id: edit.id,
        size_label: variant.size_label.trim(),
        color: variant.color.trim(),
        stock: Number(variant.stock),
        allow_preorder: variant.allow_preorder,
        preorder_delivery_days:
          Number(variant.preorder_delivery_days)
      };

      const duplicate = variants.some(v =>
        v.id !== variant.id &&
        v.size_label.toLowerCase() ===
          payload.size_label.toLowerCase() &&
        v.color.toLowerCase() ===
          payload.color.toLowerCase()
      );

      if (duplicate) {
        throw new Error('Size and color already exist.');
      }

      const { error } = await (
        variant.id
          ? db.from('product_variants')
              .update(payload)
              .eq('id', variant.id)
              .eq('product_id', edit.id)
              .select('id').single()
          : db.from('product_variants')
              .insert(payload)
              .select('id').single()
      );

      if (error) throw error;

      SV({
        size_label: '',
        color: '',
        stock: 0,
        allow_preorder: false,
        preorder_delivery_days: 15
      });

      M('Variant saved.');
      await loadVariants(edit.id);
    } catch (error) {
      M(error.message);
    } finally {
      B(false);
    }
  }

  async function deleteVariant(id) {
    if (!admin || busy || !edit?.id) return;
    if (!window.confirm('Delete this size and color?')) return;

    B(true);

    try {
      const { error } = await db
        .from('product_variants')
        .delete()
        .eq('id', id)
        .eq('product_id', edit.id)
        .select('id').single();

      if (error) throw error;

      SV({
        size_label: '',
        color: '',
        stock: 0,
        allow_preorder: false,
        preorder_delivery_days: 15
      });

      M('Variant deleted.');
      await loadVariants(edit.id);
    } catch (error) {
      M(error.message);
    } finally {
      B(false);
    }
  }


  useEffect(() => {
    db.auth.getSession().then(({ data }) => {
      S(data.session);
      R(true);
    });

    const { data } = db.auth.onAuthStateChange(
      (_, s) => {
        S(s);
        if (!s) {
          A(false);
          I([]);
          E(null);
        }
      }
    );

    return () => data.subscription.unsubscribe();
  }, []);

  async function load() {
    const { data, error } = await db
      .from('products')
      .select('*')
      .order('name');

    if (error) {
      M(error.message);
      return false;
    }

    I(data || []);
    return true;
  }

  useEffect(() => {
    let live = true;

    if (session) {
      db.from('admins')
        .select('user_id')
        .eq('user_id', session.user.id)
        .maybeSingle()
        .then(({ data, error }) => {
          if (!live) return;
          A(!!data);
          if (data) load();
          else M(error?.message || 'Access denied');
        });
    }

    return () => { live = false; };
  }, [session]);

  async function login(e) {
    e.preventDefault();
    B(true);
    M('');

    try {
      const f = new FormData(e.currentTarget);

      const { error } = await db.auth.signInWithPassword({
        email: f.get('email'),
        password: f.get('password')
      });

      if (error) throw error;
    } catch (error) {
      M(error.message);
    } finally {
      B(false);
    }
  }

  const field = (k, v) =>
    E(old => ({ ...old, [k]: v }));

  async function uploadImages(e) {
    const files = Array.from(e.target.files || []);
    e.target.value = '';

    if (!admin || !edit || busy || !files.length) return;

    B(true);
    M('Uploading images...');

    const allowed = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp'
    };

    let uploaded = 0;

    try {
      for (const file of files) {
        const ext = allowed[file.type];

        if (!ext) {
          throw new Error(
            'Please use JPG, PNG or WEBP images.'
          );
        }

        if (file.size > 10 * 1024 * 1024) {
          throw new Error('Maximum image size is 10 MB.');
        }

        const path =
          `${session.user.id}/${crypto.randomUUID()}.${ext}`;

        const { error } = await db.storage
          .from('product-images')
          .upload(path, file, {
            contentType: file.type,
            upsert: false
          });

        if (error) throw error;

        const { data } = db.storage
          .from('product-images')
          .getPublicUrl(path);

        E(old => ({
          ...old,
          image_urls: [
            ...(old.image_urls || []),
            data.publicUrl
          ]
        }));

        uploaded++;
      }

      M('Images uploaded. Save Product to confirm.');
    } catch (error) {
      M(`${uploaded} image(s) uploaded. ${error.message}`);
    } finally {
      B(false);
    }
  }

  function removeImage(index) {
    E(old => ({
      ...old,
      image_urls: old.image_urls.filter(
        (_, i) => i !== index
      )
    }));
  }

  function makeMain(index) {
    E(old => {
      const images = [...old.image_urls];
      const [selected] = images.splice(index, 1);
      images.unshift(selected);

      return { ...old, image_urls: images };
    });
  }

  async function save(e) {
    e.preventDefault();
    if (!admin || busy) return;

    B(true);
    M('');

    try {
      const {
        id, name, brand, price_cents,
        shipping_included, shipping_cost_cents,
        active, image_urls
      } = edit;

      const payload = {
        name,
        brand,
        price_cents,
        shipping_included,
        shipping_cost_cents: shipping_included
          ? 0 : shipping_cost_cents,
        active,
        image_urls: image_urls || [],
        updated_at: new Date().toISOString()
      };

      const { error } = await (
        id
          ? db.from('products')
              .update(payload)
              .eq('id', id)
              .select('id')
              .single()
          : db.from('products')
              .insert(payload)
              .select('id')
              .single()
      );

      if (error) throw error;

      E(null);
      const loaded = await load();

      if (loaded) M('Product saved.');
    } catch (error) {
      M(error.message);
    } finally {
      B(false);
    }
  }

  
  function openEditor(product) {
    M('');

    SV({
      size_label: '',
      color: '',
      stock: 0,
      allow_preorder: false,
      preorder_delivery_days: 15
    });

    loadVariants(product.id);

    E({
      ...product,
      image_urls: [...(product.image_urls || [])]
    });

    setTimeout(() => {
      document.getElementById('product-editor')
        ?.scrollIntoView({ behavior: 'smooth' });
    }, 100);
  }

  return (
    <main>
      <h1>
        ULTRA <span style={{ color: '#d90429' }}>
          SNEAKERS
        </span>
      </h1>

      <h2>Management Dashboard</h2>

      {msg && <p role="status">{msg}</p>}

      {!ready ? <p>Loading...</p> : !session ? (
        <form className="card login" onSubmit={login}>
          <h2>Administrator Login</h2>

          <label>
            Email
            <input name="email" type="email" required />
          </label>

          <label>
            Password
            <input name="password" type="password" required />
          </label>

          <button disabled={busy}>Sign in</button>
        </form>
      ) : (
        <>
          <button disabled={busy}
            onClick={() => db.auth.signOut()}>
            Sign out
          </button>

          {admin && (
            <>
              <section className="card">
                <h2>Products ({items.length})</h2>

                <button disabled={busy}
                  onClick={() => openEditor(blank)}>
                  + Add Product
                </button>
              </section>

              <div className="grid">
                {items.map(p => (
                  <div className="card" key={p.id}>

                    {p.image_urls?.[0] && (
                      <img
                        src={p.image_urls[0]}
                        alt={p.name}
                        loading="lazy"
                        style={{
                          width: '100%',
                          height: 220,
                          objectFit: 'contain',
                          borderRadius: 14,
                          background: '#202024'
                        }}
                      />
                    )}

                    <h2>{p.name}</h2>
                    <p>{p.brand}</p>
                    <h2>${(p.price_cents / 100).toFixed(2)}</h2>

                    <p>
                      {p.shipping_included
                        ? 'Free shipping'
                        : 'Extra shipping'}
                    </p>

                    <p>{p.active ? 'Published' : 'Draft'}</p>
                    <p>{p.image_urls?.length || 0} photos</p>

                    <button disabled={busy}
                      onClick={() => openEditor(p)}>
                      Edit Product
                    </button>
                  </div>
                ))}
              </div>

              {edit && (
                <form id="product-editor"
                  className="card" onSubmit={save}>

                  <h2>Edit Product</h2>

                  <fieldset disabled={busy}
                    style={{ border: 0, padding: 0, margin: 0 }}>

                  <label>
                    Product Name
                    <input required value={edit.name}
                      onChange={e => field('name', e.target.value)} />
                  </label>

                  <label>
                    Brand
                    <input value={edit.brand || ''}
                      onChange={e => field('brand', e.target.value)} />
                  </label>

                  <label>
                    Price (USD)
                    <input type="number" min="0" step="0.01"
                      required value={edit.price_cents / 100}
                      onChange={e => field('price_cents',
                        Math.round(Number(e.target.value) * 100))} />
                  </label>

                  <label>
                    <input type="checkbox"
                      checked={edit.shipping_included}
                      onChange={e => field('shipping_included',
                        e.target.checked)} />
                    Shipping included
                  </label>

                  {!edit.shipping_included && (
                    <label>
                      Shipping Cost (USD)
                      <input type="number" min="0" step="0.01"
                        required value={edit.shipping_cost_cents / 100}
                        onChange={e => field('shipping_cost_cents',
                          Math.round(Number(e.target.value) * 100))} />
                    </label>
                  )}

                  <hr />
  <h2>Sizes, Colors & Inventory</h2>

  {!edit.id ? (
    <p>Save the product first to add inventory.</p>
  ) : (
    <div>
      <label>
        Size (US)
        <input
          placeholder="Example: 10.5"
          value={variant.size_label}
          onChange={e => SV(old => ({
            ...old,
            size_label: e.target.value
          }))}
        />
      </label>

      <label>
        Color
        <input
          placeholder="Example: White"
          value={variant.color}
          onChange={e => SV(old => ({
            ...old,
            color: e.target.value
          }))}
        />
      </label>

      
<label>
  Product Availability

  <select
    value={
      variant.allow_preorder
        ? Number(variant.stock) > 0
          ? 'both'
          : 'preorder'
        : 'stock'
    }
    onChange={e => {
      const mode = e.target.value;

      SV(old => ({
        ...old,
        allow_preorder: mode !== 'stock',
        stock: mode === 'preorder'
          ? 0
          : Math.max(1, Number(old.stock) || 0)
      }));
    }}
    style={{
      width: '100%',
      padding: 14,
      borderRadius: 10,
      background: '#202024',
      color: '#ffffff',
      border: '1px solid #555'
    }}
  >
    <option value="stock">
      In Stock
    </option>

    <option value="preorder">
      Pre-order
    </option>

    <option value="both">
      Both - Stock & Pre-order
    </option>
  </select>
</label>

<label>
  Stock Quantity

  <input
    type="number"
    min="0"
    step="1"
    value={variant.stock}
    onChange={e => SV(old => ({
      ...old,
      stock: e.target.value
    }))}
  />
</label>


      <label>
        <input
          type="checkbox"
          checked={variant.allow_preorder}
          onChange={e => SV(old => ({
            ...old,
            allow_preorder: e.target.checked
          }))}
        />
        Allow Pre-order
      </label>

      {variant.allow_preorder && (
        <label>
          Estimated Delivery (Days)
          <input
            type="number"
            min="1"
            step="1"
            value={variant.preorder_delivery_days}
            onChange={e => SV(old => ({
              ...old,
              preorder_delivery_days: e.target.value
            }))}
          />
        </label>
      )}

      <button
        type="button"
        disabled={busy}
        onClick={saveVariant}>
        {variant.id ? 'Update Variant' : '+ Add Variant'}
      </button>

      {variant.id && (
        <button
          type="button"
          onClick={() => SV({
            size_label: '',
            color: '',
            stock: 0,
            allow_preorder: false,
            preorder_delivery_days: 15
          })}>
          Cancel Edit
        </button>
      )}

      <h3>Available Variants ({variants.length})</h3>

      {variants.map(v => (
        <div key={v.id} style={{
          border: '1px solid #555',
          borderRadius: 12,
          padding: 12,
          marginBottom: 12
        }}>
          <strong>
            US {v.size_label} — {v.color}
          </strong>

          <p>Stock: {v.stock}</p>

          <p style={{
            color: v.stock > 0
              ? '#22c55e'
              : v.allow_preorder
                ? '#f59e0b'
                : '#ef4444'
          }}>
            {v.stock > 0
              ? 'In Stock'
              : v.allow_preorder
                ? 'Available to Order'
                : 'Sold Out'}
          </p>

          {v.allow_preorder && (
            <p>
              Pre-order: {v.preorder_delivery_days} days
            </p>
          )}

          <button
            type="button"
            onClick={() => SV({ ...v })}>
            Edit
          </button>

          {' '}

          <button
            type="button"
            onClick={() => deleteVariant(v.id)}>
            Delete
          </button>
        </div>
      ))}
    </div>
  )}

  <hr />

                  <h2>Product Images</h2>

                  <p>Add photos from your device.</p>
                  <p>JPG, PNG or WEBP — max 10 MB each.</p>

                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    onChange={uploadImages}
                  />

                  <div style={{
                    display: 'grid',
                    gridTemplateColumns:
                      'repeat(auto-fit, minmax(130px, 1fr))',
                    gap: 12,
                    marginTop: 20
                  }}>

                    {(edit.image_urls || []).map((url, index) => (
                      <div key={url + index} style={{
                        background: '#202024',
                        padding: 10,
                        borderRadius: 12
                      }}>

                        <img
                          src={url}
                          alt={`Product photo ${index + 1}`}
                          style={{
                            width: '100%',
                            height: 130,
                            objectFit: 'contain',
                            borderRadius: 8
                          }}
                        />

                        <p>
                          {index === 0
                            ? 'Main Photo'
                            : `Photo ${index + 1}`}
                        </p>

                        {index !== 0 && (
                          <button type="button"
                            onClick={() => makeMain(index)}
                            style={{ fontSize: 12, marginBottom: 8 }}>
                            Set as Main
                          </button>
                        )}

                        <button type="button"
                          onClick={() => removeImage(index)}
                          style={{ fontSize: 12 }}>
                          Remove
                        </button>

                      </div>
                    ))}
                  </div>

                  <p>
                    <label>
                      <input type="checkbox"
                        checked={edit.active}
                        onChange={e => field('active', e.target.checked)} />
                      Publish Product
                    </label>
                  </p>

                  <button disabled={busy}>
                    {busy ? 'Please wait...' : 'Save Product'}
                  </button>

                  {' '}

                  <button type="button"
                    disabled={busy}
                    onClick={() => E(null)}>
                    Cancel
                  </button>

                  </fieldset>
                </form>
              )}
            </>
          )}
        </>
      )}
    </main>
  );
}
